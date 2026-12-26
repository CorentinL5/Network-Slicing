import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { buildApp } from "../src/app.ts";
import { createOidcVerifier } from "../src/auth.ts";
import { readSettings } from "../src/config.ts";
import type {
  ProjectContent,
  ProjectRepository,
  StoredProject,
} from "../src/repository.ts";

class MemoryProjects implements ProjectRepository {
  private readonly data = new Map<string, Map<string, StoredProject>>();
  async list(subject: string) {
    return [...(this.data.get(subject)?.values() ?? [])].map(
      ({ id, name, revision, updatedAt }) => ({
        id,
        name,
        revision,
        updatedAt,
      }),
    );
  }
  async get(subject: string, id: string) {
    return this.data.get(subject)?.get(id) ?? null;
  }
  async create(subject: string, content: ProjectContent) {
    const item = {
      ...content,
      id: randomUUID(),
      revision: 1,
      updatedAt: new Date().toISOString(),
    };
    if (!this.data.has(subject)) this.data.set(subject, new Map());
    this.data.get(subject)!.set(item.id, item);
    return item;
  }
  async update(
    subject: string,
    id: string,
    revision: number,
    content: ProjectContent,
  ) {
    const current = await this.get(subject, id);
    if (!current || current.revision !== revision) return null;
    const item = {
      ...current,
      ...content,
      revision: revision + 1,
      updatedAt: new Date().toISOString(),
    };
    this.data.get(subject)!.set(id, item);
    return item;
  }
}
const topology = { nodes: [], edges: [] };
const auth = (token: string) => ({ authorization: `Bearer ${token}` });

test("sharing endpoints require owner access and validate member roles", async (t) => {
  const project = {
    id: randomUUID(), name: "Lab", topology, revision: 1,
    updatedAt: new Date().toISOString(),
  };
  const members = new Map<string, "editor" | "viewer">();
  const repository: ProjectRepository = {
    async list() { return []; },
    async get(subject, id) {
      if (id !== project.id) return null;
      const role = subject === "owner" ? "owner" : members.get(subject);
      return role ? { ...project, role } : null;
    },
    async create() { return project; },
    async update() { return null; },
    async members(subject, id) {
      if (subject !== "owner" || id !== project.id) return null;
      return [...members].map(([subject, role]) => ({ subject, role }));
    },
    async setMember(subject, id, member) {
      if (subject !== "owner" || id !== project.id) return false;
      members.set(member.subject, member.role);
      return true;
    },
    async removeMember(subject, id, member) {
      if (subject !== "owner" || id !== project.id) return false;
      members.delete(member);
      return true;
    },
  };
  const app = buildApp({ repository, verifyToken: async (token) => token });
  t.after(() => app.close());
  const url = `/projects/${project.id}/members`;
  assert.deepEqual((await app.inject({ method: "GET", url: "/session", headers: auth("owner") })).json(), { subject: "owner" });
  const put = (actor: string, role: string) => app.inject({
    method: "PUT", url, headers: auth(actor), payload: { subject: "reader", role },
  });
  assert.equal((await put("owner", "owner")).statusCode, 400);
  assert.equal((await put("stranger", "editor")).statusCode, 404);
  assert.equal((await put("owner", "viewer")).statusCode, 204);
  assert.equal((await app.inject({ method: "GET", url, headers: auth("reader") })).statusCode, 404);
  assert.deepEqual((await app.inject({ method: "GET", url, headers: auth("owner") })).json(), [{ subject: "reader", role: "viewer" }]);
  assert.equal((await app.inject({
    method: "PUT", url: `/projects/${project.id}`, headers: auth("reader"),
    payload: { name: "Lab", topology, expectedRevision: 1 },
  })).statusCode, 403);
  assert.equal((await app.inject({
    method: "DELETE", url, headers: auth("owner"), payload: { subject: "reader" },
  })).statusCode, 204);
});

test("authenticated requests are isolated by subject and use optimistic revisions", async (t) => {
  const app = buildApp({
    repository: new MemoryProjects(),
    verifyToken: async (token) => {
      if (!["alice", "bob"].includes(token)) throw new Error("invalid");
      return token;
    },
  });
  t.after(() => app.close());
  assert.equal(
    (await app.inject({ method: "GET", url: "/projects" })).statusCode,
    401,
  );
  assert.equal(
    (
      await app.inject({
        method: "GET",
        url: "/projects",
        headers: auth("bad"),
      })
    ).statusCode,
    401,
  );
  const created = await app.inject({
    method: "POST",
    url: "/projects",
    headers: auth("alice"),
    payload: { name: "Lab", topology },
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.headers["cache-control"], "no-store");
  const project = created.json() as StoredProject;
  const url = `/projects/${project.id}`;
  assert.deepEqual(
    (
      await app.inject({
        method: "GET",
        url: "/projects",
        headers: auth("bob"),
      })
    ).json(),
    [],
  );
  assert.equal(
    (await app.inject({ method: "GET", url, headers: auth("bob") })).statusCode,
    404,
  );
  const update = { name: "Updated", topology, expectedRevision: 1 };
  assert.equal(
    (
      await app.inject({
        method: "PUT",
        url,
        headers: auth("bob"),
        payload: update,
      })
    ).statusCode,
    404,
  );
  const saved = await app.inject({
    method: "PUT",
    url,
    headers: auth("alice"),
    payload: update,
  });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.json().revision, 2);
  assert.equal(
    (
      await app.inject({
        method: "PUT",
        url,
        headers: auth("alice"),
        payload: update,
      })
    ).statusCode,
    409,
  );
});

test("request bodies reject unknown fields, credentials and oversized payloads", async (t) => {
  const app = buildApp({
    repository: new MemoryProjects(),
    verifyToken: async () => "alice",
  });
  t.after(() => app.close());
  for (const payload of [
    { name: "Lab", topology, owner: "bob" },
    { name: "Lab", topology: { ...topology, password: "secret" } },
    {
      name: "Lab",
      topology: {
        nodes: [
          {
            id: "n",
            type: "device",
            position: { x: 0, y: 0 },
            data: {
              vendor: "cisco",
              kind: "router",
              hostname: "R1",
              vlans: [],
              ports: [],
              apiKey: "secret",
            },
          },
        ],
        edges: [],
      },
    },
    {
      name: "Lab",
      topology: {
        nodes: [
          {
            id: "n",
            type: "device",
            position: { x: "0", y: 0 },
            data: {
              vendor: "cisco",
              kind: "router",
              hostname: "R1",
              vlans: [],
              ports: [],
            },
          },
        ],
        edges: [],
      },
    },
    {
      name: "Lab",
      topology: {
        nodes: [],
        edges: [
          {
            id: "e",
            source: "missing",
            target: "other",
            sourceHandle: "1",
            targetHandle: "2",
          },
        ],
      },
    },
  ]) {
    assert.equal(
      (
        await app.inject({
          method: "POST",
          url: "/projects",
          headers: auth("alice"),
          payload,
        })
      ).statusCode,
      400,
    );
  }
  const response = await app.inject({
    method: "POST",
    url: "/projects",
    headers: { ...auth("alice"), "content-type": "application/json" },
    payload: " ".repeat(1024 * 1024 + 1),
  });
  assert.equal(response.statusCode, 413);
  assert.equal(
    (
      await app.inject({
        method: "GET",
        url: "/projects/not-a-uuid",
        headers: auth("alice"),
      })
    ).statusCode,
    400,
  );
});

test("OIDC verification enforces signature, issuer, audience and expiration", async () => {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "test", alg: "RS256" };
  const verifier = createOidcVerifier(
    {
      issuer: "https://issuer.example/",
      audience: "network-studio",
      jwksUrl: "https://issuer.example/keys",
    },
    createLocalJWKSet({ keys: [jwk] }),
  );
  async function token(issuer: string, audience: string, expiration: number) {
    return new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .setSubject("alice")
      .setIssuer(issuer)
      .setAudience(audience)
      .setExpirationTime(expiration)
      .sign(privateKey);
  }
  const now = Math.floor(Date.now() / 1000);
  assert.equal(
    await verifier(
      await token("https://issuer.example/", "network-studio", now + 60),
    ),
    "alice",
  );
  await assert.rejects(
    verifier(await token("https://other.example/", "network-studio", now + 60)),
  );
  await assert.rejects(
    verifier(await token("https://issuer.example/", "other", now + 60)),
  );
  await assert.rejects(
    verifier(
      await token("https://issuer.example/", "network-studio", now - 60),
    ),
  );
  await assert.rejects(verifier("invalid"));
});

test("startup settings require fixed HTTPS OIDC endpoints and a PostgreSQL URL", () => {
  const env = {
    DATABASE_URL: "postgresql://app:password@localhost/studio",
    OIDC_ISSUER: "https://issuer.example/",
    OIDC_AUDIENCE: "network-studio",
    OIDC_JWKS_URL: "https://issuer.example/keys",
  };
  assert.equal(readSettings(env).port, 3000);
  assert.throws(() =>
    readSettings({ ...env, OIDC_ISSUER: "http://issuer.example/" }),
  );
  assert.throws(() => readSettings({ ...env, DATABASE_URL: "file:///tmp/db" }));
  assert.throws(() => readSettings({ ...env, PORT: "0" }));
});

test("only the exact liveness route is public", async (t) => {
  const app = buildApp({ verifyToken: async token => token, repository: new MemoryProjects() });
  t.after(() => app.close());
  const health = await app.inject({ method: "GET", url: "/healthz" });
  assert.equal(health.statusCode, 200);
  assert.deepEqual(health.json(), { status: "ok" });
  for (const [method, url] of [["GET", "/healthz?detail=1"], ["POST", "/healthz"], ["GET", "/session"], ["GET", "/projects"]] as const) {
    assert.equal((await app.inject({ method, url })).statusCode, 401);
  }
});
test("collaboration routes validate inputs and pass the authenticated subject", async (t) => {
  const id = randomUUID();
  const token = "a".repeat(64);
  const calls: unknown[] = [];
  const repository = Object.assign(new MemoryProjects(), {
    async invite(subject: string, projectId: string, member: { subject: string; role: "editor" | "viewer" }) {
      calls.push([subject, projectId, member]);
      return { id: randomUUID(), token, expiresAt: "2030-01-01T00:00:00.000Z" };
    },
    async acceptInvite(subject: string, supplied: string) {
      calls.push([subject, supplied]);
      return subject === "recipient" && supplied === token ? id : null;
    },
    async snapshot(subject: string, projectId: string, revision: number) {
      calls.push([subject, projectId, revision]);
      return null;
    },
  });
  const app = buildApp({ verifyToken: async subject => subject, repository });
  t.after(() => app.close());
  const invite = await app.inject({ method: "POST", url: `/projects/${id}/invitations`,
    headers: auth("owner"), payload: { subject: "recipient", role: "editor" } });
  assert.equal(invite.statusCode, 201);
  assert.deepEqual(calls[0], ["owner", id, { subject: "recipient", role: "editor" }]);
  assert.equal((await app.inject({ method: "POST", url: "/invitations/accept",
    headers: auth("other"), payload: { token } })).statusCode, 404);
  assert.deepEqual((await app.inject({ method: "POST", url: "/invitations/accept",
    headers: auth("recipient"), payload: { token } })).json(), { projectId: id });
  assert.equal((await app.inject({ method: "POST", url: "/invitations/accept",
    headers: auth("recipient"), payload: { token: "bad" } })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: `/projects/${id}/history/12`,
    headers: auth("owner") })).statusCode, 404);
  assert.deepEqual(calls.at(-1), ["owner", id, 12]);
});

test("revision decision API requires an owner and rejects invalid or stale decisions", async (t) => {
  const id = randomUUID();
  const repo = { async get(subject: string) { return subject === "owner" ? { role: "owner" } : subject === "editor" ? { role: "editor" } : null; }, async approve(_subject: string, _id: string, revision: number, decision: string, reference: string) { return revision === 1 ? { revision, decision, reference, createdAt: new Date().toISOString() } : null; } } as unknown as ProjectRepository;
  const app = buildApp({ repository: repo, verifyToken: async token => token });
  t.after(() => app.close());
  const post = (actor: string, revision: number, decision: string, reference = "Review") => app.inject({ method: "POST", url: `/projects/${id}/approval`, headers: auth(actor), payload: { revision, decision, reference } });
  assert.equal((await post("editor", 1, "approved")).statusCode, 404);
  assert.equal((await post("owner", 1, "other")).statusCode, 400);
  assert.equal((await post("owner", 1, "approved", "\n")).statusCode, 400);
  assert.equal((await post("owner", 2, "approved")).statusCode, 409);
  assert.equal((await post("owner", 1, "approved")).statusCode, 201);
});

test("review request API accepts editor/owner and rejects viewer and invalid date metadata", async (t) => {
  const id = randomUUID();
  const repository = { async get(subject: string) { return { role: subject }; }, async requestReview(subject: string, _id: string, revision: number, reference: string) { return { revision, reference, requester: subject, createdAt: new Date().toISOString() }; } } as unknown as ProjectRepository;
  const app = buildApp({ repository, verifyToken: async token => token }); t.after(() => app.close());
  const post = (actor: string) => app.inject({ method: "POST", url: `/projects/${id}/review-request`, headers: auth(actor), payload: { revision: 1, reference: "REC" } });
  assert.equal((await post("viewer")).statusCode, 404);
  assert.equal((await post("editor")).statusCode, 201);
  assert.equal((await post("owner")).statusCode, 201);
  assert.equal((await app.inject({ method: "POST", url: "/projects", headers: auth("owner"), payload: { name: "Test", topology: {nodes:[],edges:[]}, dossier: {dueDate:"2027-02-29"} } })).statusCode, 400);
});
