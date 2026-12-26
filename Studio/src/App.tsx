import { useState, useRef, useEffect, useMemo, lazy, Suspense, Component, type ReactNode, type DragEvent } from "react";
import { version } from "../package.json";
import {
  addEdge,
  Background,
  ConnectionMode,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useUpdateNodeInternals,
  type Connection,
  type Edge,
  type EdgeChangeset,
  type NodeChangeset,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import {
  Cable,
  Code2,
  Download,
  Monitor,
  Network,
  Plus,
  Router,
  Server,
  Shield,
  Wifi,
  X,
  Undo2,
  Redo2,
  LayoutGrid,
  Search,
  ShieldCheck,
  HardDrive,
  Menu, Moon, Sun, Copy, Trash2, AlignStartHorizontal, AlignStartVertical, Settings2, MousePointer2,
} from "lucide-react";
import {
  prepareDeployment,
} from "./network/configurations";
import "@xyflow/react/dist/style.css";
import "./App.css";
import "./components/DeviceNode.css";
import { duplicateCanvasSelection, removeCanvasSelection, alignCanvasSelection, distributeCanvasSelection, snapCanvasPosition } from "./network/canvasOperations";
import {
  allocateSubnets,
  type Configuration,
  type Device,
  type DeviceKind,
} from "./network/model";
import {
  diagnose,
  listDhcpLeases,
  simulateFlow,
  type FlowProbe,
  simulateLinkFailure,
  type SimulationResult,
} from "./network/simulation";
import { IpamInventoryPanel } from "./IpamInventory";
import { PhysicalRackPanel } from "./components/PhysicalRackPanel";
import { prunePhysical } from "./network/physical";
import { MonitorPanel } from "./components/MonitorPanel";
import { escapeCsvCell } from "./network/ipam";
import { loadLabEvidence } from "./network/labEvidence";
import { DeploymentPreparation } from "./components/DeploymentPreparation";
import { interventionBlockers, type QualificationMode, type TestEvidence } from "./network/qualification";
import { projectRevision } from "./network/revision";
import { cloudConfigured, initializeCloud } from "./network/cloud";

import {
  type Topology,
  type NetworkNode,
  type Project,
  type ProjectStore,
  type PlannedSubnet,
  addProject,
  duplicateProject,
  createHistory,
  loadProjectStore,
  isReadableProjectStore,
  serializeProjectStore,
  exportProject,
  importProject,
  layoutTopology,
  snapshotTopology,
  recordHistory,
  undoHistory,
  redoHistory,
} from "./network/projects";
import { ProjectLibrary } from "./components/ProjectLibrary";
import { moveProject } from "./network/projectLibrary";
import { Modal } from "./components/Modal";
import { SiteManager } from "./components/SiteManager";
import { ProjectWizard } from "./components/ProjectWizard";
import { TechnologyGuide } from "./components/TechnologyGuide";
import { auditTopology, sitesOf, siteFor } from "./network/audit";
import { vendors } from "./vendors";
import { LanguageSelector, useLanguage } from "./i18n/Language";
import { FlowPolicyPanel } from "./components/FlowPolicyPanel";
import { AcceptancePanel } from "./components/AcceptancePanel";
import { Ipv6Planner } from "./components/Ipv6Planner";
import { MaterialBudget } from "./components/MaterialBudget";
import { ConnectionPicker } from "./components/ConnectionPicker";
import { InventoryExport } from "./components/InventoryExport";
import { QuickSwitch } from "./components/QuickSwitch";
import { StageActions, CommandPalette, ProjectMenuActions } from "./components/WorkspaceActions";
import { stages, isProjectAction, type Stage, type ActionId, type ProjectActionId, type Availability } from "./network/workspaceActions";

const CloudProjects = lazy(() => import("./components/CloudProjects").then(module => ({ default: module.CloudProjects })));
const EncryptedBackup = lazy(() => import("./components/EncryptedBackup").then(module => ({ default: module.EncryptedBackup })));
const ReportDialog = lazy(() => import("./components/ReportDialog").then(module => ({ default: module.ReportDialog })));
const SecurityCenter = lazy(() => import("./components/SecurityCenter").then(module => ({ default: module.SecurityCenter })));
const DiagramExport = lazy(() => import("./components/DiagramExport").then(module => ({ default: module.DiagramExport })));
const LabExchange = lazy(() => import("./components/LabExchange").then(module => ({ default: module.LabExchange })));
const NetBoxExchange = lazy(() => import("./components/NetBoxExchange").then(module => ({ default: module.NetBoxExchange })));
const LearningLabs = lazy(() => import("./components/LearningLabs").then(module => ({ default: module.LearningLabs })));
const ProductivityPanel = lazy(() => import("./components/ProductivityPanel").then(module => ({ default: module.ProductivityPanel })));
const DeviceEditorDialog = lazy(() => import("./components/DeviceEditorDialog").then(module => ({ default: module.DeviceEditorDialog })));

class PanelLoadBoundary extends Component<{ children: ReactNode; language: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    const french = this.props.language === "fr";
    return <div className="deferred-panel" role="alert"><p>{french ? "Impossible de charger cet outil. Actualisez la page après avoir sauvegardé votre projet." : "Could not load this tool. Refresh the page after saving your project."}</p><button className="secondary" onClick={() => window.location.reload()}>{french ? "Actualiser" : "Refresh"}</button></div>;
  }
}

function DeferredPanel({ children }: { children: ReactNode }) {
  const { language } = useLanguage();
  return <PanelLoadBoundary language={language}><Suspense fallback={<div className="deferred-panel" role="status">{language === "fr" ? "Chargement de l’outil…" : "Loading tool…"}</div>}>{children}</Suspense></PanelLoadBoundary>
}

const kinds = {
  switch: { name: "Switch L2", icon: Server, prefix: "SW" },
  router: { name: "Routeur", icon: Router, prefix: "R" },
  pc: { name: "Poste client", icon: Monitor, prefix: "PC" },
  firewall: { name: "Pare-feu", icon: Shield, prefix: "FW" },
  ap: { name: "Point d’accès", icon: Wifi, prefix: "AP" },
  server: { name: "Serveur", icon: Server, prefix: "SRV" },
  nas: { name: "NAS", icon: HardDrive, prefix: "NAS" },
};
const storeKey = "network-slicing-studio-v2";
const vlanColor = (id: number) => `hsl(${(id * 137.508) % 360} 58% 45%)`;
const makeNode = (
  id: string,
  kind: DeviceKind,
  hostname: string,
  x: number,
  y: number,
  vendor = "cisco",
  profile?: string,
): NetworkNode => ({
  id,
  type: "device",
  position: { x, y },
  data: vendors[vendor].createDevice(kind, hostname, profile),
});
function example(): Topology {
  const r = makeNode("router-1", "router", "R1", 0, 100),
    sw = makeNode("switch-1", "switch", "SW1", 250, 100),
    pc = makeNode("pc-1", "pc", "PC1", 500, 100);
  Object.assign(r.data.ports[0], { address: "192.168.10.1", enabled: true });
  sw.data.vlans = [{ id: 10, name: "USERS" }];
  for (const p of sw.data.ports.slice(0, 2))
    Object.assign(p, { vlan: 10, enabled: true });
  Object.assign(pc.data.ports[0], {
    address: "192.168.10.2",
    gateway: "192.168.10.1",
    enabled: true,
  });
  return {
    nodes: [r, sw, pc],
    edges: [
      {
        id: "link-1",
        source: r.id,
        sourceHandle: r.data.ports[0].name,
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
function initialStore(): { store: ProjectStore; unreadable: string | null } {
  const fallback = matchMedia("(max-width: 700px)").matches ? layoutTopology(example(), "vertical") : example();
  try {
    const raw = localStorage.getItem(storeKey);
    const legacy = localStorage.getItem("network-slicing-studio-v1");
    return {
      store: loadProjectStore(raw, legacy, fallback),
      unreadable: raw !== null && !isReadableProjectStore(raw) ? raw : null,
    };
  } catch {
    return { store: loadProjectStore(null, null, fallback), unreadable: null };
  }
}

function DeviceNode({ id, data, selected }: NodeProps<NetworkNode>) {
  const { t } = useLanguage();
  const updateNodeInternals = useUpdateNodeInternals();
  const portNames = JSON.stringify(data.ports.map((port) => port.name));
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, portNames, updateNodeInternals]);
  const Icon = kinds[data.kind].icon;
  const grouped = data.ports.length > 10;
  const rowSize = grouped ? 12 : Math.max(1, data.ports.length);
  const rows = Array.from({ length: Math.ceil(data.ports.length / rowSize) }, (_, index) =>
    data.ports.slice(index * rowSize, (index + 1) * rowSize),
  );
  return (
    <div className={`device-node port-card ${grouped ? "port-card-grouped" : ""} ${selected ? "selected" : ""}`}>
      <div className="device-title">
        <span className={`device-icon ${data.kind}`}><Icon size={22} /></span>
        <div>
          <strong>{data.hostname}</strong>
          <small>{t(kinds[data.kind].name)} · {data.model ?? vendors[data.vendor]?.name ?? data.vendor}</small>
          {typeof data.siteLabel === "string" && <small className="device-site-label">{data.siteLabel}</small>}
        </div>
      </div>
      <div aria-hidden="true" className={`equipment-front ${data.kind}`}>
        <span className="equipment-brand">{data.kind === "pc" ? "CLIENT" : (vendors[data.vendor]?.name.split(" ")[0] ?? data.vendor)}</span>
        <div className="equipment-vents" />
        <span className="equipment-spec">{data.ports.length} P</span>
      </div>
      {grouped && <div className="port-card-count">{data.ports.length} {t("Ports")}</div>}
      <div className="ports port-card-rows">
        {rows.map((row, rowIndex) => (
          <div className="port-card-row" key={rowIndex}>
            {row.map((p, index) => {
              const number = rowIndex * rowSize + index + 1;
              const description = `${p.name} · ${p.mode === "access" ? `VLAN ${p.vlan}` : p.mode === "trunk" ? `Trunk ${p.allowedVlans}` : p.address || t("Routé")}`;
              return (
                <div className="port-slot" key={p.name} title={description}>
                  <button type="button" className={`port-number nodrag nopan ${p.enabled ? "enabled" : "disabled"} ${Array.isArray(data.occupiedPorts) && data.occupiedPorts.includes(p.name) ? "wired" : ""}`} aria-label={description} onClick={event => { event.stopPropagation(); if (typeof data.onEditPort === "function") data.onEditPort(p.name); }}>{number}</button>
                  <Handle type="source" id={p.name} position={Position.Bottom} title={description}
                    style={{ background: !p.enabled ? "#9a9fa8" : p.mode === "access" ? vlanColor(p.vlan) : p.mode === "trunk" ? "#8056b3" : "#229568" }} />
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
const nodeTypes = { device: DeviceNode };
const fitOptions = { padding: "8%" as const, maxZoom: 1.25 };
function download(filename: string, contents: string | Uint8Array) {
  const blob = new Blob(
    [
      typeof contents === "string"
        ? contents
        : Uint8Array.from(contents).buffer,
    ],
    {
      type: filename.endsWith(".zip")
        ? "application/zip"
        : filename.endsWith(".pdf")
          ? "application/pdf"
          : "text/plain;charset=utf-8",
    },
  );
  const url = URL.createObjectURL(blob),
    link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "-") || "network-project";
}
function ensureVendors(project: Project) {
  for (const node of [project.topology, ...(project.versions ?? []).map(version => version.snapshot.topology)].flatMap(topology => topology.nodes)) {
    if (!vendors[node.data.vendor]?.deviceKinds.includes(node.data.kind))
      throw new Error(
        `Profil inconnu : ${node.data.vendor}/${node.data.kind}.`,
      );
  }
}
function App() {
  const { t, language } = useLanguage();
  const [initial] = useState(initialStore);
  const [store, setStore] = useState<ProjectStore>(initial.store),
    [error, setError] = useState(""),
    [storageError, setStorageError] = useState(initial.unreadable !== null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [mobile, setMobile] = useState(() => matchMedia("(max-width: 700px)").matches);
  const [theme, setTheme] = useState<"light" | "dark">(() => { try { return localStorage.getItem("network-studio-theme") === "dark" ? "dark" : "light"; } catch { return "light"; } });
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.setItem("network-studio-theme", theme); } catch { /* optional preference */ } }, [theme]);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setSearchOpen(true);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    const query = matchMedia("(max-width: 700px)");
    const update = () => { setMobile(query.matches); setProjectMenuOpen(false); };
    query.addEventListener("change", update);
    window.addEventListener("resize", update);
    return () => { query.removeEventListener("change", update); window.removeEventListener("resize", update); };
  }, []);
  const [projectDialog, setProjectDialog] = useState<"rename" | "delete" | null>(null);
  const [projectName, setProjectName] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryError, setLibraryError] = useState("");
  const [wizard, setWizard] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [netboxOpen, setNetboxOpen] = useState(false);
  const active =
    store.projects.find((p) => p.id === store.activeProjectId) ??
    store.projects[0];
  useEffect(() => {
    if (!cloudConfigured) return;
    let active = true;
    void initializeCloud().then((session) => {
      if (active && session.callback) setCloudOpen(true);
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (initial.unreadable !== null) return;
    let failed = false;
    try {
      localStorage.setItem(storeKey, serializeProjectStore(store));
    } catch {
      failed = true;
    }
    let active = true;
    queueMicrotask(() => {
      if (active) setStorageError(failed);
    });
    return () => {
      active = false;
    };
  }, [store, initial.unreadable]);
  function updateProject(id: string, patch: Partial<Project>) {
    setStore((current) => ({
      ...current,
      projects: current.projects.map((p) =>
        p.id === id ? { ...p, ...patch } : p,
      ),
    }));
  }
  function newProject() {
    setStore((current) =>
      addProject(current, {
        id: crypto.randomUUID(),
        name: `${t("Projet")} ${current.projects.length + 1}`,
        topology: { nodes: [], edges: [] },
      }),
    );
  }
  function blankProject(): Project {
    return { id: crypto.randomUUID(), name: `${t("Projet")} 1`, topology: { nodes: [], edges: [] } };
  }
  function changeLibrary(update: (current: ProjectStore) => ProjectStore): boolean {
    const next = update(store);
    try {
      if (initial.unreadable !== null) throw new Error("Unreadable local store preserved");
      localStorage.setItem(storeKey, serializeProjectStore(next));
      setStore(next);
      setLibraryError("");
      return true;
    } catch {
      setLibraryError(language === "fr" ? "Stockage local insuffisant ou indisponible. Exportez vos projets avant de libérer de l’espace." : "Local storage is full or unavailable. Export your projects before freeing space.");
      return false;
    }
  }
  async function importFile(file?: File) {
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024)
        throw new Error("Fichier JSON trop volumineux.");
      const project = importProject(await file.text());
      ensureVendors(project);
      setStore((current) => addProject(current, project));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }
  const projectAvailability: Availability = { cloud: { hidden: !cloudConfigured } };
  function runProjectAction(id: ProjectActionId) {
    setProjectMenuOpen(false);
    setSearchOpen(false);
    switch (id) {
      case "new": newProject(); break;
      case "rename": setProjectName(active.name); setProjectDialog("rename"); break;
      case "duplicate":
        if (!changeLibrary(current => duplicateProject(current, active.id, crypto.randomUUID(), `${active.name} (${language === "fr" ? "copie" : "copy"})`)))
          setError(language === "fr" ? "Impossible de dupliquer : stockage local insuffisant." : "Cannot duplicate: insufficient local storage.");
        break;
      case "manage": setLibraryError(""); setLibraryOpen(true); break;
      case "delete": setLibraryError(""); setProjectDialog("delete"); break;
      case "wizard": setWizard(true); break;
      case "quick": setQuickOpen(true); break;
      case "import": inputRef.current?.click(); break;
      case "export": download(`${safeName(active.name)}.json`, exportProject(active)); break;
      case "encrypted-backup": setBackupOpen(true); break;
      case "netbox": setNetboxOpen(true); break;
      case "cloud": if (cloudConfigured) setCloudOpen(true); break;
      case "report": setReportOpen(true); break;
    }
  }
  const projectControls = (
    <div className="project-menu-actions">
      <LanguageSelector />
      <label className="project-menu-switch" htmlFor="projects">{t("Projet actif")}
        <select id="projects" value={active.id} onChange={(e) => {
          setStore(current => ({ ...current, activeProjectId: e.target.value }));
          setError("");
          setProjectMenuOpen(false);
          setSearchOpen(false);
        }}>
          {store.projects.map(p => <option key={p.id} value={p.id}>{p.folder ? `${p.folder} / ` : ""}{p.name}</option>)}
        </select>
      </label>
      <ProjectMenuActions availability={projectAvailability} run={runProjectAction}/>
    </div>
  );
  return (
    <div className="studio">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <Network size={21} strokeWidth={1.7} />
          </div>
          <div>
            <strong>Network Studio</strong>
            <span className="app-version">v{version}</span>
          </div>
        </div>
        <div className="studio-header-actions">
          <button className="secondary search-action-button" aria-label={language === "fr" ? "Rechercher une action" : "Find an action"} onClick={() => setSearchOpen(true)}>
            <Search size={19}/>{!mobile && <><span>{language === "fr" ? "Recherche" : "Search"}</span><kbd>Ctrl K</kbd></>}
          </button>
          <button className="secondary theme-toggle" aria-label={language === "fr" ? "Changer le thème" : "Toggle theme"} title={language === "fr" ? "Changer le thème" : "Toggle theme"} onClick={() => setTheme(theme === "light" ? "dark" : "light")}>{theme === "light" ? <Moon size={18}/> : <Sun size={18}/>}</button>
          <button className="secondary project-menu-button" aria-label={t("Menu du projet")} onClick={() => setProjectMenuOpen(true)}>
            <Menu size={18} />{!mobile && <span>{t("Projet")}</span>}
          </button>
        </div>
        <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => void importFile(e.target.files?.[0])}
          />
      </header>
      {initial.unreadable !== null && <div className="storage-recovery" role="alert"><span>{language === "fr" ? "La sauvegarde locale est illisible. La copie d’origine est conservée ; les modifications de cette session doivent être exportées." : "The local save is unreadable. The original copy is preserved; export changes from this session."}</span><button className="secondary" onClick={() => download("network-studio-recovery.json", initial.unreadable!)}>{language === "fr" ? "Exporter la sauvegarde" : "Export saved data"}</button></div>}
      {error && (
        <div className="error" role="alert">
          {error}
          <button className="icon-button" onClick={() => setError("")}>
            <X size={15} />
          </button>
        </div>
      )}
      <Workspace
        key={active.id}
        project={active}
        mobile={mobile}
        saved={!storageError}
        searchOpen={searchOpen}
        closeSearch={() => setSearchOpen(false)}
        onProjectAction={runProjectAction}
        projectAvailability={projectAvailability}
        onSave={(topology) => updateProject(active.id, { topology })}
        onRename={(name) => updateProject(active.id, { name })}
        onCreateProject={(project) => setStore((current) => addProject(current, { ...project, topology: layoutTopology(project.topology, mobile ? "vertical" : "horizontal") }))}
      />
      {projectMenuOpen && (
        <Modal title={t("Menu du projet")} close={() => setProjectMenuOpen(false)}>
          {projectControls}
        </Modal>
      )}
      {libraryOpen && <ProjectLibrary store={store} close={() => setLibraryOpen(false)} change={changeLibrary} error={libraryError}
        open={id => { setStore(current => ({ ...current, activeProjectId: id })); setLibraryOpen(false); }}
        blank={blankProject} backup={project => download(`${safeName(project.name)}.json`, exportProject(project))} download={download}/>}
      {backupOpen && <Modal title={language === "fr" ? "Sauvegarde chiffrée" : "Encrypted backup"} close={() => setBackupOpen(false)}><DeferredPanel><EncryptedBackup project={active} download={download} restore={project => { ensureVendors(project); if (!changeLibrary(current => addProject(current, { ...project, id: crypto.randomUUID() }))) throw new Error(language === "fr" ? "Impossible d’enregistrer la copie locale." : "Could not save the local copy."); setBackupOpen(false); }}/></DeferredPanel></Modal>}
      {projectDialog === "rename" && <Modal title={language === "fr" ? "Renommer le projet" : "Rename project"} close={() => setProjectDialog(null)}>
        <form className="project-management-form" onSubmit={event => {
          event.preventDefault();
          if (!projectName.trim()) return;
          updateProject(active.id, { name: projectName.trim() });
          setProjectDialog(null);
        }}>
          <label>{language === "fr" ? "Nom du projet" : "Project name"}<input autoFocus value={projectName} onChange={event => setProjectName(event.target.value)} required/></label>
          <button type="submit" className="primary" disabled={!projectName.trim()}>{language === "fr" ? "Enregistrer" : "Save"}</button>
        </form>
      </Modal>}
      {projectDialog === "delete" && <Modal title={language === "fr" ? "Supprimer le projet" : "Delete project"} close={() => setProjectDialog(null)}>
        <div className="project-management-form">
          <p>{language === "fr" ? "Placer le projet local dans la corbeille" : "Move local project to trash"} <strong>{active.name}</strong> ?</p>
          <p>{language === "fr" ? "Vous pourrez le restaurer depuis la bibliothèque de projets." : "You can restore it from the project library."}</p>
          <button className="secondary" onClick={() => download(`${safeName(active.name)}.json`, exportProject(active))}>{language === "fr" ? "Télécharger la sauvegarde" : "Download backup"}</button>
          {libraryError && <p role="alert" className="library-error">{libraryError}</p>}
          <div className="project-management-buttons">
            <button className="secondary" onClick={() => setProjectDialog(null)}>{language === "fr" ? "Annuler" : "Cancel"}</button>
            <button className="danger" onClick={() => {
              if (changeLibrary(current => moveProject(current, active.id, "projects", "trash", blankProject()))) {
                setError("");
                setProjectDialog(null);
              }
            }}>{language === "fr" ? "Mettre à la corbeille" : "Move to trash"}</button>
          </div>
        </div>
      </Modal>}
      {quickOpen && (
        <Modal title={t("Configuration rapide")} close={() => setQuickOpen(false)} wide>
          <QuickSwitch onCreate={(project) => {
            setStore(current => addProject(current, project));
            setQuickOpen(false);
          }}/>
        </Modal>
      )}
      {wizard && (
        <Modal
          title={t("Créer mon réseau avec l’assistant")}
          close={() => setWizard(false)}
          wide
        >
          <ProjectWizard
            create={(project) => {
              setStore((current) => addProject(current, { ...project, topology: layoutTopology(project.topology, mobile ? "vertical" : "horizontal") }));
              setWizard(false);
            }}
          />
        </Modal>
      )}
      {cloudOpen && (
        <DeferredPanel><CloudProjects
          project={active}
          close={() => setCloudOpen(false)}
          onImport={(project) => {
            ensureVendors(project);
            setStore((current) => addProject(current, project));
            setCloudOpen(false);
          }}
        /></DeferredPanel>
      )}
      {netboxOpen && (
        <Modal title={t("Échange NetBox")} close={() => setNetboxOpen(false)} wide>
          <DeferredPanel><NetBoxExchange topology={active.topology} onImport={(topology) => {
            const project = importProject(exportProject({ id: crypto.randomUUID(), name: t("Projet importé NetBox"), topology: layoutTopology(topology) }));
            ensureVendors(project);
            setStore((current) => addProject(current, project));
            setNetboxOpen(false);
          }}/></DeferredPanel>
        </Modal>
      )}
      {reportOpen && (
        <DeferredPanel><ReportDialog project={active} onSave={(dossier) => updateProject(active.id, { dossier })} close={() => setReportOpen(false)} /></DeferredPanel>
      )}
      <footer>
        <span>
          <span className="green-dot" />{" "}
          {storageError
            ? t("Stockage indisponible — exportez votre projet")
            : t("Studio local")}
        </span>
        <span>{t("IPv4 / IPv6 · Multiconstructeur")}</span>
      </footer>
    </div>
  );
}
function Workspace({
  project,
  mobile,
  saved,
  onSave,
  onRename,
  onCreateProject,
  searchOpen,
  closeSearch,
  onProjectAction,
  projectAvailability,
}: {
  project: Project;
  mobile: boolean;
  saved: boolean;
  onSave: (topology: Topology) => void;
  onRename: (name: string) => void;
  onCreateProject: (project: Project) => void;
  searchOpen: boolean;
  closeSearch: () => void;
  onProjectAction: (id: ProjectActionId) => void;
  projectAvailability: Availability;
}) {
  const { t, language } = useLanguage();
  const [workspacePanel, setWorkspacePanel] = useState<"catalog" | "connect" | null>(null);
  const [stageOpen, setStageOpen] = useState<Stage | null>(null);
  const [topology, setTopology] = useState(project.topology),
    ref = useRef(project.topology),
    [history, setHistory] = useState(() =>
      createHistory(snapshotTopology(project.topology)),
    ),
    historyRef = useRef(history);
  const [multiSelect, setMultiSelect] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [selection, setSelection] = useState<string[]>([]);
  const [initialPort, setInitialPort] = useState<string>();
  const [clipboard, setClipboard] = useState<string[]>([]);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null),
    [vendorFilter, setVendorFilter] = useState("cisco"),
    [search, setSearch] = useState(""),
    [dialog, setDialog] = useState<"preparation" | "scripts" | "plan" | "simulation" | null>(
      null,
    ),
    [preparation, setPreparation] = useState<ReturnType<typeof prepareDeployment> | null>(null),
    [preparedRevision, setPreparedRevision] = useState(""),
    [qualificationMode, setQualificationMode] = useState<QualificationMode>("lab"),
    [qualificationEvidence, setQualificationEvidence] = useState<Record<string, TestEvidence>>({}),
    [exportingDossier, setExportingDossier] = useState(false),
    [dossierDownload, setDossierDownload] = useState<{ url: string; filename: string } | null>(null),
    [configs, setConfigs] = useState<Configuration[]>([]),
    [configIndex, setConfigIndex] = useState(0),
    [error, setError] = useState(""),
    [copied, setCopied] = useState(false);
  const dossierRequest = useRef(0);
  useEffect(() => {
    return () => {
      if (dossierDownload) URL.revokeObjectURL(dossierDownload.url);
    };
  }, [dossierDownload]);
  useEffect(() => () => { dossierRequest.current++; }, []);
  const [panel, setPanel] = useState<
    | "device"
    | "sites"
    | "security"
    | "change"
    | "guide"
    | "ipam"
    | "physical"
    | "monitor"
    | "diagrams"
    | "flow-policies"
    | "ipv6"
    | "lab"
    | "materials"
    | "inventory-export"
    | "learning"
    | "acceptance"
    | "productivity"
    | null
  >(null);
  const [siteFilter, setSiteFilter] = useState("all");
  const [base, setBase] = useState("192.168.1.0"),
    [prefix, setPrefix] = useState(24),
    [groups, setGroups] = useState("USERS:100, VOICE:50, IOT:20"),
    [plan, setPlan] = useState<PlannedSubnet[]>(project.topology.plan ?? []);
  const [protocol, setProtocol] = useState<"icmp" | "tcp" | "udp">("icmp");
  const [destinationPort, setDestinationPort] = useState(443);
  const [sourcePort, setSourcePort] = useState(49152);
  const probe: FlowProbe = protocol === "icmp" ? { protocol } : { protocol, sourcePort, destinationPort };
  const [source, setSource] = useState(""),
    [target, setTarget] = useState(""),
    [failureEdge, setFailureEdge] = useState(""),
    [baseline, setBaseline] = useState<SimulationResult | null>(null),
    [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const instance = useRef<ReactFlowInstance<NetworkNode, Edge> | null>(null);
  const dockedCatalog = !mobile && workspacePanel === "catalog";
  const dockedStage = !mobile && stageOpen !== null && !workspacePanel;
  useEffect(() => {
    const fit = window.setTimeout(() => void instance.current?.fitView(fitOptions), 100);
    return () => window.clearTimeout(fit);
  }, [mobile, dockedCatalog, dockedStage]);
  const selected = topology.nodes.find((n) => n.id === selectedId);
  const selectedIds = selection.filter(id => topology.nodes.some(node => node.id === id));
  const { nodes, edges } = topology;
  const sites = sitesOf(topology);
  const visibleSite = sites.some((site) => site.id === siteFilter)
    ? siteFilter
    : "all";
  function render(next: Topology) {
    ref.current = next;
    setTopology(next);
  }
  function save(next: Topology) {
    next = prunePhysical(next);
    const clean = snapshotTopology(next),
      updated = recordHistory(historyRef.current, clean);
    historyRef.current = updated;
    setHistory(updated);
    render(next);
    onSave(clean);
    setSimulation(null);
    setBaseline(null);
    setFailureEdge("");
  }
  function restore(direction: "undo" | "redo") {
    const updated =
      direction === "undo"
        ? undoHistory(historyRef.current)
        : redoHistory(historyRef.current);
    historyRef.current = updated;
    setHistory(updated);
    render(updated.present);
    onSave(updated.present);
    setSelectedId(null);
    setSelection([]);
    setPanel(null);
    setPlan(updated.present.plan ?? []);
    setSimulation(null);
    setBaseline(null);
    setFailureEdge("");
  }
  function onNodesChange(changes: NodeChangeset<NetworkNode>) {
    const current = ref.current,
      nodes = changes.applyTo(current.nodes),
      ids = new Set(nodes.map((n) => n.id)),
      next = {
        ...current,
        nodes,
        edges: current.edges.filter(
          (e) => ids.has(e.source) && ids.has(e.target),
        ),
        ...(current.siteLinks
          ? {
              siteLinks: current.siteLinks.filter(
                (link) => ids.has(link.source) && ids.has(link.target),
              ),
            }
          : {}),
      };
    if (
      changes
        .toArray()
        .some(
          (c) =>
            c.type === "remove" ||
            c.type === "add" ||
            (c.type === "position" && c.dragging !== true),
        )
    )
      save(next);
    else render(next);
  }
  function onEdgesChange(changes: EdgeChangeset<Edge>) {
    const next = { ...ref.current, edges: changes.applyTo(ref.current.edges) };
    if (changes.toArray().some((c) => c.type === "remove" || c.type === "add"))
      save(next);
    else render(next);
  }
  function addDevice(
    kind: DeviceKind,
    vendor: string,
    position?: { x: number; y: number },
    profile?: string,
  ) {
    const current = ref.current;
    let index = 1;
    while (
      current.nodes.some(
        (n) => n.data.hostname === `${kinds[kind].prefix}${index}`,
      )
    )
      index++;
    const pos = position ??
      instance.current?.screenToFlowPosition({
        x: window.innerWidth / 2,
        y: window.innerHeight / 2,
      }) ?? { x: 80, y: 100 };
    const node = makeNode(
      crypto.randomUUID(),
      kind,
      `${kinds[kind].prefix}${index}`,
      snapCanvasPosition({ x: pos.x + (position ? 0 : index * 15), y: pos.y + (position ? 0 : index * 15) }).x,
      snapCanvasPosition({ x: pos.x + (position ? 0 : index * 15), y: pos.y + (position ? 0 : index * 15) }).y,
      vendor,
      profile,
    );
    node.data.siteId = visibleSite !== "all" ? visibleSite : sites[0].id;
    save({ ...current, nodes: [...current.nodes, node] });
    setSelectedId(node.id);
    setSelection([node.id]);
    setPanel("device");
    setError("");
  }
  function drop(event: DragEvent) {
    event.preventDefault();
    try {
      const { kind, vendor, profile } = JSON.parse(
        event.dataTransfer.getData("application/network-device"),
      ) as { kind: DeviceKind; vendor: string; profile?: string };
      if (vendors[vendor]?.deviceKinds.includes(kind))
        addDevice(
          kind,
          vendor,
          instance.current?.screenToFlowPosition({
            x: event.clientX,
            y: event.clientY,
          }),
          profile,
        );
    } catch {
      /* unrelated drag */
    }
  }
  function validConnection(c: Connection | Edge) {
    if (c.source === c.target || !c.sourceHandle || !c.targetHandle)
      return false;
    const occupied = (id: string, port: string) =>
      ref.current.edges.some(
        (e) =>
          (e.source === id && e.sourceHandle === port) ||
          (e.target === id && e.targetHandle === port),
      );
    return (
      !occupied(c.source, c.sourceHandle) && !occupied(c.target, c.targetHandle)
    );
  }
  function connect(c: Connection) {
    if (!validConnection(c)) return;
    const current = ref.current;
    save({
      ...current,
      edges: addEdge(c, current.edges),
      nodes: current.nodes.map((node) => {
        const handle =
          node.id === c.source
            ? c.sourceHandle
            : node.id === c.target
              ? c.targetHandle
              : null;
        return handle
          ? {
              ...node,
              data: {
                ...node.data,
                ports: node.data.ports.map((p) =>
                  p.name === handle ? { ...p, enabled: true } : p,
                ),
              },
            }
          : node;
      }),
    });
  }
  function updateDeviceById(id: string, patch: Partial<Device>) {
    const current = ref.current;
    save({
      ...current,
      nodes: current.nodes.map((node) =>
        node.id === id ? { ...node, data: { ...node.data, ...patch } } : node,
      ),
    });
  }
  function open(which: typeof dialog) {
    dossierRequest.current++;
    setDossierDownload(null);
    setExportingDossier(false);
    setPanel(null);
    setDialog(which);
    setError("");
    setSimulation(null);
    setBaseline(null);
    setFailureEdge("");
  }
  function reviewDeployment() {
    try {
      const revision = exportProject({ ...project, topology: ref.current });
      if (revision !== preparedRevision) {
        setQualificationEvidence({});
        setQualificationMode("lab");
      }
      setPreparation(prepareDeployment(ref.current));
      setPreparedRevision(revision);
      open("preparation");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function generate() {
    if (!preparation || preparation.findings.some((issue) => issue.severity === "error")) return;
    if (preparedRevision !== exportProject({ ...project, topology: ref.current })) {
      reviewDeployment();
      return;
    }
    if (qualificationMode === "intervention" && interventionBlockers(ref.current, qualificationEvidence).length) return;
    setConfigs(preparation.configurations);
    setConfigIndex(0);
    setCopied(false);
    open("scripts");
  }
  async function zip() {
    const request = ++dossierRequest.current;
    setError("");
    setDossierDownload(null);
    try {
      if (preparedRevision !== exportProject({ ...project, topology: ref.current }))
        throw new Error("Le projet a changé. Vérifiez et générez de nouveau les fichiers.");
      const snapshot = { ...project, topology: snapshotTopology(ref.current) };
      setExportingDossier(true);
      const { createDeploymentDossier } = await import("./network/deploymentDossier");
      const revision = await projectRevision(snapshot);
      const dossier = await createDeploymentDossier(configs, snapshot, {
        mode: qualificationMode,
        revision,
        evidence: qualificationEvidence,
      }, await loadLabEvidence(snapshot, revision));
      if (request !== dossierRequest.current) return;
      const url = URL.createObjectURL(new Blob([Uint8Array.from(dossier).buffer], { type: "application/zip" }));
      setDossierDownload({
        url,
        filename: `${safeName(snapshot.name)}-${qualificationMode === "lab" ? "laboratoire" : "intervention"}.zip`,
      });
    } catch (e) {
      if (request === dossierRequest.current) setError((e as Error).message);
    } finally {
      if (request === dossierRequest.current) setExportingDossier(false);
    }
  }
  function calculate() {
    try {
      const entries = groups.split(",").map((item, i) => {
        const [name, size] = item.trim().split(":");
        return size === undefined
          ? { name: `Groupe ${i + 1}`, hosts: Number(name) }
          : { name: name.trim(), hosts: Number(size.trim()) };
      });
      if (
        entries.some((e) => !e.name) ||
        new Set(entries.map((e) => e.name.toLowerCase())).size !==
          entries.length
      )
        throw new Error("Les noms des groupes doivent être uniques.");
      entries.sort((a, b) => b.hosts - a.hosts);
      setPlan(
        allocateSubnets(
          base,
          prefix,
          entries.map((e) => e.hosts),
        ).map((s, i) => ({ ...s, name: entries[i].name })),
      );
      setError("");
    } catch (e) {
      setPlan([]);
      setError((e as Error).message);
    }
  }
  function applyPlan() {
    save({ ...ref.current, plan });
    setDialog(null);
  }
  function selectDevice(id: string, port?: string) {
    setSelectedId(id); setSelection([id]); setInitialPort(port); setStageOpen(null); setWorkspacePanel(null); showPanel("device");
  }
  function duplicateSelected(ids: string[]) {
    const result = duplicateCanvasSelection(ref.current, ids);
    if (!result.nodeIds.length) return;
    save(result.topology); setSelection(result.nodeIds); setSelectedId(result.nodeIds[0]);
    setError(language === "fr" ? "Copie créée. Vérifiez les adresses IP et les paramètres dupliqués avant de préparer les scripts." : "Copy created. Check duplicate IP addresses and settings before preparing scripts.");
  }
  function focusDevice(id: string) {
    const node = ref.current.nodes.find(item => item.id === id); if (!node) return;
    setSiteFilter(siteFor(ref.current, node.data).id); closeSearch(); selectDevice(id);
    setTimeout(() => void instance.current?.fitView({ ...fitOptions, nodes: [{ id }] }), 150);
  }
  const issues = diagnose(topology),
    visibleVendors = Object.values(vendors).filter(
      (v) => vendorFilter === "all" || v.id === vendorFilter,
    ),
    endpoints = nodes.filter((n) => !["switch", "ap"].includes(n.data.kind));
  const auditCount = auditTopology(topology).filter(
    (item) => item.severity !== "info",
  ).length;
  const visible = (id: string) =>
    visibleSite === "all" ||
    nodes.some(
      (n) => n.id === id && siteFor(topology, n.data).id === visibleSite,
    );
  const displayedNodes = nodes.map((node) => ({
    ...node,
    hidden: !visible(node.id),
    selected: selectedIds.includes(node.id),
    data: {
      onEditPort: (port: string) => selectDevice(node.id, port),
      occupiedPorts: edges.flatMap(edge => [...(edge.source === node.id ? [edge.sourceHandle] : []), ...(edge.target === node.id ? [edge.targetHandle] : [])]),
      ...node.data,
      ...(sites.length > 1
        ? { siteLabel: siteFor(topology, node.data).name }
        : {}),
    },
  }));
  function showPanel(next: typeof panel) {
    setDialog(null);
    setPanel(next);
    setError("");
  }
  const coloredEdges = edges.map((edge) => {
    const a = nodes
        .find((n) => n.id === edge.source)
        ?.data.ports.find((p) => p.name === edge.sourceHandle),
      b = nodes
        .find((n) => n.id === edge.target)
        ?.data.ports.find((p) => p.name === edge.targetHandle);
    const effective =
      a?.mode === "access" ? a : b?.mode === "access" ? b : undefined;
    const active =
      !!simulation?.reachable &&
      simulation.path.some(
        (id, i) =>
          i > 0 &&
          ((id === edge.source && simulation.path[i - 1] === edge.target) ||
            (id === edge.target && simulation.path[i - 1] === edge.source)),
      );
    return {
      ...edge,
      type: "smoothstep",
      pathOptions: { offset: 28, borderRadius: 6 },
      hidden: !visible(edge.source) || !visible(edge.target),
      label: effective
        ? `VLAN ${effective.vlan}`
        : a?.mode === "trunk" || b?.mode === "trunk"
          ? "Trunk"
          : undefined,
      animated: active,
      style: {
        stroke: active
          ? "#219468"
          : !a?.enabled || !b?.enabled
            ? "#aab2bd"
            : effective
              ? vlanColor(effective.vlan)
              : "#7891ad",
        strokeWidth: active ? 4 : 2,
      },
    };
  });
  const logicalEdges: Edge[] = (topology.siteLinks ?? []).map((link) => ({
    id: `logical-${link.id}`,
    source: link.source,
    target: link.target,
    sourceHandle: nodes.find((n) => n.id === link.source)?.data.ports[0]?.name,
    targetHandle: nodes.find((n) => n.id === link.target)?.data.ports[0]?.name,
    label: link.transport.toUpperCase() + " · logique",
    hidden: !visible(link.source) || !visible(link.target),
    selectable: false,
    deletable: false,
    style: { stroke: "#7b66b2", strokeDasharray: "8 5", strokeWidth: 3 },
  }));
  const catalog = (
    <aside className={mobile ? "mobile-catalog" : "catalog desktop-catalog"}>
      <div className="panel-heading catalog-heading">
        <div><h2>{t("Équipements")}</h2><span className="muted">{t("Catalogue multiconstructeur")}</span></div>
        {!mobile && <button className="icon-button" aria-label={t("Fermer le catalogue")} onClick={() => setWorkspacePanel(null)}><X size={19}/></button>}
      </div>
      <div className="catalog-filter">
        <label>
          {t("Constructeur")}
          <select
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
          >
            <option value="all">{t("Tous")}</option>
            {Object.values(vendors).map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <div className="search-box">
          <Search size={15} />
          <input
            aria-label={t("Rechercher équipement")}
            placeholder={t("Rechercher")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>
      {visibleVendors.map((vendor) => (
        <div key={vendor.id}>
          <div className="vendor-label">
            {vendor.name}
          </div>
          <div className="catalog-list">
            {[
              ...vendor.deviceKinds.map((kind) => ({
                kind,
                id: undefined as string | undefined,
                name: t(kinds[kind].name),
              })),
              ...(vendor.profiles ?? []),
            ]
              .filter((profile) =>
                `${profile.name} ${vendor.name}`
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .map((profile) => {
                const { kind, id } = profile;
                const Icon = kinds[kind].icon;
                return (
                  <button
                    className="catalog-item"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        "application/network-device",
                        JSON.stringify({
                          kind,
                          vendor: vendor.id,
                          profile: id,
                        }),
                      );
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    key={id ?? kind}
                    onClick={() => {
                      if (mobile) setWorkspacePanel(null);
                      addDevice(kind, vendor.id, undefined, id);
                    }}
                  >
                    <span className={`device-icon ${kind}`}>
                      <Icon size={21} />
                    </span>
                    <span>
                      {profile.name}
                    </span>
                    <Plus size={14} />
                  </button>
                );
              })}
          </div>
        </div>
      ))}
      <div className="catalog-help">
        <Cable size={17} />
        <p>
          {t("Ajoutez ou glissez un équipement, puis reliez deux ports libres.")}
        </p>
      </div>
    </aside>
  );
  const siteSelector = (
    <label className="site-select">
      <span className="sr-only">{t("Vue du site")}</span>
      <select
        aria-label={t("Vue du site")}
        value={visibleSite}
        onChange={(e) => {
          setSiteFilter(e.target.value);
          setSelectedId(null);
          setTimeout(
            () => void instance.current?.fitView(fitOptions),
            50,
          );
        }}
      >
        <option value="all">{t("Tous les sites")}</option>
        {sites.map((site) => (
          <option key={site.id} value={site.id}>
            {site.name}
          </option>
        ))}
      </select>
    </label>
  );
  const historyButtons = (
    <>
      <button
        className="secondary"
        title={t("Annuler")}
        aria-label={t("Annuler modification")}
        disabled={!history.past.length}
        onClick={() => restore("undo")}
      >
        <Undo2 size={17} />
      </button>
      <button
        className="secondary"
        title={t("Rétablir")}
        aria-label={t("Rétablir modification")}
        disabled={!history.future.length}
        onClick={() => restore("redo")}
      >
        <Redo2 size={17} />
      </button>
    </>
  );
  const availability: Availability = {
    ...projectAvailability,
    connect: { disabled: nodes.length < 2, reason: { fr: "Ajoutez deux équipements.", en: "Add two devices." } },
    device: { disabled: !selected, reason: { fr: "Sélectionnez un équipement.", en: "Select a device." } },
    organize: { disabled: nodes.length === 0, reason: { fr: "Ajoutez un équipement.", en: "Add a device." } },
  };
  const verifySummary = useMemo(() => {
    if (stageOpen !== "verify") return undefined;
    try {
      const checks = prepareDeployment(topology).findings;
      return { errors: checks.filter(item => item.severity === "error").length,
        warnings: checks.filter(item => item.severity === "warning").length };
    } catch { return undefined; }
  }, [stageOpen, topology]);
  function openTool(id: ActionId) {
    if (availability[id]?.disabled || availability[id]?.hidden) return;
    closeSearch();
    setStageOpen(null);
    setWorkspacePanel(null);
    if (isProjectAction(id)) {
      onProjectAction(id);
    } else if (id === "catalog" || id === "connect") {
      setWorkspacePanel(id);
    } else if (id === "prepare") {
      reviewDeployment();
    } else if (id === "organize") {
      save(layoutTopology(ref.current, mobile ? "vertical" : "horizontal"));
      setTimeout(() => void instance.current?.fitView(fitOptions), 50);
    } else if (id === "plan") {
      setPlan(topology.plan ?? []);
      open("plan");
    } else if (id === "simulation") {
      open("simulation");
    } else {
      showPanel(id);
    }
  }
  const stageIcons = { design: LayoutGrid, verify: ShieldCheck, prepare: Code2 };
  const workspaceActions = (
    <nav className={mobile ? "mobile-workspace-nav workflow-nav" : "workspace-rail"} aria-label={t("Actions du réseau")}>
      {(["design", "verify", "prepare"] as const).map(stage => {
        const Icon = stageIcons[stage];
        const active = stageOpen === stage || (stage === "design" && dockedCatalog);
        return <button key={stage} className={active ? "rail-active" : ""} aria-expanded={active} onClick={() => {
          setWorkspacePanel(null);
          setStageOpen(active ? null : stage);
        }}>
          <Icon size={22}/><span>{stages[stage][language]}</span>
          {stage === "verify" && auditCount > 0 && <b className="mobile-nav-badge" title={language === "fr" ? "Alertes d’audit" : "Audit alerts"}>{auditCount}</b>}
        </button>;
      })}
    </nav>
  );
  return (
    <>
      <div className={`workspace workspace-popup ${mobile ? "" : "desktop-workspace"} ${dockedCatalog ? "catalog-open" : ""} ${dockedStage ? "stage-open" : ""}`}>
        {!mobile && workspaceActions}
        {dockedCatalog && catalog}
        {dockedStage && stageOpen && <aside className="stage-dock">
          <div className="stage-dock-header"><h2>{stages[stageOpen][language]}</h2><button className="icon-button" aria-label={t("Fermer la fenêtre")} onClick={() => setStageOpen(null)}><X size={19}/></button></div>
          <StageActions stage={stageOpen} availability={availability} run={openTool} summary={verifySummary}/>
        </aside>}

        <main className="canvas">
          <div className="canvas-header">
            <div className="project-heading">
              <input
                aria-label={t("Nom du projet")}
                value={project.name}
                onChange={(e) =>
                  onRename(
                    e.target.value.trim() ? e.target.value : project.name,
                  )
                }
              />
              <div className="project-metrics" aria-label={language === "fr" ? "Inventaire du plan" : "Topology inventory"}>
                <span><b>{nodes.length}</b> {t("équipements")}</span><span><b>{edges.length}</b> {t("liaisons")}</span><span><b>{topology.plan?.length ?? 0}</b> {t("sous-réseaux")}</span><span><b>{sites.length}</b> {t("site(s)")}</span>
              </div>
            </div>
            <div className="canvas-header-actions">
              {!mobile && <>{siteSelector}<div className="workspace-history">{historyButtons}</div></>}
              <span className={`saved ${saved ? "" : "save-error"}`}><i aria-hidden="true"/>{saved ? t("Sauvegarde locale") : t("Stockage indisponible")}</span>
            </div>
          </div>
          {mobile && (
            <div className="mobile-canvas-tools">
              {siteSelector}
              <div className="mobile-history">{historyButtons}</div>
            </div>
          )}
          <div className="drawing-toolbar" role="toolbar" aria-label={language === "fr" ? "Outils du plan" : "Canvas tools"}>
            <button className="drawing-add" aria-expanded={workspacePanel === "catalog"} onClick={() => workspacePanel === "catalog" ? setWorkspacePanel(null) : openTool("catalog")}><Plus size={17}/><span>{language === "fr" ? "Équipement" : "Device"}</span></button>
            <button onClick={() => openTool("connect")} disabled={nodes.length < 2}><Cable size={17}/><span>{language === "fr" ? "Relier" : "Connect"}</span></button>
            <span className="toolbar-divider" aria-hidden="true"/><button aria-pressed={multiSelect} title={language === "fr" ? "Sélection multiple" : "Multi-select"} aria-label={language === "fr" ? "Sélection multiple" : "Multi-select"} onClick={() => setMultiSelect(value => !value)}><MousePointer2 size={16}/></button>
            <button onClick={() => openTool("security")} className={`drawing-audit ${auditCount ? "has-alerts" : ""}`}><ShieldCheck size={16}/><span>{auditCount} {language === "fr" ? "alertes" : "alerts"}</span></button>
          </div>
          <div
            className={`flow detail-${zoom < 0.55 ? "overview" : zoom > 1.15 ? "full" : "normal"}`}
            tabIndex={0}
            onKeyDown={event => {
              if ((event.target as HTMLElement).closest("input,textarea,select,button")) return;
              if (event.key === "Escape") { setSelection([]); setSelectedId(null); }
              if (event.key === "Enter" && selectedIds.length === 1) selectDevice(selectedIds[0]);
              if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && selectedIds.length) { event.preventDefault(); setClipboard(selectedIds); }
              if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v" && clipboard.length) { event.preventDefault(); duplicateSelected(clipboard); }
              if (event.key === "Delete" && selectedIds.length) { event.preventDefault(); setConfirmRemove(true); }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDrop={drop}
          >
            <ReactFlow<NetworkNode, Edge>
              nodes={displayedNodes}
              edges={[...coloredEdges, ...logicalEdges]}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={connect}
              isValidConnection={validConnection}
              connectionMode={ConnectionMode.Loose}
              onNodeClick={(event, node) => {
                setInitialPort(undefined);
                setSelectedId(node.id);
                setSelection(current => multiSelect || event.shiftKey || event.ctrlKey || event.metaKey ? current.includes(node.id) ? current.filter(id => id !== node.id) : [...current, node.id] : [node.id]);
              }}
              onNodeDoubleClick={(_, node) => selectDevice(node.id)}
              onNodeContextMenu={(event, node) => { event.preventDefault(); setSelectedId(node.id); setSelection([node.id]); }}
              onMoveEnd={(_, viewport) => setZoom(viewport.zoom)}
              onPaneClick={() => { setSelectedId(null); setSelection([]); }}
              snapToGrid snapGrid={[20, 20]}
              deleteKeyCode={null}
              onInit={(flow) => {
                instance.current = flow;
              }}
              defaultEdgeOptions={{ type: "smoothstep" }}
              fitView
              fitViewOptions={fitOptions}
              minZoom={0.1}
              maxZoom={2}
            >
              <Background color="var(--grid-dot)" gap={24} size={1} />
              <Controls fitViewOptions={fitOptions} />
              <MiniMap pannable zoomable nodeColor="#82949a" />
            </ReactFlow>
            {selectedIds.length > 0 && <div className="selection-tools" role="toolbar" aria-label={language === "fr" ? "Sélection" : "Selection"}>
              <span className="selection-label"><MousePointer2 size={15}/>{selectedIds.length === 1 ? nodes.find(node => node.id === selectedIds[0])?.data.hostname : `${selectedIds.length} ${language === "fr" ? "équipements" : "devices"}`}</span>
              {selectedIds.length === 1 && <button className="primary" onClick={() => selectDevice(selectedIds[0])}><Settings2 size={16}/>{language === "fr" ? "Configurer" : "Configure"}</button>}
              <button title={language === "fr" ? "Dupliquer" : "Duplicate"} aria-label={language === "fr" ? "Dupliquer" : "Duplicate"} onClick={() => duplicateSelected(selectedIds)}><Copy size={17}/></button>
              {selectedIds.length > 1 && <><button title="Align left" aria-label={language === "fr" ? "Aligner à gauche" : "Align left"} onClick={() => save(alignCanvasSelection(ref.current, selectedIds, "left"))}><AlignStartVertical size={17}/></button><button title="Align top" aria-label={language === "fr" ? "Aligner en haut" : "Align top"} onClick={() => save(alignCanvasSelection(ref.current, selectedIds, "top"))}><AlignStartHorizontal size={17}/></button></>}
              {selectedIds.length > 2 && <><button onClick={() => save(distributeCanvasSelection(ref.current, selectedIds, "horizontal"))}>{language === "fr" ? "Espacer H" : "Space H"}</button><button onClick={() => save(distributeCanvasSelection(ref.current, selectedIds, "vertical"))}>{language === "fr" ? "Espacer V" : "Space V"}</button></>}
              <button className="danger" title={language === "fr" ? "Supprimer" : "Delete"} aria-label={language === "fr" ? "Supprimer la sélection" : "Delete selection"} onClick={() => setConfirmRemove(true)}><Trash2 size={17}/></button>
              <button aria-label={language === "fr" ? "Désélectionner" : "Clear selection"} onClick={() => { setSelection([]); setSelectedId(null); }}><X size={16}/></button>
            </div>}
            {!nodes.length && (
              <div className="canvas-empty">
                <Network size={30} />
                <p>{t("Ajoutez vos premiers équipements.")}</p>
                <button className="primary" onClick={() => openTool("catalog")}><Plus size={17}/>{t("Ajouter un équipement")}</button>
              </div>
            )}
          </div>
          {error && !dialog && (
            <div role="alert" className="error canvas-error">
              {error}
              <button onClick={() => setError("")} aria-label={t("Fermer")}>
                <X size={16} />
              </button>
            </div>
          )}
          {mobile && workspaceActions}
        </main>
      </div>
      {mobile && workspacePanel === "catalog" && (
        <Modal title={t("Ajouter un équipement")} close={() => setWorkspacePanel(null)}>{catalog}</Modal>
      )}
      {mobile && stageOpen && (
        <Modal title={stages[stageOpen][language]} close={() => setStageOpen(null)}>
          <StageActions stage={stageOpen} availability={availability} run={openTool} summary={verifySummary}/>
        </Modal>
      )}
      {searchOpen && <CommandPalette availability={availability} run={openTool} close={closeSearch} devices={nodes.map(node => ({ id: node.id, name: node.data.hostname, description: `${node.data.model ?? node.data.vendor} · ${siteFor(topology, node.data).name}`, keywords: [node.data.vendor, node.data.management?.address, ...node.data.ports.map(port => port.address)].join(" ") }))} openDevice={focusDevice}/>}
      {workspacePanel === "connect" && (
        <Modal title={t("Relier deux équipements")} close={() => setWorkspacePanel(null)}>
          <ConnectionPicker initialSource={selectedIds.length === 1 ? selectedIds[0] : undefined} nodes={nodes.filter(node => visible(node.id))} edges={edges} onConnect={(connection) => {
            connect(connection);
            setWorkspacePanel(null);
          }} />
        </Modal>
      )}
      {confirmRemove && <Modal title={language === "fr" ? "Supprimer les équipements" : "Delete devices"} close={() => setConfirmRemove(false)}><div className="project-management-form"><p>{selectedIds.length} {language === "fr" ? "équipements sélectionnés. Les liaisons associées seront supprimées. Cette opération peut être annulée." : "selected devices. Their links will be removed. This operation can be undone."}</p><button className="danger" onClick={() => { save(removeCanvasSelection(ref.current, selectedIds)); setSelection([]); setSelectedId(null); setConfirmRemove(false); }}>{language === "fr" ? "Confirmer" : "Confirm"}</button></div></Modal>}
      {panel === "device" && selected && <DeferredPanel><DeviceEditorDialog key={`${selected.id}-${initialPort ?? ""}`} topology={topology} id={selected.id} initialPort={initialPort} close={() => setPanel(null)} save={save}/></DeferredPanel>}
      {panel === "sites" && (
        <Modal title={t("Gestion multisite")} close={() => setPanel(null)} wide>
          <SiteManager topology={topology} change={save} />
        </Modal>
      )}
      {panel === "acceptance" && <Modal title={language === "fr" ? "Plan de recette et dépendances" : "Acceptance plan and dependencies"} close={() => setPanel(null)} wide><AcceptancePanel topology={topology} change={save} download={download}/></Modal>}
      {panel === "productivity" && <Modal title={language === "fr" ? "Modèles et modifications groupées" : "Templates and batch changes"} close={() => setPanel(null)} wide><DeferredPanel><ProductivityPanel topology={topology} change={save} create={onCreateProject}/></DeferredPanel></Modal>}
      {panel === "ipam" && (
        <Modal
          title={t("IPAM — inventaire des adresses IPv4")}
          close={() => setPanel(null)}
          wide
        >
          <IpamInventoryPanel topology={topology} />
        </Modal>
      )}
      {panel === "physical" && (
        <Modal
          title={t("Infrastructure physique")}
          close={() => setPanel(null)}
          wide
        >
          <PhysicalRackPanel topology={topology} change={save} />
        </Modal>
      )}
      {panel === "monitor" && (
        <Modal title={t("Supervision réseau")} close={() => setPanel(null)} wide>
          <MonitorPanel />
        </Modal>
      )}
      {(panel === "security" || panel === "change") && (
        <Modal
          title={t(panel === "change" ? "Modifier un réseau existant" : "Centre de sécurité et vérifications")}
          close={() => setPanel(null)}
          wide
        >
          <DeferredPanel><SecurityCenter
            initialTab={panel === "change" ? "verify" : "audit"}
            topology={topology}
            onUpdate={updateDeviceById}
            change={save}
            download={download}
          /></DeferredPanel>
        </Modal>
      )}
      {panel === "diagrams" && (
        <Modal title={t("Schémas réseau L1 / L2 / L3")} close={() => setPanel(null)} wide>
          <DeferredPanel><DiagramExport project={{ ...project, topology }}/></DeferredPanel>
        </Modal>
      )}
      {panel === "flow-policies" && (
        <Modal title={t("Matrice des flux")} close={() => setPanel(null)} wide>
          <FlowPolicyPanel topology={topology} update={updateDeviceById} download={download}/>
        </Modal>
      )}
      {panel === "ipv6" && (
        <Modal title={t("Planification IPv6")} close={() => setPanel(null)} wide>
          <Ipv6Planner topology={topology} onChange={save}/>
        </Modal>
      )}
      {panel === "lab" && (
        <Modal title={t("Laboratoires et validation externe")} close={() => setPanel(null)} wide>
          <DeferredPanel><LabExchange project={{ ...project, topology }}/></DeferredPanel>
        </Modal>
      )}
      {panel === "inventory-export" && (
        <Modal title={t("Inventaire et exports CSV")} close={() => setPanel(null)} wide>
          <InventoryExport topology={topology}/>
        </Modal>
      )}
      {panel === "materials" && (
        <Modal title={t("Nomenclature et budget")} close={() => setPanel(null)} wide>
          <MaterialBudget topology={topology}/>
        </Modal>
      )}
      {panel === "learning" && (
        <Modal title={t("Exercices pratiques")} close={() => setPanel(null)} wide>
          <DeferredPanel><LearningLabs project={{ ...project, topology }} onCreate={(exercise) => {
            setPanel(null);
            onCreateProject(exercise);
          }}/></DeferredPanel>
        </Modal>
      )}
      {panel === "guide" && (
        <Modal
          title={t("Guide réseau pour débutants")}
          close={() => setPanel(null)}
          wide
        >
          <TechnologyGuide />
        </Modal>
      )}
      {dialog && (
        <Modal wide title={t({
          preparation: "Préparer la mise en service",
          scripts: "Scripts et guides réseau",
          plan: "Plan d’adressage VLSM",
          simulation: "Simulation de connectivité",
        }[dialog])} close={() => open(null)}>
            {dialog === "preparation" && preparation && (
              <DeploymentPreparation
                preparation={preparation}
                topology={topology}
                mode={qualificationMode}
                project={{ ...project, topology }}
                evidence={qualificationEvidence}
                onEvidenceImport={setQualificationEvidence}
                onMode={setQualificationMode}
                onEvidence={(id, value) => setQualificationEvidence((current) => ({ ...current, [id]: value }))}
                onClose={() => open(null)}
                onGenerate={generate}
              />
            )}
            {dialog === "scripts" && (
              <>
                <div className="script-workbench-header">
                  <label>{language === "fr" ? "Fichier de configuration" : "Configuration file"}
                    <select value={configIndex} onChange={(event) => { setConfigIndex(Number(event.target.value)); setCopied(false); }}>
                      {configs.map((config, index) => <option key={config.filename} value={index}>{config.filename}</option>)}
                    </select>
                  </label>
                  <span className="script-mode">{qualificationMode === "lab" ? (language === "fr" ? "Laboratoire" : "Lab") : (language === "fr" ? "Intervention" : "Commissioning")}</span>
                </div>
                {configs[configIndex]?.text !== preparation?.configurations[configIndex]?.text && (
                  <p className="error" role="status">Fichier modifié manuellement. Testez et revalidez ce contenu avant application.</p>
                )}
                <textarea
                  className="script-editor"
                  aria-label={language === "fr" ? "Configuration générée" : "Generated configuration"}
                  readOnly={qualificationMode === "intervention" || exportingDossier}
                  value={configs[configIndex]?.text ?? ""}
                  onChange={(e) => {
                    setDossierDownload(null);
                    setCopied(false);
                    setConfigs((current) =>
                      current.map((c, i) =>
                        i === configIndex ? { ...c, text: e.target.value } : c,
                      ),
                    );
                  }}
                />
                {configs[configIndex]?.instructions && (
                  <p className="muted">{configs[configIndex].instructions}</p>
                )}
                {configs[configIndex]?.attachments?.map(attachment => <details className="settings-card" key={attachment.filename}><summary>{language === "fr" ? "Candidat à qualifier" : "Candidate to qualify"} · {attachment.filename}</summary><textarea className="script-editor" aria-label={attachment.filename} readOnly value={attachment.text}/><button className="secondary" onClick={() => download(attachment.filename, attachment.text)}>{language === "fr" ? "Télécharger" : "Download"}</button></details>)}
                <div className="modal-actions">
                  <button className="secondary" onClick={reviewDeployment}>{t("Retour aux contrôles")}</button>
                  <button
                    className="secondary"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          configs[configIndex].text,
                        );
                        setCopied(true);
                      } catch {
                        setError("Copie impossible dans ce navigateur.");
                      }
                    }}
                  >
                    {t(copied ? "Copié" : "Copier")}
                  </button>
                  <button
                    className="secondary"
                    onClick={() =>
                      download(
                        configs[configIndex].filename,
                        configs[configIndex].text,
                      )
                    }
                  >
                    <Download size={16} />
                    {language === "fr" ? "Fichier" : "File"}
                  </button>
                  {dossierDownload ? (
                    <a className="primary report-download" href={dossierDownload.url} download={dossierDownload.filename}>
                      <Download size={16} /> {t("Télécharger le ZIP")}
                    </a>
                  ) : (
                    <button className="primary" onClick={zip} disabled={exportingDossier || !configs.length}>
                      <Download size={16} />
                      {t(exportingDossier ? "Préparation du dossier…" : qualificationMode === "lab" ? "Préparer le ZIP laboratoire" : "Préparer le ZIP intervention")}
                    </button>
                  )}
                </div>
              </>
            )}
            {dialog === "plan" && (
              <>
                <div className="vlsm-form">
                  <label>
                    Adresse réseau
                    <input
                      value={base}
                      onChange={(e) => setBase(e.target.value)}
                    />
                  </label>
                  <label>
                    CIDR
                    <input
                      type="number"
                      min={0}
                      max={32}
                      value={prefix}
                      onChange={(e) => setPrefix(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    Groupes (nom:hôtes)
                    <input
                      value={groups}
                      onChange={(e) => setGroups(e.target.value)}
                    />
                  </label>
                </div>
                <button className="primary" onClick={calculate}>
                  Calculer
                </button>
                {plan.length > 0 && (
                  <>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Groupe</th>
                            <th>Hôtes</th>
                            <th>Réseau</th>
                            <th>Premier hôte</th>
                            <th>Dernier hôte</th>
                            <th>Broadcast</th>
                          </tr>
                        </thead>
                        <tbody>
                          {plan.map((s) => (
                            <tr key={s.network}>
                              <td>{s.name}</td>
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
                    <div className="modal-actions">
                      <button
                        className="secondary"
                        onClick={() =>
                          download(
                            "plan-adressage.csv",
                            [
                              "Groupe,Hôtes,Réseau,Premier,Dernier,Broadcast",
                              ...plan.map((s) =>
                                [
                                  s.name,
                                  s.hosts,
                                  `${s.network}/${s.prefix}`,
                                  s.first,
                                  s.last,
                                  s.broadcast,
                                ]
                                  .map(escapeCsvCell)
                                  .join(","),
                              ),
                            ].join("\n"),
                          )
                        }
                      >
                        CSV
                      </button>
                      <button className="primary" onClick={applyPlan}>
                        Enregistrer le plan
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
            {dialog === "simulation" && (
              <>
                <div className="simulation-form">
                  <label>
                    Source
                    <select
                      value={source}
                      onChange={(e) => {
                        setSource(e.target.value);
                        setSimulation(null);
                        setBaseline(null);
                      }}
                    >
                      <option value="">Sélectionner</option>
                      {endpoints.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.data.hostname}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Destination
                    <select
                      value={target}
                      onChange={(e) => {
                        setTarget(e.target.value);
                        setSimulation(null);
                        setBaseline(null);
                      }}
                    >
                      <option value="">Sélectionner</option>
                      {endpoints.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.data.hostname}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>{language === "fr" ? "Protocole" : "Protocol"}<select value={protocol} onChange={event => { setProtocol(event.target.value as typeof protocol); setSimulation(null); setBaseline(null); }}><option value="icmp">ICMP (ping)</option><option value="tcp">TCP</option><option value="udp">UDP</option></select></label>
                  <label>{language === "fr" ? "Service à vérifier" : "Service to check"}<select value="" onChange={event => { const [transport, port] = event.target.value.split(":"); if (!port) return; setProtocol(transport as "tcp" | "udp"); setSourcePort(49152); setDestinationPort(Number(port)); setSimulation(null); setBaseline(null); }}><option value="">{language === "fr" ? "Choisir un service" : "Choose a service"}</option><option value="udp:53">DNS (UDP 53)</option><option value="tcp:53">DNS (TCP 53)</option><option value="udp:123">NTP (UDP 123)</option><option value="udp:1812">RADIUS (UDP 1812)</option><option value="udp:1813">RADIUS Accounting (UDP 1813)</option><option value="udp:161">SNMP (UDP 161)</option><option value="tcp:443">HTTPS (TCP 443)</option></select></label>
                  {protocol !== "icmp" && <><label>{language === "fr" ? "Port source" : "Source port"}<input type="number" min={1} max={65535} value={sourcePort} onChange={event => { setSourcePort(Number(event.target.value)); setSimulation(null); setBaseline(null); }}/></label><label>{language === "fr" ? "Port destination" : "Destination port"}<input type="number" min={1} max={65535} value={destinationPort} onChange={event => { setDestinationPort(Number(event.target.value)); setSimulation(null); setBaseline(null); }}/></label></>}
                  <label>
                    Scénario de panne
                    <select
                      value={failureEdge}
                      onChange={(e) => {
                        setFailureEdge(e.target.value);
                        setSimulation(null);
                        setBaseline(null);
                      }}
                    >
                      <option value="">Réseau normal</option>
                      {edges.map((edge) => (
                        <option key={edge.id} value={edge.id}>
                          {nodes.find((n) => n.id === edge.source)?.data
                            .hostname ?? edge.source}{" "}
                          ({edge.sourceHandle}) ↔{" "}
                          {nodes.find((n) => n.id === edge.target)?.data
                            .hostname ?? edge.target}{" "}
                          ({edge.targetHandle})
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="primary"
                    onClick={() => {
                      if (
                        failureEdge &&
                        edges.some((edge) => edge.id === failureEdge)
                      ) {
                        const result = simulateLinkFailure(
                          topology,
                          source,
                          target,
                          failureEdge,
                          probe,
                        );
                        setBaseline(result.before);
                        setSimulation(result.after);
                      } else {
                        setBaseline(null);
                        setSimulation(simulateFlow(topology, source, target, probe));
                      }
                    }}
                  >
                    {language === "fr" ? "Tester le flux" : "Test flow"}
                  </button>
                </div>
                <p className="muted">{language === "fr" ? "Test logique de routage et de filtrage. Ne vérifie pas l’écoute du service ni l’établissement d’une session TCP." : "Logical routing and filtering check. Does not check service availability or TCP session establishment."}</p>
                {simulation && (
                  <div
                    className={
                      simulation.status === "unknown"
                        ? "guide-note"
                        : simulation.reachable
                          ? "success-result"
                          : "error"
                    }
                  >
                    <strong>
                      {simulation.status === "unknown"
                        ? "Résultat indéterminé"
                        : simulation.reachable
                          ? "Connectivité possible"
                          : "Connectivité bloquée dans le modèle"}
                    </strong>
                    {baseline && (
                      <p>
                        Avant la panne :{" "}
                        {baseline.status === "unknown"
                          ? "indéterminé"
                          : baseline.reachable
                            ? "connectivité possible"
                            : "bloquée"}
                        . Après retrait logique de la liaison :
                      </p>
                    )}
                    <p>{simulation.message}</p>
                    <p>
                      {simulation.path
                        .map(
                          (id) =>
                            nodes.find((n) => n.id === id)?.data.hostname ?? id,
                        )
                        .join(" → ")}
                    </p>
                    {simulation.returnPath && <p>{language === "fr" ? "Trajet retour" : "Return path"} · {simulation.returnPath.map(id => nodes.find(n => n.id === id)?.data.hostname ?? id).join(" → ")}</p>}
                    {Boolean(simulation.decisions?.length) && <details><summary>{language === "fr" ? "Décisions de routage" : "Routing decisions"}</summary><ul className="diagnostics">{simulation.decisions?.map((decision, index) => <li key={index}>{decision.device} · {decision.method === "connected" ? (language === "fr" ? "Réseau connecté" : "Connected network") : decision.method === "gateway" ? (language === "fr" ? "Passerelle" : "Gateway") : decision.method === "static" ? (language === "fr" ? "Route statique" : "Static route") : decision.method} → {decision.nextHop}</li>)}</ul></details>}
                    {simulation.reachable && !baseline && (
                      <button
                        className="secondary"
                        onClick={() => setDialog(null)}
                      >
                        Afficher le chemin
                      </button>
                    )}
                  </div>
                )}
                <h3 className="section-title">Diagnostic</h3>
                {!issues.length ? (
                  <p className="muted">
                    Aucune anomalie de structure détectée.
                  </p>
                ) : (
                  <ul className="diagnostics">
                    {issues.map((i, index) => (
                      <li className={i.severity} key={index}>
                        {i.message}
                      </li>
                    ))}
                  </ul>
                )}
                <h3 className="section-title">Baux DHCP simulés</h3>
                {listDhcpLeases(topology).map((lease, i) => (
                  <p key={i}>
                    {lease.hostname} —{" "}
                    {lease.address
                      ? `${lease.address}/${lease.prefix} · ${lease.gateway}`
                      : "Aucun bail disponible"}
                  </p>
                ))}
                <p className="muted">
                  {language === "fr" ? "Simulation IPv4 : VLAN, VRF Lite, DHCP, routage statique, OSPF, eBGP direct multirouteur, NAT source ICMP/TCP/UDP pour un flux, VRRP et LACP logiques. VPN et SD-WAN logiques avec paramètres explicites. VIP, négociation IKE, SLA et convergence nécessitent des essais séparés." : "IPv4 simulation: VLANs, VRF Lite, DHCP, static routing, OSPF, multi-router direct eBGP, single-flow ICMP/TCP/UDP source NAT, logical VRRP and LACP. Logical VPN and SD-WAN with explicit settings. VIP, IKE negotiation, SLA and convergence require separate tests."}
                </p>
              </>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
        </Modal>
      )}
    </>
  );
}
export default App;
