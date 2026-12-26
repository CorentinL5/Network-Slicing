import { useState } from "react";
import { useLanguage } from "../i18n/Language";
import { siteFor } from "../network/audit";
import { createFortigateVpnPair, previewFortigateVpnPair, type FortigateVpnPairPlan } from "../network/fortigateWan";
import type { Topology } from "../network/projects";

/** Prepare both FortiGate endpoints in one project change. */
export function FortigateVpnPair({ topology, change }: { topology: Topology; change: (topology: Topology) => void }) {
  const { language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const firewalls = topology.nodes.filter(node => node.data.vendor === "fortinet" && node.data.kind === "firewall");
  const [plan, setPlan] = useState<FortigateVpnPairPlan>({
    name: "VPN_SITES", source: "", target: "", sourceWan: "", targetWan: "", sourceLan: "", targetLan: "",
  });
  const [message, setMessage] = useState("");
  const update = (patch: Partial<FortigateVpnPairPlan>) => { setPlan(current => ({ ...current, ...patch })); setMessage(""); };
  const source = firewalls.find(node => node.id === plan.source);
  const target = firewalls.find(node => node.id === plan.target);
  const complete = Object.values(plan).every(Boolean);
  let preview: ReturnType<typeof previewFortigateVpnPair> | undefined;
  let error = "";
  if (complete) {
    try { preview = previewFortigateVpnPair(topology, plan); }
    catch (failure) { error = (failure as Error).message; }
  }
  function apply() {
    try {
      change(createFortigateVpnPair(topology, plan, crypto.randomUUID()));
      setPlan({ name: "VPN_SITES", source: "", target: "", sourceWan: "", targetWan: "", sourceLan: "", targetLan: "" });
      setMessage(tr("Les deux extrémités VPN et la liaison logique ont été préparées.", "Both VPN endpoints and the logical link were prepared."));
    } catch (failure) { setMessage((failure as Error).message); }
  }
  if (firewalls.length < 2) return null;
  return <details className="settings-section">
    <summary>{tr("Assistant VPN FortiGate", "FortiGate VPN assistant")}</summary>
    <p>{tr("Sélectionnez deux passerelles et leurs réseaux protégés. Le studio prépare les sélecteurs réciproques. Les secrets, routes et règles du tunnel sont configurés sur chaque équipement.",
      "Select two gateways and their protected networks. Studio prepares reciprocal selectors. Configure secrets, tunnel routes and policies on each device.")}</p>
    <div className="settings-grid">
      <label>{tr("Nom du tunnel", "Tunnel name")}<input value={plan.name} maxLength={15} onChange={event => update({ name: event.target.value })} /></label>
      <label>{tr("FortiGate source", "Source FortiGate")}<select value={plan.source} onChange={event => update({ source: event.target.value, sourceWan: "", sourceLan: "" })}>
        <option value="">{tr("Sélectionner", "Select")}</option>
        {firewalls.filter(node => node.id !== plan.target).map(node => <option key={node.id} value={node.id}>{node.data.hostname} · {siteFor(topology, node.data).name}</option>)}
      </select></label>
      <label>{tr("FortiGate distant", "Remote FortiGate")}<select value={plan.target} onChange={event => update({ target: event.target.value, targetWan: "", targetLan: "" })}>
        <option value="">{tr("Sélectionner", "Select")}</option>
        {firewalls.filter(node => node.id !== plan.source).map(node => <option key={node.id} value={node.id}>{node.data.hostname} · {siteFor(topology, node.data).name}</option>)}
      </select></label>
      {([ [source, "sourceWan", true], [source, "sourceLan", false], [target, "targetWan", true], [target, "targetLan", false] ] as const).map(([node, key, wan]) =>
        <label key={key}>{(key.startsWith("source") ? tr("Source", "Source") : tr("Distant", "Remote")) + " · " + (wan ? "WAN" : "LAN / DMZ")}
          <select value={plan[key]} disabled={!node} onChange={event => update({ [key]: event.target.value })}>
            <option value="">{tr("Sélectionner", "Select")}</option>
            {node?.data.ports.filter(port => port.enabled && port.address && (wan ? port.zone === "wan" : port.zone === "lan" || port.zone === "dmz"))
              .map(port => <option key={port.name} value={port.name}>{port.name} · {port.address}/{port.prefix}</option>)}
          </select>
        </label>)}
    </div>
    {preview && <div className="guide-note">
      <strong>{tr("Sélecteurs proposés", "Proposed selectors")}</strong>
      {[preview.source, preview.target].map(side => <p key={side.hostname}>{side.hostname} · {side.localNetwork}/{side.localPrefix} ↔ {side.remoteNetwork}/{side.remotePrefix} · WAN {side.interface} · {side.remoteGateway}</p>)}
      <p>{preview.directUnderlay ? tr("Liaison IPv4 directe entre les WAN identifiée dans le plan.", "Direct IPv4 WAN connectivity is identified in the plan.") : tr("Chemin WAN indirect ou inconnu. Vérifiez le routage et la connectivité IKE sur les équipements.", "WAN path is indirect or unknown. Check routing and IKE connectivity on the devices.")}</p>
      <p>{tr("La négociation IPsec, les politiques et les routes du tunnel restent à vérifier.", "IPsec negotiation, policies and tunnel routes still need verification.")}</p>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <button className="secondary" type="button" disabled={!preview} onClick={apply}>{tr("Préparer les deux extrémités", "Prepare both endpoints")}</button>
  </details>;
}
