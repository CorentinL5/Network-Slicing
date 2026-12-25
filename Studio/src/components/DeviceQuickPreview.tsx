import { useMemo, useState } from "react";
import { Copy, Download } from "lucide-react";
import { useLanguage } from "../i18n/Language";
import type { Device } from "../network/model";
import { buildDeviceQuickPreview } from "../network/deviceQuickPreview";

export function DeviceQuickPreview({ device }: { device: Device }) {
  const { language } = useLanguage();
  const en = language === "en";
  const [notice, setNotice] = useState("");
  const preview = useMemo(() => {
    try {
      return buildDeviceQuickPreview(device);
    } catch {
      return undefined;
    }
  }, [device]);
  const config = preview?.configuration;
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
        <pre className="verification-output" style={{ maxHeight: 360, overflow: "auto" }}>{config.text}</pre>
        {config.instructions && <p>{config.instructions}</p>}
        <strong>{en ? "Verification after installation" : "Vérification après installation"}</strong>
        <pre className="verification-output">{preview?.checks.join("\n")}</pre>
      </>}
    </section>
  );
}
