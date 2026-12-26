import { useState } from "react";
import { version } from "../../package.json";
import { useLanguage } from "../i18n/Language";

export function PilotFeedback() {
  const { language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const [audience, setAudience] = useState("personal");
  const [scenario, setScenario] = useState("switch");
  const [rating, setRating] = useState("3");
  const [blocker, setBlocker] = useState("");
  const [price, setPrice] = useState("");
  function download() {
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const paint = performance.getEntriesByName("first-contentful-paint")[0];
    const performanceMetrics = { viewport: { width: window.innerWidth, height: window.innerHeight }, domReadyMs: navigation?.domContentLoadedEventEnd ? Math.round(navigation.domContentLoadedEventEnd) : null, firstContentfulPaintMs: paint ? Math.round(paint.startTime) : null };
    const report = { version, performanceMetrics, collectedAt: new Date().toISOString(), audience, scenario, usability: Number(rating), blocker: blocker.trim(), monthlyPriceEUR: price === "" ? null : Number(price) };
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = "network-studio-pilot-feedback.json"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="settings-card"><h3>{tr("Retour de bêta", "Pilot feedback")}</h3><p className="muted">{tr("Évaluez une tâche réelle. Le rapport inclut les dimensions de l’écran et les délais de chargement disponibles. Il est téléchargé localement, sans envoi automatique. N’incluez aucune donnée client, adresse réseau ou identifiant.", "Evaluate a real task. The report includes viewport size and available loading timings. It downloads locally, with no automatic submission. Do not enter client data, network addresses or identifiers.")}</p>
    <div className="settings-grid"><label>{tr("Usage", "Usage")}<select value={audience} onChange={e => setAudience(e.target.value)}><option value="personal">{tr("Personnel", "Personal")}</option><option value="student">{tr("Étudiant", "Student")}</option><option value="professional">{tr("Professionnel", "Professional")}</option><option value="trainer">{tr("Formateur", "Trainer")}</option></select></label>
    <label>{tr("Tâche", "Task")}<select value={scenario} onChange={e => setScenario(e.target.value)}><option value="switch">Switch / VLAN</option><option value="routing">{tr("Routage", "Routing")}</option><option value="firewall">{tr("Pare-feu", "Firewall")}</option><option value="multisite">Multisite</option><option value="dossier">{tr("Dossier technique", "Technical dossier")}</option></select></label>
    <label>{tr("Facilité (1 difficile, 5 très facile)", "Ease (1 difficult, 5 very easy)")}<select value={rating} onChange={e => setRating(e.target.value)}>{[1,2,3,4,5].map(value => <option key={value}>{value}</option>)}</select></label>
    <label>{tr("Prix Pro mensuel acceptable (€), facultatif", "Acceptable monthly Pro price (€), optional")}<input type="number" min="0" max="1000" step="1" value={price} onChange={e => setPrice(e.target.value)}/></label></div>
    <label>{tr("Principal obstacle ou besoin", "Main blocker or need")}<textarea rows={3} maxLength={500} value={blocker} onChange={e => setBlocker(e.target.value)}/></label>
    <button className="secondary" disabled={price !== "" && (!Number.isInteger(Number(price)) || Number(price) < 0 || Number(price) > 1000)} onClick={download}>{tr("Télécharger mon retour", "Download my feedback")}</button>
  </section>;
}
