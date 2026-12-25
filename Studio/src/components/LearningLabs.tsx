import { useState } from "react";
import { useLanguage } from "../i18n/Language";
import { checkLearningLab, createLearningTopology, learningLabs, type LabId, type LabCheck } from "../network/learningLabs";
import type { Project } from "../network/projects";

export function LearningLabs({ project, onCreate }: {
  project: Project;
  onCreate: (project: Project) => void;
}) {
  const { language } = useLanguage();
  const [selected, setSelected] = useState<LabId>(() => {
    try {
      const saved = sessionStorage.getItem("network-studio-learning-lab");
      return learningLabs.find(item => item.id === saved)?.id ?? "vlan";
    } catch { return "vlan"; }
  });
  const [result, setResult] = useState<{ revision: Project["topology"]; check: LabCheck } | null>(null);
  const [showCorrection, setShowCorrection] = useState(false);
  const lab = learningLabs.find(item => item.id === selected)!;
  const fr = language === "fr";
  const check = result?.revision === project.topology ? result.check : null;

  function create() {
    onCreate({
      id: crypto.randomUUID(),
      name: lab.title[language],
      topology: createLearningTopology(selected),
    });
  }

  return <section className="learning-labs">
    <p>{fr ? "Choisissez un exercice. Créez un projet séparé, modifiez les équipements, puis vérifiez le résultat." :
      "Choose an exercise. Create a separate project, edit its devices, then check the result."}</p>
    <label>{fr ? "Exercice" : "Exercise"}
      <select value={selected} onChange={event => {
        const value = event.target.value as LabId;
        setSelected(value);
        try { sessionStorage.setItem("network-studio-learning-lab", value); } catch { /* Storage may be unavailable. */ }
        setResult(null);
        setShowCorrection(false);
      }}>
        {learningLabs.map(item => <option key={item.id} value={item.id}>{item.title[language]}</option>)}
      </select>
    </label>
    <h3>{lab.title[language]}</h3>
    <p>{lab.task[language]}</p>
    <div className="modal-actions">
      <button className="primary" onClick={create}>{fr ? "Créer le projet d’exercice" : "Create exercise project"}</button>
      <button className="secondary" onClick={() => setResult({ revision: project.topology, check: checkLearningLab(selected, project.topology) })}>
        {fr ? "Vérifier le projet actif" : "Check active project"}
      </button>
    </div>
    {check && <div role="status">
      <h4>{check.passed ? (fr ? "Objectifs atteints" : "Objectives met") : (fr ? "Objectifs à compléter" : "Objectives remaining")}</h4>
      <ul>{check.checks.map(item => <li key={item.label[language]}>{item.passed ? "✓" : "○"} {item.label[language]}</li>)}</ul>
    </div>}
    <button className="secondary" aria-expanded={showCorrection} onClick={() => setShowCorrection(value => !value)}>
      {showCorrection ? (fr ? "Masquer la correction" : "Hide solution") : (fr ? "Afficher la correction" : "Show solution")}
    </button>
    {showCorrection && <p className="guide-note">{lab.correction[language]}</p>}
    <p className="muted">{fr ? "Les contrôles utilisent la simulation logique locale. Les noms PC1, PC2, SW1, R1, FW1, GUEST1 et WEB1 doivent rester identiques au modèle." :
      "Checks use local logical simulation. Keep the device names PC1, PC2, SW1, R1, FW1, GUEST1 and WEB1 from the starter."}</p>
  </section>;
}
