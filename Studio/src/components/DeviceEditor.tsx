import { useLanguage } from "../i18n/Language";
import { useState } from "react";
import "./device-editor.css";
import { BookOpen, Settings2, ClipboardCheck, Eye, Network, Server, SlidersHorizontal, Trash2 } from "lucide-react";
import type { Device } from "../network/model";
import type { PlannedSubnet, Site } from "../network/projects";
import { DeviceSettings, type DeviceSection } from "./DeviceSettings";
import { canBulkEditPorts } from "../network/bulkPorts";
import { BulkPortEditor } from "./BulkPortEditor";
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
  connectedPorts,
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
  connectedPorts: string[];
  change: (patch: Partial<Device>) => void;
  onResize: (count: number, uplinks: number, type: "Gi" | "Te") => void;
  mediaProfiles: PortProfile[];
  onMedia: (port: string, media: Medium[]) => void;
  onRemove: () => void;
}) {
  const { t, language } = useLanguage();
  const [tab, setTab] = useState<Exclude<DeviceSection, "all"> | "guide" | "verify" | "preview">("general");
  const [mode, setMode] = useState<"guided" | "advanced">(() => {
    try { return localStorage.getItem("network-studio-editor-mode") === "advanced" ? "advanced" : "guided"; }
    catch { return "guided"; }
  });
  const updateMode = (next: "guided" | "advanced") => {
    setMode(next);
    if (tab !== "guide" && tab !== "verify" && tab !== "preview") setTab("general");
    try { localStorage.setItem("network-studio-editor-mode", next); } catch { /* Storage may be disabled. */ }
  };
  const compatibility = assessDeviceCompatibility(device, vendors);
  const unmanaged = device.vendor === "generic-unmanaged";
  const hasServices = !unmanaged && (device.vendor === "fortinet" || device.vendor === "cisco" && device.kind !== "pc" || device.kind === "server" || device.kind === "nas");
  const hasAdvanced = device.vendor === "cisco" && (device.kind === "switch" || device.kind === "ap");
  const label = (fr: string, en: string) => language === "en" ? en : fr;
  const settingsTab = tab !== "guide" && tab !== "verify" && tab !== "preview";
  const show = (section: Exclude<DeviceSection, "all">) => settingsTab && (mode === "advanced" || tab === section);
  const sections = [
    { id: "general" as const, label: label("Général", "General"), icon: Settings2 },
    { id: "interfaces" as const, label: label("Ports et réseaux", "Ports and networks"), icon: Network },
    ...(hasServices ? [{ id: "services" as const, label: label("Services et routage", "Services and routing"), icon: Server }] : []),
    ...(hasAdvanced ? [{ id: "advanced" as const, label: label("Commutation avancée", "Advanced switching"), icon: SlidersHorizontal }] : []),
  ];
  return (
    <div className={`device-editor mode-${mode}`}>
      <div className="editor-toolbar">
        <label>{label("Présentation", "View")}
          <select value={mode} onChange={event => updateMode(event.target.value as "guided" | "advanced")}>
            <option value="guided">{label("Guidée", "Guided")}</option>
            <option value="advanced">{label("Compacte", "Compact")}</option>
          </select>
        </label>
        <div className="editor-actions">
          {!settingsTab && <button onClick={() => setTab("general")}><Settings2 size={16}/>{t("Configuration")}</button>}
          <button className={tab === "guide" ? "active" : ""} onClick={() => setTab("guide")}><BookOpen size={16} />{t("Comprendre")}</button>
          <button className={tab === "verify" ? "active" : ""} onClick={() => setTab("verify")}><ClipboardCheck size={16} />{t("Vérifier")}</button>
          <button className={tab === "preview" ? "active" : ""} onClick={() => setTab("preview")}><Eye size={16} />{label("Aperçu", "Preview")}</button>
        </div>
      </div>
      {settingsTab && mode === "guided" && <nav className="editor-sections" aria-label={label("Sections de configuration", "Configuration sections")}>
        {sections.map(({ id, label: title, icon: Icon }) => <button key={id} className={tab === id ? "active" : ""}
          aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}><Icon size={16}/>{title}</button>)}
      </nav>}
      {show("general") && <>
        <div className="settings-grid">
          <label>{t("Site")}<select value={siteId} onChange={e => change({ siteId: e.target.value })}>
            {sites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}
          </select></label>
          <label>{t("Version / firmware")}<input value={device.firmware ?? ""}
            onChange={e => change({ firmware: e.target.value, cpe: undefined })}
            placeholder={t("Version exacte, ex. 17.9.4")} /></label>
        </div>
      </>}
      {show("general") && <details className="editor-fold">
        <summary>{label("Matériel et ports", "Hardware and ports")} · {device.ports.length}</summary>
        <PortLayoutControls key={"layout-" + device.ports.map(port => port.name).join("|")} device={device}
          onResize={onResize} mediaProfiles={mediaProfiles} onMedia={onMedia}/>
      </details>}
      {show("interfaces") && canBulkEditPorts(device) && <details className="editor-fold">
        <summary>{label("Modifier plusieurs ports", "Edit multiple ports")}</summary>
        <BulkPortEditor device={device} lang={language} connectedPorts={connectedPorts} onApply={ports => change({ ports })}/>
      </details>}
      {settingsTab && <DeviceSettings
        key={"settings-" + device.ports.map(port => port.name).join("|")}
        device={device} plan={plan} occupied={occupied} change={change}
        section={mode === "advanced" ? "all" : tab}
      />}
      {show("general") && <button className="danger full" onClick={onRemove}><Trash2 size={16}/>{t("Supprimer l’équipement")}</button>}
      {tab === "preview" && <DeviceQuickPreview device={device} />}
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
