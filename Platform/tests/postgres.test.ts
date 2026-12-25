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
