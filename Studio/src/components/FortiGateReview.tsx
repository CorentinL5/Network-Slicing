import { useLanguage } from "../i18n/Language";
import { useRef, useState } from "react";
import type { Device } from "../network/model.ts";
import { parseFortigateBaseline, reviewFortigate, type FortigateBaseline, type FortigateSelection } from "../network/fortigateReview.ts";

function downloadScript(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function FortiGateReview({ device }: { device: Device }) {
  const { t } = useLanguage();
  const input = useRef<HTMLTextAreaElement>(null);
  const [baseline, setBaseline] = useState<FortigateBaseline | null>(null);
  const [selection, setSelection] = useState<FortigateSelection>({ interfaces: {} });
  const [error, setError] = useState("");
  let review: ReturnType<typeof reviewFortigate> | undefined;
  let reviewError = "";
  if (baseline) {
    try { review = reviewFortigate(baseline, device, selection); }
    catch (err) { reviewError = (err as Error).message; }
  }
  if (device.vendor !== "fortinet" || device.kind !== "firewall")
    return <p>{t("Sélectionnez un FortiGate pour utiliser cette revue.")}</p>;
  return <section className="fortigate-review">
    <h3>{t("Revue des modifications FortiGate")}</h3>
    <p>{t("Collez les sections CLI de référence nécessaires. Retirez les secrets avant de les coller. Le navigateur extrait uniquement le nom et les champs d’interface pris en charge.")}</p>
    <label>{t("Configuration de référence")} <textarea ref={input} rows={6} autoComplete="off" spellCheck={false} placeholder="config system global…" /></label>
    <button onClick={() => {
      const text = input.current?.value ?? "";
      if (input.current) input.current.value = "";
      setBaseline(null); setSelection({ interfaces: {} }); setError("");
      try { setBaseline(parseFortigateBaseline(text)); }
      catch (err) { setError((err as Error).message); }
    }}>{t("Analyser localement")}</button>
    {error && <p role="alert">{error}</p>}
    {baseline && <>
      <p>{baseline.ignoredLines} {t("lignes hors périmètre ignorées. Les scripts ne réécrivent pas ces lignes.")}</p>
      <label><input type="checkbox" checked={!!selection.hostname} disabled={!baseline.hostname} onChange={event => {
        const checked = event.target.checked;
        setSelection(previous => ({ ...previous, hostname: checked }));
      }} /> {t("Nom d’hôte")} · {baseline.hostname ?? t("inconnu")} → {device.hostname}</label>
      {baseline.interfaces.map(port => {
        const desired = device.ports.find(item => item.name === port.name);
        if (!desired) return null;
        return <fieldset key={port.name}><legend>{port.name}</legend>
          {(["status", "address"] as const).map(field => <label key={field}>
            <input type="checkbox" checked={!!selection.interfaces[port.name]?.[field]}
              disabled={field === "status" ? !port.status : port.mode !== "static" || !port.ip || !desired.address}
              onChange={event => {
                const checked = event.target.checked;
                setSelection(previous => ({ ...previous, interfaces: { ...previous.interfaces,
                  [port.name]: { ...previous.interfaces[port.name], [field]: checked } } }));
              }} />
            {field === "status" ? t("État") : t("Adresse IPv4")} · {field === "status"
              ? (port.status ?? t("inconnu")) + " → " + (desired.enabled ? "up" : "down")
              : (port.ip ? port.ip + "/" + port.prefix : t("inconnue")) + " → " + (desired.address ? desired.address + "/" + desired.prefix : t("vide"))}
          </label>)}
        </fieldset>;
      })}
      {reviewError && <p role="alert">{reviewError}</p>}
      {review && <>
        <h4>{t("Différences sélectionnées")}</h4>
        {review.changes.length ? <ul>{review.changes.map(change => <li key={change.field}>{change.field} · {change.before} → {change.after}</li>)}</ul> : <p>{t("Aucune différence sélectionnée.")}</p>}
        {!!review.changes.length && <>
          <h4>{t("Commandes proposées")}</h4><pre>{review.forward}</pre>
          <h4>{t("Retour aux valeurs initiales")}</h4><pre>{review.rollback}</pre>
          <p>{t("Vérifiez la configuration actuelle et disposez d’un accès de secours. Une modification d’adresse ou d’état peut couper la connexion. Le retour ne restaure que les champs sélectionnés.")}</p>
          <button onClick={() => downloadScript(review!.forward, "fortigate-proposal.conf")}>{t("Télécharger la proposition")}</button>
          <button onClick={() => downloadScript(review!.rollback, "fortigate-rollback.conf")}>{t("Télécharger le retour")}</button>
        </>}
      </>}
    </>}
  </section>;
}
