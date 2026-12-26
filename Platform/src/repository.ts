import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";

export const MAX_PROJECTS = 100;
export const MAX_PROJECT_MEMBERS = 50;
export const MAX_REVISIONS = 1000;
export const MAX_SUBJECT_REVISION_BYTES = 64 * 1024 * 1024;
export const MAX_SUBJECT_REVISIONS = 10_000;
export class ProjectQuotaError extends Error {}

export interface ProjectContent {
  name: string;
  topology: Record<string, unknown>;
  dossier?: Record<string, string>;
}
export interface StoredProject extends ProjectContent {
  id: string;
  revision: number;
  updatedAt: string;
  role?: ProjectRole;
}
export type ProjectRole = "owner" | "editor" | "viewer";
export type MemberRole = Exclude<ProjectRole, "owner">;
export interface ProjectMember {
  subject: string;
  role: MemberRole;
}
export type ProjectSummary = Omit<StoredProject, "topology" | "dossier">;
export type ApprovalDecision = "approved" | "rejected";
export interface RevisionApproval { revision: number; decision: ApprovalDecision; reference: string; createdAt: string }
export interface ReviewRequest { revision: number; reference: string; requester: string; createdAt: string }
export interface HistoryEntry { revision: number; name: string; createdAt: string; approval?: RevisionApproval; reviewRequest?: ReviewRequest }
export interface ActivityEntry { id: string; action: string; revision?: number; createdAt: string }
export interface Invitation { id: string; subject: string; role: MemberRole; expiresAt: string; status: string }
export interface CreatedInvitation { id: string; token: string; expiresAt: string }
export interface ProjectRepository {
  list(subject: string): Promise<ProjectSummary[]>;
  get(subject: string, id: string): Promise<StoredProject | null>;
  create(subject: string, content: ProjectContent): Promise<StoredProject>;
  update(
    subject: string,
    id: string,
    expectedRevision: number,
    content: ProjectContent,
  ): Promise<StoredProject | null>;
  requestReview?(subject: string, id: string, revision: number, reference: string): Promise<ReviewRequest | null>;
  approve?(subject: string, id: string, revision: number, decision: ApprovalDecision, reference: string): Promise<RevisionApproval | null>;
  history?(subject: string, id: string): Promise<HistoryEntry[] | null>;
  snapshot?(subject: string, id: string, revision: number): Promise<StoredProject | null>;
  activity?(subject: string, id: string): Promise<ActivityEntry[] | null>;
  invitations?(subject: string, id: string): Promise<Invitation[] | null>;
  invite?(subject: string, id: string, member: ProjectMember): Promise<CreatedInvitation | null>;
  revokeInvite?(subject: string, id: string, invitationId: string): Promise<boolean>;
  acceptInvite?(subject: string, token: string): Promise<string | null>;
  members?(subject: string, id: string): Promise<ProjectMember[] | null>;
  setMember?(subject: string, id: string, member: ProjectMember): Promise<boolean>;
  removeMember?(subject: string, id: string, member: string): Promise<boolean>;
}
interface Row {
  id: string;
  name: string;
  topology: Record<string, unknown>;
  dossier?: Record<string, string> | null;
  revision: number;
  updated_at: Date;
  owner_subject?: string;
  role?: ProjectRole;
}
function project(row: Row): StoredProject {
  return {
    id: row.id,
    name: row.name,
    topology: row.topology,
    ...(row.dossier ? { dossier: row.dossier } : {}),
    revision: row.revision,
    updatedAt: row.updated_at.toISOString(),
    role: row.role ?? "owner",
  };
}
function summary(row: Omit<Row, "topology">): ProjectSummary {
  return {
    id: row.id,
    name: row.name,
    revision: row.revision,
    updatedAt: row.updated_at.toISOString(),
    role: row.role ?? "owner",
  };
}

const accessRole = `CASE WHEN p.owner_subject = $1 THEN 'owner' ELSE
  (SELECT m.role FROM public.network_project_members m WHERE m.owner_subject = p.owner_subject
    AND m.project_id = p.id AND m.member_subject = $1) END AS role`;

export class PostgresProjects implements ProjectRepository {
  readonly pool: Pool;
  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 10,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10_000,
      idle_in_transaction_session_timeout: 30_000,
    });
  }
  async checkSecurity(): Promise<void> {
    const result = await this.pool.query(`
      SELECT
        EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole)
          AND pg_has_role(current_user, r.oid, 'MEMBER')) AS privileged,
        count(*)::int AS tables,
        bool_and(c.relrowsecurity AND c.relforcerowsecurity AND
          NOT pg_has_role(current_user, c.relowner, 'MEMBER')) AS protected
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname IN ('network_projects', 'network_project_revisions', 'network_project_members', 'network_project_activity', 'network_project_invitations', 'network_project_approvals', 'network_project_review_requests')
    `);
    const row = result.rows[0];
    if (row.privileged || row.tables !== 7 || !row.protected)
      throw new Error("Database role or row-level security is unsafe");
    const policies = await this.pool
      .query(`SELECT tablename, policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename IN ('network_projects', 'network_project_revisions', 'network_project_members', 'network_project_activity', 'network_project_invitations', 'network_project_approvals', 'network_project_review_requests')`);
    const expected = ["network_projects:project_read", "network_projects:project_insert",
      "network_projects:project_update", "network_project_revisions:revision_read",
      "network_project_revisions:revision_insert", "network_project_members:member_read",
      "network_project_members:member_insert", "network_project_members:member_update",
      "network_project_members:member_delete", "network_project_activity:activity_read",
      "network_project_activity:activity_insert", "network_project_invitations:invitation_read",
      "network_project_invitations:invitation_insert", "network_project_invitations:invitation_update",
      "network_project_approvals:approval_read", "network_project_approvals:approval_insert",
      "network_project_review_requests:review_request_read", "network_project_review_requests:review_request_insert"];
    if (policies.rows.length !== expected.length ||
      expected.some((name) => !policies.rows.some((p) => `${p.tablename}:${p.policyname}` === name)))
      throw new Error("Unexpected subject policies");
    const privileges = await this.pool.query(`SELECT
      has_table_privilege(current_user, 'public.network_projects', 'TRUNCATE') OR
      has_table_privilege(current_user, 'public.network_projects', 'DELETE') OR
      has_table_privilege(current_user, 'public.network_project_revisions', 'UPDATE') OR
      has_table_privilege(current_user, 'public.network_project_revisions', 'DELETE') OR
      has_table_privilege(current_user, 'public.network_project_revisions', 'TRUNCATE') OR
      has_table_privilege(current_user, 'public.network_project_members', 'TRUNCATE') OR
      has_column_privilege(current_user, 'public.network_projects', 'owner_subject', 'UPDATE') OR
      has_column_privilege(current_user, 'public.network_projects', 'id', 'UPDATE') OR
      has_column_privilege(current_user, 'public.network_project_members', 'owner_subject', 'UPDATE') OR
      has_column_privilege(current_user, 'public.network_project_members', 'project_id', 'UPDATE') OR
      has_column_privilege(current_user, 'public.network_project_members', 'member_subject', 'UPDATE') OR
      has_any_column_privilege(current_user, 'public.network_project_revisions', 'UPDATE') OR
      has_any_column_privilege(current_user, 'public.network_project_approvals', 'UPDATE') OR
      has_table_privilege(current_user, 'public.network_project_approvals', 'DELETE') OR
      has_table_privilege(current_user, 'public.network_project_approvals', 'TRUNCATE') OR
      has_any_column_privilege(current_user, 'public.network_project_review_requests', 'UPDATE') OR
      has_table_privilege(current_user, 'public.network_project_review_requests', 'DELETE') OR
      has_table_privilege(current_user, 'public.network_project_review_requests', 'TRUNCATE') AS excessive`);
    if (privileges.rows[0].excessive)
      throw new Error("Excessive database privileges");
  }
  private async transaction<T>(
    subject: string,
    action: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.subject', $1, true)", [
        subject,
      ]);
      const result = await action(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* Preserve the original failure. */
      }
      throw error;
    } finally {
      client.release();
    }
  }
  async list(subject: string): Promise<ProjectSummary[]> {
    return this.transaction(subject, async (client) => {
      const result = await client.query(
        `SELECT p.id, p.name, p.revision, p.updated_at, ${accessRole}
         FROM public.network_projects p ORDER BY p.updated_at DESC, p.id LIMIT 100`,
        [subject],
      );
      return result.rows.map(summary);
    });
  }
  async get(subject: string, id: string): Promise<StoredProject | null> {
    return this.transaction(subject, async (client) => {
      const result = await client.query<Row>(
        `SELECT p.id, p.name, p.topology, p.dossier, p.revision, p.updated_at, ${accessRole}
         FROM public.network_projects p WHERE p.id = $2`,
        [subject, id],
      );
      return result.rows[0] ? project(result.rows[0]) : null;
    });
  }
  private async saveRevision(
    client: PoolClient,
    subject: string,
    item: StoredProject,
  ): Promise<void> {
    await client.query(
      `INSERT INTO public.network_project_revisions
      (owner_subject, project_id, revision, name, topology, dossier) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
      [
        subject,
        item.id,
        item.revision,
        item.name,
        JSON.stringify(item.topology),
        item.dossier ? JSON.stringify(item.dossier) : null,
      ],
    );
    const usage = await client.query<{ total: string; count: string }>(
      "SELECT coalesce(sum(payload_bytes), 0)::text AS total, count(*)::text AS count FROM public.network_project_revisions WHERE owner_subject = $1",
      [subject],
    );
    if (
      Number(usage.rows[0].total) > MAX_SUBJECT_REVISION_BYTES ||
      Number(usage.rows[0].count) > MAX_SUBJECT_REVISIONS
    )
      throw new ProjectQuotaError();
  }
  async create(
    subject: string,
    content: ProjectContent,
  ): Promise<StoredProject> {
    return this.transaction(subject, async (client) => {
      // Serialize concurrent creates for this subject before checking the quota.
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [subject],
      );
      const count = await client.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM public.network_projects WHERE owner_subject = $1",
        [subject],
      );
      if (count.rows[0].count >= MAX_PROJECTS) throw new ProjectQuotaError();
      const result = await client.query<Row>(
        `INSERT INTO public.network_projects
        (owner_subject, id, name, topology, dossier, revision) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, 1)
        RETURNING id, name, topology, dossier, revision, updated_at`,
        [subject, randomUUID(), content.name, JSON.stringify(content.topology), content.dossier ? JSON.stringify(content.dossier) : null],
      );
      const item = project(result.rows[0]);
      await this.saveRevision(client, subject, item);
      await this.log(client, subject, item.id, "created", item.revision);
      return item;
    });
  }
  async update(
    subject: string,
    id: string,
    expectedRevision: number,
    content: ProjectContent,
  ): Promise<StoredProject | null> {
    return this.transaction(subject, async (client) => {
      const access = await client.query<{ owner_subject: string; role: ProjectRole }>(
        `SELECT p.owner_subject, ${accessRole} FROM public.network_projects p WHERE p.id = $2`,
        [subject, id],
      );
      const entry = access.rows[0];
      if (!entry || entry.role === "viewer") return null;
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [entry.owner_subject],
      );
      const result = await client.query<Row>(
        `UPDATE public.network_projects
        SET name = $4, topology = $5::jsonb, dossier = $7::jsonb, revision = revision + 1, updated_at = now()
        WHERE owner_subject = $1 AND id = $2 AND revision = $3 AND revision < $6
        RETURNING id, name, topology, dossier, revision, updated_at`,
        [
          entry.owner_subject,
          id,
          expectedRevision,
          content.name,
          JSON.stringify(content.topology),
          MAX_REVISIONS,
          content.dossier ? JSON.stringify(content.dossier) : null,
        ],
      );
      if (!result.rows[0]) return null;
      const item = project(result.rows[0]);
      item.role = entry.role;
      // Revision quotas belong to the owner, including edits by collaborators.
      // The update above must pass the editor RLS policy before changing context.
      await client.query("SELECT set_config('app.subject', $1, true)", [entry.owner_subject]);
      await this.saveRevision(client, entry.owner_subject, item);
      await this.log(client, entry.owner_subject, id, "updated", item.revision);
      return item;
    });
  }
  private async log(client: PoolClient, owner: string, id: string, action: string, revision?: number): Promise<void> {
    await client.query(
      `INSERT INTO public.network_project_activity (id, owner_subject, project_id, action, revision)
       VALUES ($1, $2, $3, $4, $5)`, [randomUUID(), owner, id, action, revision ?? null]);
  }
  async requestReview(subject: string, id: string, revision: number, reference: string): Promise<ReviewRequest | null> {
    return this.transaction(subject, async client => {
      const access = await client.query<{ owner_subject: string; role: ProjectRole }>(
        `SELECT p.owner_subject, ${accessRole} FROM public.network_projects p WHERE p.id = $2`, [subject, id]);
      const entry = access.rows[0];
      if (!entry || entry.role === "viewer") return null;
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [entry.owner_subject]);
      const result = await client.query<{ created_at: Date }>(
        `INSERT INTO public.network_project_review_requests (owner_subject, project_id, revision, requester_subject, reference)
         SELECT p.owner_subject, p.id, p.revision, $4, $5 FROM public.network_projects p
         WHERE p.owner_subject = $1 AND p.id = $2 AND p.revision = $3 AND ($1 = $4 OR EXISTS (
           SELECT 1 FROM public.network_project_members m WHERE m.owner_subject = p.owner_subject AND m.project_id = p.id AND m.member_subject = $4 AND m.role = 'editor'
         )) AND NOT EXISTS (SELECT 1 FROM public.network_project_approvals a WHERE a.owner_subject = p.owner_subject AND a.project_id = p.id AND a.revision = p.revision)
         ON CONFLICT DO NOTHING RETURNING created_at`, [entry.owner_subject, id, revision, subject, reference]);
      return result.rows[0] ? { revision, reference, requester: subject, createdAt: result.rows[0].created_at.toISOString() } : null;
    });
  }
  async approve(subject: string, id: string, revision: number, decision: ApprovalDecision, reference: string): Promise<RevisionApproval | null> {
    return this.transaction(subject, async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [subject]);
      const current = await client.query("SELECT revision FROM public.network_projects WHERE owner_subject = $1 AND id = $2 AND revision = $3", [subject, id, revision]);
      if (!current.rowCount) return null;
      const result = await client.query<{ created_at: Date }>(
        `INSERT INTO public.network_project_approvals (owner_subject, project_id, revision, decision, reference)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING created_at`, [subject, id, revision, decision, reference]);
      return result.rows[0] ? { revision, decision, reference, createdAt: result.rows[0].created_at.toISOString() } : null;
    });
  }
  async history(subject: string, id: string): Promise<HistoryEntry[] | null> {
    if (!(await this.get(subject, id))) return null;
    return this.transaction(subject, async client => {
      const result = await client.query<{revision: number; name: string; created_at: Date; decision: ApprovalDecision | null; reference: string | null; decided_at: Date | null; request_reference: string | null; requester_subject: string | null; requested_at: Date | null}>(
        `SELECT r.revision, r.name, r.created_at, a.decision, a.reference, a.created_at AS decided_at, q.reference AS request_reference, q.requester_subject, q.created_at AS requested_at
         FROM public.network_project_revisions r LEFT JOIN public.network_project_approvals a
         ON a.owner_subject = r.owner_subject AND a.project_id = r.project_id AND a.revision = r.revision
         LEFT JOIN public.network_project_review_requests q ON q.owner_subject = r.owner_subject AND q.project_id = r.project_id AND q.revision = r.revision
         WHERE r.project_id = $1 ORDER BY r.revision DESC LIMIT 1000`, [id]);
      return result.rows.map(r => ({ revision: r.revision, name: r.name, createdAt: r.created_at.toISOString(),
        ...(r.decision && r.reference && r.decided_at ? { approval: { revision: r.revision, decision: r.decision, reference: r.reference, createdAt: r.decided_at.toISOString() } } : {}),
        ...(r.request_reference && r.requester_subject && r.requested_at ? { reviewRequest: { revision: r.revision, reference: r.request_reference, requester: r.requester_subject, createdAt: r.requested_at.toISOString() } } : {}) }));
    });
  }
  async snapshot(subject: string, id: string, revision: number): Promise<StoredProject | null> {
    return this.transaction(subject, async client => {
      const result = await client.query<Row>(
        `SELECT p.id, r.name, r.topology, r.dossier, r.revision, r.created_at AS updated_at, ${accessRole}
         FROM public.network_projects p JOIN public.network_project_revisions r
           ON r.owner_subject = p.owner_subject AND r.project_id = p.id
         WHERE p.id = $2 AND r.revision = $3`, [subject, id, revision]);
      return result.rows[0] ? project(result.rows[0]) : null;
    });
  }
  async activity(subject: string, id: string): Promise<ActivityEntry[] | null> {
    if (!(await this.get(subject, id))) return null;
    return this.transaction(subject, async client => {
      const result = await client.query<{id: string; action: string; revision: number | null; created_at: Date}>(
        `SELECT id, action, revision, created_at FROM public.network_project_activity
         WHERE project_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100`, [id]);
      return result.rows.map(r => ({ id: r.id, action: r.action, ...(r.revision ? {revision: r.revision} : {}), createdAt: r.created_at.toISOString() }));
    });
  }
  async invitations(subject: string, id: string): Promise<Invitation[] | null> {
    return this.transaction(subject, async client => {
      if (!(await this.owns(client, subject, id))) return null;
      const result = await client.query<{id: string; invitee_subject: string; role: MemberRole; expires_at: Date; status: string}>(
        `SELECT id, invitee_subject, role, expires_at, CASE WHEN accepted_at IS NOT NULL THEN 'accepted'
         WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN expires_at <= now() THEN 'expired' ELSE 'pending' END AS status
         FROM public.network_project_invitations WHERE owner_subject = $1 AND project_id = $2
         ORDER BY expires_at DESC LIMIT 100`, [subject, id]);
      return result.rows.map(r => ({id: r.id, subject: r.invitee_subject, role: r.role, expiresAt: r.expires_at.toISOString(), status: r.status}));
    });
  }
  async invite(subject: string, id: string, member: ProjectMember): Promise<CreatedInvitation | null> {
    return this.transaction(subject, async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [subject]);
      if (subject === member.subject || !(await this.owns(client, subject, id))) return null;
      const total = await client.query<{count: number}>(
        "SELECT count(*)::int AS count FROM public.network_project_invitations WHERE owner_subject = $1 AND project_id = $2",
        [subject, id]);
      if (total.rows[0].count >= 1000) throw new ProjectQuotaError();
      const pending = await client.query<{count: number}>(
        `SELECT count(*)::int AS count FROM public.network_project_invitations
         WHERE owner_subject = $1 AND project_id = $2 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()`, [subject, id]);
      if (pending.rows[0].count >= MAX_PROJECT_MEMBERS) throw new ProjectQuotaError();
      await client.query(`UPDATE public.network_project_invitations SET revoked_at = now()
        WHERE owner_subject = $1 AND project_id = $2 AND invitee_subject = $3 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [subject, id, member.subject]);
      const token = randomBytes(32).toString("hex");
      const hash = createHash("sha256").update(token).digest("hex");
      const inviteId = randomUUID();
      const result = await client.query<{expires_at: Date}>(
        `INSERT INTO public.network_project_invitations (id, owner_subject, project_id, invitee_subject, role, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, now() + interval '24 hours') RETURNING expires_at`,
        [inviteId, subject, id, member.subject, member.role, hash]);
      await this.log(client, subject, id, "member_invited");
      return {id: inviteId, token, expiresAt: result.rows[0].expires_at.toISOString()};
    });
  }
  async revokeInvite(subject: string, id: string, invitationId: string): Promise<boolean> {
    return this.transaction(subject, async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [subject]);
      if (!(await this.owns(client, subject, id))) return false;
      const result = await client.query(`UPDATE public.network_project_invitations SET revoked_at = now()
        WHERE owner_subject = $1 AND project_id = $2 AND id = $3 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [subject, id, invitationId]);
      if (result.rowCount) await this.log(client, subject, id, "invite_revoked");
      return result.rowCount === 1;
    });
  }
  async acceptInvite(subject: string, token: string): Promise<string | null> {
    const hash = createHash("sha256").update(token).digest("hex");
    return this.transaction(subject, async client => {
      const found = await client.query<{owner_subject: string; project_id: string}>(
        `SELECT owner_subject, project_id FROM public.network_project_invitations
         WHERE token_hash = $1 AND invitee_subject = $2 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()`,
        [hash, subject]);
      if (!found.rows[0]) return null;
      const {owner_subject: owner, project_id: id} = found.rows[0];
      // Serialize all membership changes on the owner, then recheck the invitation.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [owner]);
      await client.query("SELECT set_config('app.subject', $1, true)", [owner]);
      const active = await client.query<{role: MemberRole}>(
        `SELECT role FROM public.network_project_invitations WHERE token_hash = $1 AND owner_subject = $2
         AND invitee_subject = $3 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now() FOR UPDATE`,
        [hash, owner, subject]);
      if (!active.rows[0]) return null;
      const count = await client.query<{count: number; present: boolean}>(
        `SELECT count(*)::int AS count, coalesce(bool_or(member_subject = $3), false) AS present
         FROM public.network_project_members WHERE owner_subject = $1 AND project_id = $2`, [owner, id, subject]);
      if (count.rows[0].count >= MAX_PROJECT_MEMBERS && !count.rows[0].present) throw new ProjectQuotaError();
      await client.query(`INSERT INTO public.network_project_members (owner_subject, project_id, member_subject, role)
        VALUES ($1, $2, $3, $4) ON CONFLICT (owner_subject, project_id, member_subject) DO UPDATE SET role = EXCLUDED.role`,
        [owner, id, subject, active.rows[0].role]);
      await client.query("UPDATE public.network_project_invitations SET accepted_at = now() WHERE token_hash = $1", [hash]);
      await this.log(client, owner, id, "member_joined");
      return id;
    });
  }
  private async owns(client: PoolClient, subject: string, id: string): Promise<boolean> {
    const result = await client.query(
      "SELECT 1 FROM public.network_projects WHERE owner_subject = $1 AND id = $2",
      [subject, id],
    );
    return result.rowCount === 1;
  }
  async members(subject: string, id: string): Promise<ProjectMember[] | null> {
    return this.transaction(subject, async (client) => {
      if (!(await this.owns(client, subject, id))) return null;
      const result = await client.query<ProjectMember>(
        `SELECT member_subject AS subject, role FROM public.network_project_members
         WHERE owner_subject = $1 AND project_id = $2 ORDER BY member_subject`,
        [subject, id],
      );
      return result.rows;
    });
  }
  async setMember(subject: string, id: string, member: ProjectMember): Promise<boolean> {
    return this.transaction(subject, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [subject]);
      if (subject === member.subject || !(await this.owns(client, subject, id))) return false;
      const changed = await client.query(
        `UPDATE public.network_project_members SET role = $4
         WHERE owner_subject = $1 AND project_id = $2 AND member_subject = $3`,
        [subject, id, member.subject, member.role]);
      if (!changed.rowCount) return false;
      await client.query(`UPDATE public.network_project_invitations SET revoked_at = now()
        WHERE owner_subject = $1 AND project_id = $2 AND invitee_subject = $3 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [subject, id, member.subject]);
      await this.log(client, subject, id, "member_changed");
      return true;
    });
  }
  async removeMember(subject: string, id: string, member: string): Promise<boolean> {
    return this.transaction(subject, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [subject]);
      if (!(await this.owns(client, subject, id))) return false;
      await client.query(`UPDATE public.network_project_invitations SET revoked_at = now()
        WHERE owner_subject = $1 AND project_id = $2 AND invitee_subject = $3 AND accepted_at IS NULL AND revoked_at IS NULL`, [subject, id, member]);
      await client.query(
        "DELETE FROM public.network_project_members WHERE owner_subject = $1 AND project_id = $2 AND member_subject = $3",
        [subject, id, member],
      );
      await this.log(client, subject, id, "member_removed");
      return true;
    });
  }
  async close(): Promise<void> {
    await this.pool.end();
  }
}
