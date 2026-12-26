import Fastify, { type FastifyRequest } from "fastify";
import rateLimit from "@fastify/rate-limit";
import type { ApprovalDecision, MemberRole, ProjectContent, ProjectRepository } from "./repository.ts";
import type { VerifyToken } from "./auth.ts";
import { createSchema, updateSchema } from "./schema.ts";
import { validateTopology } from "./topology.ts";
import type { MonitorReadRepository } from "./monitoring.ts";
import { ProjectQuotaError, MAX_REVISIONS } from "./repository.ts";
import {
  BillingConflict,
  type BillingTerm,
  type SandboxBilling,
} from "./billing.ts";

function validDueDate(value: string | undefined) {
  if (value === undefined) return true;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

type UpdateContent = ProjectContent & { expectedRevision: number };
const idParams = {
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: {
    id: {
      type: "string",
      pattern:
        "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$",
    },
  },
};

export function buildApp(dependencies: {
  verifyToken: VerifyToken;
  repository: ProjectRepository;
  billing?: SandboxBilling;
  monitoring?: MonitorReadRepository;
}) {
  const app = Fastify({
    bodyLimit: 1024 * 1024,
    requestTimeout: 15_000,
    connectionTimeout: 30_000,
    ajv: {
      customOptions: {
        removeAdditional: false,
        coerceTypes: false,
        useDefaults: false,
      },
    },
    logger: false,
  });
  const { repository, verifyToken } = dependencies;
  const subjects = new WeakMap<FastifyRequest, string>();
  void app.register(rateLimit, {
    global: true,
    hook: "preHandler",
    max: 120,
    timeWindow: "1 minute",
    cache: 10_000,
    keyGenerator: (request) => subjects.get(request) ?? request.ip,
  });
  app.addHook("onRequest", async (request, reply) => {
    if (request.method === "GET" && request.raw.url === "/healthz") return;
    reply.header("Cache-Control", "no-store");
    const header = request.headers.authorization;
    const match = header && /^Bearer ([A-Za-z0-9._~-]+)$/i.exec(header);
    if (!match || match[1].length > 16384)
      return reply.code(401).send({ error: "unauthorized" });
    try {
      const subject = await verifyToken(match[1]);
      if (
        !subject ||
        subject.length > 255 ||
        /[\u0000-\u001f\u007f]/.test(subject)
      )
        throw new Error();
      subjects.set(request, subject);
    } catch {
      return reply.code(401).send({ error: "unauthorized" });
    }
  });
  const subject = (request: FastifyRequest): string => {
    const value = subjects.get(request);
    if (!value) throw new Error("Missing authenticated subject");
    return value;
  };
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof BillingConflict)
      return reply.code(409).send({ error: "existing_subscription" });
    if (error instanceof ProjectQuotaError)
      return reply.code(429).send({ error: "project_quota" });
    const details = error as { validation?: unknown; statusCode?: number };
    if (details.validation)
      return reply.code(400).send({ error: "invalid_request" });
    if (details.statusCode === 413)
      return reply.code(413).send({ error: "body_too_large" });
    if (details.statusCode && details.statusCode < 500)
      return reply.code(details.statusCode).send({ error: "invalid_request" });
    return reply.code(500).send({ error: "internal_error" });
  });
  app.after(() => {
    app.get("/healthz", async () => ({ status: "ok" }));
    app.get("/session", async (request) => ({ subject: subject(request) }));
    app.get("/entitlements", async (request) => {
      const state = dependencies.billing ? await dependencies.billing.status(subject(request)) : "free";
      return { environment: "sandbox", state, collaboration: !dependencies.billing || state === "pro", monitoring: !dependencies.billing || state === "pro", beta: !dependencies.billing };
    });
    app.get("/billing/status", async (request) => ({
      enabled: Boolean(dependencies.billing),
      environment: "sandbox",
      state: dependencies.billing
        ? await dependencies.billing.status(subject(request))
        : "free",
    }));
    app.post<{ Body: { term: BillingTerm } }>(
      "/billing/checkout",
      {
        config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
        schema: {
          body: {
            type: "object",
            additionalProperties: false,
            required: ["term"],
            properties: {
              term: { type: "string", enum: ["monthly", "yearly"] },
            },
          },
        },
      },
      async (request, reply) => {
        if (!dependencies.billing)
          return reply.code(503).send({ error: "billing_unavailable" });
        const checkout = await dependencies.billing.checkout(
          subject(request),
          request.body.term,
        );
        return { environment: "sandbox", url: checkout.url };
      },
    );
    app.get("/projects", async (request) => repository.list(subject(request)));
    const memberSubject = { type: "string", minLength: 1, maxLength: 255, pattern: "^[^\\u0000-\\u001f\\u007f]+$" };
    app.get<{ Params: { id: string } }>(
      "/projects/:id/members",
      { schema: { params: idParams } },
      async (request, reply) => {
        if (!repository.members) return reply.code(503).send({ error: "sharing_unavailable" });
        const members = await repository.members(subject(request), request.params.id);
        return members ?? reply.code(404).send({ error: "not_found" });
      },
    );
    app.put<{ Params: { id: string }; Body: { subject: string; role: MemberRole } }>(
      "/projects/:id/members",
      { schema: { params: idParams, body: {
        type: "object", additionalProperties: false, required: ["subject", "role"],
        properties: { subject: memberSubject, role: { type: "string", enum: ["editor", "viewer"] } },
      } } },
      async (request, reply) => {
        if (!repository.setMember) return reply.code(503).send({ error: "sharing_unavailable" });
        const actor = subject(request);
        if (actor === request.body.subject) return reply.code(400).send({ error: "invalid_request" });
        const ok = await repository.setMember(actor, request.params.id, request.body);
        return ok ? reply.code(204).send() : reply.code(404).send({ error: "not_found" });
      },
    );
    app.delete<{ Params: { id: string }; Body: { subject: string } }>(
      "/projects/:id/members",
      { schema: { params: idParams, body: {
        type: "object", additionalProperties: false, required: ["subject"],
        properties: { subject: memberSubject },
      } } },
      async (request, reply) => {
        if (!repository.removeMember) return reply.code(503).send({ error: "sharing_unavailable" });
        const ok = await repository.removeMember(subject(request), request.params.id, request.body.subject);
        return ok ? reply.code(204).send() : reply.code(404).send({ error: "not_found" });
      },
    );
    app.get<{ Params: { id: string } }>("/projects/:id/history", { schema: { params: idParams } }, async (request, reply) => {
      if (!repository.history) return reply.code(503).send({ error: "history_unavailable" });
      return (await repository.history(subject(request), request.params.id)) ?? reply.code(404).send({ error: "not_found" });
    });
    app.get<{ Params: { id: string; revision: string } }>("/projects/:id/history/:revision", {
      schema: { params: { ...idParams, required: ["id", "revision"], properties: {
        ...idParams.properties, revision: { type: "string", pattern: "^[1-9][0-9]{0,3}$" }
      } } }
    }, async (request, reply) => {
      if (!repository.snapshot) return reply.code(503).send({ error: "history_unavailable" });
      if (Number(request.params.revision) > MAX_REVISIONS) return reply.code(404).send({ error: "not_found" });
      return (await repository.snapshot(subject(request), request.params.id, Number(request.params.revision))) ?? reply.code(404).send({ error: "not_found" });
    });
    app.post<{ Params: { id: string }; Body: { revision: number; reference: string } }>("/projects/:id/review-request", {
      schema: { params: idParams, body: { type: "object", additionalProperties: false, required: ["revision", "reference"], properties: {
        revision: { type: "integer", minimum: 1, maximum: MAX_REVISIONS }, reference: { type: "string", minLength: 1, maxLength: 240, pattern: "^[^\\u0000-\\u001f\\u007f]+$" }
      } } }
    }, async (request, reply) => {
      if (!repository.requestReview) return reply.code(503).send({ error: "review_unavailable" });
      const actor = subject(request);
      const project = await repository.get(actor, request.params.id);
      if (!project || (project.role !== "owner" && project.role !== "editor")) return reply.code(404).send({ error: "not_found" });
      const reference = request.body.reference.trim();
      if (!reference) return reply.code(400).send({ error: "invalid_request" });
      const result = await repository.requestReview(actor, request.params.id, request.body.revision, reference);
      return result ? reply.code(201).send(result) : reply.code(409).send({ error: "revision_changed_or_already_reviewed" });
    });
    app.post<{ Params: { id: string }; Body: { revision: number; decision: ApprovalDecision; reference: string } }>("/projects/:id/approval", {
      schema: { params: idParams, body: { type: "object", additionalProperties: false, required: ["revision", "decision", "reference"], properties: {
        revision: { type: "integer", minimum: 1, maximum: MAX_REVISIONS }, decision: { type: "string", enum: ["approved", "rejected"] },
        reference: { type: "string", minLength: 1, maxLength: 240, pattern: "^[^\\u0000-\\u001f\\u007f]+$" }
      } } }
    }, async (request, reply) => {
      if (!repository.approve) return reply.code(503).send({ error: "approval_unavailable" });
      const actor = subject(request);
      const project = await repository.get(actor, request.params.id);
      if (!project || project.role !== "owner") return reply.code(404).send({ error: "not_found" });
      const reference = request.body.reference.trim();
      if (!reference) return reply.code(400).send({ error: "invalid_request" });
      const result = await repository.approve(actor, request.params.id, request.body.revision, request.body.decision, reference);
      return result ? reply.code(201).send(result) : reply.code(409).send({ error: "revision_changed_or_already_reviewed" });
    });
    app.get<{ Params: { id: string } }>("/projects/:id/activity", { schema: { params: idParams } }, async (request, reply) => {
      if (!repository.activity) return reply.code(503).send({ error: "activity_unavailable" });
      return (await repository.activity(subject(request), request.params.id)) ?? reply.code(404).send({ error: "not_found" });
    });
    app.get<{ Params: { id: string } }>("/projects/:id/invitations", { schema: { params: idParams } }, async (request, reply) => {
      if (!repository.invitations) return reply.code(503).send({ error: "sharing_unavailable" });
      return (await repository.invitations(subject(request), request.params.id)) ?? reply.code(404).send({ error: "not_found" });
    });
    app.post<{ Params: { id: string }; Body: { subject: string; role: MemberRole } }>("/projects/:id/invitations", {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: { params: idParams, body: { type: "object", additionalProperties: false, required: ["subject", "role"],
        properties: { subject: memberSubject, role: { type: "string", enum: ["editor", "viewer"] } } } }
    }, async (request, reply) => {
      if (!repository.invite) return reply.code(503).send({ error: "sharing_unavailable" });
      const actor = subject(request);
      if (dependencies.billing) {
        const project = await repository.get(actor, request.params.id);
        if (!project || project.role !== "owner") return reply.code(404).send({ error: "not_found" });
        if (await dependencies.billing.status(actor) !== "pro") return reply.code(403).send({ error: "pro_required" });
      }
      const result = await repository.invite(actor, request.params.id, request.body);
      return result ? reply.code(201).send(result) : reply.code(404).send({ error: "not_found" });
    });
    app.delete<{ Params: { id: string; inviteId: string } }>("/projects/:id/invitations/:inviteId", {
      schema: { params: { ...idParams, required: ["id", "inviteId"], properties: { ...idParams.properties, inviteId: idParams.properties.id } } }
    }, async (request, reply) => {
      if (!repository.revokeInvite) return reply.code(503).send({ error: "sharing_unavailable" });
      return (await repository.revokeInvite(subject(request), request.params.id, request.params.inviteId))
        ? reply.code(204).send() : reply.code(404).send({ error: "not_found" });
    });
    app.post<{ Body: { token: string } }>("/invitations/accept", {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: { body: { type: "object", additionalProperties: false, required: ["token"],
        properties: { token: { type: "string", pattern: "^[0-9a-f]{64}$" } } } }
    }, async (request, reply) => {
      if (!repository.acceptInvite) return reply.code(503).send({ error: "sharing_unavailable" });
      const projectId = await repository.acceptInvite(subject(request), request.body.token);
      return projectId ? { projectId } : reply.code(404).send({ error: "invitation_unavailable" });
    });
    app.get<{ Params: { id: string } }>(
      "/projects/:id/monitoring",
      { schema: { params: idParams } },
      async (request, reply) => {
        const owner = subject(request);
        const project = await repository.get(owner, request.params.id);
        if (!project || (project.role && project.role !== "owner"))
          return reply.code(404).send({ error: "not_found" });
        if (dependencies.billing && await dependencies.billing.status(owner) !== "pro")
          return reply.code(403).send({ error: "pro_required" });
        if (!dependencies.monitoring)
          return reply.code(503).send({ error: "monitoring_unavailable" });
        return dependencies.monitoring.list(owner, request.params.id);
      },
    );
    app.get<{ Params: { id: string; agentId: string } }>(
      "/projects/:id/monitoring/:agentId",
      {
        schema: {
          params: {
            ...idParams,
            required: ["id", "agentId"],
            properties: {
              ...idParams.properties,
              agentId: {
                type: "string",
                pattern: "^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$",
              },
            },
          },
        },
      },
      async (request, reply) => {
        const owner = subject(request);
        const project = await repository.get(owner, request.params.id);
        if (!project || (project.role && project.role !== "owner"))
          return reply.code(404).send({ error: "not_found" });
        if (dependencies.billing && await dependencies.billing.status(owner) !== "pro")
          return reply.code(403).send({ error: "pro_required" });
        if (!dependencies.monitoring)
          return reply.code(503).send({ error: "monitoring_unavailable" });
        return dependencies.monitoring.history(
          owner,
          request.params.id,
          request.params.agentId,
        );
      },
    );
    app.get<{ Params: { id: string } }>(
      "/projects/:id",
      { schema: { params: idParams } },
      async (request, reply) => {
        const result = await repository.get(
          subject(request),
          request.params.id,
        );
        return result ?? reply.code(404).send({ error: "not_found" });
      },
    );
    app.post<{ Body: ProjectContent }>(
      "/projects",
      { schema: { body: createSchema } },
      async (request, reply) => {
        const name = request.body.name.trim();
        if (!name || !validDueDate(request.body.dossier?.dueDate)) return reply.code(400).send({ error: "invalid_request" });
        let topology: Record<string, unknown>;
        try {
          topology = validateTopology(request.body.topology);
        } catch {
          return reply.code(400).send({ error: "invalid_topology" });
        }
        const result = await repository.create(subject(request), {
          name,
          topology,
          dossier: request.body.dossier,
        });
        return reply.code(201).send(result);
      },
    );
    app.put<{ Params: { id: string }; Body: UpdateContent }>(
      "/projects/:id",
      { schema: { params: idParams, body: updateSchema } },
      async (request, reply) => {
        const name = request.body.name.trim();
        if (!name || !validDueDate(request.body.dossier?.dueDate)) return reply.code(400).send({ error: "invalid_request" });
        let topology: Record<string, unknown>;
        try {
          topology = validateTopology(request.body.topology);
        } catch {
          return reply.code(400).send({ error: "invalid_topology" });
        }
        const owner = subject(request);
        const result = await repository.update(
          owner,
          request.params.id,
          request.body.expectedRevision,
          { name, topology, dossier: request.body.dossier },
        );
        if (result) return result;
        const current = await repository.get(owner, request.params.id);
        if (!current) return reply.code(404).send({ error: "not_found" });
        if (current.role === "viewer") return reply.code(403).send({ error: "read_only" });
        if (
          current.revision >= MAX_REVISIONS &&
          current.revision === request.body.expectedRevision
        )
          return reply.code(409).send({ error: "revision_limit" });
        return reply.code(409).send({ error: "revision_conflict" });
      },
    );
  });
  return app;
}
