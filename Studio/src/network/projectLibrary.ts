import { addProject, deleteProject, projectSnapshot, type Project, type ProjectStore } from "./projects.ts";

export type ProjectLocation = "projects" | "archived" | "trash";
export function moveProject(store: ProjectStore, id: string, from: ProjectLocation, to: ProjectLocation, replacement: Project): ProjectStore {
  if (from === to) return store;
  const project = store[from]?.find(item => item.id === id);
  if (!project) return store;
  const next = { ...store, [to]: [...(store[to] ?? []), project] };
  if (from === "projects") return deleteProject(next, id, replacement);
  const remaining = (store[from] ?? []).filter(item => item.id !== id);
  return { ...next, [from]: remaining.length ? remaining : undefined, ...(to === "projects" ? { activeProjectId: id } : {}) };
}

export function purgeProject(store: ProjectStore, id: string): ProjectStore {
  const trash = store.trash?.filter(project => project.id !== id);
  return { ...store, trash: trash?.length ? trash : undefined };
}

export function assignFolder(store: ProjectStore, id: string, folder: string): ProjectStore {
  return { ...store, projects: store.projects.map(project => project.id === id
    ? { ...project, folder: folder.trim().slice(0, 120) || undefined } : project) };
}

export function saveProjectVersion(store: ProjectStore, id: string, versionId: string, label: string, createdAt: string): ProjectStore {
  const title = label.trim().slice(0, 120);
  if (!title) return store;
  return { ...store, projects: store.projects.map(project => project.id === id && !project.versions?.some(version => version.id === versionId)
    ? { ...project, versions: [...(project.versions ?? []), { id: versionId, label: title, createdAt, snapshot: projectSnapshot(project) }] } : project) };
}

/** Restore an independent project with a new ID, preserving the original and its history. */
export function restoreProjectVersion(store: ProjectStore, id: string, versionId: string, newId: string, name: string): ProjectStore {
  const project = store.projects.find(item => item.id === id);
  const version = project?.versions?.find(item => item.id === versionId);
  if (!project || !version) return store;
  return addProject(store, { ...structuredClone(version.snapshot), id: newId, name, ...(project.folder ? { folder: project.folder } : {}) });
}

export function removeProjectVersion(store: ProjectStore, id: string, versionId: string): ProjectStore {
  return { ...store, projects: store.projects.map(project => project.id === id
    ? { ...project, versions: project.versions?.filter(version => version.id !== versionId) } : project) };
}
