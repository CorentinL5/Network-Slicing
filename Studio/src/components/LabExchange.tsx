import { useLanguage } from "../i18n/Language";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { strFromU8, unzipSync } from "fflate";
import { exportBatfish, exportContainerlab, labKinds, type LabKind, type LabMapping } from "../network/labExchange";
import type { Project } from "../network/projects";
import { qualificationCsv } from "../network/qualificationCsv";
import { importFieldEvidence } from "../network/fieldEvidence";
import type { TestEvidence } from "../network/qualification";
import { projectRevision } from "../network/revision";
import { forgetLabEvidence, importLabReport, loadLabReports, rememberLabPlan, type LabEngine, type LabReport } from "../network/labEvidence";

export function LabExchange({ project }: { project: Project }) {
  const { t, language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const [mappings, setMappings] = useState<Record<string, LabMapping>>({});
  const [file, setFile] = useState<{ url: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState("");
  const [engine, setEngine] = useState<LabEngine>("batfish");
  const [reports, setReports] = useState<LabReport[]>([]);
  const [notice, setNotice] = useState("");
  const [field, setField] = useState<{ revision: string; entries: Record<string, TestEvidence> }>({ revision: "", entries: {} });
  async function importField(input: File | undefined) {
    if (!input) return;
    try {
      if (input.size > 500_000) throw new Error(tr("Fichier trop volumineux.", "File too large."));
      const entries = await importFieldEvidence(await input.text(), project);
      setField({ revision: await projectRevision(project), entries });
      setNotice(tr("Essais technicien associés à la révision.", "Technician tests linked to the revision."));
      setError("");
    } catch (e) { setError((e as Error).message); }
  }
  async function downloadMatrix() {
    try {
      const current = await projectRevision(project);
      const csv = await qualificationCsv(project, await loadLabReports(project, current), current === field.revision ? field.entries : {});
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a"); link.href = url; link.download = "qualification.csv"; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError((e as Error).message); }
  }
  useEffect(() => { let active = true; void projectRevision(project).then(async value => { const imported = await loadLabReports(project, value); if (active) { setRevision(value); setReports(imported); } }); return () => { active = false; }; }, [project]);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);
  function update(id: string, patch: Partial<LabMapping>) {
    setMappings((current) => ({ ...current, [id]: { kind: "linux", image: "", ports: {}, ...(Object.hasOwn(current, id) ? current[id] : {}), ...patch } }));
    setFile(null);
    setError("");
  }
  async function prepare(mode: "containerlab" | "batfish") {
    setBusy(true); setError(""); setFile(null);
    try {
      const contents = mode === "containerlab" ? await exportContainerlab(project, mappings) : await exportBatfish(project);
      const currentRevision = await projectRevision(project);
      const manifest = strFromU8(unzipSync(contents)["LAB-MANIFEST.json"]);
      try { await rememberLabPlan(manifest, project, currentRevision); }
      catch { setNotice(tr("Le manifeste n’a pas pu être enregistré localement. Conservez-le dans le ZIP et importez-le avec le rapport.", "The manifest could not be stored locally. Keep it in the ZIP and import it with the report.")); }
      setRevision(currentRevision); setEngine(mode); setReports(await loadLabReports(project, currentRevision));
      setFile({ url: URL.createObjectURL(new Blob([Uint8Array.from(contents).buffer], { type: "application/zip" })), name: `network-studio-${mode}.zip` });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function importEvidence(input: File | undefined, manifest: boolean) {
    if (!input) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (input.size > 1_000_000) throw new Error(tr("Fichier de laboratoire trop volumineux.", "Lab file is too large."));
      const currentRevision = await projectRevision(project);
      const raw = await input.text();
      if (manifest) { const plan = await rememberLabPlan(raw, project, currentRevision); setEngine(plan.engine); setNotice(tr("Manifeste associé à la révision actuelle.", "Manifest linked to the current revision.")); }
      else { await importLabReport(raw, project, currentRevision, engine); setNotice(tr("Rapport importé et lié au manifeste.", "Report imported and linked to its manifest.")); }
      setReports(await loadLabReports(project, currentRevision));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <section className="lab-exchange">
    <section className="settings-card"><h3>{tr("Matrice de qualification", "Qualification matrix")}</h3>
      <p className="muted">{tr("Exportez les profils, résultats de laboratoire importés et déclarations du technicien pour la révision courante. Les résultats restent à vérifier sur le matériel.", "Export profiles, imported lab results and technician declarations for the current revision. Results require verification on hardware.")}</p>
      <label>{tr("Importer un compte rendu technicien (facultatif)", "Import technician report (optional)")}<input type="file" accept=".json,application/json" onChange={event => { void importField(event.target.files?.[0]); event.target.value = ""; }}/></label>
      <button className="secondary" onClick={() => void downloadMatrix()}><Download size={16}/> {tr("Exporter la matrice CSV", "Export matrix CSV")}</button>
    </section>
    <h3>{t("Batfish — analyse indépendante")}</h3>
    <p>{t("Préparer les configurations Cisco IOS, Junos et FortiGate générées, avec les liens pris en charge. Le dossier indique les équipements omis et reste à analyser sur votre instance Batfish.")}</p>
    <button className="secondary" disabled={busy} onClick={() => void prepare("batfish")}>{t("Préparer le snapshot Batfish")}</button>
    <h3>{t("Containerlab — laboratoire externe")}</h3>
    <p>{t("Choisissez le type et l’image autorisée de chaque équipement virtuel, puis son interface correspondante à chaque port physique utilisé. Les scripts du matériel restent des fichiers de référence à adapter.")}</p>
    {project.topology.nodes.map((node) => {
      const mapping = Object.hasOwn(mappings, node.id) ? mappings[node.id] : { kind: "linux" as const, image: "", ports: {} as Record<string, string> };
      const ports = new Set(project.topology.edges.flatMap((edge) => edge.source === node.id ? [edge.sourceHandle] : edge.target === node.id ? [edge.targetHandle] : []).filter((name): name is string => !!name));
      return <details key={node.id} className="settings-card"><summary>{node.data.hostname} · {node.data.model ?? node.data.vendor}</summary>
        <div className="settings-grid">
          <label>Kind<select disabled={busy} value={mapping.kind} onChange={(e) => update(node.id, { kind: e.target.value as LabKind })}>{labKinds.map((kind) => <option key={kind}>{kind}</option>)}</select></label>
          <label>Image<input disabled={busy} value={mapping.image} onChange={(e) => update(node.id, { image: e.target.value })} placeholder="registry/image:version" /></label>
          {[...ports].map((port) => <label key={port}>{port} → {t("port virtuel")}<input disabled={busy} value={mapping.ports[port] ?? ""} placeholder="eth1" onChange={(e) => update(node.id, { ports: { ...mapping.ports, [port]: e.target.value } })}/></label>)}
        </div>
      </details>;
    })}
    <div className="modal-actions"><button className="secondary" disabled={busy} onClick={() => void prepare("containerlab")}>{t("Préparer le laboratoire Containerlab")}</button>
      {file && <a className="primary report-download" href={file.url} download={file.name}><Download size={16}/> {file.name}</a>}</div>
    {busy && <p role="status">{t("Préparation…")}</p>}
    <section className="settings-card"><h3>{tr("Résultats de laboratoire", "Lab results")}</h3><p className="muted">{tr("Exécutez lab-runner.py dans votre laboratoire local autorisé. Le rapport contient l’état d’analyse Batfish ou l’état des conteneurs. Il reste déclaratif et ne remplace pas les essais de trafic ou sur matériel.", "Run lab-runner.py in your authorized local lab. The report contains Batfish parse status or container state. It is declarative and does not replace traffic or hardware tests.")}</p><p><small>{tr("Révision", "Revision")} {revision.slice(0, 12)}</small></p><div className="settings-grid"><label>LAB-MANIFEST.json<input type="file" accept=".json,application/json" disabled={busy} onChange={event => { void importEvidence(event.target.files?.[0], true); event.target.value = ""; }}/></label><label>{tr("Moteur", "Engine")}<select value={engine} disabled={busy} onChange={event => setEngine(event.target.value as LabEngine)}><option value="batfish">Batfish</option><option value="containerlab">Containerlab</option></select></label><label>LAB-REPORT.json<input type="file" accept=".json,application/json" disabled={busy} onChange={event => { void importEvidence(event.target.files?.[0], false); event.target.value = ""; }}/></label></div>{notice && <p role="status">{notice}</p>}{reports.map(report => <article key={report.engine} className="settings-card"><div className="card-title"><strong>{report.engine} · {report.engineVersion}</strong><button className="danger" disabled={busy} onClick={() => { forgetLabEvidence(revision, report.engine); setReports(current => current.filter(item => item.engine !== report.engine)); }}>{tr("Retirer le rapport", "Remove report")}</button></div><p>{new Date(report.collectedAt).toLocaleString(language === "fr" ? "fr-BE" : "en-GB")} · {report.checks.filter(check => check.status === "pass").length}/{report.checks.length} {tr("contrôles limités réussis", "limited checks passed")} {report.issues !== null && `· ${report.issues} ${tr("problèmes d’initialisation", "initialization issues")}`}</p>{report.checks.map(check => <p key={check.deviceId}>{project.topology.nodes.find(node => node.id === check.deviceId)?.data.hostname ?? check.deviceId} · <strong>{check.status === "pass" ? tr("Réussi", "Passed") : check.status === "fail" ? tr("Échec", "Failed") : check.status === "omitted" ? tr("Omis", "Omitted") : tr("Indéterminé", "Unknown")}</strong> · {check.code}</p>)}</article>)}</section>
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}
