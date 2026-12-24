import { useEffect, useState } from "react";
import {
  addEdge,
  Background,
  ConnectionMode,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  Cable,
  Check,
  ChevronRight,
  Code2,
  Download,
  Layers,
  Monitor,
  Network,
  Plus,
  Router,
  Server,
  Trash2,
  X,
} from "lucide-react";
import "@xyflow/react/dist/style.css";
import "./App.css";
import {
  allocateSubnets,
  type Configuration,
  type Device,
  type DeviceKind,
  type Port,
} from "./network/model";
import { vendors } from "./vendors";

type NetworkNode = Node<Device, "device">;
type Topology = { nodes: NetworkNode[]; edges: Edge[] };
const storageKey = "network-slicing-studio-v1";
const kinds = {
  switch: { name: "Switch L2", icon: Server },
  router: { name: "Routeur", icon: Router },
  pc: { name: "Poste client", icon: Monitor },
};
const makeNode = (
  id: string,
  kind: DeviceKind,
  hostname: string,
  x: number,
  y: number,
  vendor = "cisco",
): NetworkNode => ({
  id,
  type: "device",
  position: { x, y },
  data: vendors[vendor].createDevice(kind, hostname),
});
function initialTopology(): Topology {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) return JSON.parse(saved) as Topology;
  } catch {
    /* Start with the example if saved data is unreadable. */
  }
  const router = makeNode("router-1", "router", "R1", 0, 100);
  const sw = makeNode("switch-1", "switch", "SW1", 250, 100);
  const pc = makeNode("pc-1", "pc", "PC1", 500, 100);
  router.data.ports[0].address = "192.168.10.1";
  router.data.ports[0].enabled = true;
  sw.data.vlans = [{ id: 10, name: "USERS" }];
  for (const p of sw.data.ports.slice(0, 2)) {
    p.vlan = 10;
    p.enabled = true;
  }
  pc.data.ports[0].address = "192.168.10.2";
  pc.data.ports[0].enabled = true;
  return {
    nodes: [router, sw, pc],
    edges: [
      {
        id: "link-1",
        source: router.id,
        sourceHandle: router.data.ports[0].name,
        target: sw.id,
        targetHandle: sw.data.ports[0].name,
      },
      {
        id: "link-2",
        source: sw.id,
        sourceHandle: sw.data.ports[1].name,
        target: pc.id,
        targetHandle: pc.data.ports[0].name,
      },
    ],
  };
}
function DeviceNode({ data, selected }: NodeProps<NetworkNode>) {
  const Icon = kinds[data.kind].icon;
  return (
    <div className={`device-node ${selected ? "selected" : ""}`}>
      <div className="device-title">
        <span className={`device-icon ${data.kind}`}>
          <Icon size={22} />
        </span>
        <div>
          <strong>{data.hostname}</strong>
          <small>{kinds[data.kind].name}</small>
        </div>
      </div>
      <div className="ports">
        {data.ports.map((p, index) => (
          <div className="port-slot" key={p.name} title={p.name}>
            <Handle
              type="source"
              id={p.name}
              position={Position.Bottom}
              style={{
                left: `${((index + 0.5) * 100) / data.ports.length}%`,
                background: p.enabled ? "#229568" : "#9a9fa8",
              }}
            />
            <span>{index + 1}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
const nodeTypes = { device: DeviceNode };
function download(filename: string, contents: string) {
  const url = URL.createObjectURL(
    new Blob([contents], { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function App() {
  const [initial] = useState(initialTopology);
  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [portIndex, setPortIndex] = useState(0);
  const [dialog, setDialog] = useState<"scripts" | "vlsm" | null>(null);
  const [configs, setConfigs] = useState<Configuration[]>([]);
  const [configIndex, setConfigIndex] = useState(0);
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState(false);
  const [address, setAddress] = useState("192.168.1.0");
  const [prefix, setPrefix] = useState(24);
  const [groups, setGroups] = useState("100, 50, 20");
  const [subnets, setSubnets] = useState<ReturnType<typeof allocateSubnets>>(
    [],
  );
  const selected = nodes.find((node) => node.id === selectedId);
  const selectedPort = selected?.data.ports[portIndex];
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ nodes, edges }));
    } catch {
      /* unavailable storage */
    }
  }, [nodes, edges]);
  function selectNode(node: NetworkNode) {
    setSelectedId(node.id);
    setPortIndex(0);
    setError("");
  }
  function updateDevice(patch: Partial<Device>) {
    setNodes((current) =>
      current.map((node) =>
        node.id === selectedId
          ? { ...node, data: { ...node.data, ...patch } }
          : node,
      ),
    );
  }
  function updatePort(patch: Partial<Port>) {
    if (selected)
      updateDevice({
        ports: selected.data.ports.map((port, index) =>
          index === portIndex ? { ...port, ...patch } : port,
        ),
      });
  }
  function addDevice(kind: DeviceKind, vendor: string) {
    const namePrefix = { switch: "SW", router: "R", pc: "PC" }[kind];
    let index = 1;
    while (nodes.some((node) => node.data.hostname === `${namePrefix}${index}`))
      index++;
    const node = makeNode(
      crypto.randomUUID(),
      kind,
      `${namePrefix}${index}`,
      80 + (nodes.length % 3) * 190,
      80 + Math.floor(nodes.length / 3) * 140,
      vendor,
    );
    setNodes((current) => [...current, node]);
    selectNode(node);
  }
  function validConnection(connection: Connection | Edge) {
    if (
      connection.source === connection.target ||
      !connection.sourceHandle ||
      !connection.targetHandle
    )
      return false;
    const occupied = (node: string, handle: string) =>
      edges.some(
        (edge) =>
          (edge.source === node && edge.sourceHandle === handle) ||
          (edge.target === node && edge.targetHandle === handle),
      );
    return (
      !occupied(connection.source, connection.sourceHandle) &&
      !occupied(connection.target, connection.targetHandle)
    );
  }
  function connect(connection: Connection) {
    if (!validConnection(connection)) return;
    setEdges((current) => addEdge(connection, current));
    setNodes((current) =>
      current.map((node) => {
        const handle =
          node.id === connection.source
            ? connection.sourceHandle
            : node.id === connection.target
              ? connection.targetHandle
              : null;
        if (!handle) return node;
        return {
          ...node,
          data: {
            ...node.data,
            ports: node.data.ports.map((port) =>
              port.name === handle ? { ...port, enabled: true } : port,
            ),
          },
        };
      }),
    );
  }
  function removeDevice() {
    setNodes((current) => current.filter((node) => node.id !== selectedId));
    setEdges((current) =>
      current.filter(
        (edge) => edge.source !== selectedId && edge.target !== selectedId,
      ),
    );
    setSelectedId(null);
  }
  function generate() {
    try {
      const devices = nodes.filter((node) => node.data.kind !== "pc");
      if (!devices.length) throw new Error("Ajoutez un routeur ou un switch.");
      if (
        new Set(devices.map((node) => node.data.hostname.toLowerCase()))
          .size !== devices.length
      )
        throw new Error("Les noms des équipements doivent être uniques.");
      setConfigs(
        devices.map((node) => vendors[node.data.vendor].generate(node.data)),
      );
      setConfigIndex(0);
      setCopyStatus(false);
      setError("");
      setDialog("scripts");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function calculate() {
    setError("");
    setSubnets([]);
    try {
      setSubnets(
        allocateSubnets(
          address,
          prefix,
          groups
            .split(",")
            .map((value) => (value.trim() ? Number(value) : NaN)),
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="studio">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <Network size={24} />
          </div>
          <div>
            <strong>Network Studio</strong>
            <small>Network-Slicing</small>
          </div>
        </div>
        <div className="top-actions">
          <button
            className="secondary"
            onClick={() => {
              setError("");
              setDialog("vlsm");
            }}
          >
            <Layers size={17} /> <span>VLSM</span>
          </button>
          <button
            className="secondary"
            onClick={() =>
              download(
                "topologie.json",
                JSON.stringify({ nodes, edges }, null, 2),
              )
            }
          >
            <Download size={17} />
            <span>Exporter</span>
          </button>
          <button className="primary" onClick={generate}>
            <Code2 size={18} />
            <span>Générer les scripts</span>
          </button>
        </div>
      </header>
      <div className="workspace">
        <aside className="catalog">
          <div className="panel-heading">
            <h2>Équipements</h2>
            <span className="muted">Catalogue</span>
          </div>
          {Object.values(vendors).map((vendor) => (
            <div key={vendor.id}>
              <div className="vendor-label">
                <span className="green-dot" /> {vendor.name}
              </div>
              <div className="catalog-list">
                {vendor.deviceKinds.map((kind) => {
                  const { name, icon: Icon } = kinds[kind];
                  return (
                    <button
                      className="catalog-item"
                      key={kind}
                      onClick={() => addDevice(kind, vendor.id)}
                    >
                      <span className={`device-icon ${kind}`}>
                        <Icon size={21} />
                      </span>
                      <span>
                        {name}
                        <small>
                          {kind === "pc" ? "Terminal" : vendor.name}
                        </small>
                      </span>
                      <Plus size={16} />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="catalog-help">
            <Cable size={17} />
            <p>
              Ajoutez un équipement, puis reliez deux ports sur la topologie.
            </p>
          </div>
        </aside>
        <main className="canvas">
          <div className="canvas-header">
            <div>
              <h1>Topologie réseau</h1>
              <p>
                {nodes.length} équipements · {edges.length} liaisons
              </p>
            </div>
            <span className="saved">
              <Check size={15} /> Sauvegarde locale
            </span>
          </div>
          <div className="flow">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={connect}
              isValidConnection={validConnection}
              connectionMode={ConnectionMode.Loose}
              onNodeClick={(_, node) => selectNode(node)}
              onPaneClick={() => setSelectedId(null)}
              defaultEdgeOptions={{
                type: "default",
                style: { stroke: "#7891ad", strokeWidth: 2 },
              }}
              fitView
              minZoom={0.3}
              maxZoom={2}
            >
              <Background color="#d2dbe5" gap={22} />
              <Controls />
              <MiniMap pannable zoomable nodeColor="#6b8eb2" />
            </ReactFlow>
          </div>
          {error && !dialog && (
            <div role="alert" className="error canvas-error">
              {error}
              <button onClick={() => setError("")} aria-label="Fermer">
                <X size={16} />
              </button>
            </div>
          )}
        </main>
        <aside className="inspector">
          <div className="panel-heading">
            <h2>Configuration</h2>
            <span className="muted">Propriétés</span>
          </div>
          {selected && selectedPort ? (
            <div className="inspector-content">
              <div className="selected-device">
                <span className={`device-icon ${selected.data.kind}`}>
                  <Network size={19} />
                </span>
                <div>
                  <strong>{selected.data.hostname}</strong>
                  <small>{kinds[selected.data.kind].name}</small>
                </div>
              </div>
              <label>
                Nom d’équipement
                <input
                  value={selected.data.hostname}
                  onChange={(e) => updateDevice({ hostname: e.target.value })}
                />
              </label>
              {selected.data.kind === "switch" && (
                <section>
                  <h3>VLAN</h3>
                  {selected.data.vlans.map((vlan, index) => (
                    <div className="vlan-row" key={index}>
                      <input
                        aria-label="Identifiant VLAN"
                        type="number"
                        min="2"
                        max="4094"
                        value={vlan.id}
                        onChange={(e) =>
                          updateDevice({
                            vlans: selected.data.vlans.map((v, i) =>
                              i === index
                                ? { ...v, id: Number(e.target.value) }
                                : v,
                            ),
                          })
                        }
                      />
                      <input
                        aria-label="Nom VLAN"
                        value={vlan.name}
                        onChange={(e) =>
                          updateDevice({
                            vlans: selected.data.vlans.map((v, i) =>
                              i === index ? { ...v, name: e.target.value } : v,
                            ),
                          })
                        }
                      />
                      <button
                        className="icon-button"
                        aria-label="Supprimer VLAN"
                        onClick={() =>
                          updateDevice({
                            vlans: selected.data.vlans.filter(
                              (_, i) => i !== index,
                            ),
                          })
                        }
                      >
                        <X size={16} />
                      </button>
                    </div>
                  ))}
                  <button
                    className="secondary full"
                    onClick={() => {
                      let id = 10;
                      while (selected.data.vlans.some((v) => v.id === id)) id++;
                      updateDevice({
                        vlans: [
                          ...selected.data.vlans,
                          { id, name: `VLAN${id}` },
                        ],
                      });
                    }}
                  >
                    <Plus size={15} /> Ajouter un VLAN
                  </button>
                </section>
              )}
              <section>
                <h3>Interfaces</h3>
                <label>
                  Port
                  <select
                    value={portIndex}
                    onChange={(e) => setPortIndex(Number(e.target.value))}
                  >
                    {selected.data.ports.map((port, i) => (
                      <option value={i} key={port.name}>
                        {port.name}
                      </option>
                    ))}
                  </select>
                </label>
                {selected.data.kind === "switch" ? (
                  <>
                    <label>
                      Mode
                      <select
                        value={selectedPort.mode}
                        onChange={(e) =>
                          updatePort({ mode: e.target.value as Port["mode"] })
                        }
                      >
                        <option value="access">Access</option>
                        <option value="trunk">Trunk</option>
                      </select>
                    </label>
                    {selectedPort.mode === "access" ? (
                      <label>
                        VLAN access
                        <select
                          value={selectedPort.vlan}
                          onChange={(e) =>
                            updatePort({ vlan: Number(e.target.value) })
                          }
                        >
                          <option value={1}>1 — Default</option>
                          {selected.data.vlans.map((v, i) => (
                            <option key={i} value={v.id}>
                              {v.id} — {v.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <label>
                        VLAN autorisés
                        <input
                          value={selectedPort.allowedVlans}
                          onChange={(e) =>
                            updatePort({ allowedVlans: e.target.value })
                          }
                          placeholder="1,10,20"
                        />
                      </label>
                    )}
                  </>
                ) : (
                  <>
                    <label>
                      Adresse IPv4
                      <input
                        value={selectedPort.address}
                        onChange={(e) =>
                          updatePort({ address: e.target.value })
                        }
                        placeholder="192.168.1.1"
                      />
                    </label>
                    <label>
                      Préfixe CIDR
                      <input
                        type="number"
                        min="0"
                        max="32"
                        value={selectedPort.prefix}
                        onChange={(e) =>
                          updatePort({ prefix: Number(e.target.value) })
                        }
                      />
                    </label>
                  </>
                )}
                <label className="check">
                  <input
                    type="checkbox"
                    checked={selectedPort.enabled}
                    onChange={(e) => updatePort({ enabled: e.target.checked })}
                  />{" "}
                  Interface activée
                </label>
              </section>
              <button className="danger full" onClick={removeDevice}>
                <Trash2 size={16} /> Supprimer l’équipement
              </button>
            </div>
          ) : (
            <div className="empty">
              <ChevronRight size={26} />
              <p>Sélectionnez un équipement pour modifier ses propriétés.</p>
            </div>
          )}
        </aside>
      </div>
      <footer>
        <span>
          <span className="green-dot" /> Studio local
        </span>
        <span>IPv4 · Cisco IOS / IOS XE</span>
      </footer>
      {dialog && (
        <div
          className="overlay"
          onClick={() => {
            setDialog(null);
            setError("");
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={
              dialog === "scripts" ? "Configurations Cisco" : "Calculateur VLSM"
            }
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>
                {dialog === "scripts"
                  ? "Configurations Cisco"
                  : "Calculateur VLSM"}
              </h2>
              <button
                className="icon-button"
                aria-label="Fermer"
                onClick={() => {
                  setDialog(null);
                  setError("");
                }}
              >
                <X size={21} />
              </button>
            </div>
            {dialog === "scripts" ? (
              <>
                <div className="script-tabs">
                  {configs.map((config, index) => (
                    <button
                      key={config.filename}
                      className={index === configIndex ? "active" : ""}
                      onClick={() => {
                        setConfigIndex(index);
                        setCopyStatus(false);
                      }}
                    >
                      {config.filename}
                    </button>
                  ))}
                </div>
                <pre>{configs[configIndex]?.text}</pre>
                <div className="modal-actions">
                  <button
                    className="secondary"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          configs[configIndex].text,
                        );
                        setCopyStatus(true);
                      } catch {
                        setError("Copie impossible dans ce navigateur.");
                      }
                    }}
                  >
                    {copyStatus ? "Copié" : "Copier"}
                  </button>
                  <button
                    className="primary"
                    onClick={() =>
                      download(
                        configs[configIndex].filename,
                        configs[configIndex].text,
                      )
                    }
                  >
                    <Download size={16} /> Télécharger
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="vlsm-form">
                  <label>
                    Adresse réseau
                    <input
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                    />
                  </label>
                  <label>
                    CIDR
                    <input
                      type="number"
                      value={prefix}
                      onChange={(e) => setPrefix(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    Tailles des groupes
                    <input
                      value={groups}
                      onChange={(e) => setGroups(e.target.value)}
                    />
                  </label>
                </div>
                <button className="primary" onClick={calculate}>
                  Calculer
                </button>
                {subnets.length > 0 && (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Hôtes</th>
                          <th>Réseau</th>
                          <th>Premier hôte</th>
                          <th>Dernier hôte</th>
                          <th>Broadcast</th>
                        </tr>
                      </thead>
                      <tbody>
                        {subnets.map((s) => (
                          <tr key={s.network}>
                            <td>{s.hosts}</td>
                            <td>
                              {s.network}/{s.prefix}
                            </td>
                            <td>{s.first}</td>
                            <td>{s.last}</td>
                            <td>{s.broadcast}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
export default App;
