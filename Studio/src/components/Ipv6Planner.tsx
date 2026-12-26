import { useLanguage } from "../i18n/Language";
import { useState } from "react";
import type { Topology } from "../network/projects.ts";
import { allocateIpv664, formatIpv6, ipv6Inventory, parseIpv6Cidr } from "../network/ipv6.ts";
import { simulateIpv6 } from "../network/simulation.ts";

/** IPv6 planning uses the existing per-port IPv6 field. */
export function Ipv6Planner({ topology, onChange }: { topology: Topology; onChange: (value: Topology) => void }) {
  const { t } = useLanguage();
  const [parent, setParent] = useState("2001:db8:1200::/48");
  const [index, setIndex] = useState("0");
  const [selected, setSelected] = useState("");
  const [cidr, setCidr] = useState("");
  const [target, setTarget] = useState("");
  const [message, setMessage] = useState("");
  const ports = topology.nodes.flatMap(node => node.data.ports.map(port => ({
    key: JSON.stringify([node.id, port.name]), nodeId: node.id, port: port.name,
    label: node.data.hostname + " · " + port.name, cidr: port.ipv6 ?? "",
  })));
  const current = ports.find(port => port.key === selected);
  const inventory = ipv6Inventory(topology);
  let allocation = "";
  let allocationError = "";
  try { allocation = allocateIpv664(parent, index); }
  catch (error) { allocationError = (error as Error).message; }
  const save = (value: string) => {
    if (!current) return;
    try {
      if (value) {
        const { address } = parseIpv6Cidr(value);
        if (address === 0n || (address >> 120n) === 255n) throw new Error("Une interface exige une adresse unicast utilisable.");
      }
      onChange({ ...topology, nodes: topology.nodes.map(node => node.id !== current.nodeId ? node : {
        ...node, data: { ...node.data, ports: node.data.ports.map(port => port.name !== current.port ? port : { ...port, ipv6: value || undefined, ...(value ? {} : { ipv6Gateway: undefined }) }) },
      }) });
      setCidr(value);
      setMessage("Adresse enregistrée dans le projet.");
    } catch (error) { setMessage((error as Error).message); }
  };
  return <section className="ipv6-planner">
    <h3>{t("Planification IPv6")}</h3>
    <p>{t("Calculez un sous-réseau /64, puis attribuez une adresse à une interface. Les modifications restent dans le projet.")}</p>
    <label>{t("Préfixe parent")} <input value={parent} onChange={event => setParent(event.target.value)} /></label>
    <label>{t("Index du /64, à partir de 0")} <input value={index} onChange={event => setIndex(event.target.value)} /></label>
    <p>{allocation ? t("Sous-réseau calculé") + " : " + allocation : allocationError}</p>
    <label>{t("Interface")} <select value={current?.key ?? ""} onChange={event => {
      const port = ports.find(item => item.key === event.target.value);
      setSelected(event.target.value); setCidr(port?.cidr ?? ""); setMessage("");
    }}><option value="">{t("Choisir une interface")}</option>{ports.map(port => <option key={port.key} value={port.key}>{port.label}</option>)}</select></label>
    <button disabled={!current || !allocation} onClick={() => {
      const network = parseIpv6Cidr(allocation).network;
      setCidr(formatIpv6(network + 1n) + "/64");
      setMessage("Adresse préparée. Vérifiez-la avant de l’enregistrer.");
    }}>{t("Préparer la première adresse du /64")}</button>
    <label>{t("Adresse et préfixe")} <input value={cidr} onChange={event => setCidr(event.target.value)} placeholder="2001:db8::1/64" /></label>
    <button disabled={!current} onClick={() => save(cidr.trim())}>{t("Enregistrer l’adresse")}</button>
    <button disabled={!current} onClick={() => save("")}>{t("Retirer l’adresse")}</button>
    <p role="status">{message}</p>
    <h4>{t("Inventaire")}</h4>
    {inventory.length ? <ul>{inventory.map(entry => <li key={JSON.stringify([entry.nodeId, entry.port])}>
      {entry.device} · {entry.port} · {entry.cidr} {entry.enabled ? "" : "(désactivée)"} {entry.error ?? (entry.duplicate ? "Doublon avec " + entry.duplicate : entry.network)} {entry.linkLocal ? "(portée locale au lien)" : ""}
    </li>)}</ul> : <p>{t("Aucune adresse IPv6.")}</p>}
    <h4>{t("Vérifier un chemin IPv6")}</h4>
    <label>{t("Adresse cible")} <input value={target} onChange={event => setTarget(event.target.value)} placeholder="2001:db8::2" /></label>
    <button disabled={!current || !target.trim()} onClick={() => {
      if (!current) return;
      const result = simulateIpv6(topology, current.nodeId, current.port, target);
      setMessage(result.message + (result.path.length ? " · " + result.path.join(" → ") : ""));
    }}>{t("Vérifier depuis l’interface choisie")}</button>
    <p>{t("Le contrôle utilise les liens, VLAN et routes statiques IPv6 Cisco du projet. Les annonces de routeur, DHCPv6 et les politiques IPv6 restent à vérifier séparément.")}</p>
  </section>;
}
