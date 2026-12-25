import { useLanguage } from "../i18n/Language";
import { useState } from "react";
import type { Topology } from "../network/projects.ts";
import { exportNetboxPlan, importNetbox, readNetboxSnapshot, type NetboxMapping, type NetboxSnapshot } from "../network/netboxExchange.ts";
import { vendors } from "../vendors/index.ts";

function download(value: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const profiles = Object.values(vendors).flatMap(adapter => adapter.deviceKinds.map(kind => ({
  key: JSON.stringify([adapter.id, kind]), vendor: adapter.id, kind, label: adapter.name + " · " + kind,
})));

export function NetBoxExchange({ topology, onImport }: { topology: Topology; onImport: (value: Topology) => void }) {
  const { t } = useLanguage();
  const [snapshot, setSnapshot] = useState<NetboxSnapshot | null>(null);
  const [mapping, setMapping] = useState<NetboxMapping>({ devices: {}, interfaces: {} });
  const [ids, setIds] = useState<Record<string, { site: string; role: string; deviceType: string }>>({});
  const [message, setMessage] = useState("");
  return <section className="netbox-exchange">
    <h3>{t("Échange avec NetBox")}</h3>
    <p>{t("Les fichiers sont traités dans ce navigateur. Aucune connexion à NetBox et aucun jeton ne sont nécessaires.")}</p>
    <h4>{t("Importer une nouvelle topologie")}</h4>
    <p>{t("Choisissez un JSON contenant les listes API complètes devices, interfaces, ipAddresses et cables. Les deux dernières listes peuvent être vides.")}</p>
    <label>{t("Fichier JSON")} <input type="file" accept=".json,application/json" onChange={async event => {
      const file = event.target.files?.[0];
      if (!file) return;
      setSnapshot(null); setMapping({ devices: {}, interfaces: {} }); setMessage("");
      try {
        if (file.size > 5_000_000) throw new Error("Fichier trop volumineux (5 Mo maximum).");
        const data = readNetboxSnapshot(JSON.parse(await file.text()));
        if (data.devices.length > 200 || data.interfaces.length > 2000) throw new Error("Limite de 200 équipements et 2 000 interfaces dépassée.");
        setSnapshot(data);
      } catch (error) { setMessage((error as Error).message); }
    }} /></label>
    {snapshot && <>
      {snapshot.warnings.map(warning => <p key={warning}>{warning}</p>)}
      {snapshot.devices.map(device => {
        const selected = mapping.devices[device.id];
        const profile = selected && profiles.find(p => p.vendor === selected.vendor && p.kind === selected.kind);
        const portNames = profile ? vendors[profile.vendor].createDevice(profile.kind, "Preview").ports.map(p => p.name) : [];
        return <fieldset key={device.id}><legend>{device.name} · #{device.id}</legend>
          <label>{t("Profil")} <select value={selected === null ? "skip" : profile?.key ?? ""} onChange={event => {
            const value = event.target.value, choice = profiles.find(p => p.key === value);
            setMapping(previous => {
              const devices = { ...previous.devices }, interfaces = { ...previous.interfaces };
              if (!value) delete devices[device.id];
              else devices[device.id] = choice ? { vendor: choice.vendor, kind: choice.kind } : null;
              for (const iface of snapshot.interfaces.filter(i => i.deviceId === device.id)) {
                delete interfaces[iface.id];
                if (choice) {
                  const exact = vendors[choice.vendor].createDevice(choice.kind, "Preview").ports.find(p => p.name === iface.name);
                  if (exact) interfaces[iface.id] = exact.name;
                }
              }
              return { devices, interfaces };
            });
          }}><option value="">{t("Choisir un profil")}</option><option value="skip">{t("Ignorer cet équipement")}</option>
            {profiles.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select></label>
          {profile && snapshot.interfaces.filter(i => i.deviceId === device.id).map(iface =>
            <label key={iface.id}>{iface.name} <select value={iface.id in mapping.interfaces ? mapping.interfaces[iface.id] ?? "skip" : ""} onChange={event => {
              const value = event.target.value;
              setMapping(previous => {
                const interfaces = { ...previous.interfaces };
                if (!value) delete interfaces[iface.id];
                else interfaces[iface.id] = value === "skip" ? null : value;
                return { ...previous, interfaces };
              });
            }}><option value="">{t("Associer un port")}</option><option value="skip">{t("Ignorer ce port")}</option>
              {portNames.map(port => <option key={port} value={port}>{port}</option>)}
            </select></label>)}
        </fieldset>;
      })}
      <button onClick={() => {
        try { const result = importNetbox(snapshot, mapping); onImport(result); setMessage(t("Nouvelle topologie préparée.")); }
        catch (error) { setMessage((error as Error).message); }
      }}>{t("Créer une nouvelle topologie")}</button>
    </>}
    <h4>{t("Exporter un plan API")}</h4>
    <p>{t("Renseignez les identifiants existants du site, du rôle et du type d’équipement dans NetBox pour chaque équipement. Le plan demande de résoudre les références avant envoi manuel.")}</p>
    {topology.nodes.map(node => <fieldset key={node.id}><legend>{node.data.hostname}</legend>
      {(["site", "role", "deviceType"] as const).map(field => <label key={field}>
        {field === "site" ? t("ID du site") : field === "role" ? t("ID du rôle") : t("ID du type")} <input type="number" min="1" step="1" value={ids[node.id]?.[field] ?? ""} onChange={event => {
          const value = event.target.value;
          setIds(previous => ({ ...previous, [node.id]: { ...(previous[node.id] ?? { site: "", role: "", deviceType: "" }), [field]: value } }));
        }} />
      </label>)}
    </fieldset>)}
    <button disabled={!topology.nodes.length} onClick={() => {
      try {
        const parsed = Object.fromEntries(topology.nodes.map(node => {
          const value = ids[node.id];
          return [node.id, { site: Number(value?.site), role: Number(value?.role), deviceType: Number(value?.deviceType) }];
        }));
        download(exportNetboxPlan(topology, parsed), "netbox-api-plan.json");
        setMessage(t("Plan API téléchargé. Vérifiez les références et les objets existants dans NetBox."));
      } catch (error) { setMessage((error as Error).message); }
    }}>{t("Télécharger le plan JSON")}</button>
    <p role="status">{message}</p>
  </section>;
}
