import { useLanguage } from "../i18n/Language";
import { Code2 } from "lucide-react";
import { useMemo, useState } from "react";
import type { prepareDeployment } from "../network/configurations";
import { coverageLabels, versionLabels, interventionDesignBlockers, interventionEvidenceBlockers, type QualificationMode, type TestEvidence } from "../network/qualification";
import { exportFieldEvidence, importFieldEvidence } from "../network/fieldEvidence";
import type { Project, Topology } from "../network/projects";

export function DeploymentPreparation({
  preparation, topology, project, mode, evidence, onMode, onEvidence, onEvidenceImport, onClose, onGenerate,
}: {
  preparation: ReturnType<typeof prepareDeployment>;
  topology: Topology;
  project: Project;
  mode: QualificationMode;
  evidence: Record<string, TestEvidence>;
  onMode: (mode: QualificationMode) => void;
  onEvidence: (id: string, value: TestEvidence) => void;
  onEvidenceImport: (value: Record<string, TestEvidence>) => void;
  onClose: () => void;
  onGenerate: () => void;
}) {
  const { t, language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const [fileError, setFileError] = useState("");
  async function exportEvidence() {
    try {
      const content = await exportFieldEvidence(project, evidence);
      const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
      const link = document.createElement("a"); link.href = url; link.download = "network-studio-field-tests.json"; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFileError("");
    } catch (error) { setFileError((error as Error).message); }
  }
  const errors = preparation.findings.filter((issue) => issue.severity === "error");
  const warnings = preparation.findings.filter((issue) => issue.severity === "warning");
  const designBlockers = useMemo(
    () => mode === "intervention" ? interventionDesignBlockers(topology, preparation.graph) : [],
    [mode, topology, preparation.graph],
  );
  const blockers = mode === "intervention"
    ? [...interventionEvidenceBlockers(preparation.matrix, evidence), ...designBlockers]
    : [];
  const matrix = new Map(preparation.matrix.map((entry) => [entry.id, entry]));
  return (
    <div className="preparation-content">
      <p>{t("Choisissez le type de dossier et vérifiez votre conception avant de générer les scripts et guides de configuration.")}</p>
      <fieldset className="preparation-modes">
        <legend>{t("Objectif du dossier")}</legend>
        <label className={mode === "lab" ? "selected" : ""}>
          <input type="radio" name="qualification-mode" checked={mode === "lab"} onChange={() => onMode("lab")} />
          <span><strong>{t("Laboratoire")}</strong><small>{t("Créer, apprendre, simuler et essayer les configurations.")}</small></span>
        </label>
        <label className={mode === "intervention" ? "selected" : ""}>
          <input type="radio" name="qualification-mode" checked={mode === "intervention"} onChange={() => onMode("intervention")} />
          <span><strong>{t("Intervention sur matériel réel")}</strong><small>{t("Préparer le dossier technique avec des références d’essais réussis.")}</small></span>
        </label>
      </fieldset>
      {mode === "intervention" && <section className="settings-card"><h3>{tr("Compte rendu de qualification", "Qualification report")}</h3><p>{tr("Importez un compte rendu lié aux mêmes scripts et à la même révision, ou exportez votre travail en cours. Renseignez uniquement des références et résultats sans secrets.", "Import a report for the same revision and generated scripts, or export your progress. Enter references and results without secrets.")}</p><div className="modal-actions"><button className="secondary" onClick={() => void exportEvidence()}>{tr("Exporter les essais", "Export field tests")}</button><label>{tr("Importer les essais", "Import field tests")}<input type="file" accept=".json,application/json" onChange={async event => { const file = event.target.files?.[0]; event.target.value = ""; if (!file) return; try { if (file.size > 500_000) throw new Error(tr("Fichier trop volumineux", "File too large")); onEvidenceImport(await importFieldEvidence(await file.text(), project)); setFileError(""); } catch (error) { setFileError((error as Error).message); } }}/></label></div>{fileError && <p className="error" role="alert">{fileError}</p>}</section>}
      <div className="preparation-summary">
        <strong>{preparation.devices.length} {t("équipements")}</strong>
        <span>{errors.length} {t("erreurs bloquantes")}</span>
        <span>{warnings.length} {t("points à vérifier")}</span>
      </div>
      {(errors.length > 0 || warnings.length > 0) && (
        <section>
          <h3>{t("Contrôles de conception")}</h3>
          {errors.length > 0 && (
            <ul className="preparation-findings">
              {errors.map((issue, index) => (
                <li key={index} className="error">{issue.message}</li>
              ))}
            </ul>
          )}
          {warnings.length > 0 && (
            <details open={warnings.length <= 6}>
              <summary>{warnings.length} {t("avertissements à examiner")}</summary>
              <ul className="preparation-findings">
                {warnings.map((issue, index) => (
                  <li key={index}>{issue.message}</li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
      <section>
        <h3>{t("Ordre de mise en service proposé")}</h3>
        <p className="muted">{t("Les phases suivent les liaisons et dépendances identifiées. Les services externes, les tunnels et les dépendances circulaires nécessitent une vérification complémentaire.")}</p>
        <ol className="preparation-devices">
          {preparation.devices.map((entry) => {
            const profile = matrix.get(entry.id)!;
            const current: TestEvidence = Object.hasOwn(evidence, entry.id) ? evidence[entry.id] : {
              model: entry.compatibility.status === "declared" ? profile.model : "",
              version: profile.version,
              reference: "",
              passed: false,
            };
            const fieldTest = current.fieldTest ?? { testedAt: new Date().toISOString().slice(0, 10), positive: "", negative: "", recovery: "" };
            const update = (patch: Partial<TestEvidence>) =>
              onEvidence(entry.id, { ...current, ...patch });
            return (
              <li key={entry.id}>
                <strong>Phase {entry.stage ?? t("à arbitrer")} · {entry.device.hostname} · {entry.site}</strong>
                <small>{profile.model} · {profile.version || t("Version à renseigner")} · {versionLabels[profile.versionStatus]}</small>
                <small>{entry.configuration?.filename ?? t("Génération impossible")} · {entry.device.kind === "pc" ? t("Guide poste client") : t(({ declared: "Profil déclaré", generic: "Profil générique", unknown: "Modèle non identifié", unsupported: "Hors périmètre" }[entry.compatibility.status]))}</small>
                <details>
                  <summary>{t("Capacités et dépendances")} ({profile.features.length + entry.dependencies.length})</summary>
                  {profile.features.length > 0 && <ul>
                    {profile.features.map((feature) => <li key={feature.capability}>{feature.label} · {coverageLabels[feature.mode]}</li>)}
                  </ul>}
                  {entry.dependencies.length > 0 && <ul>
                    {entry.dependencies.map((item, index) => <li key={index}>{item.phase === "configuration" ? "Avant configuration" : "Avant validation"} · {item.reason} — {item.target}{item.provider ? "" : " (externe ou à identifier)"}</li>)}
                  </ul>}
                </details>
                {mode === "intervention" && (
                  <fieldset className="qualification-evidence">
                    <legend>{t("Essai sur le matériel cible")}</legend>
                    <label>{t("Modèle réel")}<input maxLength={120} value={current.model} onChange={(e) => update({ model: e.target.value, passed: false })} placeholder={t("Référence exacte du matériel ou système")} /></label>
                    <label>{t("Version testée")}<input maxLength={120} value={current.version} onChange={(e) => update({ version: e.target.value, passed: false })} placeholder={t("Version exacte")} /></label>
                    <label>{t("Référence de l’essai (sans secret)")}<input maxLength={120} value={current.reference} onChange={(e) => update({ reference: e.target.value, passed: false })} placeholder={t("Ex. REC-2026-01, rapport de recette")} /></label>
                    <label>{tr("Date de l’essai", "Test date")}<input type="date" value={fieldTest.testedAt.slice(0, 10)} onChange={e => update({ fieldTest: { ...fieldTest, testedAt: e.target.value }, passed: false })}/></label>
                    {([ ["positive", tr("Flux ou fonctions autorisés : résultat", "Allowed flows or features: result")], ["negative", tr("Refus et pannes : résultat", "Denied flows and failures: result")], ["recovery", tr("Retour arrière : résultat ou référence", "Rollback: result or reference")] ] as const).map(([field, label]) => <label key={field}>{label}<input maxLength={500} value={fieldTest[field]} onChange={e => update({ fieldTest: { ...fieldTest, [field]: e.target.value }, passed: false })}/></label>)}
                    <label className="qualification-confirm">
                      <input type="checkbox" checked={current.passed} disabled={!fieldTest.positive.trim() || !fieldTest.negative.trim() || !fieldTest.recovery.trim() || !fieldTest.testedAt} onChange={(e) => update({ fieldTest, passed: e.target.checked })} />
                      {t("Je confirme avoir testé cette configuration sur ce modèle et cette version.")}
                    </label>
                  </fieldset>
                )}
              </li>
            );
          })}
        </ol>
      </section>
      {mode === "intervention" && blockers.length > 0 && (
        <section>
          <h3>{t("Préconditions manquantes pour l’intervention")}</h3>
          <ul className="preparation-findings">
            {blockers.map((message, index) => <li className="error" key={index}>{message}</li>)}
          </ul>
        </section>
      )}
      <p className="muted">{mode === "lab"
        ? t("Testez les configurations dans un environnement isolé. Le dossier contient les contrôles à consigner.")
        : t("Les références d’essais sont déclarées par le technicien. Le studio ne vérifie pas les preuves physiques. Vérifiez aussi les CVE et les dépendances externes avant intervention.")}</p>
      <div className="modal-actions">
        <button className="secondary" onClick={onClose}>{t("Retour au projet")}</button>
        <button className="primary" onClick={onGenerate} disabled={errors.length > 0 || blockers.length > 0}>
          <Code2 size={16}/> {t("Générer scripts et guides")}
        </button>
      </div>
    </div>
  );
}
