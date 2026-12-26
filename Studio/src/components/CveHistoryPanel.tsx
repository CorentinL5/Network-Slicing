import { useLanguage } from "../i18n/Language";
import { compareCveObservations, cveHistoryCsv, type CveObservation } from "../network/cveHistory";

export function CveHistoryPanel({ history, cpe, download }: { history: CveObservation[]; cpe: string; download: (name: string, value: string) => void }) {
  const { language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const records = history.filter(item => item.cpe === cpe);
  const complete = records.filter(item => item.complete);
  const change = complete.length >= 2 ? compareCveObservations(complete[1], complete[0]) : undefined;
  return <section className="settings-card"><h3>{tr("Historique local des CVE", "Local CVE history")}</h3><p className="muted">{tr("Historique des recherches NVD par CPE exact. Les différences sont calculées uniquement entre deux réponses complètes. Une CVE absente d’une réponse n’établit pas qu’un équipement est corrigé.", "NVD lookup history by exact CPE. Differences are calculated only between complete responses. A CVE missing from a response does not establish that a device is patched.")}</p>{records.map(item => <p key={item.checkedAt}>{new Date(item.checkedAt).toLocaleString(language === "fr" ? "fr-BE" : "en-GB")} · {item.ids.length}/{item.total} · {item.complete ? tr("Complet", "Complete") : tr("Partiel", "Partial")} · {item.exploited.length} KEV · {item.critical.length} {tr("critiques", "critical")}</p>)}{change && <><p><strong>{tr("Nouveaux identifiants dans la réponse", "New IDs in response")}</strong> · {change.added.join(", ") || "—"}</p><p><strong>{tr("Identifiants absents de la réponse", "IDs absent from response")}</strong> · {change.absent.join(", ") || "—"}</p><p><strong>{tr("Nouveaux KEV", "New KEV entries")}</strong> · {change.newlyExploited.join(", ") || "—"}</p></>}{!records.length && <p>{tr("Aucune recherche enregistrée pour ce CPE.", "No recorded lookup for this CPE.")}</p>}<button className="secondary" disabled={!history.length} onClick={() => download("HISTORIQUE-CVE.csv", cveHistoryCsv(history))}>{tr("Exporter l’historique", "Export history")}</button></section>;
}
