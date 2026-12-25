import { useMemo, useState } from "react";
import { useLanguage } from "../i18n/Language";
import { budgetCurrencies, budgetTotals, materialCsv, materialSchedule, priceInCents, type BudgetCurrency } from "../network/billOfMaterials";
import type { Topology } from "../network/projects";

export function MaterialBudget({ topology }: { topology: Topology }) {
  const { t, language } = useLanguage();
  const schedule = useMemo(() => materialSchedule(topology), [topology]);
  const [currency, setCurrency] = useState<BudgetCurrency>("EUR");
  const [prices, setPrices] = useState<Record<string, string>>({});
  const totals = budgetTotals(schedule.lines, prices);
  const format = (cents: number) => new Intl.NumberFormat(language, { style: "currency", currency }).format(cents / 100);
  const nodes = new Map(topology.nodes.map((node) => [node.id, node.data.hostname]));
  function exportCsv() {
    const blob = new Blob(["\uFEFF", materialCsv(schedule.lines, prices, currency)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "network-studio-materials.csv";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="material-budget">
    <p>{t("Les quantités proviennent du projet. Saisissez les prix unitaires hors taxes dans une seule devise. Les prix restent dans cette fenêtre. Exportez le CSV avant de la fermer.")}</p>
    <label>{t("Devise")}{" "}
      <select value={currency} onChange={(event) => {
        setCurrency(event.target.value as BudgetCurrency);
        setPrices({});
      }}>
        {budgetCurrencies.map((code) => <option key={code}>{code}</option>)}
      </select>
    </label>
    <p className="muted">{t("Changer de devise efface les prix saisis. Aucune conversion automatique.")}</p>
    <div style={{ overflowX: "auto" }}>
      <table>
        <thead><tr><th>{t("Catégorie")}</th><th>{t("Description")}</th><th>{t("Quantité")}</th><th>{t("Prix unitaire")}</th><th>{t("Total")}</th></tr></thead>
        <tbody>{schedule.lines.map((line) => {
          const cents = priceInCents(prices[line.id]);
          const labels = { device: "Équipement", rack: "Baie", asset: "Accessoire de baie", cable: "Câble" };
          return <tr key={line.id}>
            <td>{t(labels[line.category])}</td><td>{line.description}</td><td>{line.quantity}</td>
            <td><input aria-label={t("Prix unitaire") + " · " + line.description} inputMode="decimal"
              type="text" value={prices[line.id] ?? ""} placeholder="0.00"
              onChange={(event) => setPrices({ ...prices, [line.id]: event.target.value.replace(",", ".") })} />
              {prices[line.id] && cents === null && <small role="alert">{t("Prix invalide")}</small>}
            </td>
            <td>{cents === null ? "—" : format(cents * line.quantity)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p><strong>{t("Total des lignes chiffrées")} · {format(totals.cents)}</strong></p>
    <p>{t("Lignes sans prix")} · {totals.missing}</p>
    <section>
      <h3>{t("Données physiques")}</h3>
      <ul>
        <li>{t("Ports reliés")} · {schedule.usedPorts}</li>
        <li>{t("Profils de ports renseignés")} · {schedule.declaredPortProfiles}</li>
        <li>{t("Liaisons sans câble déclaré")} · {schedule.summary.uncabledEdges}</li>
        <li>{t("Modèles à préciser")} · {schedule.unknownModels}</li>
        {schedule.summary.racks.map((rack) => <li key={rack.id}>{rack.name} · {rack.usedU}/{rack.sizeU} U</li>)}
        {schedule.summary.power.map((power) => <li key={power.nodeId}>
          {nodes.get(power.nodeId) ?? power.nodeId} · PoE {power.knownDraw} W / {power.budget === null ? t("inconnu") : power.budget + " W"}
          {!power.complete && " · " + t("données incomplètes")}
        </li>)}
      </ul>
      {schedule.summary.issues.length > 0 && <details>
        <summary>{t("Points physiques à vérifier")} · {schedule.summary.issues.length}</summary>
        <ul>{schedule.summary.issues.map((issue, index) => <li key={index}>{issue.message}</li>)}</ul>
      </details>}
      <p className="muted">{t("Les câbles et accessoires sont comptés uniquement s’ils sont déclarés. Vérifiez les longueurs, les connecteurs, les modules optiques, les licences et les réserves avant commande.")}</p>
    </section>
    <div className="modal-actions"><button className="primary" onClick={exportCsv}>{t("Exporter le budget CSV")}</button></div>
  </div>;
}
