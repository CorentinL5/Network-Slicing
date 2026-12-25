import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Modal } from "./Modal";
import type { Project } from "../network/projects";

export function ReportDialog({
  project,
  close,
}: {
  project: Project;
  close: () => void;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const filename = `${project.name.replace(/[^a-zA-Z0-9._-]/g, "-") || "network-project"}-dossier.pdf`;
  useEffect(() => {
    let active = true;
    let generatedUrl = "";
    async function generate() {
      try {
        const { generateProjectReport } = await import("../network/report");
        const bytes = await generateProjectReport(project);
        if (!active) return;
        generatedUrl = URL.createObjectURL(
          new Blob([Uint8Array.from(bytes).buffer], {
            type: "application/pdf",
          }),
        );
        setUrl(generatedUrl);
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    }
    void generate();
    return () => {
      active = false;
      if (generatedUrl) URL.revokeObjectURL(generatedUrl);
    };
  }, [project]);
  return (
    <Modal title="Dossier technique PDF" close={close}>
      <p>
        {project.name} · {project.topology.nodes.length} équipements.
      </p>
      <p className="muted">
        Le dossier décrit la topologie souhaitée, les liaisons, l’inventaire
        IPv4, les anomalies et les contrôles de mise en service.
      </p>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : url ? (
        <div className="modal-actions">
          <a className="primary report-download" href={url} download={filename}>
            <Download size={17} /> Télécharger le PDF
          </a>
        </div>
      ) : (
        <p role="status">Génération du dossier…</p>
      )}
    </Modal>
  );
}
