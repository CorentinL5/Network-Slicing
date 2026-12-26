import { useState } from "react";
import { useLanguage } from "../i18n/Language";
import { checkConcurrentPat, checkServiceDependencies, createFlowTest, flowTestCsv, runFlowTests, runFailureScenario, failureScenarioCsv } from "../network/acceptanceTests";
import type { FlowTest, Topology } from "../network/projects";
import { checkVpnDesign, checkSdwanUnderlay } from "../network/fortigateWan";

export function AcceptancePanel({ topology, change, download }: { topology: Topology; change: (next: Topology) => void; download: (name: string, value: string) => void }) {
  const { language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const [draft, setDraft] = useState<Omit<FlowTest, "id">>({ name: "", source: "", target: "", protocol: "icmp", sourcePort: 49152, destinationPort: 443, expected: "reachable" });
  const [results, setResults] = useState<ReturnType<typeof runFlowTests> | null>(null);
  const [services, setServices] = useState<ReturnType<typeof checkServiceDependencies> | null>(null);
  const [error, setError] = useState("");
  const [patIds, setPatIds] = useState<string[]>([]);
  const [patFirst, setPatFirst] = useState(49152);
  const [patLast, setPatLast] = useState(65535);
  const [patResults, setPatResults] = useState<ReturnType<typeof checkConcurrentPat> | null>(null);
  const [scenarioTest, setScenarioTest] = useState("");
  const [scenarioEdges, setScenarioEdges] = useState<string[]>([]);
  const [scenario, setScenario] = useState<ReturnType<typeof runFailureScenario> | null>(null);
  const endpoints = topology.nodes.filter(node => !["switch", "ap"].includes(node.data.kind));
  const name = (id: string) => topology.nodes.find(node => node.id === id)?.data.hostname ?? id;
  const patch = (value: Partial<typeof draft>) => { setDraft(current => ({ ...current, ...value })); setError(""); };
  const status = (value: string) => value === "pass" ? tr("Réussi", "Passed") : value === "fail" ? tr("Échec", "Failed") : value === "reachable" ? tr("Chemin possible", "Path possible") : value === "blocked" ? tr("Bloqué", "Blocked") : tr("Indéterminé", "Unknown");
  function add() {
    try {
      if ((topology.flowTests?.length ?? 0) >= 100) throw new Error(tr("Limite de 100 contrôles.", "Limit of 100 checks."));
      change({ ...topology, flowTests: [...(topology.flowTests ?? []), createFlowTest(draft)] });
      patch({ name: "" }); setResults(null); setServices(null); setPatResults(null);
    } catch (e) { setError((e as Error).message); }
  }
  return <div className="site-manager">
    <p className="muted">{tr("Déclarez les communications attendues, y compris les refus et les pannes, entre équipements ayant une seule interface IPv4 active. Un résultat indéterminé ne valide pas un test. Les contrôles logiques doivent être complétés sur le matériel.", "Declare expected communications, including denials and failures, between devices with one active IPv4 interface. Unknown results do not pass a test. Complete logical checks on the target equipment.")}</p>
    <section className="settings-card"><h3>{tr("Nouveau contrôle", "New check")}</h3><div className="settings-grid">
      <label>{tr("Nom", "Name")}<input value={draft.name} maxLength={120} onChange={event => patch({ name: event.target.value })}/></label>
      {(["source", "target"] as const).map(field => <label key={field}>{field === "source" ? tr("Source", "Source") : tr("Destination", "Destination")}<select value={draft[field]} onChange={event => patch({ [field]: event.target.value })}><option value="">{tr("Choisir", "Choose")}</option>{endpoints.map(node => <option key={node.id} value={node.id}>{node.data.hostname}</option>)}</select></label>)}
      <label>{tr("Protocole", "Protocol")}<select value={draft.protocol} onChange={event => patch({ protocol: event.target.value as FlowTest["protocol"] })}><option value="icmp">ICMP</option><option value="tcp">TCP</option><option value="udp">UDP</option></select></label>
      {draft.protocol !== "icmp" && <><label>{tr("Port source", "Source port")}<input type="number" min={1} max={65535} value={draft.sourcePort} onChange={event => patch({ sourcePort: Number(event.target.value) })}/></label><label>{tr("Port destination", "Destination port")}<input type="number" min={1} max={65535} value={draft.destinationPort} onChange={event => patch({ destinationPort: Number(event.target.value) })}/></label></>}
      <label>{tr("Résultat attendu", "Expected result")}<select value={draft.expected} onChange={event => patch({ expected: event.target.value as FlowTest["expected"] })}><option value="reachable">{tr("Autorisé", "Allowed")}</option><option value="blocked">{tr("Bloqué", "Blocked")}</option></select></label>
      <label>{tr("Liaison en panne", "Failed link")}<select value={draft.failureEdge ?? ""} onChange={event => patch({ failureEdge: event.target.value || undefined })}><option value="">{tr("Aucune", "None")}</option>{topology.edges.map(edge => <option key={edge.id} value={edge.id}>{name(edge.source)} / {edge.sourceHandle} ↔ {name(edge.target)} / {edge.targetHandle}</option>)}</select></label>
    </div><button className="secondary" onClick={add}>{tr("Ajouter au plan de recette", "Add to acceptance plan")}</button></section>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="modal-actions"><button className="primary" disabled={!topology.flowTests?.length} onClick={() => setResults(runFlowTests(topology))}>{tr("Exécuter les contrôles", "Run checks")}</button><button className="secondary" disabled={!topology.flowTests?.length} onClick={() => download("RECETTE-FLUX.csv", flowTestCsv(topology))}>{tr("Exporter CSV", "Export CSV")}</button></div>
    {results && <p role="status">{results.filter(item => item.outcome === "pass").length}/{results.length} {tr("contrôles réussis", "checks passed")}</p>}
    {(topology.flowTests ?? []).map(test => { const result = results?.find(item => item.test.id === test.id); return <article className="settings-card" key={test.id}><div className="card-title"><strong>{test.name}</strong><button className="danger" onClick={() => { change({ ...topology, flowTests: topology.flowTests?.filter(item => item.id !== test.id) }); setResults(null); setPatResults(null); setPatIds(current => current.filter(id => id !== test.id)); }}>{tr("Supprimer", "Remove")}</button></div><p>{name(test.source)} → {name(test.target)} · {test.protocol.toUpperCase()}{test.protocol !== "icmp" ? `:${test.destinationPort}` : ""} · {status(test.expected)}</p>{result && <p role="status"><strong>{status(result.outcome)}</strong> · {result.result.message}</p>}</article>; })}
    <section className="settings-card"><h3>{tr("Scénario de pannes simultanées", "Simultaneous link failures")}</h3>
      <p className="muted">{tr("Comparez un contrôle enregistré avant et après la coupure de 1 à 8 liaisons. Le modèle évalue le réseau après convergence, sans mesurer le délai ni les sessions existantes. La topologie reste inchangée.", "Compare a saved check before and after removing 1 to 8 links. The model evaluates the converged network without measuring delay or existing sessions. The topology stays unchanged.")}</p>
      <label>{tr("Contrôle", "Check")}<select value={scenarioTest} onChange={event => { setScenarioTest(event.target.value); setScenario(null); }}><option value="">{tr("Choisir", "Choose")}</option>{(topology.flowTests ?? []).map(test => <option key={test.id} value={test.id}>{test.name}</option>)}</select></label>
      {topology.edges.map(edge => <label key={edge.id} className="check"><input type="checkbox" checked={scenarioEdges.includes(edge.id)} disabled={!scenarioEdges.includes(edge.id) && scenarioEdges.length >= 8} onChange={event => { setScenarioEdges(current => event.target.checked ? [...current, edge.id] : current.filter(id => id !== edge.id)); setScenario(null); }}/>{name(edge.source)} / {edge.sourceHandle} ↔ {name(edge.target)} / {edge.targetHandle}</label>)}
      <button className="secondary" disabled={!scenarioTest || !scenarioEdges.length} onClick={() => { try { setScenario(runFailureScenario(topology, scenarioTest, scenarioEdges)); setError(""); } catch (e) { setScenario(null); setError((e as Error).message); } }}>{tr("Tester les coupures", "Test failures")}</button>
      {scenario && <button className="secondary" onClick={() => { try { download("LINK-FAILURE-MATRIX.csv", failureScenarioCsv(topology, scenarioTest, scenarioEdges)); setError(""); } catch (e) { setError((e as Error).message); } }}>CSV</button>}
      {scenario && <div role="status">{([["Avant", "Before", scenario.before], ["Après", "After", scenario.after]] as const).map(([fr, en, result]) => <p key={en}><strong>{tr(fr, en)} · {status(result.status)}</strong><br/>{result.message}</p>)}</div>}
    </section>
    <section className="settings-card"><h3>{tr("NAT/PAT simultané", "Concurrent NAT/PAT")}</h3>
      <p className="muted">{tr("Sélectionnez des recettes TCP ou UDP du même scénario. Chaque flux distinct réserve un port par adresse publique, protocole et traducteur. Le modèle ne simule pas les délais, les sessions réelles ni la réutilisation des ports par le constructeur.", "Select TCP or UDP checks from the same scenario. Each distinct flow reserves a port per public address, protocol and translator. The model excludes timeouts, live sessions and vendor port reuse.")}</p>
      {(topology.flowTests ?? []).filter(test => test.protocol !== "icmp").map(test => <label key={test.id} className="check"><input type="checkbox" checked={patIds.includes(test.id)} onChange={event => { setPatIds(current => event.target.checked ? [...current, test.id] : current.filter(id => id !== test.id)); setPatResults(null); }}/>{test.name}</label>)}
      <div className="settings-grid">{([ [tr("Premier port", "First port"), patFirst, setPatFirst], [tr("Dernier port", "Last port"), patLast, setPatLast] ] as const).map(([label, value, update]) => <label key={label}>{label}<input type="number" min={1} max={65535} value={value} onChange={event => { update(Number(event.target.value)); setPatResults(null); }}/></label>)}</div>
      <button className="secondary" disabled={!patIds.length} onClick={() => { try { setPatResults(checkConcurrentPat(topology, patIds, patFirst, patLast)); setError(""); } catch (e) { setError((e as Error).message); } }}>{tr("Vérifier les ports PAT", "Check PAT ports")}</button>
      {patResults?.map(item => <p key={item.id} role="status"><strong>{item.name} · {item.status}</strong> {item.publicAddress}{item.translatedPort !== undefined ? `:${item.translatedPort}` : ""}<br/>{item.message}</p>)}
    </section>
    <section className="settings-card"><h3>{tr("Dépendances des services réseau", "Network service dependencies")}</h3><p className="muted">{tr("Contrôle des fournisseurs déclarés et des chemins IP identifiables. L’écoute du service reste à tester.", "Check declared providers and identifiable IP paths. Verify service availability on the target.")}</p><button className="secondary" onClick={() => setServices(checkServiceDependencies(topology))}>{tr("Analyser les dépendances", "Check dependencies")}</button>{services && (services.length ? services.map((item, index) => <p key={index}><strong>{item.consumer} → {item.provider}</strong> · {item.dependency.reason} · {status(item.status)}<br/>{item.message}</p>) : <p>{tr("Aucune dépendance déclarée.", "No declared dependencies.")}</p>)}</section>
    {(topology.siteLinks?.some(link => link.transport === "vpn") || topology.nodes.some(node => node.data.firewall?.sdwan)) && <section className="settings-card"><h3>{tr("Vérification WAN, VPN et SD-WAN", "WAN, VPN and SD-WAN checks")}</h3><p className="muted">{tr("Contrôle des accès directs déclarés selon la panne sélectionnée. La négociation, le SLA et les politiques des tunnels exigent une recette réelle.", "Check declared direct access paths for the selected failure. Negotiation, SLA and tunnel policies require device testing.")}</p>{[...checkVpnDesign(topology, draft.failureEdge && topology.edges.some(edge => edge.id === draft.failureEdge) ? draft.failureEdge : undefined), ...checkSdwanUnderlay(topology, draft.failureEdge && topology.edges.some(edge => edge.id === draft.failureEdge) ? draft.failureEdge : undefined)].map((item, index) => <p key={index}><strong>{item.device} · {item.subject} · {status(item.status)}</strong><br/>{item.message}</p>)}</section>}
  </div>;
}
