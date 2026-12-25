import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { request } from "node:https";
import {
  createMonitoringServer,
  readAgentRegistry,
  validateIngestion,
  postgresMonitoring,
  type MonitorRepository,
} from "../src/monitoring.ts";
import { PostgresProjects } from "../src/repository.ts";
import { buildApp } from "../src/app.ts";
import type { ProjectRepository } from "../src/repository.ts";
import { randomUUID } from "node:crypto";

const identity = {
  subject: "alice",
  projectId: "12345678-1234-1234-1234-123456789012",
  agentId: "lab",
  targets: ["SW1"],
};
const sample = () => ({
  version: 5,
  kind: "monitor-metrics",
  collectedAt: new Date().toISOString(),
  intervalSeconds: 60,
  targets: [
    {
      name: "SW1",
      status: "up",
      consecutiveFailures: 0,
      alert: false,
      ports: [],
    },
  ],
});

test("authenticated monitoring API checks ownership before fetching metrics", async (t) => {
  let reads = 0;
  const project = {
    id: identity.projectId,
    name: "lab",
    topology: { nodes: [], edges: [] },
    revision: 1,
    updatedAt: new Date().toISOString(),
  };
  const repository = {
    get: async (subject: string, id: string) =>
      subject === "alice" && id === project.id ? project : null,
  } as ProjectRepository;
  const app = buildApp({
    repository,
    verifyToken: async (token) => token,
    monitoring: {
      list: async () => {
        reads++;
        return [{ agentId: "lab", collectedAt: sample().collectedAt }];
      },
      history: async () => {
        reads++;
        return [sample()];
      },
    },
  });
  t.after(() => app.close());
  const path = `/projects/${project.id}/monitoring`;
  assert.equal((await app.inject({ url: path })).statusCode, 401);
  assert.equal(
    (await app.inject({ url: path, headers: { authorization: "Bearer bob" } }))
      .statusCode,
    404,
  );
  assert.equal(
    (
      await app.inject({
        url: `${path}/lab`,
        headers: { authorization: "Bearer bob" },
      })
    ).statusCode,
    404,
  );
  assert.equal(reads, 0);
  assert.equal(
    (
      await app.inject({
        url: path,
        headers: { authorization: "Bearer alice" },
      })
    ).statusCode,
    200,
  );
  assert.equal(reads, 1);
});

test("monitor ingestion accepts only fresh metrics from allowed aliases, never addresses or credentials", () => {
  assert.equal(validateIngestion(sample(), identity).targets[0].name, "SW1");
  for (const payload of [
    {
      ...sample(),
      targets: [{ ...sample().targets[0], address: "192.0.2.1" }],
    },
    { ...sample(), targets: [{ ...sample().targets[0], name: "other" }] },
    { ...sample(), collectedAt: "2020-01-01T00:00:00Z" },
  ])
    assert.throws(() => validateIngestion(payload, identity));
  const entry = { ...identity, fingerprint: "a".repeat(64) };
  assert.equal(readAgentRegistry(JSON.stringify([entry])).size, 1);
  assert.throws(() => readAgentRegistry(JSON.stringify([entry, entry])));
});

test("real mutual TLS rejects unauthenticated and unregistered clients", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "studio-mtls-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const openssl = process.env.OPENSSL_BIN ?? "openssl";
  const run = (args: string[]) =>
    execFileSync(openssl, args, { cwd: root, stdio: "ignore" });
  run([
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "ca.key",
    "-out",
    "ca.crt",
    "-days",
    "1",
    "-subj",
    "/CN=Studio Test CA",
  ]);
  for (const name of ["server", "agent", "other"]) {
    run([
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      `${name}.key`,
      "-out",
      `${name}.csr`,
      "-subj",
      `/CN=${name}`,
    ]);
    writeFileSync(
      join(root, `${name}.ext`),
      name === "server"
        ? "subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n"
        : "extendedKeyUsage=clientAuth\n",
    );
    run([
      "x509",
      "-req",
      "-in",
      `${name}.csr`,
      "-CA",
      "ca.crt",
      "-CAkey",
      "ca.key",
      "-CAcreateserial",
      "-out",
      `${name}.crt`,
      "-days",
      "1",
      "-extfile",
      `${name}.ext`,
    ]);
  }
  const read = (name: string) => readFileSync(join(root, name));
  const ca = read("ca.crt");
  const fingerprint = new X509Certificate(read("agent.crt")).fingerprint256
    .replace(/:/g, "")
    .toLowerCase();
  let ingested = 0;
  const repository: MonitorRepository = {
    list: async () => [],
    history: async () => [],
    ingest: async (owner) => {
      assert.deepEqual(owner, identity);
      ingested++;
      return true;
    },
  };
  const server = createMonitoringServer({
    cert: read("server.crt"),
    key: read("server.key"),
    ca,
    agents: new Map([[fingerprint, identity]]),
    repository,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const port = (server.address() as { port: number }).port;
  const send = (name?: string, payload = sample()) =>
    new Promise<number>((resolve, reject) => {
      const req = request(
        {
          hostname: "127.0.0.1",
          port,
          path: "/metrics",
          method: "POST",
          ca,
          ...(name
            ? { cert: read(`${name}.crt`), key: read(`${name}.key`) }
            : {}),
          headers: { "Content-Type": "application/json" },
          agent: false,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode!);
        },
      );
      req.on("error", reject);
      req.end(JSON.stringify(payload));
    });
  await assert.rejects(send());
  assert.equal(await send("other"), 403);
  assert.equal(await send("agent"), 204);
  assert.equal(ingested, 1);
});

const db = process.env.TEST_DATABASE_URL;
test(
  "monitoring database enforces project ownership and duplicate ingestion",
  { skip: !db },
  async (t) => {
    const projects = new PostgresProjects(db!);
    t.after(() => projects.close());
    const owner = `monitor-${randomUUID()}`,
      foreign = `monitor-${randomUUID()}`;
    const project = await projects.create(owner, {
      name: "test",
      topology: { nodes: [], edges: [] },
    });
    const repository = postgresMonitoring(projects.pool),
      agent = { ...identity, subject: owner, projectId: project.id };
    const report = validateIngestion(sample(), agent);
    assert.equal(await repository.ingest(agent, report), true);
    assert.equal(await repository.ingest(agent, report), true);
    assert.equal(
      (await repository.history(owner, project.id, "lab")).length,
      1,
    );
    assert.equal(
      (await repository.history(foreign, project.id, "lab")).length,
      0,
    );
    assert.equal(
      await repository.ingest({ ...agent, subject: foreign }, report),
      false,
    );
  },
);
