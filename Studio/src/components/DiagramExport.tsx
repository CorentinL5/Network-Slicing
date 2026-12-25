import { useLanguage } from "../i18n/Language";
import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { buildDiagram, diagramPng, diagramSvg, diagramTitles, type DiagramView } from "../network/diagrams";
import { sitesOf } from "../network/audit";
import type { Project } from "../network/projects";

export function DiagramExport({ project }: { project: Project }) {
  const { t } = useLanguage();
  const [view, setView] = useState<DiagramView>("physical");
  const [site, setSite] = useState("");
  const [paper, setPaper] = useState<"A4" | "A3">("A4");
  const [asset, setAsset] = useState<{ url: string; filename: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const diagram = useMemo(() => buildDiagram(project, view, site || undefined), [project, view, site]);
  const filename = `${project.name.replace(/[^a-zA-Z0-9._-]/g, "-") || "network"}-${view}`;
  const svgUrl = useMemo(() => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(diagramSvg(diagram)), [diagram]);
  useEffect(() => () => { if (asset) URL.revokeObjectURL(asset.url); }, [asset]);
  async function prepare(format: "png" | "pdf") {
    setBusy(true);
    setError("");
    setAsset(null);
    try {
      const file = format === "png" ? await diagramPng(diagram) :
        new Blob([Uint8Array.from(await (await import("../network/diagramPdf")).diagramPdf(diagram, paper)).buffer], { type: "application/pdf" });
      setAsset({ url: URL.createObjectURL(file), filename: `${filename}.${format}` });
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }
  return (
    <div className="diagram-export">
      <div className="settings-grid">
        <label>{t("Vue")}
          <select value={view} disabled={busy} onChange={(e) => { setView(e.target.value as DiagramView); setAsset(null); }}>
            {Object.entries(diagramTitles).map(([key]) => <option key={key} value={key}>{t(({ physical: "Physique / L1", switching: "Commutation / L2", routing: "Routage / L3" })[key as DiagramView])}</option>)}
          </select>
        </label>
        <label>{t("Site")}
          <select value={site} disabled={busy} onChange={(e) => { setSite(e.target.value); setAsset(null); }}>
            <option value="">{t("Tous les sites")}</option>
            {sitesOf(project.topology).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label>{t("PDF paysage")}
          <select value={paper} disabled={busy} onChange={(e) => { setPaper(e.target.value as "A4" | "A3"); setAsset(null); }}>
            <option>A4</option><option>A3</option>
          </select>
        </label>
      </div>
      <p className="muted">{diagram.nodes.length} {t("équipements")} · {diagram.links.length} {t("liaisons")}. {t("Les vues représentent la conception enregistrée. Les liaisons logiques intersites apparaissent en L3.")}</p>
      {svgUrl && <div className="diagram-preview"><img src={svgUrl} alt={diagram.title} /></div>}
      <div className="modal-actions">
        {svgUrl && <a className="secondary report-download" href={svgUrl} download={`${filename}.svg`}><Download size={16}/> SVG</a>}
        <button className="secondary" disabled={busy} onClick={() => void prepare("png")}>{t("Préparer PNG")}</button>
        <button className="secondary" disabled={busy} onClick={() => void prepare("pdf")}>{t("Préparer PDF")}</button>
        {asset && <a className="primary report-download" href={asset.url} download={asset.filename}><Download size={16}/> {t("Télécharger")} {asset.filename.split(".").pop()?.toUpperCase()}</a>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
