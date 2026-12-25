import { useMemo, useState } from "react";
import { Copy, Download, FolderPlus, Plus, Save, Trash2 } from "lucide-react";
import { useLanguage } from "../i18n/Language";
import { vendors } from "../vendors";
import { MAX_GENERIC_PORTS, getGenericPortLayout } from "../network/portLayouts";
import {
  defaultQuickSwitch, loadQuickSwitchPresets, prepareQuickSwitch,
  quickVendorIds, saveQuickSwitchPresets, QuickSwitchError, quickSwitchDevice, type QuickSwitchSpec, type QuickVendorId,
} from "../network/quickSwitch";
import type { Project } from "../network/projects";

export function QuickSwitch({ onCreate }: { onCreate: (project: Project) => void }) {
  const { language } = useLanguage();
  const t = (fr: string, en: string) => language === "en" ? en : fr;
  const [spec, setSpec] = useState(defaultQuickSwitch);
  const [presets, setPresets] = useState(loadQuickSwitchPresets);
  const [presetName, setPresetName] = useState("");
  const [selected, setSelected] = useState("");
  const [status, setStatus] = useState("");
  const [view, setView] = useState<"form" | "preview">("form");
  const adapter = vendors[spec.vendor];
  const profiles = adapter.profiles?.filter(item => item.kind === "switch") ?? [];
  const baseDevice = useMemo(() => adapter.createDevice("switch", "SW1", spec.profile || undefined), [adapter, spec.profile]);
  const defaultLayout = getGenericPortLayout(baseDevice);
  const device = useMemo(() => {
    try { return quickSwitchDevice(spec, "SW1"); }
    catch { return baseDevice; }
  }, [spec, baseDevice]);
  const prepared = useMemo(() => {
    try { return { result: prepareQuickSwitch(spec), error: "" }; }
    catch (error) { return { result: null, error: language === "fr" && error instanceof QuickSwitchError ? error.french : (error as Error).message }; }
  }, [spec, language]);
  const result = prepared.result;
  const set = (patch: Partial<QuickSwitchSpec>) => { setSpec(current => ({ ...current, ...patch })); setStatus(""); };
  function save() {
    if (!result || !presetName.trim()) return;
    const name = presetName.trim().slice(0, 60);
    const next = [...presets.filter(item => item.name !== name), { name, spec: structuredClone(spec) }].slice(-30);
    try {
      saveQuickSwitchPresets(next); setPresets(next); setSelected(name);
      setStatus(t("Modèle enregistré.", "Preset saved."));
    } catch { setStatus(t("Stockage local indisponible.", "Local storage unavailable.")); }
  }
  function removePreset() {
    const next = presets.filter(item => item.name !== selected);
    try {
      saveQuickSwitchPresets(next); setPresets(next); setSelected(""); setPresetName("");
      setStatus(t("Modèle supprimé.", "Preset removed."));
    } catch { setStatus(t("Stockage local indisponible.", "Local storage unavailable.")); }
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setStatus(t("Copié.", "Copied.")); }
    catch { setStatus(t("Utilisez le téléchargement.", "Use the download option.")); }
  }
  function download(name: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="quick-switch">
    <p>{t("Préparez un switch neuf ou réinitialisé. Les ports non attribués restent désactivés. Pour un équipement en service, utilisez la comparaison de configuration existante.", "Prepare a new or reset switch. Unassigned ports remain disabled. For equipment in service, use the existing configuration comparison.")}</p>
    <div className="quick-mobile-tabs">
      <button className={view === "form" ? "primary" : "secondary"} aria-pressed={view === "form"} onClick={() => setView("form")}>{t("Paramètres", "Settings")}</button>
      <button className={view === "preview" ? "primary" : "secondary"} aria-pressed={view === "preview"} onClick={() => setView("preview")}>{t("Aperçu", "Preview")}</button>
    </div>
    <div className="quick-switch-layout" data-view={view}>
      <section className="quick-switch-form">
        {prepared.error && <p className="error quick-mobile-error" role="alert">{prepared.error}</p>}
        <div className="quick-preset">
          <label>{t("Modèle enregistré", "Saved preset")}<select value={selected} onChange={event => {
            const item = presets.find(preset => preset.name === event.target.value);
            setSelected(event.target.value);
            if (item) { setSpec(structuredClone(item.spec)); setPresetName(item.name); }
          }}><option value="">{t("Sélectionner un modèle", "Select a preset")}</option>{presets.map(item => <option key={item.name}>{item.name}</option>)}</select></label>
          <div className="quick-inline"><input aria-label={t("Nom du modèle", "Preset name")} value={presetName} maxLength={60} placeholder={t("Nom du modèle", "Preset name")} onChange={event => setPresetName(event.target.value)}/>
          <button className="secondary" disabled={!result || !presetName.trim()} onClick={save}><Save size={16}/>{t("Enregistrer", "Save")}</button>
          {selected && <button className="secondary" aria-label={t("Supprimer le modèle enregistré", "Remove saved preset")} onClick={removePreset}><Trash2 size={16}/></button>}</div>
        </div>
        <div className="settings-grid">
          <label>{t("Constructeur", "Vendor")}<select value={spec.vendor} onChange={event => set({ vendor: event.target.value as QuickVendorId, profile: "", portCount: undefined, uplinkCount: undefined, uplinkType: undefined })}>{quickVendorIds.map(id => <option key={id} value={id}>{vendors[id].name}</option>)}</select></label>
          <label>{t("Profil matériel", "Hardware profile")}<select value={spec.profile} onChange={event => set({ profile: event.target.value, portCount: undefined, uplinkCount: undefined, uplinkType: undefined })}><option value="">{t("Générique", "Generic")}</option>{profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          {defaultLayout && !spec.profile ? <>
            <label>{t("Nombre de ports", "Port count")}<input type="number" min={1} max={MAX_GENERIC_PORTS} value={spec.portCount ?? defaultLayout.count}
              onChange={event => set({ portCount: Number(event.target.value) })}/></label>
            {spec.vendor === "cisco" && <>
              <label>{t("Ports montants supplémentaires", "Additional uplink ports")}<input type="number" min={0} max={8} value={spec.uplinkCount ?? defaultLayout.uplinkCount} onChange={event => set({ uplinkCount: Number(event.target.value) })}/></label>
              <label>{t("Type des ports montants", "Uplink type")}<select value={spec.uplinkType ?? defaultLayout.uplinkType} onChange={event => set({ uplinkType: event.target.value as "Gi" | "Te" })}>
                <option value="Gi">GigabitEthernet</option><option value="Te">TenGigabitEthernet</option>
              </select></label>
            </>}
          </> : <p className="muted">{device.ports.length} {t("ports fixes", "fixed ports")}</p>}
          <label>{t("Nom du switch", "Switch hostname")}<input value={spec.hostname} onChange={event => set({ hostname: event.target.value })}/></label>
        </div>
        <h3>VLAN</h3>
        <div className="quick-row-label"><span>ID</span><span>{t("Nom", "Name")}</span></div>
        {spec.vlans.map((row, index) => <div className="quick-row" key={index}>
          <input aria-label={`VLAN ID ${index + 1}`} inputMode="numeric" value={row.id} onChange={event => set({ vlans: spec.vlans.map((value, i) => i === index ? { ...value, id: event.target.value } : value) })}/>
          <input aria-label={`VLAN ${t("nom", "name")} ${index + 1}`} value={row.name} onChange={event => set({ vlans: spec.vlans.map((value, i) => i === index ? { ...value, name: event.target.value } : value) })}/>
          <button className="icon-button" aria-label={t("Supprimer le VLAN", "Remove VLAN")} onClick={() => set({ vlans: spec.vlans.filter((_, i) => i !== index) })}><Trash2 size={16}/></button>
        </div>)}
        <button className="secondary" onClick={() => set({ vlans: [...spec.vlans, { id: "", name: "" }] })} disabled={spec.vlans.length >= 128}><Plus size={16}/>{t("Ajouter un VLAN", "Add VLAN")}</button>
        <h3>{t("Groupes de ports", "Port groups")}</h3>
        <p className="muted">{t("Numéros de ports du profil, par exemple 1-4,6. Access = un VLAN, trunk = plusieurs VLAN.", "Profile port numbers, e.g. 1-4,6. Access = one VLAN, trunk = several VLANs.")}</p>
        <div className="quick-row-label quick-ports"><span>{t("Ports", "Ports")}</span><span>Mode</span><span>VLAN</span></div>
        {spec.groups.map((group, index) => <div className="quick-row quick-ports" key={index}>
          <input aria-label={`Ports ${index + 1}`} value={group.ports} placeholder="1-4,6" onChange={event => set({ groups: spec.groups.map((value, i) => i === index ? { ...value, ports: event.target.value } : value) })}/>
          <select aria-label={`Mode ${index + 1}`} value={group.mode} onChange={event => set({ groups: spec.groups.map((value, i) => i === index ? { ...value, mode: event.target.value as "access" | "trunk" } : value) })}><option value="access">Access</option><option value="trunk">Trunk</option></select>
          <input aria-label={`VLAN ${index + 1}`} value={group.vlans} placeholder="10,20" onChange={event => set({ groups: spec.groups.map((value, i) => i === index ? { ...value, vlans: event.target.value } : value) })}/>
          <button className="icon-button" aria-label={t("Supprimer le groupe", "Remove group")} onClick={() => set({ groups: spec.groups.filter((_, i) => i !== index) })}><Trash2 size={16}/></button>
        </div>)}
        <button className="secondary" onClick={() => set({ groups: [...spec.groups, { ports: "", mode: "access", vlans: "1" }] })} disabled={spec.groups.length >= device.ports.length}><Plus size={16}/>{t("Ajouter un groupe", "Add group")}</button>
        <details><summary>{t("Correspondance des ports", "Port mapping")} ({device.ports.length})</summary><div className="quick-port-map">{device.ports.map((p, index) => <span key={p.name}>{index + 1} · {p.name}</span>)}</div></details>
      </section>
      <section className="quick-preview">
        <h3>{t("Aperçu de la configuration", "Configuration preview")}</h3>
        {result ? <>
          <p className="quick-valid">{t("Configuration générée", "Configuration generated")} · {result.assigned}/{result.portCount} {t("ports attribués", "ports assigned")}</p>
          <pre>{result.configuration.text}</pre>
          <div className="quick-inline">
            <button className="primary" onClick={() => void copy(result.configuration.text)}><Copy size={16}/>{t("Copier", "Copy")}</button>
            <button className="secondary" onClick={() => download(result.configuration.filename, result.configuration.text)}><Download size={16}/>{t("Télécharger", "Download")}</button>
          </div>
          <details><summary>{t("Commandes et contrôles de vérification", "Verification commands and checks")}</summary><pre>{result.checks.join("\n")}</pre><button className="secondary" onClick={() => download(`${spec.hostname}-verification.txt`, result.checks.join("\n"))}><Download size={16}/>{t("Télécharger", "Download")}</button></details>
          <details><summary>{t("Précautions et compatibilité", "Precautions and compatibility")}</summary><p>{result.configuration.instructions}</p><ul>{result.warnings.map((w, index) => <li key={index}>{w.message}</li>)}</ul></details>
          <button className="secondary" onClick={() => onCreate({ id: crypto.randomUUID(), name: spec.hostname, topology: result.topology })}><FolderPlus size={16}/>{t("Créer un projet avec ce switch", "Create a project with this switch")}</button>
        </> : <p className="error" role="alert">{prepared.error}</p>}
      </section>
    </div>
    {status && <p role="status">{status}</p>}
  </div>;
}
