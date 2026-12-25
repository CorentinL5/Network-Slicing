import { createServer, type Server } from "node:https";
import { readFileSync } from "node:fs";
import { TLSSocket } from "node:tls";
import type { Pool, PoolClient } from "pg";

type Sample = {
  collectedAt: string;
  intervalSeconds: number;
  targets: { name: string }[];
} & Record<string, unknown>;
const validator = (await import(
  new URL("../../Studio/src/network/monitoring.ts", import.meta.url).href
)) as { validateMonitorReport(value: unknown, cloud: boolean): Sample };
const MAX_BYTES = 256 * 1024;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const alias = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
export interface AgentIdentity {
  subject: string;
  projectId: string;
  agentId: string;
  targets: string[];
}
export interface MonitorReadRepository {
  list(
    subject: string,
    projectId: string,
  ): Promise<{ agentId: string; collectedAt: string }[]>;
  history(
    subject: string,
    projectId: string,
    agentId: string,
  ): Promise<unknown[]>;
}
export interface MonitorRepository extends MonitorReadRepository {
  ingest(identity: AgentIdentity, sample: Sample): Promise<boolean>;
}

export function readAgentRegistry(source: string): Map<string, AgentIdentity> {
  if (source.length > 128_000) throw new Error("Agent registry too large");
  const raw: unknown = JSON.parse(source);
  if (!Array.isArray(raw) || raw.length > 128)
    throw new Error("Invalid agent registry");
  const result = new Map<string, AgentIdentity>(),
    identities = new Set<string>(),
    counts = new Map<string, number>();
  for (const entry of raw) {
    if (
      !entry ||
      typeof entry !== "object" ||
      Object.keys(entry).some(
        (k) =>
          ![
            "fingerprint",
            "subject",
            "projectId",
            "agentId",
            "targets",
          ].includes(k),
      ) ||
      typeof entry.fingerprint !== "string" ||
      !/^[0-9a-f]{64}$/i.test(entry.fingerprint) ||
      typeof entry.subject !== "string" ||
      !entry.subject ||
      entry.subject.length > 255 ||
      typeof entry.projectId !== "string" ||
      !uuid.test(entry.projectId) ||
      typeof entry.agentId !== "string" ||
      !alias.test(entry.agentId) ||
      !Array.isArray(entry.targets) ||
      !entry.targets.length ||
      entry.targets.length > 32 ||
      !entry.targets.every(
        (t: unknown) => typeof t === "string" && alias.test(t),
      ) ||
      new Set(entry.targets).size !== entry.targets.length
    )
      throw new Error("Invalid agent identity");
    const fingerprint = entry.fingerprint.toLowerCase(),
      identity = JSON.stringify([
        entry.subject,
        entry.projectId,
        entry.agentId,
      ]);
    const count = (counts.get(entry.subject) ?? 0) + 1;
    if (count > 8 || result.has(fingerprint) || identities.has(identity))
      throw new Error("Duplicate agent or agent quota exceeded");
    counts.set(entry.subject, count);
    identities.add(identity);
    result.set(fingerprint, {
      subject: entry.subject,
      projectId: entry.projectId,
      agentId: entry.agentId,
      targets: entry.targets,
    });
  }
  return result;
}

export function validateIngestion(
  body: unknown,
  identity: AgentIdentity,
  now = Date.now(),
) {
  const sample = validator.validateMonitorReport(body, true);
  const timestamp = Date.parse(sample.collectedAt);
  if (
    timestamp > now + 60_000 ||
    timestamp < now - 300_000 ||
    !sample.targets.length ||
    sample.targets.some((target) => !identity.targets.includes(target.name))
  )
    throw new Error("Sample outside authorized scope");
  return sample;
}

export function postgresMonitoring(pool: Pool): MonitorRepository {
  async function transaction<T>(
    subject: string,
    action: (client: PoolClient) => Promise<T>,
  ) {
    const client = await pool.connect();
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
        /* preserve original */
      }
      throw error;
    } finally {
      client.release();
    }
  }
  return {
    async ingest(identity, sample) {
      const { subject, projectId, agentId } = identity;
      return transaction(subject, async (client) => {
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 530))",
          [JSON.stringify([subject, projectId, agentId])],
        );
        const owner = await client.query(
          "SELECT 1 FROM public.network_projects WHERE owner_subject=$1 AND id=$2",
          [subject, projectId],
        );
        if (!owner.rowCount) return false;
        const duplicate = await client.query(
          "SELECT 1 FROM public.network_monitor_reports WHERE owner_subject=$1 AND project_id=$2 AND agent_id=$3 AND collected_at=$4",
          [subject, projectId, agentId, sample.collectedAt],
        );
        if (duplicate.rowCount) return true;
        const recent = await client.query(
          "SELECT 1 FROM public.network_monitor_reports WHERE owner_subject=$1 AND project_id=$2 AND agent_id=$3 AND received_at > now()-interval '15 seconds'",
          [subject, projectId, agentId],
        );
        if (recent.rowCount) return false;
        await client.query(
          "INSERT INTO public.network_monitor_reports(owner_subject,project_id,agent_id,collected_at,sample) VALUES($1,$2,$3,$4,$5::jsonb)",
          [
            subject,
            projectId,
            agentId,
            sample.collectedAt,
            JSON.stringify(sample),
          ],
        );
        await client.query(
          `DELETE FROM public.network_monitor_reports WHERE owner_subject=$1 AND project_id=$2 AND agent_id=$3 AND (collected_at < now()-interval '7 days' OR collected_at IN (SELECT collected_at FROM public.network_monitor_reports WHERE owner_subject=$1 AND project_id=$2 AND agent_id=$3 ORDER BY collected_at DESC OFFSET 60))`,
          [subject, projectId, agentId],
        );
        return true;
      });
    },
    list(subject, projectId) {
      return transaction(subject, async (client) => {
        const result = await client.query(
          "SELECT agent_id,max(collected_at) AS collected_at FROM public.network_monitor_reports WHERE owner_subject=$1 AND project_id=$2 GROUP BY agent_id ORDER BY agent_id LIMIT 8",
          [subject, projectId],
        );
        return result.rows.map((row) => ({
          agentId: row.agent_id,
          collectedAt: row.collected_at.toISOString(),
        }));
      });
    },
    history(subject, projectId, agentId) {
      if (!alias.test(agentId)) return Promise.resolve([]);
      return transaction(subject, async (client) => {
        const result = await client.query(
          "SELECT sample FROM public.network_monitor_reports WHERE owner_subject=$1 AND project_id=$2 AND agent_id=$3 ORDER BY collected_at DESC LIMIT 12",
          [subject, projectId, agentId],
        );
        return result.rows.map((row) => row.sample).reverse();
      });
    },
  };
}

/** A dedicated TLS listener authenticates client certificates before receiving any data. */
export function createMonitoringServer(options: {
  cert: Buffer;
  key: Buffer;
  ca: Buffer;
  agents: Map<string, AgentIdentity>;
  repository: MonitorRepository;
}): Server {
  const attempts = new Map<string, { start: number; count: number }>();
  return createServer(
    {
      cert: options.cert,
      key: options.key,
      ca: options.ca,
      requestCert: true,
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
      requestTimeout: 15_000,
      headersTimeout: 10_000,
    },
    async (request, response) => {
      response.setHeader("Cache-Control", "no-store");
      const reply = (status: number) => {
        response.statusCode = status;
        response.end();
      };
      const socket = request.socket as TLSSocket;
      const fingerprint = socket
        .getPeerCertificate()
        .fingerprint256?.replace(/:/g, "")
        .toLowerCase();
      const identity =
        fingerprint && socket.authorized
          ? options.agents.get(fingerprint)
          : undefined;
      if (!identity) {
        reply(403);
        return;
      }
      const now = Date.now();
      let window = attempts.get(fingerprint!);
      if (!window || now - window.start >= 60_000) {
        window = { start: now, count: 0 };
        attempts.set(fingerprint!, window);
      }
      if (++window.count > 10) {
        reply(429);
        return;
      }
      if (request.method !== "POST" || request.url !== "/metrics") {
        reply(404);
        return;
      }
      if (
        request.headers["content-type"]?.split(";")[0] !== "application/json"
      ) {
        reply(415);
        return;
      }
      let bytes = 0;
      const chunks: Buffer[] = [];
      try {
        for await (const chunk of request) {
          const data = Buffer.from(chunk);
          bytes += data.length;
          if (bytes > MAX_BYTES) {
            response.setHeader("Connection", "close");
            reply(413);
            return;
          }
          chunks.push(data);
        }
        let sample: Sample;
        try {
          sample = validateIngestion(
            JSON.parse(Buffer.concat(chunks).toString("utf8")),
            identity,
          );
        } catch {
          reply(400);
          return;
        }
        reply((await options.repository.ingest(identity, sample)) ? 204 : 429);
      } catch {
        if (!response.headersSent) reply(503);
      }
    },
  );
}

export function monitoringServerFromEnvironment(
  env: NodeJS.ProcessEnv,
  repository: MonitorRepository,
) {
  if (env.MONITORING_ENABLED !== "true") return null;
  const required = (key: string) => {
    const path = env[key];
    if (!path) throw new Error(`Missing ${key}`);
    return readFileSync(path);
  };
  const agents = readAgentRegistry(
    required("MONITORING_AGENT_REGISTRY_FILE").toString("utf8"),
  );
  const server = createMonitoringServer({
    cert: required("MONITORING_TLS_CERT_FILE"),
    key: required("MONITORING_TLS_KEY_FILE"),
    ca: required("MONITORING_CLIENT_CA_FILE"),
    agents,
    repository,
  });
  return server;
}
