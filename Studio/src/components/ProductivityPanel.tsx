import { useState } from "react";
import "./ProductivityPanel.css";
import { useLanguage } from "../i18n/Language";
import type { Project, Topology } from "../network/projects";
import { readDevice } from "../network/projects";
import { sitesOf } from "../network/audit";
import { addPresetDevice, loadDevicePresets, previewDeviceBatch, saveDevicePresets, type DevicePreset } from "../network/deviceLibrary";
import { canBulkEditPorts, type BulkPortChange } from "../network/bulkPorts";
import { PilotFeedback } from "./PilotFeedback";
import { ProductivityBenchmark } from "./ProductivityBenchmark";
import { InfrastructureTemplates } from "./InfrastructureTemplates";

export function ProductivityPanel({ topology, change, create }: { topology: Topology; change: (next: Topology) => void; create: (project: Project) => void }) {
  const { language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const [presets, setPresets] = useState<DevicePreset[]>(() => { try { return loadDevicePresets(); } catch { return []; } });
  const [source, setSource] = useState("");
  const [title, setTitle] = useState("");
  const [presetId, setPresetId] = useState("");
  const [hostname, setHostname] = useState("");
  const [site, setSite] = useState(sitesOf(topology)[0].id);
  const [ids, setIds] = useState<string[]>([]);
  const [selection, setSelection] = useState("1-4");
  const [mode, setMode] = useState<"access" | "trunk">("access");
  const [vlans, setVlans] = useState("10");
  const [preview, setPreview] = useState<ReturnType<typeof previewDeviceBatch> | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  function run(action: () => void) { try { action(); setError(""); } catch (e) { setError((e as Error).message); } }
  function persist(next: DevicePreset[]) { saveDevicePresets(next); setPresets(next); }
  function batch() {
    const values = vlans.split(",").map(item => Number(item.trim()));
    const patch: BulkPortChange = mode === "access" ? { selection, mode, accessVlan: values[0] } : { selection, mode, trunkVlans: values };
    if (mode === "access" && values.length !== 1) throw new Error(tr("Un VLAN access est requis.", "One access VLAN is required."));
    return previewDeviceBatch(topology, ids, patch);
  }
  return <div className="site-manager productivity-panel"><section className="settings-card">
<h3>{tr("Bibliothèque personnelle de configurations", "Personal configuration library")}</h3>
<p className="muted">{tr("Enregistrez les paramètres structurés d’un équipement et créez de nouveaux équipements à partir du modèle. La copie doit être adaptée au réseau cible.", "Save a device's structured settings and create new devices from the template. Adapt the copy to the target network.")}</p>
<div className="settings-grid">
<label>{tr("Équipement source", "Source device")}<select value={source} onChange={event => setSource(event.target.value)}>
<option value="">{tr("Choisir", "Choose")}</option>{topology.nodes.map(node => <option key={node.id} value={node.id}>{node.data.hostname}</option>)}</select>
</label>
<label>{tr("Nom du modèle", "Template name")}<input value={title} maxLength={120} onChange={event => setTitle(event.target.value)}/>
</label>
</div>
<button className="secondary" disabled={!source || !title.trim() || presets.length >= 30} onClick={() => run(() => { const node = topology.nodes.find(item => item.id === source); if (!node) throw new Error("Device missing"); persist([...presets, { id: crypto.randomUUID(), name: title.trim(), device: readDevice(node.data) }]); setTitle(""); })}>{tr("Enregistrer dans la bibliothèque", "Save to library")}</button>
<div className="productivity-subsection">
<h4>{tr("Utiliser un modèle", "Use a template")}</h4>
<div className="settings-grid">
<label>{tr("Modèle", "Template")}<select value={presetId} onChange={event => setPresetId(event.target.value)}>
<option value="">{tr("Choisir", "Choose")}</option>{presets.map(preset => <option key={preset.id} value={preset.id}>{preset.name} · {preset.device.vendor}</option>)}</select>
</label>
<label>{tr("Nom de l’équipement", "Device hostname")}<input value={hostname} onChange={event => setHostname(event.target.value)}/>
</label>
<label>{tr("Site", "Site")}<select value={site} onChange={event => setSite(event.target.value)}>{sitesOf(topology).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
</label>
</div>
<div className="modal-actions">
<button className="primary" disabled={!presetId || !hostname} onClick={() => run(() => { const preset = presets.find(item => item.id === presetId); if (!preset) throw new Error("Template missing"); change(addPresetDevice(topology, preset, hostname, site, crypto.randomUUID())); setHostname(""); setPreview(null); setMessage(tr("Copie ajoutée. Vérifiez les adresses et paramètres propres au site.", "Copy added. Verify addresses and site-specific settings.")); })}>{tr("Créer un équipement", "Create device")}</button>
<button className="danger" disabled={!presetId} onClick={() => run(() => { persist(presets.filter(item => item.id !== presetId)); setPresetId(""); })}>{tr("Supprimer le modèle", "Remove template")}</button>
</div>
</div>
</section>
    <section className="settings-card">
<h3>{tr("Modification groupée des switches", "Batch switch changes")}</h3>
<p className="muted">{tr("Les mêmes ports et VLAN doivent exister sur chaque switch. Chaque candidat est validé avant la modification du projet.", "The same ports and VLANs must exist on each switch. Each candidate is validated before changing the project.")}</p>
<fieldset className="productivity-devices">
<legend>{tr("Switches", "Switches")}</legend>{topology.nodes.filter(node => canBulkEditPorts(node.data)).map(node => <label key={node.id} className="check">
<input type="checkbox" checked={ids.includes(node.id)} onChange={event => { setIds(current => event.target.checked ? [...current, node.id] : current.filter(id => id !== node.id)); setPreview(null); }}/>{node.data.hostname} · {node.data.vendor}</label>)}</fieldset>
<div className="settings-grid">
<label>{tr("Plage de ports", "Port range")}<input value={selection} onChange={event => { setSelection(event.target.value); setPreview(null); }}/>
</label>
<label>Mode<select value={mode} onChange={event => { setMode(event.target.value as typeof mode); setPreview(null); }}>
<option value="access">Access</option>
<option value="trunk">Trunk</option>
</select>
</label>
<label>VLAN<input value={vlans} onChange={event => { setVlans(event.target.value); setPreview(null); }}/>
</label>
</div>
<button className="secondary" disabled={ids.length < 2} onClick={() => run(() => setPreview(batch()))}>{tr("Prévisualiser", "Preview")}</button>{preview && <>
<ul>{preview.results.map(item => <li key={item.id}>{item.name} · {item.changed.join(", ") || "—"}</li>)}</ul>
<button className="primary" onClick={() => run(() => { change(batch().topology); setPreview(null); setMessage(tr("Modification enregistrée dans le projet.", "Changes saved to project.")); })}>{tr("Appliquer au projet", "Apply to project")}</button>
</>}</section>
<InfrastructureTemplates topology={topology} create={create}/>
<ProductivityBenchmark/>
<PilotFeedback/>{error && <p className="error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}</div>;
}
