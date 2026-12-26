import { readDossierDetails, type DossierDetails } from "./dossierDetails.ts";
import type { UserManager } from "oidc-client-ts";
import { validateMonitorReport, type MonitorReport } from "./monitoring.ts";
import {
  readTopology,
  snapshotTopology,
  type Project,
  type Topology,
} from "./projects.ts";

type CloudSettings = {
  authority: string;
  clientId: string;
  scope: string;
  apiBase: string;
};
export type CloudSummary = {
  id: string;
  name: string;
  revision: number;
  updatedAt: string;
  role?: "owner" | "editor" | "viewer";
};
export type CloudReviewRequest = { revision: number; reference: string; requester: string; createdAt: string };
export type CloudApproval = { revision: number; decision: "approved" | "rejected"; reference: string; createdAt: string };
export type CloudMember = { subject: string; role: "editor" | "viewer" };
export type CloudProject = CloudSummary & { topology: Topology; dossier?: DossierDetails };
export type CloudSession = {
  signedIn: boolean;
  callback: boolean;
  error?: string;
};
export type CloudBillingStatus = {
  enabled: boolean;
  state: "free" | "pending" | "pro" | "restricted";
};

function safeApiBase(value: string): string {
  const base = value.replace(/\/+$/, "");
  if (!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(base)) {
    throw new Error("Adresse de l’API invalide.");
  }
  return base;
}

export function cloudSettings(
  authority: string | undefined,
  clientId: string | undefined,
  apiBase: string | undefined,
  protocol: string,
  scope?: string,
): CloudSettings | null {
  if (!authority || !clientId || protocol !== "https:") return null;
  try {
    const url = new URL(authority);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null;
    return {
      authority,
      clientId,
      scope: scope?.trim() || "openid profile",
      apiBase: safeApiBase(apiBase || "/api"),
    };
  } catch {
    return null;
  }
}

const settings = cloudSettings(
  import.meta.env?.VITE_OIDC_AUTHORITY,
  import.meta.env?.VITE_OIDC_CLIENT_ID,
  import.meta.env?.VITE_API_BASE_URL,
  typeof window === "undefined" ? "" : window.location.protocol,
  import.meta.env?.VITE_OIDC_SCOPE,
);
export const cloudConfigured = settings !== null;

let manager: Promise<UserManager> | undefined;
let sessionInitialization: Promise<CloudSession> | undefined;
function getManager(): Promise<UserManager> {
  if (!settings || typeof window === "undefined")
    throw new Error("Cloud indisponible.");
  if (!manager) {
    const config = settings;
    manager = import("oidc-client-ts").then(({ UserManager, InMemoryWebStorage, WebStorageStateStore }) => new UserManager({
      authority: config.authority,
      client_id: config.clientId,
      redirect_uri: window.location.origin + window.location.pathname,
      response_type: "code",
      scope: config.scope,
      disablePKCE: false,
      automaticSilentRenew: false,
      monitorSession: false,
      // The short-lived PKCE transaction must survive the redirect. User tokens
      // remain exclusively in this page's memory.
      stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
      userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
    })).catch(error => { manager = undefined; throw error; });
  }
  return manager;
}

/** Call once at application startup to process an OIDC redirect, if present. */
export function initializeCloud(): Promise<CloudSession> {
  if (!settings || typeof window === "undefined") {
    return Promise.resolve({ signedIn: false, callback: false });
  }
  if (!sessionInitialization) {
    sessionInitialization = (async () => {
      const url = new URL(window.location.href);
      const callback =
        url.searchParams.has("state") &&
        (url.searchParams.has("code") || url.searchParams.has("error"));
      try {
        const client = await getManager();
        const user = callback
          ? await client.signinRedirectCallback()
          : await client.getUser();
        return { signedIn: !!user?.access_token && !user.expired, callback };
      } catch {
        return {
          signedIn: false,
          callback,
          error: "La connexion au service cloud a échoué.",
        };
      } finally {
        if (callback) {
          for (const key of [
            "code",
            "state",
            "session_state",
            "iss",
            "error",
            "error_description",
            "error_uri",
          ]) {
            url.searchParams.delete(key);
          }
          window.history.replaceState(
            window.history.state,
            "",
            url.pathname + url.search + url.hash,
          );
        }
      }
    })();
  }
  return sessionInitialization;
}

export async function signInCloud(): Promise<void> {
  await (await getManager()).signinRedirect();
}

export async function signOutCloud(): Promise<void> {
  await (await getManager()).removeUser();
  sessionInitialization = undefined;
}

async function accessToken(): Promise<string> {
  const user = await (await getManager()).getUser();
  if (!user?.access_token || user.expired)
    throw new Error("Reconnectez-vous au cloud.");
  return user.access_token;
}

export class CloudConflictError extends Error {
  constructor() {
    super(
      "La révision distante a changé. Actualisez la liste et vérifiez le projet avant de réessayer.",
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function validId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
function validRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}
function validDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
function readApproval(value: unknown): CloudApproval {
  if (!isRecord(value) || !validRevision(value.revision) || (value.decision !== "approved" && value.decision !== "rejected") || typeof value.reference !== "string" || !value.reference.trim() || value.reference.length > 240 || !validDate(value.createdAt)) throw new Error("Invalid revision approval");
  return { revision: value.revision, decision: value.decision, reference: value.reference, createdAt: value.createdAt };
}
function readReviewRequest(value: unknown): CloudReviewRequest {
  if (!isRecord(value) || !validRevision(value.revision) || typeof value.reference !== "string" || !value.reference.trim() || value.reference.length > 240 || !validSubject(value.requester) || !validDate(value.createdAt)) throw new Error("Invalid review request");
  return { revision: value.revision, reference: value.reference, requester: value.requester, createdAt: value.createdAt };
}
function validSubject(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= 255 && [...value].every(character => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127);
}
function readSummary(value: unknown): CloudSummary {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value.id,
    ) ||
    typeof value.name !== "string" ||
    !value.name.trim() ||
    value.name.length > 128 ||
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 1 ||
    typeof value.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(value.updatedAt)) ||
    (value.role !== undefined && value.role !== "owner" && value.role !== "editor" && value.role !== "viewer")
  ) {
    throw new Error("Réponse du cloud invalide.");
  }
  return {
    id: value.id,
    name: value.name,
    revision: Number(value.revision),
    updatedAt: value.updatedAt,
    ...(value.role ? { role: value.role as CloudSummary["role"] } : {}),
  };
}
function readCloudProject(value: unknown): CloudProject {
  const summary = readSummary(value);
  if (!isRecord(value)) throw new Error("Réponse du cloud invalide.");
  return { ...summary, topology: readTopology(value.topology), ...(readDossierDetails(value.dossier) ? { dossier: readDossierDetails(value.dossier) } : {}) };
}

/** Requests are explicit, use bearer tokens only, and never follow redirects. */
export function createCloudClient(
  base: string,
  token: () => Promise<string>,
  fetcher: typeof fetch = fetch,
) {
  const api = safeApiBase(base);
  async function request(
    path: string,
    method: "GET" | "POST" | "PUT" | "DELETE",
    body?: unknown,
  ): Promise<unknown> {
    const response = await fetcher(api + path, {
      method,
      headers: {
        Authorization: `Bearer ${await token()}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
    if (response.status === 409) throw new CloudConflictError();
    if (response.status === 401)
      throw new Error("Session expirée. Reconnectez-vous au cloud.");
    if (response.status === 429)
      throw new Error(
        "Limite de requêtes ou quota de stockage atteint. Réessayez plus tard ou exportez une copie locale.",
      );
    if (!response.ok)
      throw new Error(`La requête cloud a échoué (HTTP ${response.status}).`);
    if (response.status === 204) return null;
    return response.json();
  }
  function content(project: Project) {
    if (!project.name.trim() || project.name.length > 128) throw new Error("Nom de projet cloud invalide.");
    const topology = readTopology(snapshotTopology(project.topology));
    const dossier = readDossierDetails(project.dossier);
    return { name: project.name, topology, ...(dossier ? { dossier } : {}) };
  }
  function pathId(id: string) {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        id,
      )
    ) {
      throw new Error("Identifiant cloud invalide.");
    }
    return `/projects/${id}`;
  }
  return {
    async identity(): Promise<string> {
      const value = await request("/session", "GET");
      if (!isRecord(value) || !validSubject(value.subject)) throw new Error("Identité cloud invalide.");
      return value.subject;
    },
    async members(id: string): Promise<CloudMember[]> {
      const value = await request(`${pathId(id)}/members`, "GET");
      if (!Array.isArray(value) || value.length > 50 || value.some(item => !isRecord(item) || !validSubject(item.subject) || (item.role !== "editor" && item.role !== "viewer"))) throw new Error("Liste des collaborateurs invalide.");
      return value.map(item => ({ subject: item.subject, role: item.role }));
    },
    async setMember(id: string, member: CloudMember): Promise<void> {
      if (!validSubject(member.subject) || (member.role !== "editor" && member.role !== "viewer")) throw new Error("Collaborateur invalide.");
      await request(`${pathId(id)}/members`, "PUT", member);
    },
    async removeMember(id: string, subject: string): Promise<void> {
      if (!validSubject(subject)) throw new Error("Collaborateur invalide.");
      await request(`${pathId(id)}/members`, "DELETE", { subject });
    },
    async invitations(id: string) {
      const value = await request(`${pathId(id)}/invitations`, "GET");
      if (!Array.isArray(value) || value.length > 100 || value.some(item => !isRecord(item) || !validId(item.id) || !validSubject(item.subject) || !["editor", "viewer"].includes(String(item.role)) || !validDate(item.expiresAt) || !["pending", "accepted", "revoked", "expired"].includes(String(item.status)))) throw new Error("Invalid invitations");
      return value as { id: string; subject: string; role: CloudMember["role"]; expiresAt: string; status: string }[];
    },
    async invite(id: string, member: CloudMember) {
      if (!validSubject(member.subject) || !["editor", "viewer"].includes(member.role)) throw new Error("Invalid member");
      const value = await request(`${pathId(id)}/invitations`, "POST", member);
      if (!isRecord(value) || !validId(value.id) || typeof value.token !== "string" || !/^[a-f0-9]{64}$/.test(value.token) || !validDate(value.expiresAt)) throw new Error("Invalid invitation");
      return { token: value.token, expiresAt: value.expiresAt };
    },
    async revokeInvitation(id: string, invitationId: string) {
      if (!validId(invitationId)) throw new Error("Invalid invitation ID");
      await request(`${pathId(id)}/invitations/${invitationId}`, "DELETE");
    },
    async acceptInvitation(invitationToken: string) {
      if (!/^[a-f0-9]{64}$/.test(invitationToken)) throw new Error("Invalid invitation token");
      const value = await request("/invitations/accept", "POST", { token: invitationToken });
      if (!isRecord(value) || !validId(value.projectId)) throw new Error("Invalid invitation response");
      return value.projectId;
    },
    async history(id: string) {
      const value = await request(`${pathId(id)}/history`, "GET");
      if (!Array.isArray(value) || value.length > 1000 || value.some(item => !isRecord(item) || !validRevision(item.revision) || typeof item.name !== "string" || item.name.length > 128 || !validDate(item.createdAt))) throw new Error("Invalid revision history");
      return value.map(item => {
        const approval = item.approval === undefined ? undefined : readApproval(item.approval);
        if (approval && approval.revision !== item.revision) throw new Error("Approval revision mismatch");
        const reviewRequest = item.reviewRequest === undefined ? undefined : readReviewRequest(item.reviewRequest);
        if (reviewRequest && reviewRequest.revision !== item.revision) throw new Error("Review request revision mismatch");
        return { revision: Number(item.revision), name: String(item.name), createdAt: String(item.createdAt), ...(approval ? { approval } : {}), ...(reviewRequest ? { reviewRequest } : {}) };
      });
    },
    async requestReview(id: string, revision: number, reference: string) {
      if (!validRevision(revision) || !reference.trim() || reference.length > 240) throw new Error("Invalid review request");
      const result = readReviewRequest(await request(`${pathId(id)}/review-request`, "POST", { revision, reference: reference.trim() }));
      if (result.revision !== revision) throw new Error("Review request revision mismatch");
      return result;
    },
    async approve(id: string, revision: number, decision: CloudApproval["decision"], reference: string) {
      if (!validRevision(revision) || !["approved", "rejected"].includes(decision) || !reference.trim() || reference.length > 240) throw new Error("Invalid approval");
      const approval = readApproval(await request(`${pathId(id)}/approval`, "POST", { revision, decision, reference: reference.trim() }));
      if (approval.revision !== revision || approval.decision !== decision) throw new Error("Approval response mismatch");
      return approval;
    },
    async snapshot(id: string, revision: number) {
      if (!validRevision(revision)) throw new Error("Invalid revision");
      const value = readCloudProject(await request(`${pathId(id)}/history/${revision}`, "GET"));
      if (value.revision !== revision || value.id.toLowerCase() !== id.toLowerCase()) throw new Error("Invalid snapshot");
      return value;
    },
    async activity(id: string) {
      const value = await request(`${pathId(id)}/activity`, "GET");
      if (!Array.isArray(value) || value.length > 100 || value.some(item => !isRecord(item) || !validId(item.id) || !["created", "updated", "member_invited", "invite_revoked", "member_joined", "member_removed", "member_changed"].includes(String(item.action)) || !validDate(item.createdAt) || (item.revision !== undefined && !validRevision(item.revision)))) throw new Error("Invalid project activity");
      return value as { id: string; action: string; revision?: number; createdAt: string }[];
    },
    async monitorAgents(
      id: string,
    ): Promise<{ agentId: string; collectedAt: string }[]> {
      const value = await request(`${pathId(id)}/monitoring`, "GET");
      if (
        !Array.isArray(value) ||
        value.length > 8 ||
        value.some(
          (item) =>
            !isRecord(item) ||
            typeof item.agentId !== "string" ||
            !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(item.agentId) ||
            typeof item.collectedAt !== "string" ||
            !Number.isFinite(Date.parse(item.collectedAt)),
        )
      )
        throw new Error("Liste des agents invalide.");
      return value as { agentId: string; collectedAt: string }[];
    },
    async entitlements() {
      const value = await request("/entitlements", "GET");
      if (!isRecord(value) || value.environment !== "sandbox" || !["free", "pending", "pro", "restricted"].includes(String(value.state)) || typeof value.collaboration !== "boolean" || typeof value.monitoring !== "boolean" || typeof value.beta !== "boolean") throw new Error("Invalid entitlements");
      return { state: value.state as CloudBillingStatus["state"], collaboration: value.collaboration, monitoring: value.monitoring, beta: value.beta };
    },
    async billingStatus(): Promise<CloudBillingStatus> {
      const value = await request("/billing/status", "GET");
      if (
        !isRecord(value) ||
        value.environment !== "sandbox" ||
        typeof value.enabled !== "boolean" ||
        !["free", "pending", "pro", "restricted"].includes(String(value.state))
      )
        throw new Error("État d'abonnement invalide.");
      return {
        enabled: value.enabled,
        state: value.state as "free" | "pending" | "pro" | "restricted",
      };
    },
    async sandboxCheckout(term: "monthly" | "yearly"): Promise<string> {
      const value = await request("/billing/checkout", "POST", { term });
      if (
        !isRecord(value) ||
        value.environment !== "sandbox" ||
        typeof value.url !== "string"
      )
        throw new Error("Paiement de test indisponible.");
      const url = new URL(value.url);
      if (url.protocol !== "https:" || url.username || url.password)
        throw new Error("Adresse de paiement invalide.");
      return url.href;
    },
    async monitorHistory(
      id: string,
      agentId: string,
    ): Promise<MonitorReport[]> {
      if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(agentId))
        throw new Error("Agent invalide.");
      const value = await request(`${pathId(id)}/monitoring/${agentId}`, "GET");
      if (!Array.isArray(value) || value.length > 12)
        throw new Error("Historique invalide.");
      return value.map((item) => validateMonitorReport(item, true));
    },
    async list(): Promise<CloudSummary[]> {
      const value = await request("/projects", "GET");
      if (!Array.isArray(value) || value.length > 100)
        throw new Error("Liste cloud invalide.");
      return value.map(readSummary);
    },
    async get(id: string): Promise<CloudProject> {
      const result = readCloudProject(await request(pathId(id), "GET"));
      if (result.id.toLowerCase() !== id.toLowerCase())
        throw new Error("Identifiant cloud incohérent.");
      return result;
    },
    async create(project: Project): Promise<CloudProject> {
      return readCloudProject(
        await request("/projects", "POST", content(project)),
      );
    },
    async update(
      id: string,
      revision: number,
      project: Project,
    ): Promise<CloudProject> {
      if (!Number.isSafeInteger(revision) || revision < 1)
        throw new Error("Révision invalide.");
      const result = readCloudProject(
        await request(pathId(id), "PUT", {
          ...content(project),
          expectedRevision: revision,
        }),
      );
      if (
        result.id.toLowerCase() !== id.toLowerCase() ||
        result.revision !== revision + 1
      ) {
        throw new Error("Révision cloud incohérente.");
      }
      return result;
    },
  };
}

export function cloudClient() {
  if (!settings) throw new Error("Cloud indisponible.");
  return createCloudClient(settings.apiBase, accessToken);
}

export function localCopy(project: CloudProject, id: string): Project {
  return {
    id,
    name: project.name,
    topology: snapshotTopology(project.topology),
    ...(readDossierDetails(project.dossier) ? { dossier: readDossierDetails(project.dossier) } : {}),
  };
}
