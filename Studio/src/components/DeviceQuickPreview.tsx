import { useMemo, useState } from "react";
import { Copy, Download } from "lucide-react";
import { useLanguage } from "../i18n/Language";
import type { Device } from "../network/model";
import { compareDeviceConfiguration, searchConfiguration } from "../network/configurationCompare";
import { buildDeviceQuickPreview } from "../network/deviceQuickPreview";

export function DeviceQuickPreview({ device, originalDevice }: { device: Device; originalDevice?: Device }) {
  const { language } = useLanguage();
  const en = language === "en";
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [showChanges, setShowChanges] = useState(false);
  const preview = useMemo(() => {
    try {
      return buildDeviceQuickPreview(device);
    } catch {
      return undefined;
    }
  }, [device]);
  const config = preview?.configuration;
  const changes = useMemo(() => {
    if (!showChanges || !originalDevice) return undefined;
    try { return compareDeviceConfiguration(originalDevice, device); } catch { return undefined; }
  }, [device, originalDevice, showChanges]);
  const matches = config ? searchConfiguration(config.text, query) : [];
  async function copy() {
    if (!config) return;
    try {
      await navigator.clipboard.writeText(config.text);
      setNotice(en ? "Copied." : "Copié.");
    } catch {
      setNotice(en ? "Copy unavailable. Select the text below." : "Copie indisponible. Sélectionnez le texte ci-dessous.");
    }
  }
  function download() {
    if (!config) return;
    const url = URL.createObjectURL(new Blob([config.text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = config.filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="compatibility-summary">
      <strong>{en ? "Device configuration preview" : "Aperçu de la configuration"}</strong>
      <p className="muted">{en
        ? "This preview covers this device only. Run project verification before deployment. Check the actual model, firmware and recovery access."
        : "Cet aperçu concerne cet équipement uniquement. Vérifiez le projet avant toute mise en service. Contrôlez le modèle, le firmware et l’accès de récupération."}</p>
      {preview?.compatibility?.status !== "declared" && <p>{en
        ? "The hardware profile is not fully identified. Confirm command support on the actual device."
        : "Le profil matériel n’est pas entièrement identifié. Confirmez la prise en charge des commandes sur l’équipement réel."}</p>}
      {preview?.compatibility?.profile?.output === "guide" && <p>{en
        ? "This output is a manual setup guide."
        : "Ce document est un guide de mise en service manuelle."}</p>}
      {!config && <div role="alert">
        <p>{en ? "Configuration unavailable. Check the device settings." : "Configuration indisponible. Vérifiez les paramètres de l’équipement."}</p>
        {preview?.errors.map((error) => <p key={error}>{error}</p>)}
      </div>}
      {config && <>
        <p>{config.filename}</p>
        <p>{en ? "Treat configuration files and command output as sensitive." : "Traitez les fichiers et les résultats des commandes comme des données sensibles."}</p>
        <div className="tab-bar">
          <button onClick={copy}><Copy size={16} />{en ? "Copy" : "Copier"}</button>
          <button onClick={download}><Download size={16} />{en ? "Download" : "Télécharger"}</button>
        </div>
        <p role="status">{notice}</p>
        <label>{en ? "Find a command" : "Rechercher une commande"}<input value={query} onChange={event => setQuery(event.target.value)} maxLength={120} /></label>
        {query.trim() && <p role="status">{matches.length} {en ? "matching lines" : "lignes correspondantes"}</p>}
        <pre className="verification-output" style={{ maxHeight: 360, overflow: "auto" }}>{query.trim() ? matches.map(match => `${match.line}: ${match.text}`).join("\n") : config.text}</pre>
        {originalDevice && <><label className="check"><input type="checkbox" checked={showChanges} onChange={event => setShowChanges(event.target.checked)}/>{en ? "Compare with saved configuration" : "Comparer avec la configuration enregistrée"}</label>
          {showChanges && <><p className="muted">{en ? "Generated text comparison. Review dependency and command order before making changes." : "Comparaison des textes générés. Vérifiez les dépendances et l’ordre des commandes avant toute intervention."}</p>
          {changes ? changes.length ? <pre className="verification-output" style={{ maxHeight: 280, overflow: "auto" }}>{changes.map((line, index) => <span key={index} className={line.kind === "added" ? "config-added" : "config-removed"}>{line.kind === "added" ? "+" : "−"} {line.line}: {line.text}{"\n"}</span>)}</pre> : <p>{en ? "No changes" : "Aucune modification"}</p> : <p>{en ? "Comparison unavailable" : "Comparaison indisponible"}</p>}</>}
        </>}
        {config.instructions && <p>{config.instructions}</p>}
        <strong>{en ? "Verification after installation" : "Vérification après installation"}</strong>
        <pre className="verification-output">{preview?.checks.join("\n")}</pre>
      </>}
    </section>
  );
}
