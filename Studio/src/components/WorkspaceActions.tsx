import { useEffect, useRef, useState } from "react";
import {
  Activity, BookOpen, Cable, Cloud, Code2, Copy, Pencil, Trash2, Download, FileText, FolderPlus,
  Layers, LayoutGrid, MapPin, Network, Plus, Search, Server, Settings2, ShieldCheck, Upload,
  WandSparkles,
} from "lucide-react";
import { useLanguage } from "../i18n/Language";
import { Modal } from "./Modal";
import {
  actionGroups, actions, actionsForStage, searchActions, stages, projectMenuIds,
  type ActionId, type Availability, type Stage, type WorkspaceAction, type ProjectActionId,
} from "../network/workspaceActions";
import "./WorkspaceActions.css";

const icons = { activity: Activity, book: BookOpen, cable: Cable, cloud: Cloud, code: Code2,
  copy: Copy, edit: Pencil, trash: Trash2, download: Download, file: FileText, folder: FolderPlus, layers: Layers, layout: LayoutGrid,
  map: MapPin, network: Network, plus: Plus, server: Server, settings: Settings2, shield: ShieldCheck,
  upload: Upload, wand: WandSparkles };

function ActionButton({ action, availability, run, active = false }: {
  action: WorkspaceAction;
  availability: Availability;
  run: (id: ActionId) => void;
  active?: boolean;
}) {
  const { language } = useLanguage();
  const Icon = icons[action.icon];
  const state = availability[action.id];
  return <button className={`workspace-action ${active ? "highlighted" : ""} ${action.id === "prepare" ? "action-primary" : action.id === "delete" ? "action-danger" : ""}`}
    type="button" disabled={state?.disabled} onClick={() => run(action.id)}>
    <Icon size={18}/><span><strong>{action[language]}</strong>{state?.disabled && state.reason && <small>{state.reason[language]}</small>}</span>
  </button>;
}

export function StageActions({ stage, availability, run, summary }: {
  stage: Stage;
  availability: Availability;
  run: (id: ActionId) => void;
  summary?: { errors: number; warnings: number };
}) {
  const { language } = useLanguage();
  const items = actionsForStage(stage, availability).filter(item => item.id !== "device" || !availability.device?.disabled);
  const groups = [...new Set(items.map(item => item.group))];
  return <div className="stage-actions">
    {stage === "verify" && summary && <div className="stage-check-summary" role="status">
      <span className={summary.errors ? "stage-errors" : "stage-clear"}>{summary.errors} {language === "fr" ? "erreurs bloquantes" : "blocking errors"}</span>
      <span>{summary.warnings} {language === "fr" ? "points à vérifier" : "items to check"}</span>
    </div>}
    {groups.map(group => {
      const list = <div className="stage-action-list">
        {items.filter(item => item.group === group).map(action => <ActionButton key={action.id} action={action} availability={availability} run={run}/>)}
      </div>;
      return stage === "design" && group !== "build"
        ? <details className="stage-group" key={group}><summary>{actionGroups[group][language]}</summary>{list}</details>
        : <section key={group}><h3>{actionGroups[group][language]}</h3>{list}</section>;
    })}
  </div>;
}

export function CommandPalette({ availability, run, close, devices = [], openDevice }: {
  devices?: { id: string; name: string; description: string; keywords: string }[];
  openDevice?: (id: string) => void;
  availability: Availability;
  run: (id: ActionId) => void;
  close: () => void;
}) {
  const { language } = useLanguage();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const suggestions: ActionId[] = ["catalog", "connect", "quick", "wizard", "device", "security", "prepare", "guide"];
  const matches = searchActions(query, availability);
  const results = query.trim() ? matches : matches.filter(action => suggestions.includes(action.id));
  const enabled = results.filter(action => !availability[action.id]?.disabled);
  const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const tokens = normalize(query).trim().split(/\s+/).filter(Boolean);
  const foundDevices = tokens.length ? devices.filter(device => tokens.every(token => normalize(`${device.name} ${device.description} ${device.keywords}`).includes(token))).slice(0, 30) : [];
  const choices = [...foundDevices.map(device => ({ id: device.id, device: true as const })), ...enabled.map(action => ({ id: action.id, device: false as const }))];
  const current = choices[Math.min(active, Math.max(0, choices.length - 1))];
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  return <Modal title={language === "fr" ? "Rechercher une action ou un équipement" : "Find an action or device"} close={close}>
    <div className="command-palette">
      <label className="command-search"><Search size={20}/><input ref={input} value={query} aria-label={language === "fr" ? "Rechercher une action ou un équipement" : "Find an action or device"}
        placeholder={language === "fr" ? "Nom, IP, VLAN, OSPF…" : "Name, IP, VLAN, OSPF…"}
        onChange={event => { setQuery(event.target.value); setActive(0); }}
        onKeyDown={event => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setActive(index => Math.max(0, Math.min(choices.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))));
          } else if (event.key === "Enter" && current) { event.preventDefault(); if (current.device) openDevice?.(current.id); else run(current.id); }
        }}/></label>
      <div className="command-results">
        {foundDevices.map(device => <button key={device.id} className={`workspace-action ${current?.device && current.id === device.id ? "highlighted" : ""}`} onClick={() => openDevice?.(device.id)}><Network size={18}/><span><strong>{device.name}</strong><small>{device.description}</small></span></button>)}
        {results.map(action => <div key={action.id} className="command-result">
          <ActionButton key={action.id} action={action} availability={availability} run={run} active={!current?.device && current?.id === action.id}/>
          <span className="command-category">{stages[action.stage][language]}</span>
        </div>)}
        {!results.length && !foundDevices.length && <p>{language === "fr" ? "Aucune action correspondante." : "No matching action."}</p>}
      </div>
    </div>
  </Modal>;
}

export function ProjectMenuActions({ availability, run }: {
  availability: Availability;
  run: (id: ProjectActionId) => void;
}) {
  const { language } = useLanguage();
  const groups = [
    { label: language === "fr" ? "Gestion" : "Manage", ids: ["manage", "new", "rename", "duplicate"] },
    { label: language === "fr" ? "Fichiers et échanges" : "Files and exchange", ids: ["import", "export", "encrypted-backup", "netbox", "cloud"] },
    { label: "", ids: ["delete"] },
  ] as const;
  return <div className="project-action-list">{groups.map(group => <section key={group.label || "delete"} className="project-action-group">
    {group.label && <h3>{group.label}</h3>}
    {group.ids.filter(id => projectMenuIds.includes(id) && !availability[id]?.hidden).map(id => {
      const action = actions.find(item => item.id === id)!;
      return <ActionButton key={id} action={action} availability={availability} run={() => run(id)}/>;
    })}
  </section>)}</div>;
}
