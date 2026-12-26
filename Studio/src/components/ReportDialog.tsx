import { useEffect, useState } from "react";
import { Download, Save } from "lucide-react";
import { Modal } from "./Modal";
import { useLanguage } from "../i18n/Language";
import { dossierFields, dossierStages, readDossierDetails, type DossierDetails } from "../network/dossierDetails";
import type { Project } from "../network/projects";

export function ReportDialog({
  project,
  close,
  onSave,
}: {
  project: Project;
  close: () => void;
  onSave: (details: DossierDetails | undefined) => void;
}) {
  const { language } = useLanguage();
  const t = (fr: string, en: string) => language === "en" ? en : fr;
  const [details, setDetails] = useState<DossierDetails>(project.dossier ?? {});
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const dirty = JSON.stringify(readDossierDetails(details)) !== JSON.stringify(readDossierDetails(project.dossier));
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
          new Blob([Uint8Array.from(bytes).buffer], { type: "application/pdf" }),
        );
        setUrl(generatedUrl);
        setError("");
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
  const labels: Record<keyof DossierDetails, string> = {
    client: t("Client ou société", "Client or company"),
    reference: t("Référence du projet", "Project reference"),
    technician: t("Technicien", "Technician"),
    scope: t("Périmètre et notes", "Scope and notes"),
    dueDate: t("Échéance", "Due date"),
    stage: t("État du dossier", "Dossier stage"),
  };
  return (
    <Modal title={t("Dossier technique PDF", "Technical PDF dossier")} close={close}>
      <p>{project.name} · {project.topology.nodes.length} {t("équipements", "devices")}.</p>
      <p className="muted">{t(
        "Personnalisez le dossier client. Ces informations sont enregistrées dans le projet et incluses dans le PDF et le ZIP. N’ajoutez aucun secret.",
        "Customize the client dossier. These details are saved in the project and included in the PDF and ZIP. Do not add secrets.",
      )}</p>
      <form className="settings-card" onSubmit={(event) => {
        event.preventDefault();
        setUrl("");
        onSave(readDossierDetails(details));
        setSaved(true);
      }}>
        <div className="settings-grid">
          {(["client", "reference", "technician"] as const).map(field => (
            <label key={field}>{labels[field]}
              <input maxLength={dossierFields[field]} value={details[field] ?? ""} onChange={(event) => {
                setDetails(current => ({ ...current, [field]: event.target.value }));
                setSaved(false);
              }} />
            </label>
          ))}
        </div>
        <div className="settings-grid"><label>{labels.dueDate}<input type="date" value={details.dueDate ?? ""} onChange={event => { setDetails(current => ({ ...current, dueDate: event.target.value })); setSaved(false); }}/></label><label>{labels.stage}<select value={details.stage ?? ""} onChange={event => { setDetails(current => ({ ...current, stage: event.target.value })); setSaved(false); }}><option value="">{t("Non renseigné", "Unspecified")}</option>{dossierStages.map((stage, index) => <option key={stage} value={stage}>{[t("Planifié", "Planned"),t("Conception", "Design"),t("En revue", "In review"),t("Intervention", "Intervention"),t("Terminé", "Completed")][index]}</option>)}</select></label></div>
        <label>{labels.scope}
          <textarea maxLength={dossierFields.scope} rows={4} value={details.scope ?? ""} onChange={(event) => {
            setDetails(current => ({ ...current, scope: event.target.value }));
            setSaved(false);
          }} />
        </label>
        <button className="secondary" type="submit"><Save size={16}/> {t("Enregistrer les informations", "Save dossier details")}</button>
        {saved && <p role="status">{t("Informations enregistrées dans le projet.", "Details saved to the project.")}</p>}
      </form>
      {dirty ? <p className="guide-note">{t("Enregistrez vos modifications pour générer le PDF à jour.", "Save your changes to generate the updated PDF.")}</p> : error ? <p className="error" role="alert">{error}</p> : url ? (
        <div className="modal-actions">
          <a className="primary report-download" href={url} download={filename}>
            <Download size={17}/> {t("Télécharger le PDF", "Download PDF")}
          </a>
        </div>
      ) : <p role="status">{t("Génération du dossier…", "Generating dossier…")}</p>}
    </Modal>
  );
}
