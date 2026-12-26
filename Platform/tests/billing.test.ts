import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SandboxBilling,
  BillingConflict,
  readSandboxBillingSettings,
  type Checkout,
} from "../src/billing.ts";
import { buildApp } from "../src/app.ts";
import type { ProjectRepository } from "../src/repository.ts";

const prices = {
  monthly: "monthly-catalog-price",
  yearly: "annual-catalog-price",
};

function fixture() {
  const bySubject = new Map<string, string>();
  const checkouts = new Map<string, Checkout>();
  const purchased: string[] = [];
  const billing = new SandboxBilling(
    {
      get: async (subject) => bySubject.get(subject) ?? null,
      withCheckout: async (subject, operation) => {
        const checkout = await operation(bySubject.get(subject) ?? null);
        bySubject.set(subject, checkout.id);
        return checkout;
      },
    },
    {
      create: async (price) => {
        purchased.push(price);
        const id = `checkout-${purchased.length}`;
        const checkout: Checkout = {
          id,
          url: `https://checkout.example/${id}`,
          state: "pending",
        };
        checkouts.set(id, checkout);
        return checkout;
      },
      inspect: async (id) => checkouts.get(id)!,
    },
    prices,
  );
  return { billing, checkouts, purchased };
}

test("sandbox uses the server catalog, reuses pending checkouts, and isolates accounts", async () => {
  const { billing, checkouts, purchased } = fixture();
  assert.equal(await billing.status("alice"), "free");
  const pending = await billing.checkout("alice", "monthly");
  assert.equal(await billing.status("alice"), "pending");
  assert.equal(await billing.status("bob"), "free");
  assert.equal((await billing.checkout("alice", "yearly")).id, pending.id);
  assert.deepEqual(purchased, [prices.monthly]);
  checkouts.set(pending.id, { ...pending, state: "pro" });
  assert.equal(await billing.status("alice"), "pro");
  await assert.rejects(billing.checkout("alice", "yearly"), BillingConflict);
  assert.equal(await billing.status("bob"), "free");
  assert.notEqual((await billing.checkout("bob", "yearly")).id, pending.id);
});

test("billing routes require authentication and reject client-selected prices", async (t) => {
  const { billing } = fixture();
  const repository = {} as ProjectRepository;
  const app = buildApp({
    repository,
    billing,
    verifyToken: async (token) => token,
  });
  t.after(() => app.close());
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/billing/checkout",
        payload: { term: "monthly" },
      })
    ).statusCode,
    401,
  );
  const headers = { authorization: "Bearer alice" };
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/billing/checkout",
        headers,
        payload: { term: "monthly", priceId: "arbitrary" },
      })
    ).statusCode,
    400,
  );
  const response = await app.inject({
    method: "POST",
    url: "/billing/checkout",
    headers,
    payload: { term: "monthly" },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().environment, "sandbox");
  const other = await app.inject({
    method: "GET",
    url: "/billing/status",
    headers: { authorization: "Bearer bob" },
  });
  assert.equal(other.json().state, "free");
  assert.equal(other.headers["cache-control"], "no-store");
  for (let index = 0; index < 4; index++) {
    assert.equal(
      (
        await app.inject({
          method: "POST",
          url: "/billing/checkout",
          headers,
          payload: { term: "monthly" },
        })
      ).statusCode,
      200,
    );
  }
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/billing/checkout",
        headers,
        payload: { term: "monthly" },
      })
    ).statusCode,
    429,
  );
});

test("live billing is unavailable and sandbox requires a valid configuration", () => {
  assert.equal(readSandboxBillingSettings({}), null);
  assert.throws(
    () => readSandboxBillingSettings({ BILLING_MODE: "production" }),
    /sandbox/,
  );
  assert.throws(() => readSandboxBillingSettings({ BILLING_MODE: "sandbox" }));
  const settings = readSandboxBillingSettings({
    BILLING_MODE: "sandbox",
    PADDLE_SANDBOX_API_KEY: "pdl_sdbx_apikey_dummy",
    PADDLE_MONTHLY_PRICE_ID: "pri_" + "a".repeat(26),
    PADDLE_YEARLY_PRICE_ID: "pri_" + "b".repeat(26),
    PADDLE_CHECKOUT_ORIGIN: "https://checkout.example",
  });
  assert.equal(settings?.checkoutOrigin, "https://checkout.example");
});

test("sandbox Pro is checked server-side before a new invitation", async (t) => {
  const { billing, checkouts } = fixture();
  const id = "12345678-1234-1234-1234-123456789012";
  let invites = 0;
  const repository = { async get(subject: string) { return subject === "alice" ? { role: "owner" } : null; }, async invite() { invites++; return { id, token: "a".repeat(64), expiresAt: "2026-12-27T00:00:00Z" }; } } as unknown as ProjectRepository;
  const app = buildApp({ repository, billing, verifyToken: async token => token });
  t.after(() => app.close());
  const invite = (subject: string) => app.inject({ method: "POST", url: `/projects/${id}/invitations`, headers: { authorization: `Bearer ${subject}` }, payload: { subject: "recipient", role: "viewer" } });
  assert.equal((await invite("alice")).statusCode, 403);
  assert.equal((await invite("bob")).statusCode, 404);
  assert.equal(invites, 0);
  const pending = await billing.checkout("alice", "monthly");
  assert.equal((await invite("alice")).statusCode, 403);
  checkouts.set(pending.id, { ...pending, state: "pro" });
  const entitlements = await app.inject({ method: "GET", url: "/entitlements", headers: { authorization: "Bearer alice" } });
  assert.equal(entitlements.json().collaboration, true);
  assert.equal((await invite("alice")).statusCode, 201);
  checkouts.set(pending.id, { ...pending, state: "restricted" });
  assert.equal((await invite("alice")).statusCode, 403);
  assert.equal(invites, 1);
});

test("sandbox lifecycle removes Pro on restriction, permits renewal and permits a new purchase after cancellation", async () => {
  const { billing, checkouts, purchased } = fixture();
  const transaction = await billing.checkout("alice", "monthly");
  checkouts.set(transaction.id, { ...transaction, state: "pro" });
  assert.equal(await billing.status("alice"), "pro");
  checkouts.set(transaction.id, { ...transaction, state: "restricted" });
  assert.equal(await billing.status("alice"), "restricted");
  await assert.rejects(billing.checkout("alice", "yearly"), BillingConflict);
  checkouts.set(transaction.id, { ...transaction, state: "pro" });
  assert.equal(await billing.status("alice"), "pro");
  checkouts.set(transaction.id, { ...transaction, state: "free", url: "" });
  assert.equal(await billing.status("alice"), "free");
  assert.notEqual((await billing.checkout("alice", "yearly")).id, transaction.id);
  assert.deepEqual(purchased, [prices.monthly, prices.yearly]);
});

test("billing provider failure does not grant Pro or create a checkout", async (t) => {
  const billing = new SandboxBilling({ get: async () => "test-transaction", withCheckout: async (_subject, operation) => operation("test-transaction") }, { create: async () => { throw new Error("must not create"); }, inspect: async () => { throw new Error("provider offline"); } }, prices);
  const app = buildApp({ repository: {} as ProjectRepository, billing, verifyToken: async token => token }); t.after(() => app.close());
  const headers = { authorization: "Bearer alice" };
  const status = await app.inject({ method: "GET", url: "/entitlements", headers });
  assert.equal(status.statusCode, 500);
  assert.deepEqual(status.json(), { error: "internal_error" });
  const checkout = await app.inject({ method: "POST", url: "/billing/checkout", headers, payload: { term: "monthly" } });
  assert.equal(checkout.statusCode, 500);
});
