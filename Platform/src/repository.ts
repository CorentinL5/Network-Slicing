import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";

export const MAX_PROJECTS = 100;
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
}
interface Row {
  id: string;
  name: string;
  topology: Record<string, unknown>;
  revision: number;
  updated_at: Date;
}
function project(row: Row): StoredProject {
  return {
    id: row.id,
    name: row.name,
    topology: row.topology,
    revision: row.revision,
    updatedAt: row.updated_at.toISOString(),
  };
}
function summary(row: Omit<Row, "topology">): ProjectSummary {
  return {
    id: row.id,
    name: row.name,
    revision: row.revision,
    updatedAt: row.updated_at.toISOString(),
  };
}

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
      WHERE n.nspname = 'public' AND c.relname IN ('network_projects', 'network_project_revisions')
    `);
    const row = result.rows[0];
    if (row.privileged || row.tables !== 2 || !row.protected)
      throw new Error("Database role or row-level security is unsafe");
    const policies = await this.pool
      .query(`SELECT tablename, policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename IN ('network_projects', 'network_project_revisions')`);
    if (
      policies.rows.length !== 2 ||
      !policies.rows.some(
        (p) =>
          p.tablename === "network_projects" &&
          p.policyname === "project_subject",
      ) ||
      !policies.rows.some(
        (p) =>
          p.tablename === "network_project_revisions" &&
          p.policyname === "revision_subject",
      )
    )
      throw new Error("Unexpected subject policies");
    const privileges = await this.pool.query(`SELECT
      has_table_privilege(current_user, 'public.network_projects', 'TRUNCATE') OR
      has_table_privilege(current_user, 'public.network_projects', 'DELETE') OR
      has_table_privilege(current_user, 'public.network_project_revisions', 'UPDATE') OR
      has_table_privilege(current_user, 'public.network_project_revisions', 'DELETE') OR
      has_table_privilege(current_user, 'public.network_project_revisions', 'TRUNCATE') AS excessive`);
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
        "SELECT id, name, revision, updated_at FROM public.network_projects WHERE owner_subject = $1 ORDER BY updated_at DESC, id LIMIT 100",
        [subject],
      );
      return result.rows.map(summary);
    });
  }
  async get(subject: string, id: string): Promise<StoredProject | null> {
    return this.transaction(subject, async (client) => {
      const result = await client.query<Row>(
        "SELECT id, name, topology, revision, updated_at FROM public.network_projects WHERE owner_subject = $1 AND id = $2",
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
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [subject],
      );
      const result = await client.query<Row>(
        `UPDATE public.network_projects
        SET name = $4, topology = $5::jsonb, revision = revision + 1, updated_at = now()
        WHERE owner_subject = $1 AND id = $2 AND revision = $3 AND revision < $6
        RETURNING id, name, topology, revision, updated_at`,
        [
          subject,
          id,
          expectedRevision,
          content.name,
          JSON.stringify(content.topology),
          MAX_REVISIONS,
        ],
      );
      if (!result.rows[0]) return null;
      const item = project(result.rows[0]);
      await this.saveRevision(client, subject, item);
      return item;
    });
  }
  async close(): Promise<void> {
    await this.pool.end();
  }
}
