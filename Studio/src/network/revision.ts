import { exportProject, type Project } from "./projects.ts";

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function projectRevision(project: Project): Promise<string> {
  return sha256(new TextEncoder().encode(exportProject(project)));
}
