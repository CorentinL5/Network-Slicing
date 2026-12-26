import { useState } from "react";
import { useLanguage } from "../i18n/Language";
import type { Topology } from "../network/projects";
import { snapshotTopology } from "../network/projects";
import { sitesOf, siteFor } from "../network/audit";
import { resizeTopologyDevice, setDeclaredPortMedia } from "../network/portResize";
import { removeCanvasSelection } from "../network/canvasOperations";
import { Modal } from "./Modal";
import { DeviceEditor } from "./DeviceEditor";

export function DeviceEditorDialog({ topology, id, initialPort, close, save }: {
  topology: Topology; id: string; initialPort?: string; close: () => void; save: (topology: Topology) => void;
}) {
  const { language } = useLanguage();
  const t = (fr: string, en: string) => language === "fr" ? fr : en;
  const [draft, setDraft] = useState(() => snapshotTopology(topology));
  const [confirm, setConfirm] = useState<"discard" | "delete" | null>(null);
  const node = draft.nodes.find(item => item.id === id);
  if (!node) return null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(snapshotTopology(topology));
  function requestClose() { if (dirty) setConfirm("discard"); else close(); }
  return <Modal title={`${t("Configurer", "Configure")} ${node.data.hostname}`} close={requestClose} wide>
    <DeviceEditor key={id} device={node.data} originalDevice={topology.nodes.find(item => item.id === id)?.data} initialPort={initialPort} sites={sitesOf(draft)} siteId={siteFor(draft, node.data).id}
      plan={draft.plan ?? []} occupied={draft.nodes.flatMap(item => [item.data.management?.address ?? "", ...item.data.ports.flatMap(port => [port.address, ...(port.subinterfaces ?? []).map(sub => sub.address)])])}
      connectedPorts={draft.edges.flatMap(edge => [...(edge.source === id && edge.sourceHandle ? [edge.sourceHandle] : []), ...(edge.target === id && edge.targetHandle ? [edge.targetHandle] : [])])}
      change={patch => setDraft(current => ({ ...current, nodes: current.nodes.map(item => item.id === id ? { ...item, data: { ...item.data, ...patch } } : item) }))}
      onResize={(count, uplinks, type) => setDraft(resizeTopologyDevice(draft, id, count, uplinks, type))}
      mediaProfiles={(draft.physical?.ports ?? []).filter(profile => profile.nodeId === id)}
      onMedia={(port, media) => setDraft(setDeclaredPortMedia(draft, id, port, media))}
      onRemove={() => setConfirm("delete")}/>
    <div className="device-save-bar">
      {confirm ? <><span role="alert">{confirm === "delete" ? t("Supprimer cet équipement et ses liaisons ?", "Delete this device and its links?") : t("Abandonner les modifications ?", "Discard changes?")}</span><button className="secondary" onClick={() => setConfirm(null)}>{t("Continuer l’édition", "Keep editing")}</button><button className="danger" onClick={() => { if (confirm === "delete") save(removeCanvasSelection(topology, [id])); close(); }}>{t("Confirmer", "Confirm")}</button></> : <><span role="status">{dirty ? t("Modifications non enregistrées", "Unsaved changes") : t("Configuration enregistrée", "Saved configuration")}</span><button className="secondary" onClick={requestClose}>{t("Annuler", "Cancel")}</button><button className="primary" disabled={!dirty} onClick={() => { save(draft); close(); }}>{t("Enregistrer", "Save")}</button></>}
    </div>
  </Modal>;
}
