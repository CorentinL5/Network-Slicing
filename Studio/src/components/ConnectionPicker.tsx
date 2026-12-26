import { useState } from "react";
import type { Connection, Edge } from "@xyflow/react";
import type { NetworkNode } from "../network/projects";
import { useLanguage } from "../i18n/Language";

export function ConnectionPicker({ nodes, edges, onConnect, initialSource }: {
  initialSource?: string;
  nodes: NetworkNode[];
  edges: Edge[];
  onConnect: (connection: Connection) => void;
}) {
  const { t } = useLanguage();
  const [source, setSource] = useState(initialSource ?? "");
  const [sourceHandle, setSourceHandle] = useState("");
  const [target, setTarget] = useState("");
  const [targetHandle, setTargetHandle] = useState("");
  function freePorts(id: string) {
    return nodes.find(node => node.id === id)?.data.ports.filter(port =>
      !edges.some(edge =>
        (edge.source === id && edge.sourceHandle === port.name) ||
        (edge.target === id && edge.targetHandle === port.name)
      )
    ) ?? [];
  }
  const sources = nodes.filter(node => freePorts(node.id).length > 0);
  const ready = source !== target && freePorts(source).some(port => port.name === sourceHandle) &&
    freePorts(target).some(port => port.name === targetHandle);
  return <div className="connection-picker">
    <p>{t("Choisissez les deux équipements et un port libre sur chacun.")}</p>
    <label>{t("Équipement A")}
      <select value={source} onChange={event => {
        setSource(event.target.value); setSourceHandle("");
        if (event.target.value === target) { setTarget(""); setTargetHandle(""); }
      }}>
        <option value="">{t("Choisir")}</option>
        {sources.map(node => <option key={node.id} value={node.id}>{node.data.hostname}</option>)}
      </select>
    </label>
    <label>{t("Port A")}
      <select value={sourceHandle} disabled={!source} onChange={event => setSourceHandle(event.target.value)}>
        <option value="">{t("Choisir")}</option>
        {freePorts(source).map(port => <option key={port.name}>{port.name}</option>)}
      </select>
    </label>
    <label>{t("Équipement B")}
      <select value={target} onChange={event => { setTarget(event.target.value); setTargetHandle(""); }}>
        <option value="">{t("Choisir")}</option>
        {sources.filter(node => node.id !== source).map(node => <option key={node.id} value={node.id}>{node.data.hostname}</option>)}
      </select>
    </label>
    <label>{t("Port B")}
      <select value={targetHandle} disabled={!target} onChange={event => setTargetHandle(event.target.value)}>
        <option value="">{t("Choisir")}</option>
        {freePorts(target).map(port => <option key={port.name}>{port.name}</option>)}
      </select>
    </label>
    {sources.length < 2 && <p className="muted">{t("Deux équipements avec des ports libres sont nécessaires.")}</p>}
    <button className="primary" disabled={!ready} onClick={() => onConnect({ source, sourceHandle, target, targetHandle })}>{t("Créer la liaison")}</button>
  </div>;
}
