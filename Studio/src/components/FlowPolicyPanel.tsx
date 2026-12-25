import { useLanguage } from "../i18n/Language";
import { useState } from "react";
import { createFlowIntent, policyCsv, policyMatrix, standardFlowServices, type FlowIntent, type FlowService } from "../network/flowPolicies";
import type { Device } from "../network/model";
import type { Topology } from "../network/projects";

export function FlowPolicyPanel({ topology, update, download }: {
  topology: Topology;
  update: (id: string, patch: Partial<Device>) => void;
  download: (name: string, data: string) => void;
}) {
  const { t } = useLanguage();
  const firewalls = topology.nodes.filter((node) => node.data.vendor === "fortinet" && node.data.kind === "firewall");
  const [deviceId, setDeviceId] = useState(firewalls[0]?.id ?? "");
  const [intent, setIntent] = useState<FlowIntent>({ name: "", from: "", to: "", action: "accept", services: ["HTTPS"], internet: false, nat: false });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [preview, setPreview] = useState<ReturnType<typeof createFlowIntent> | null>(null);
  const device = firewalls.find((node) => node.id === deviceId)?.data;
  const ports = device?.ports.filter((port) => port.enabled && port.address) ?? [];
  const matrix = policyMatrix(topology);
  const change = (patch: Partial<FlowIntent>) => {
    setIntent((current) => ({ ...current, ...patch }));
    setPreview(null);
    setError("");
    setSuccess("");
  };
  function propose() {
    setPreview(null);
    try {
      if (!device) throw new Error("Ajoutez un pare-feu FortiGate au projet.");
      setPreview(createFlowIntent(device, intent));
      setError("");
    } catch (e) { setError((e as Error).message); }
  }
  function apply() {
    if (!device || !preview) return;
    try {
      const result = createFlowIntent(device, intent);
      update(deviceId, { firewall: result.firewall });
      setSuccess(`Règle ${result.policy.name} ajoutée à la conception.`);
      setPreview(null);
      setError("");
      setIntent((current) => ({ ...current, name: "" }));
    } catch (e) { setError((e as Error).message); setPreview(null); }
  }
  return <div className="flow-policy">
    <h3>{t("Qui peut communiquer avec quoi ?")}</h3>
    <p className="muted">{t("La matrice affiche les règles configurées dans le projet. Les politiques sont évaluées dans l’ordre ; les contrôles de recette restent nécessaires.")}</p>
    {device && <section className="settings-card">
      <h3>{t("Créer un flux IPv4 guidé — FortiGate")}</h3>
      <p>{t("Choisissez le réseau d’origine, la destination et les services nécessaires. Une règle ciblée et ses objets seront proposés.")}</p>
      <div className="settings-grid">
        <label>{t("Pare-feu")}<select value={deviceId} onChange={(e) => { setDeviceId(e.target.value); change({ from: "", to: "", internet: false, nat: false }); }}>
          {firewalls.map((node) => <option key={node.id} value={node.id}>{node.data.hostname}</option>)}
        </select></label>
        <label>{t("Nom de la règle")}<input value={intent.name} onChange={(e) => change({ name: e.target.value })} placeholder="Invites-Web" /></label>
        <label>{t("Réseau d’origine")}<select value={intent.from} onChange={(e) => change({ from: e.target.value })}><option value="">{t("Choisir")}</option>{ports.map((p) => <option key={p.name} value={p.name}>{p.name} · {p.zone ?? "zone ?"} · {p.address}/{p.prefix}</option>)}</select></label>
        <label>{t("Réseau de destination")}<select value={intent.to} onChange={(e) => change({ to: e.target.value, internet: false, nat: false })}><option value="">{t("Choisir")}</option>{ports.map((p) => <option key={p.name} value={p.name}>{p.name} · {p.zone ?? "zone ?"} · {p.address}/{p.prefix}</option>)}</select></label>
        <label>{t("Décision")}<select value={intent.action} onChange={(e) => change({ action: e.target.value as FlowIntent["action"], nat: false })}><option value="accept">{t("Autoriser")}</option><option value="deny">{t("Refuser")}</option></select></label>
      </div>
      <fieldset className="flow-services"><legend>{t("Services (ports/protocoles)")}</legend>
        {standardFlowServices.map((service) => <label key={service} className="check"><input type="checkbox" checked={intent.services.includes(service)} onChange={(e) => change({ services: e.target.checked ? [...intent.services, service as FlowService] : intent.services.filter((item) => item !== service) })}/>{service}</label>)}
      </fieldset>
      {ports.find((p) => p.name === intent.to)?.zone === "wan" && <>
        <label className="check"><input type="checkbox" checked={intent.internet} onChange={(e) => change({ internet: e.target.checked })}/> Accès Internet (toutes destinations sur WAN, services sélectionnés uniquement)</label>
        {intent.action === "accept" && <label className="check"><input type="checkbox" checked={intent.nat} onChange={(e) => change({ nat: e.target.checked })}/> Traduire l’adresse source (NAT)</label>}
      </>}
      <button className="secondary" onClick={propose}>{t("Prévisualiser la règle")}</button>
      {preview && <div className="guide-note">
        <strong>{preview.policy.name} · {t(preview.policy.action === "accept" ? "Autoriser" : "Refuser")}</strong>
        <p>{preview.source.address}/{preview.source.prefix} → {preview.destination.address}/{preview.destination.prefix} · {preview.policy.services.join(", ")} · NAT {preview.policy.nat ? "actif" : "inactif"}</p>
        <p>Position {preview.firewall.policies.length}. {t("Les autres règles sont conservées.")}</p>
        {preview.overlaps.length > 0 && <p className="error">{t("Chevauchement partiel ou objet à vérifier")} : {preview.overlaps.join(", ")}.</p>}
        <button className="primary" onClick={apply}>{t("Ajouter au projet")}</button>
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
      {success && <p role="status">{success}</p>}
    </section>}
    {!device && <p>{t("Ajoutez un FortiGate pour créer des flux guidés. Les ACL Cisco déjà configurées apparaissent aussi dans la matrice.")}</p>}
    <div className="modal-actions"><button className="secondary" onClick={() => download("MATRICE-FLUX.csv", policyCsv(topology))}>{t("Exporter CSV")}</button></div>
    <div className="flow-table"><table><thead><tr>{["Site / équipement", "Règle", "Interfaces", "Source → destination", "Services", "Décision"].map((item) => <th key={item}>{t(item)}</th>)}</tr></thead>
      <tbody>{matrix.map((row, index) => <tr key={index}><td>{row.site} · {row.device}</td><td>{row.position}. {row.rule}</td><td>{row.from} → {row.to}</td><td>{row.source} → {row.destination}</td><td>{row.services}</td><td>{row.action} {row.nat !== "—" ? "· NAT" : ""}</td></tr>)}</tbody></table>
      {!matrix.length && <p>{t("Aucune règle déclarée.")}</p>}
    </div>
  </div>;
}
