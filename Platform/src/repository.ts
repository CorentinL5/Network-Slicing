import { randomUUID } from "node:crypto";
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
export type ProjectSummary = Omit<StoredProject, "topology">;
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
  members?(subject: string, id: string): Promise<ProjectMember[] | null>;
  setMember?(subject: string, id: string, member: ProjectMember): Promise<boolean>;
  removeMember?(subject: string, id: string, member: string): Promise<boolean>;
}
interface Row {
  id: string;
  name: string;
  topology: Record<string, unknown>;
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
      WHERE n.nspname = 'public' AND c.relname IN ('network_projects', 'network_project_revisions', 'network_project_members')
    `);
    const row = result.rows[0];
    if (row.privileged || row.tables !== 3 || !row.protected)
      throw new Error("Database role or row-level security is unsafe");
    const policies = await this.pool
      .query(`SELECT tablename, policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename IN ('network_projects', 'network_project_revisions', 'network_project_members')`);
    const expected = ["network_projects:project_read", "network_projects:project_insert",
      "network_projects:project_update", "network_project_revisions:revision_read",
      "network_project_revisions:revision_insert", "network_project_members:member_read",
      "network_project_members:member_insert", "network_project_members:member_update",
      "network_project_members:member_delete"];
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
      has_any_column_privilege(current_user, 'public.network_project_revisions', 'UPDATE') AS excessive`);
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
        `SELECT p.id, p.name, p.topology, p.revision, p.updated_at, ${accessRole}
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
      (owner_subject, project_id, revision, name, topology) VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        subject,
        item.id,
        item.revision,
        item.name,
        JSON.stringify(item.topology),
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
        (owner_subject, id, name, topology, revision) VALUES ($1, $2, $3, $4::jsonb, 1)
        RETURNING id, name, topology, revision, updated_at`,
        [subject, randomUUID(), content.name, JSON.stringify(content.topology)],
      );
      const item = project(result.rows[0]);
      await this.saveRevision(client, subject, item);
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
        SET name = $4, topology = $5::jsonb, revision = revision + 1, updated_at = now()
        WHERE owner_subject = $1 AND id = $2 AND revision = $3 AND revision < $6
        RETURNING id, name, topology, revision, updated_at`,
        [
          entry.owner_subject,
          id,
          expectedRevision,
          content.name,
          JSON.stringify(content.topology),
          MAX_REVISIONS,
        ],
      );
      if (!result.rows[0]) return null;
      const item = project(result.rows[0]);
      item.role = entry.role;
      // Revision quotas belong to the owner, including edits by collaborators.
      // The update above must pass the editor RLS policy before changing context.
      await client.query("SELECT set_config('app.subject', $1, true)", [entry.owner_subject]);
      await this.saveRevision(client, entry.owner_subject, item);
      return item;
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
      const count = await client.query<{ count: number; present: boolean }>(
        `SELECT count(*)::int AS count, coalesce(bool_or(member_subject = $3), false) AS present
         FROM public.network_project_members WHERE owner_subject = $1 AND project_id = $2`, [subject, id, member.subject]);
      if (count.rows[0].count >= MAX_PROJECT_MEMBERS && !count.rows[0].present) throw new ProjectQuotaError();
      await client.query(
        `INSERT INTO public.network_project_members (owner_subject, project_id, member_subject, role)
         VALUES ($1, $2, $3, $4) ON CONFLICT (owner_subject, project_id, member_subject)
         DO UPDATE SET role = EXCLUDED.role`,
        [subject, id, member.subject, member.role],
      );
      return true;
    });
  }
  async removeMember(subject: string, id: string, member: string): Promise<boolean> {
    return this.transaction(subject, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [subject]);
      if (!(await this.owns(client, subject, id))) return false;
      await client.query(
        "DELETE FROM public.network_project_members WHERE owner_subject = $1 AND project_id = $2 AND member_subject = $3",
        [subject, id, member],
      );
      return true;
    });
  }
  async close(): Promise<void> {
    await this.pool.end();
  }
}
