import { useLanguage } from "../i18n/Language";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { exportBatfish, exportContainerlab, labKinds, type LabKind, type LabMapping } from "../network/labExchange";
import type { Project } from "../network/projects";

export function LabExchange({ project }: { project: Project }) {
  const { t } = useLanguage();
  const [mappings, setMappings] = useState<Record<string, LabMapping>>({});
  const [file, setFile] = useState<{ url: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
      setFile({ url: URL.createObjectURL(new Blob([Uint8Array.from(contents).buffer], { type: "application/zip" })), name: `network-studio-${mode}.zip` });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <section className="lab-exchange">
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
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}
