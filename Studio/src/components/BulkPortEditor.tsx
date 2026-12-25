import { useState } from "react";
import type { Language } from "../i18n/Language";
import type { Device, Port } from "../network/model";
import { canBulkEditPorts, previewBulkPorts, type BulkPortChange } from "../network/bulkPorts";
import { QuickSwitchError } from "../network/quickSwitch";

export function BulkPortEditor({ device, lang, connectedPorts, onApply }: {
  device: Device; lang: Language; connectedPorts: string[]; onApply: (ports: Port[]) => void;
}) {
  const t = (fr: string, en: string) => lang === "fr" ? fr : en;
  const [selection, setSelection] = useState("");
  const [mode, setMode] = useState<"" | "access" | "trunk">("");
  const [vlans, setVlans] = useState("");
  const [enabled, setEnabled] = useState<"" | "yes" | "no">("");
  const [preview, setPreview] = useState<{ signature: string; ports: Port[]; changed: string[] }>();
  const [error, setError] = useState("");
  if (!canBulkEditPorts(device)) return null;
  const signature = JSON.stringify([device, selection, mode, vlans, enabled]);
  const invalidate = () => { setPreview(undefined); setError(""); };
  const makePreview = () => {
    invalidate();
    try {
      const values = vlans.split(",").map(value => value.trim());
      if (mode && values.some(value => !/^\d{1,4}$/.test(value)))
        throw new Error(t("Saisissez des numéros de VLAN séparés par des virgules.", "Enter comma-separated VLAN numbers."));
      const change: BulkPortChange = { selection };
      if (mode === "access") {
        if (values.length !== 1) throw new Error(t("Un port access utilise un seul VLAN.", "An access port uses one VLAN."));
        change.mode = mode;
        change.accessVlan = Number(values[0]);
      } else if (mode === "trunk") {
        change.mode = mode;
        change.trunkVlans = values.map(Number);
      }
      if (enabled) change.enabled = enabled === "yes";
      const result = previewBulkPorts(device, change);
      setPreview({ ...result, signature });
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      const messages: Record<string, string> = {
        "Unsupported switch.": t("Switch non pris en charge.", message),
        "Choose at least one change.": t("Choisissez au moins une modification.", message),
        "Choose VLANs for the selected mode.": t("Choisissez les VLAN du mode sélectionné.", message),
        "Select distinct, defined VLANs.": t("Choisissez des VLAN définis et distincts.", message),
      };
      const protectedName = message.startsWith("Protected port: ") ? message.slice(16) : "";
      const result = messages[message] ?? (protectedName
        ? t("Port protégé : ", "Protected port: ") + protectedName
        : reason instanceof QuickSwitchError ? (lang === "fr" ? reason.french : reason.message) : message);
      setError(result);
    }
  };
  return <section className="bulk-port-editor">
    <p>{t("Sélectionnez des positions dans la liste des ports. Les autres paramètres restent inchangés.", "Select positions in the port list. Other settings remain unchanged.")}</p>
    <label>{t("Positions des ports", "Port positions")}
      <input value={selection} placeholder="1-4,6" onChange={event => { invalidate(); setSelection(event.target.value); }} />
    </label>
    <label>{t("Mode et VLAN", "Mode and VLAN")}
      <select value={mode} onChange={event => { invalidate(); setMode(event.target.value as typeof mode); }}>
        <option value="">{t("Conserver", "Keep current")}</option>
        <option value="access">Access</option><option value="trunk">Trunk</option>
      </select>
    </label>
    {mode && <label>{mode === "access" ? "VLAN" : t("VLAN autorisés", "Allowed VLANs")}
      <input value={vlans} placeholder={mode === "access" ? "10" : "1,10,20"} onChange={event => { invalidate(); setVlans(event.target.value); }} />
      <small>{t("VLAN définis", "Defined VLANs")} : {[1, ...device.vlans.map(v => v.id).filter(id => id !== 1)].join(", ")}</small>
    </label>}
    <label>{t("État administratif", "Administrative state")}
      <select value={enabled} onChange={event => { invalidate(); setEnabled(event.target.value as typeof enabled); }}>
        <option value="">{t("Conserver", "Keep current")}</option>
        <option value="yes">{t("Activer", "Enable")}</option>
        <option value="no">{t("Désactiver", "Disable")}</option>
      </select>
    </label>
    <button type="button" onClick={makePreview}>{t("Prévisualiser", "Preview")}</button>
    {error && <p role="alert">{error}</p>}
    {preview && preview.signature === signature && <div>
      <p>{t("Ports modifiés", "Changed ports")} ({preview.changed.length})</p>
      {preview.changed.some(name => connectedPorts.includes(name)) && <p role="alert">{t("Ports reliés affectés", "Affected connected ports")} : {preview.changed.filter(name => connectedPorts.includes(name)).join(", ")}</p>}
      {preview.changed.length ? <ul>{preview.changed.map(name => {
        const before = device.ports.find(port => port.name === name)!;
        const after = preview.ports.find(port => port.name === name)!;
        const describe = (port: Port) => `${port.mode} · ${port.mode === "trunk" ? port.allowedVlans : port.vlan} · ${port.enabled ? t("actif", "enabled") : t("inactif", "disabled")}`;
        return <li key={name}><strong>{name}</strong> · {describe(before)} → {describe(after)}</li>;
      })}</ul> : <p>{t("Aucun changement", "No changes")}</p>}
      <button type="button" disabled={!preview.changed.length} onClick={() => {
        if (preview.signature !== signature) return;
        onApply(preview.ports);
        invalidate();
      }}>{t("Appliquer au projet", "Apply to project")}</button>
    </div>}
  </section>;
}
