import { useLanguage } from "../i18n/Language";
import { useState } from "react";
import { BookOpen, Settings2, ClipboardCheck } from "lucide-react";
import type { Device } from "../network/model";
import type { PlannedSubnet, Site } from "../network/projects";
import { DeviceSettings } from "./DeviceSettings";
import { TechnologyGuide } from "./TechnologyGuide";
import { DeviceQuickPreview } from "./DeviceQuickPreview";
import { PortLayoutControls } from "./PortLayoutControls";
import type { Medium, PortProfile } from "../network/physical";
import { verificationCommands } from "../network/verification";
import {
  assessDeviceCompatibility,
  type Capability,
} from "../vendors/capabilities";
import { vendors } from "../vendors";
import { capabilityLabels, coverageLabels, qualificationForDevice } from "../network/qualification";
export function DeviceEditor({
  device,
  sites,
  siteId,
  plan,
  occupied,
  change,
  onResize,
  mediaProfiles,
  onMedia,
  onRemove,
}: {
  device: Device;
  sites: Site[];
  siteId: string;
  plan: PlannedSubnet[];
  occupied: string[];
  change: (patch: Partial<Device>) => void;
  onResize: (count: number, uplinks: number, type: "Gi" | "Te") => void;
  mediaProfiles: PortProfile[];
  onMedia: (port: string, media: Medium[]) => void;
  onRemove: () => void;
}) {
  const { t, language } = useLanguage();
  const [tab, setTab] = useState<"settings" | "guide" | "verify" | "preview">("settings"),
    [mode, setMode] = useState<"guided" | "advanced">("guided");
  const compatibility = assessDeviceCompatibility(device, vendors);
  return (
    <div className={`device-editor mode-${mode}`}>
      <div className="tab-bar">
        <button
          className={tab === "settings" ? "active" : ""}
          onClick={() => setTab("settings")}
        >
          <Settings2 size={16} />{t("Configuration")}</button>
        <button
          className={tab === "guide" ? "active" : ""}
          onClick={() => setTab("guide")}
        >
          <BookOpen size={16} />{t("Comprendre")}</button>
        <button
          className={tab === "verify" ? "active" : ""}
          onClick={() => setTab("verify")}
        >
          <ClipboardCheck size={16} />{t("Vérifier")}</button>
        <button
          className={tab === "preview" ? "active" : ""}
          onClick={() => setTab("preview")}
        >{language === "en" ? "Preview" : "Aperçu"}</button>
      </div>
      {tab === "preview" && <DeviceQuickPreview device={device} />}
      {tab === "settings" && (
        <>
          <div className="tab-bar mode-bar">
            <button
              className={mode === "guided" ? "active" : ""}
              onClick={() => setMode("guided")}
            >{t("Mode guidé")}</button>
            <button
              className={mode === "advanced" ? "active" : ""}
              onClick={() => setMode("advanced")}
            >{t("Mode avancé")}</button>
          </div>
          <div className="guide-note">
            <strong>{t("Commencez ici")}</strong>
            <p>{t("Choisissez le site, renseignez la version du système, puis configurez les interfaces et services utiles. Vous pouvez consulter les explications à tout moment. Les modifications sont sauvegardées dans le projet.")}</p>
          </div>
          <div className="settings-grid">
            <label>{t("Site")}<select
                value={siteId}
                onChange={(e) => change({ siteId: e.target.value })}
              >
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
            </label>
            <label>{t("Version / firmware")}<input
                value={device.firmware ?? ""}
                onChange={(e) =>
                  change({ firmware: e.target.value, cpe: undefined })
                }
                placeholder={t("Version exacte, ex. 17.9.4")}
              />
            </label>
          </div>
          <PortLayoutControls key={"layout-" + device.ports.map(port => port.name).join("|")} device={device}
            onResize={onResize} mediaProfiles={mediaProfiles} onMedia={onMedia}/>
          {device.vendor === "generic-unmanaged" ? (
            <div className="settings-grid">
              <label>{language === "en" ? "Device name" : "Nom de l’équipement"}<input
                value={device.hostname}
                onChange={(e) => change({ hostname: e.target.value })}
              /></label>
              <button onClick={onRemove}>{language === "en" ? "Remove device" : "Supprimer l’équipement"}</button>
            </div>
          ) : <DeviceSettings
            key={"settings-" + device.ports.map(port => port.name).join("|")}
            device={device}
            plan={plan}
            occupied={occupied}
            change={change}
            onRemove={onRemove}
          />}
        </>
      )}
      {tab === "guide" && <TechnologyGuide device={device} />}
      {tab === "verify" && (
        <>
          <div className="compatibility-summary">
            <strong>{t("Qualification du matériel et de la version")}</strong>
            <p className="muted">{t("Les capacités déclarées décrivent les générateurs. Pour une intervention, consignez un essai réussi sur le modèle et la version réels.")}</p>
            <ul>
              {qualificationForDevice(device.hostname, device).features.map((feature) => (
                <li key={feature.capability}>{feature.label} — {coverageLabels[feature.mode]}</li>
              ))}
            </ul>
          </div>
          <div className="compatibility-summary">
            <strong>{t("Compatibilité du profil")}</strong>
            <p>
              {
                {
                  declared: "Modèle déclaré",
                  generic: "Profil générique",
                  unknown: "Modèle non identifié",
                  unsupported: "Profil hors périmètre",
                }[compatibility.status]
              }{" "}
              · Qualification matérielle non établie.
            </p>
            {compatibility.messages.map((message) => (
              <p key={message}>{message}</p>
            ))}
            {compatibility.profile && <p>{compatibility.profile.note}</p>}
            {compatibility.profile && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t("Fonction")}</th>
                      <th>{t("Couverture du générateur")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(compatibility.profile.features).map(
                      ([feature, support]) => (
                        <tr key={feature}>
                          <td>{capabilityLabels[feature as Capability]}</td>
                          <td>
                            {support === "generated"
                              ? "Générée"
                              : "Guide manuel"}
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <p>{t("Après installation, vérifiez l’état de l’équipement avec ces commandes de lecture seule. La fenêtre Sécurité permet d’analyser les résultats localement.")}</p>
          <pre className="verification-output">
            {verificationCommands(device).join("\n")}
          </pre>
        </>
      )}
    </div>
  );
}
