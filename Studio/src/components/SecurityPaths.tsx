import { useState } from "react";
import { useLanguage } from "../i18n/Language";
import type { Topology } from "../network/projects";
import { auditAccessPaths } from "../network/policyAudit";

export function SecurityPaths({ topology }: { topology: Topology }) {
  const { language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const [source, setSource] = useState("");
  const [target, setTarget] = useState("");
  const [result, setResult] = useState<ReturnType<typeof auditAccessPaths> | null>(null);
  const [error, setError] = useState("");
  const nodes = topology.nodes.filter(node => !["ap", "switch"].includes(node.data.kind));
  return <section className="settings-card"><h3>{tr("Chemins d’accès sensibles", "Sensitive access paths")}</h3><p className="muted">{tr("Choisissez un poste source et un équipement cible. Le Studio vérifie les chemins logiques vers les ports d’administration usuels, sans interroger les équipements.", "Choose a source host and target device. Studio checks logical paths to common management ports without contacting devices.")}</p><div className="settings-grid"><label>{tr("Source", "Source")}<select value={source} onChange={event => { setSource(event.target.value); setResult(null); }}><option value="">{tr("Choisir", "Choose")}</option>{nodes.map(node => <option key={node.id} value={node.id}>{node.data.hostname}</option>)}</select></label><label>{tr("Cible", "Target")}<select value={target} onChange={event => { setTarget(event.target.value); setResult(null); }}><option value="">{tr("Choisir", "Choose")}</option>{nodes.map(node => <option key={node.id} value={node.id}>{node.data.hostname}</option>)}</select></label></div><button className="secondary" disabled={!source || !target || source === target} onClick={() => { try { setResult(auditAccessPaths(topology, source, target)); setError(""); } catch (e) { setError((e as Error).message); } }}>{tr("Analyser les accès", "Check access paths")}</button>{error && <p className="error" role="alert">{error}</p>}{result?.map(item => <p key={item.label}><strong>{item.label} · {item.result.status === "reachable" ? tr("Chemin possible", "Possible path") : item.result.status === "blocked" ? tr("Bloqué", "Blocked") : tr("Indéterminé", "Unknown")}</strong><br/>{item.result.message}</p>)}</section>;
}
