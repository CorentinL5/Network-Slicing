import { Code2 } from "lucide-react";
import { useMemo } from "react";
import type { prepareDeployment } from "../network/configurations";
import { coverageLabels, versionLabels, interventionDesignBlockers, interventionEvidenceBlockers, type QualificationMode, type TestEvidence } from "../network/qualification";
import type { Topology } from "../network/projects";

export function DeploymentPreparation({
  preparation, topology, mode, evidence, onMode, onEvidence, onClose, onGenerate,
}: {
  preparation: ReturnType<typeof prepareDeployment>;
  topology: Topology;
  mode: QualificationMode;
  evidence: Record<string, TestEvidence>;
  onMode: (mode: QualificationMode) => void;
  onEvidence: (id: string, value: TestEvidence) => void;
  onClose: () => void;
  onGenerate: () => void;
}) {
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
      <p>Choisissez le type de dossier et vérifiez votre conception avant de générer les scripts et guides de configuration.</p>
      <fieldset className="preparation-modes">
        <legend>Objectif du dossier</legend>
        <label className={mode === "lab" ? "selected" : ""}>
          <input type="radio" name="qualification-mode" checked={mode === "lab"} onChange={() => onMode("lab")} />
          <span><strong>Laboratoire</strong><small>Créer, apprendre, simuler et essayer les configurations.</small></span>
        </label>
        <label className={mode === "intervention" ? "selected" : ""}>
          <input type="radio" name="qualification-mode" checked={mode === "intervention"} onChange={() => onMode("intervention")} />
          <span><strong>Intervention sur matériel réel</strong><small>Préparer le dossier technique avec des références d’essais réussis.</small></span>
        </label>
      </fieldset>
      <div className="preparation-summary">
        <strong>{preparation.devices.length} équipements</strong>
        <span>{errors.length} erreurs bloquantes</span>
        <span>{warnings.length} points à vérifier</span>
      </div>
      {(errors.length > 0 || warnings.length > 0) && (
        <section>
          <h3>Contrôles de conception</h3>
          {errors.length > 0 && (
            <ul className="preparation-findings">
              {errors.map((issue, index) => (
                <li key={index} className="error">{issue.message}</li>
              ))}
            </ul>
          )}
          {warnings.length > 0 && (
            <details open={warnings.length <= 6}>
              <summary>{warnings.length} avertissements à examiner</summary>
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
        <h3>Ordre de mise en service proposé</h3>
        <p className="muted">Les phases suivent les liaisons et dépendances identifiées. Les services externes, les tunnels et les dépendances circulaires nécessitent une vérification complémentaire.</p>
        <ol className="preparation-devices">
          {preparation.devices.map((entry) => {
            const profile = matrix.get(entry.id)!;
            const current: TestEvidence = Object.hasOwn(evidence, entry.id) ? evidence[entry.id] : {
              model: entry.compatibility.status === "declared" ? profile.model : "",
              version: profile.version,
              reference: "",
              passed: false,
            };
            const update = (patch: Partial<TestEvidence>) =>
              onEvidence(entry.id, { ...current, ...patch });
            return (
              <li key={entry.id}>
                <strong>Phase {entry.stage ?? "à arbitrer"} · {entry.device.hostname} · {entry.site}</strong>
                <small>{profile.model} · {profile.version || "Version à renseigner"} · {versionLabels[profile.versionStatus]}</small>
                <small>{entry.configuration?.filename ?? "Génération impossible"} · {entry.device.kind === "pc" ? "Guide poste client" : ({ declared: "Profil déclaré", generic: "Profil générique", unknown: "Modèle non identifié", unsupported: "Hors périmètre" }[entry.compatibility.status])}</small>
                <details>
                  <summary>Capacités et dépendances ({profile.features.length + entry.dependencies.length})</summary>
                  {profile.features.length > 0 && <ul>
                    {profile.features.map((feature) => <li key={feature.capability}>{feature.label} · {coverageLabels[feature.mode]}</li>)}
                  </ul>}
                  {entry.dependencies.length > 0 && <ul>
                    {entry.dependencies.map((item, index) => <li key={index}>{item.phase === "configuration" ? "Avant configuration" : "Avant validation"} · {item.reason} — {item.target}{item.provider ? "" : " (externe ou à identifier)"}</li>)}
                  </ul>}
                </details>
                {mode === "intervention" && (
                  <fieldset className="qualification-evidence">
                    <legend>Essai sur le matériel cible</legend>
                    <label>Modèle réel<input maxLength={120} value={current.model} onChange={(e) => update({ model: e.target.value, passed: false })} placeholder="Référence exacte du matériel ou système" /></label>
                    <label>Version testée<input maxLength={120} value={current.version} onChange={(e) => update({ version: e.target.value, passed: false })} placeholder="Version exacte" /></label>
                    <label>Référence de l’essai (sans secret)<input maxLength={120} value={current.reference} onChange={(e) => update({ reference: e.target.value, passed: false })} placeholder="Ex. REC-2026-01, rapport de recette" /></label>
                    <label className="qualification-confirm">
                      <input type="checkbox" checked={current.passed} onChange={(e) => update({ passed: e.target.checked })} />
                      Je confirme avoir testé cette configuration sur ce modèle et cette version.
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
          <h3>Préconditions manquantes pour l’intervention</h3>
          <ul className="preparation-findings">
            {blockers.map((message, index) => <li className="error" key={index}>{message}</li>)}
          </ul>
        </section>
      )}
      <p className="muted">{mode === "lab"
        ? "Testez les configurations dans un environnement isolé. Le dossier contient les contrôles à consigner."
        : "Les références d’essais sont déclarées par le technicien. Le studio ne vérifie pas les preuves physiques. Vérifiez aussi les CVE et les dépendances externes avant intervention."}</p>
      <div className="modal-actions">
        <button className="secondary" onClick={onClose}>Retour au projet</button>
        <button className="primary" onClick={onGenerate} disabled={errors.length > 0 || blockers.length > 0}>
          <Code2 size={16}/> Générer scripts et guides
        </button>
      </div>
    </div>
  );
}
