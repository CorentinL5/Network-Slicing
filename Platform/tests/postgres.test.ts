import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PostgresProjects } from "../src/repository.ts";
import { checkBillingSecurity, postgresBillingStore } from "../src/billing.ts";

// Use a disposable database with the migration installed and the application login.
const url = process.env.TEST_DATABASE_URL;
test(
  "PostgreSQL enforces RLS and atomic revisions",
  { skip: !url },
  async (t) => {
    const repository = new PostgresProjects(url!);
    t.after(() => repository.close());
    await repository.checkSecurity();
    const alice = `test-alice-${randomUUID()}`;
    const bob = `test-bob-${randomUUID()}`;
    const content = { name: "Lab", topology: { nodes: [], edges: [] } };
    const created = await repository.create(alice, content);
    assert.equal(await repository.get(bob, created.id), null);
    assert.equal(await repository.update(bob, created.id, 1, content), null);
    const results = await Promise.all([
      repository.update(alice, created.id, 1, content),
      repository.update(alice, created.id, 1, content),
    ]);
    assert.equal(results.filter(Boolean).length, 1);
    const client = await repository.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.subject', $1, true)", [bob]);
      const hidden = await client.query(
        "SELECT * FROM public.network_projects WHERE id = $1",
        [created.id],
      );
      assert.equal(hidden.rowCount, 0);
      await client.query("ROLLBACK");
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.subject', $1, true)", [alice]);
      const revisions = await client.query(
        "SELECT revision FROM public.network_project_revisions WHERE project_id = $1 ORDER BY revision",
        [created.id],
      );
      assert.deepEqual(
        revisions.rows.map((r) => r.revision),
        [1, 2],
      );
      await client.query("ROLLBACK");
    } finally {
      try {
        await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    }
  },
);

test(
  "PostgreSQL project sharing enforces roles, revocation and revision checks",
  { skip: !url },
  async (t) => {
    const repository = new PostgresProjects(url!);
    t.after(() => repository.close());
    await repository.checkSecurity();
    const owner = `owner-${randomUUID()}`;
    const editor = `editor-${randomUUID()}`;
    const viewer = `viewer-${randomUUID()}`;
    const stranger = `stranger-${randomUUID()}`;
    const content = { name: "Shared lab", topology: { nodes: [], edges: [] } };
    const created = await repository.create(owner, content);
    assert.equal(created.role, "owner");
    assert.equal(await repository.setMember(owner, created.id, { subject: editor, role: "editor" }), false);
    const editorInvite = await repository.invite(owner, created.id, { subject: editor, role: "editor" });
    const viewerInvite = await repository.invite(owner, created.id, { subject: viewer, role: "viewer" });
    assert.ok(editorInvite && viewerInvite);
    assert.equal(await repository.acceptInvite(stranger, editorInvite.token), null);
    assert.equal(await repository.acceptInvite(editor, editorInvite.token), created.id);
    assert.equal(await repository.acceptInvite(editor, editorInvite.token), null);
    assert.equal(await repository.acceptInvite(viewer, viewerInvite.token), created.id);
    assert.equal((await repository.list(editor))[0].role, "editor");
    assert.equal((await repository.get(viewer, created.id))?.role, "viewer");
    assert.equal(await repository.get(stranger, created.id), null);
    assert.equal(await repository.members(editor, created.id), null);
    assert.equal(await repository.setMember(editor, created.id, { subject: stranger, role: "editor" }), false);
    assert.equal(await repository.removeMember(viewer, created.id, editor), false);
    assert.equal(await repository.update(viewer, created.id, 1, content), null);
    assert.equal((await repository.update(editor, created.id, 1, { ...content, dossier: { client: "Example" } }))?.role, "editor");
    assert.equal((await repository.snapshot(viewer, created.id, 2))?.dossier?.client, "Example");
    assert.equal((await repository.history(viewer, created.id))?.length, 2);
    assert.equal(await repository.history(stranger, created.id), null);
    assert.equal(await repository.snapshot(stranger, created.id, 2), null);
    assert.ok((await repository.activity(viewer, created.id))?.some(e => e.action === "updated"));
    assert.equal(await repository.activity(stranger, created.id), null);
    assert.equal(await repository.invitations(viewer, created.id), null);
    assert.equal(await repository.update(editor, created.id, 1, content), null);
    assert.equal(await repository.removeMember(owner, created.id, editor), true);
    assert.equal(await repository.get(editor, created.id), null);
    assert.equal(await repository.update(editor, created.id, 2, content), null);
    assert.equal(await repository.setMember(owner, created.id, { subject: viewer, role: "editor" }), true);
    assert.equal((await repository.get(viewer, created.id))?.role, "editor");
    const client = await repository.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.subject', $1, true)", [stranger]);
      const result = await client.query("SELECT * FROM public.network_project_members WHERE project_id = $1", [created.id]);
      assert.equal(result.rowCount, 0);
    } finally {
      try { await client.query("ROLLBACK"); } finally { client.release(); }
    }
  },
);

test(
  "PostgreSQL sandbox checkout mapping is isolated by authenticated subject",
  { skip: !url },
  async (t) => {
    const repository = new PostgresProjects(url!);
    t.after(() => repository.close());
    await checkBillingSecurity(repository.pool);
    const store = postgresBillingStore(repository.pool);
    const alice = `billing-alice-${randomUUID()}`,
      bob = `billing-bob-${randomUUID()}`;
    const id = `txn_${randomUUID().replace(/-/g, "").slice(0, 26)}`;
    await store.withCheckout(alice, async () => ({
      id,
      url: "https://checkout.example",
      state: "pending",
    }));
    assert.equal(await store.get(alice), id);
    assert.equal(await store.get(bob), null);
  },
);

test("PostgreSQL approvals are immutable, owner-only and bound to the current revision", { skip: !url }, async (t) => {
  const repository = new PostgresProjects(url!);
  t.after(() => repository.close());
  const owner = `approval-owner-${randomUUID()}`, editor = `approval-editor-${randomUUID()}`, outsider = `approval-outsider-${randomUUID()}`;
  const content = { name: "Approval lab", topology: { nodes: [], edges: [] } };
  const project = await repository.create(owner, content);
  const invite = await repository.invite(owner, project.id, { subject: editor, role: "editor" });
  assert.ok(invite);
  await repository.acceptInvite(editor, invite.token);
  assert.equal(await repository.approve(editor, project.id, 1, "approved", "No"), null);
  const results = await Promise.all([repository.approve(owner, project.id, 1, "approved", "Review A"), repository.approve(owner, project.id, 1, "rejected", "Review B")]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal((await repository.history(editor, project.id))?.[0].approval?.decision, results.find(Boolean)?.decision);
  assert.equal(await repository.history(outsider, project.id), null);
  await repository.update(editor, project.id, 1, content);
  assert.equal((await repository.history(owner, project.id))?.[0].approval, undefined);
  assert.equal(await repository.approve(owner, project.id, 1, "approved", "Old"), null);
  assert.ok(await repository.approve(owner, project.id, 2, "approved", "New review"));
});

test("PostgreSQL review requests allow owners and editors, never viewers; stale revisions stay closed", { skip: !url }, async (t) => {
  const repository = new PostgresProjects(url!);
  t.after(() => repository.close());
  const owner = `review-owner-${randomUUID()}`, editor = `review-editor-${randomUUID()}`, viewer = `review-viewer-${randomUUID()}`;
  const content = { name: "Review lab", topology: { nodes: [], edges: [] } };
  const project = await repository.create(owner, content);
  for (const [subject, role] of [[editor, "editor"], [viewer, "viewer"]] as const) {
    const invite = await repository.invite(owner, project.id, { subject, role }); assert.ok(invite); await repository.acceptInvite(subject, invite.token);
  }
  assert.equal(await repository.requestReview(viewer, project.id, 1, "No"), null);
  const requests = await Promise.all([repository.requestReview(editor, project.id, 1, "A"), repository.requestReview(owner, project.id, 1, "B")]);
  assert.equal(requests.filter(Boolean).length, 1);
  assert.equal((await repository.history(viewer, project.id))?.[0].reviewRequest?.reference, requests.find(Boolean)?.reference);
  assert.ok(await repository.approve(owner, project.id, 1, "approved", "Decision"));
  assert.equal(await repository.requestReview(editor, project.id, 1, "Again"), null);
  await repository.update(editor, project.id, 1, content);
  assert.equal((await repository.history(editor, project.id))?.[0].reviewRequest, undefined);
  assert.equal(await repository.requestReview(editor, project.id, 1, "Stale"), null);
  assert.ok(await repository.requestReview(editor, project.id, 2, "Current"));
});
