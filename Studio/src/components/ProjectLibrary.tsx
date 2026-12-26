import { useState } from "react";
import { Archive, FolderOpen, History, Search, Trash2 } from "lucide-react";
import { useLanguage } from "../i18n/Language";
import { Modal } from "./Modal";
import { dossierStages, readDossierDetails } from "../network/dossierDetails";
import { escapeCsvCell } from "../network/ipam";
import type { Project, ProjectStore } from "../network/projects";
import { assignFolder, moveProject, purgeProject, removeProjectVersion, restoreProjectVersion, saveProjectVersion, type ProjectLocation } from "../network/projectLibrary";
import "./ProjectLibrary.css";
import { architectureChangeReport, compareArchitectures } from "../network/architectureComparison";

export function ProjectLibrary({ store, close, change, open, backup, blank, error, download }: {
  store: ProjectStore;
  close: () => void;
  change: (update: (store: ProjectStore) => ProjectStore) => boolean;
  open: (id: string) => void;
  backup: (project: Project) => void;
  blank: () => Project;
  error: string;
  download: (name: string, value: string) => void;
}) {
  const { language } = useLanguage();
  const t = (fr: string, en: string) => language === "fr" ? fr : en;
  const [location, setLocation] = useState<ProjectLocation>("projects");
  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [grouping, setGrouping] = useState<"folder" | "client" | "stage">("folder");
  const [selectedId, setSelectedId] = useState(store.activeProjectId);
  const [folder, setFolder] = useState(store.projects.find(project => project.id === store.activeProjectId)?.folder ?? "");
  const [versionName, setVersionName] = useState("");
  const [comparisonId, setComparisonId] = useState("");
  const [confirm, setConfirm] = useState<{ type: "purge" | "version"; id: string }>();
  const projects = store[location] ?? [];
  const selected = projects.find(project => project.id === selectedId);
  const references = selected ? [...store.projects.filter(project => project.id !== selected.id).map(project => ({ id: `project:${project.id}`, label: project.name, topology: project.topology })), ...(selected.versions ?? []).map(version => ({ id: `version:${version.id}`, label: version.label, topology: version.snapshot.topology }))] : [];
  const reference = references.find(item => item.id === comparisonId);
  const comparison = selected && reference ? compareArchitectures(reference.topology, selected.topology) : undefined;
  const normalized = query.trim().toLocaleLowerCase();
  const stageLabels: Record<string, string> = { planned: t("Planifié", "Planned"), design: t("Conception", "Design"), review: t("En revue", "In review"), intervention: t("Intervention", "Intervention"), completed: t("Terminé", "Completed"), "": t("Non renseigné", "Unspecified") };
  const filtered = projects.filter(project => (!stageFilter || (project.dossier?.stage ?? "") === stageFilter) && `${project.name} ${project.folder ?? ""} ${project.dossier?.client ?? ""} ${project.dossier?.reference ?? ""} ${project.dossier?.technician ?? ""}`.toLocaleLowerCase().includes(normalized));
  const groupOf = (project: Project) => grouping === "client" ? project.dossier?.client ?? "" : grouping === "stage" ? project.dossier?.stage ?? "" : project.folder ?? "";
  const groups = [...new Set(filtered.map(groupOf))].sort((a, b) => a.localeCompare(b));
  const folders = [...new Set([...store.projects, ...(store.archived ?? []), ...(store.trash ?? [])].flatMap(project => project.folder ? [project.folder] : []))].sort();
  const tabs = [
    { id: "projects" as const, label: t("Actifs", "Active"), icon: FolderOpen },
    { id: "archived" as const, label: t("Archives", "Archive"), icon: Archive },
    { id: "trash" as const, label: t("Corbeille", "Trash"), icon: Trash2 },
  ];
  function exportTracking() {
    const rows = [["Project", "Client", "Reference", "Technician", "Stage", "Due date", "Devices"], ...filtered.map(project => [project.name, project.dossier?.client ?? "", project.dossier?.reference ?? "", project.dossier?.technician ?? "", project.dossier?.stage ?? "", project.dossier?.dueDate ?? "", String(project.topology.nodes.length)])];
    download("PROJECT-TRACKING.csv", rows.map(row => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n");
  }
  function updateTracking(patch: { stage?: string; dueDate?: string }) {
    if (selected) change(current => ({ ...current, projects: current.projects.map(project => project.id === selected.id ? { ...project, dossier: readDossierDetails({ ...project.dossier, ...patch }) } : project) }));
  }
  function select(project?: Project) {
    setSelectedId(project?.id ?? "");
    setFolder(project?.folder ?? "");
    setVersionName("");
    setComparisonId("");
    setConfirm(undefined);
  }
  function move(to: ProjectLocation) {
    if (!selected) return;
    if (change(current => moveProject(current, selected.id, location, to, blank()))) select();
  }
  return <Modal title={t("Bibliothèque de projets", "Project library")} close={close} wide>
    <div className="project-library">
      <nav className="library-tabs" aria-label={t("État du projet", "Project status")}>
        {tabs.map(({ id, label, icon: Icon }) => <button key={id} className={location === id ? "selected" : ""} aria-pressed={location === id}
          onClick={() => { setLocation(id); setQuery(""); select(); }}><Icon size={17}/>{label} <span>{store[id]?.length ?? 0}</span></button>)}
      </nav>
      {error && <p className="library-error" role="alert">{error}</p>}
      <div className="library-columns">
        <section className="library-list">
          <label className="library-search"><Search size={16}/><input aria-label={t("Rechercher un projet", "Search projects")} placeholder={t("Projet, client, référence", "Project, client, reference")} value={query} onChange={event => setQuery(event.target.value)}/></label>
          <label>{t("Regrouper par", "Group by")}<select value={grouping} onChange={e => setGrouping(e.target.value as typeof grouping)}><option value="folder">{t("Dossier", "Folder")}</option><option value="client">{t("Client", "Client")}</option><option value="stage">{t("État", "Stage")}</option></select></label>
          <label>{t("Filtrer par état", "Filter by stage")}<select value={stageFilter} onChange={e => setStageFilter(e.target.value)}><option value="">{t("Tous", "All")}</option>{dossierStages.map(stage => <option key={stage} value={stage}>{stageLabels[stage]}</option>)}</select></label><button className="secondary" disabled={!filtered.length} onClick={exportTracking}>{t("Exporter le suivi CSV", "Export tracking CSV")}</button>
          {groups.map(group => <section key={group} className="library-folder"><h3><FolderOpen size={16}/>{grouping === "stage" ? stageLabels[group] : group || (grouping === "client" ? t("Sans client", "No client") : t("Sans dossier", "No folder"))}</h3>
            {filtered.filter(project => groupOf(project) === group).map(project => <button key={project.id} type="button" className={`library-project ${selectedId === project.id ? "selected" : ""}`} aria-pressed={selectedId === project.id} onClick={() => select(project)}>
              <strong>{project.name}</strong>{(project.dossier?.stage || project.dossier?.dueDate) && <small>{stageLabels[project.dossier.stage ?? ""]} {project.dossier.dueDate && `· ${project.dossier.dueDate}`}</small>}<small>{project.dossier?.reference && `${project.dossier.reference} · `}{project.topology.nodes.length} {t("équipements", "devices")} · {project.versions?.length ?? 0} {(project.versions?.length ?? 0) === 1 ? "version" : "versions"}</small>
            </button>)}
          </section>)}
          {!filtered.length && <p className="muted">{t("Aucun projet.", "No projects.")}</p>}
        </section>
        <section className="library-details">
          {!selected ? <p className="muted">{t("Sélectionnez un projet.", "Select a project.")}</p> : <>
            <h3>{selected.name}</h3>
            {selected.dossier?.client && <p className="muted">{selected.dossier.client}</p>}
            {selected.dossier?.reference && <p>{t("Référence", "Reference")} · {selected.dossier.reference}</p>}
            {selected.dossier?.technician && <p>{t("Technicien", "Technician")} · {selected.dossier.technician}</p>}
            <div className="library-buttons">
              {location === "projects" ? <button className="primary" onClick={() => open(selected.id)}>{t("Ouvrir", "Open")}</button>
                : <button className="primary" onClick={() => move("projects")}>{t("Restaurer", "Restore")}</button>}
              <button className="secondary" onClick={() => backup(selected)}>{t("Exporter JSON", "Export JSON")}</button>
              {location === "projects" && <button className="secondary" onClick={() => move("archived")}><Archive size={16}/>{t("Archiver", "Archive")}</button>}
              {location !== "trash" && <button className="danger" onClick={() => move("trash")}><Trash2 size={16}/>{t("Corbeille", "Trash")}</button>}
              {location === "trash" && <button className="danger" onClick={() => setConfirm({ type: "purge", id: selected.id })}>{t("Supprimer définitivement", "Delete permanently")}</button>}
            </div>
            {confirm?.type === "purge" && confirm.id === selected.id && <div className="library-confirm">
              <p>{t("Supprimer ce projet et ses versions définitivement ?", "Permanently delete this project and its versions?")}</p>
              <div className="library-buttons"><button className="secondary" onClick={() => setConfirm(undefined)}>{t("Annuler", "Cancel")}</button><button className="danger" onClick={() => {
                if (change(current => purgeProject(current, selected.id))) select();
              }}>{t("Confirmer", "Confirm")}</button></div>
            </div>}
            {location === "projects" && <>
              <div className="settings-grid"><label>{t("État du dossier", "Dossier stage")}<select value={selected.dossier?.stage ?? ""} onChange={e => updateTracking({ stage: e.target.value })}><option value="">{stageLabels[""]}</option>{dossierStages.map(stage => <option key={stage} value={stage}>{stageLabels[stage]}</option>)}</select></label><label>{t("Échéance", "Due date")}<input type="date" value={selected.dossier?.dueDate ?? ""} onChange={e => updateTracking({ dueDate: e.target.value })}/></label></div>
              <form className="library-form" onSubmit={event => { event.preventDefault(); change(current => assignFolder(current, selected.id, folder)); }}>
                <label>{t("Dossier client", "Client folder")}<input value={folder} maxLength={120} list="library-folder-options" placeholder={t("Choisir ou créer un dossier", "Choose or create a folder")} onChange={event => setFolder(event.target.value)}/></label>
                <datalist id="library-folder-options">{folders.map(name => <option key={name} value={name}/>)}</datalist>
                <button className="secondary" type="submit">{t("Enregistrer", "Save")}</button>
              </form>
              <details className="library-history">
                <summary><History size={17}/>{t("Versions enregistrées", "Saved versions")} · {selected.versions?.length ?? 0}</summary>
                <p className="muted">{t("Enregistrez une étape du projet (avant modification, validation, mise en service). Une version restaurée crée un nouveau projet.", "Save a project milestone (before changes, approval, commissioning). Restoring a version creates a new project.")}</p>
                <form className="library-form" onSubmit={event => {
                  event.preventDefault();
                  if (change(current => saveProjectVersion(current, selected.id, crypto.randomUUID(), versionName, new Date().toISOString()))) setVersionName("");
                }}>
                  <label>{t("Nom de la version", "Version name")}<input value={versionName} required maxLength={120} placeholder={t("Ex. Avant intervention", "E.g. Before maintenance")} onChange={event => setVersionName(event.target.value)}/></label>
                  <button className="primary" disabled={!versionName.trim()} type="submit">{t("Enregistrer la version", "Save version")}</button>
                </form>
                {[...(selected.versions ?? [])].reverse().map(version => <div className="library-version" key={version.id}>
                  <strong>{version.label}</strong><small>{new Date(version.createdAt).toLocaleString(language === "fr" ? "fr-BE" : "en-GB")} · {version.snapshot.topology.nodes.length} {t("équipements", "devices")}</small>
                  <div className="library-buttons"><button className="secondary" onClick={() => {
                    const newId = crypto.randomUUID();
                    if (change(current => restoreProjectVersion(current, selected.id, version.id, newId, `${version.snapshot.name} (${version.label})`))) open(newId);
                  }}>{t("Restaurer en copie", "Restore as copy")}</button><button className="danger" onClick={() => setConfirm({ type: "version", id: version.id })}>{t("Supprimer", "Delete")}</button></div>
                  {confirm?.type === "version" && confirm.id === version.id && <div className="library-confirm"><p>{t("Supprimer cette version ?", "Delete this version?")}</p><div className="library-buttons"><button className="secondary" onClick={() => setConfirm(undefined)}>{t("Annuler", "Cancel")}</button><button className="danger" onClick={() => {
                    if (change(current => removeProjectVersion(current, selected.id, version.id))) setConfirm(undefined);
                  }}>{t("Confirmer", "Confirm")}</button></div></div>}
                </div>)}
              </details>
              <details className="library-history"><summary>{t("Comparer les architectures", "Compare architectures")}</summary><label>{t("Référence", "Reference")}<select value={comparisonId} onChange={event => setComparisonId(event.target.value)}><option value="">{t("Sélectionner un projet ou une version", "Choose a project or version")}</option>{references.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>{comparison && reference && <><p>{t("Équipements", "Devices")} +{comparison.added.length} / −{comparison.removed.length} · {comparison.changed.length} {t("modifiés", "changed")} · {t("Liaisons", "Links")} +{comparison.addedLinks} / −{comparison.removedLinks}</p>{comparison.added.length > 0 && <p>+ {comparison.added.join(", ")}</p>}{comparison.removed.length > 0 && <p>− {comparison.removed.join(", ")}</p>}{comparison.changed.map(item => <p key={item.id}>{item.after.hostname} · {item.fields.join(", ")}</p>)}{comparison.changedSections.length > 0 && <p>{comparison.changedSections.join(", ")}</p>}<button className="secondary" onClick={() => download("COMPARAISON-ARCHITECTURES.md", architectureChangeReport(reference.topology, selected.topology))}>{t("Exporter les écarts et candidats de modification", "Export differences and change candidates")}</button></>}</details>
            </>}
          </>}
        </section>
      </div>
    </div>
  </Modal>;
}
