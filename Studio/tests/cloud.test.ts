import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cloudSettings,
  createCloudClient,
  CloudConflictError,
  localCopy,
} from "../src/network/cloud.ts";
import type { Project } from "../src/network/projects.ts";

const id = "b51c6110-36ba-4f4a-9fd8-08650a655970";
const project: Project = {
  id: "local",
  name: "Lab",
  topology: { nodes: [], edges: [] },
};
const remote = {
  id,
  name: "Lab",
  revision: 1,
  updatedAt: "2026-12-25T00:00:00Z",
  topology: project.topology,
};

test("cloud requires explicit HTTPS configuration and same-origin API paths", () => {
  assert.equal(cloudSettings(undefined, "client", "/api", "https:"), null);
  assert.equal(
    cloudSettings("https://id.example", "client", "/api", "http:"),
    null,
  );
  assert.equal(
    cloudSettings("http://id.example", "client", "/api", "https:"),
    null,
  );
  assert.equal(
    cloudSettings("https://id.example", "client", "//evil.example", "https:"),
    null,
  );
  assert.equal(
    cloudSettings("https://id.example", "client", "/api/../evil", "https:"),
    null,
  );
  assert.equal(
    cloudSettings("https://id.example", "client", undefined, "https:")?.apiBase,
    "/api",
  );
});

test("cloud requests send tokens only to the same-origin API and upload only on action", async () => {
  const calls: { url: string; options?: RequestInit }[] = [];
  const fetcher: typeof fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify(remote), { status: 201 });
  };
  const api = createCloudClient("/api", async () => "access-token", fetcher);
  assert.equal(calls.length, 0);
  const saved = await api.create(project);
  assert.equal(saved.id, id);
  assert.equal(calls[0].url, "/api/projects");
  assert.ok(calls[0].options);
  assert.equal(calls[0].options.redirect, "error");
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(
    (calls[0].options.headers as Record<string, string>).Authorization,
    "Bearer access-token",
  );
  assert.deepEqual(JSON.parse(String(calls[0].options?.body)), {
    name: "Lab",
    topology: project.topology,
  });
  assert.equal(localCopy(saved, "copy").id, "copy");
});

test("updates require an explicit ID and revision and surface conflicts", async () => {
  let body: unknown;
  const fetcher: typeof fetch = async (_url, options) => {
    body = JSON.parse(String(options?.body));
    return new Response(null, { status: 409 });
  };
  const api = createCloudClient("/api", async () => "token", fetcher);
  await assert.rejects(api.update(id, 4, project), CloudConflictError);
  assert.equal((body as { expectedRevision: number }).expectedRevision, 4);
  await assert.rejects(api.update("../other", 1, project));
  await assert.rejects(api.update(id, 0, project));
});

test("invalid local topology cannot replace a cloud revision", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => { calls++; return new Response(JSON.stringify(remote)); };
  const api = createCloudClient("/api", async () => "token", fetcher);
  const invalid = { ...project, topology: { nodes: [], edges: [{ id: "dangling", source: "missing", target: "other", sourceHandle: "1", targetHandle: "2" }] } };
  await assert.rejects(api.update(id, 1, invalid));
  await assert.rejects(api.create({ ...project, name: " " }));
  assert.equal(calls, 0);
});
