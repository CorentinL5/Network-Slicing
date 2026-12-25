import { Environment, Paddle } from "@paddle/paddle-node-sdk";
import type { Pool } from "pg";

export type BillingTerm = "monthly" | "yearly";
export type BillingState = "free" | "pending" | "pro" | "restricted";
export type Checkout = { id: string; url: string; state: BillingState };

export interface BillingProvider {
  create(price: string): Promise<Checkout>;
  inspect(id: string): Promise<Checkout>;
}
export interface BillingStore {
  get(subject: string): Promise<string | null>;
  withCheckout(
    subject: string,
    operation: (previous: string | null) => Promise<Checkout>,
  ): Promise<Checkout>;
}

export class BillingConflict extends Error {}

export class SandboxBilling {
  constructor(
    store: BillingStore,
    provider: BillingProvider,
    prices: Record<BillingTerm, string>,
  ) {
    this.store = store;
    this.provider = provider;
    this.prices = prices;
  }
  private readonly store: BillingStore;
  private readonly provider: BillingProvider;
  private readonly prices: Record<BillingTerm, string>;

  async status(subject: string): Promise<BillingState> {
    const previous = await this.store.get(subject);
    return previous ? (await this.provider.inspect(previous)).state : "free";
  }

  async checkout(subject: string, term: BillingTerm): Promise<Checkout> {
    return this.store.withCheckout(subject, async (previous) => {
      if (previous) {
        const existing = await this.provider.inspect(previous);
        if (existing.state === "pending" && existing.url) return existing;
        if (existing.state !== "free")
          throw new BillingConflict(
            "Existing subscription or incomplete checkout",
          );
      }
      return this.provider.create(this.prices[term]);
    });
  }
}

export function readSandboxBillingSettings(env: NodeJS.ProcessEnv) {
  if (env.BILLING_MODE === undefined || env.BILLING_MODE === "disabled")
    return null;
  if (env.BILLING_MODE !== "sandbox")
    throw new Error("Only sandbox billing is supported");
  const apiKey = env.PADDLE_SANDBOX_API_KEY?.trim() ?? "";
  const monthly = env.PADDLE_MONTHLY_PRICE_ID?.trim() ?? "";
  const yearly = env.PADDLE_YEARLY_PRICE_ID?.trim() ?? "";
  const checkoutUrl = new URL(env.PADDLE_CHECKOUT_ORIGIN ?? "");
  if (
    !apiKey.startsWith("pdl_sdbx_apikey_") ||
    !/^pri_[a-z0-9]{26}$/.test(monthly) ||
    !/^pri_[a-z0-9]{26}$/.test(yearly) ||
    monthly === yearly ||
    checkoutUrl.protocol !== "https:" ||
    checkoutUrl.pathname !== "/" ||
    checkoutUrl.search ||
    checkoutUrl.hash ||
    checkoutUrl.username ||
    checkoutUrl.password
  )
    throw new Error("Invalid sandbox billing settings");
  return {
    apiKey,
    prices: { monthly, yearly },
    checkoutOrigin: checkoutUrl.origin,
  };
}

export async function checkBillingSecurity(pool: Pool) {
  const result =
    await pool.query(`SELECT c.relrowsecurity AND c.relforcerowsecurity AND
    NOT pg_has_role(current_user, c.relowner, 'MEMBER') AND
    NOT has_table_privilege(current_user, c.oid, 'TRUNCATE') AND
    NOT has_table_privilege(current_user, c.oid, 'DELETE') AND
    EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'billing_subject') AS protected
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'network_billing_checkouts'`);
  if (result.rows.length !== 1 || !result.rows[0].protected)
    throw new Error("Unsafe billing table");
}

export function paddleSandboxProvider(
  apiKey: string,
  prices: string[],
  checkoutOrigin: string,
): BillingProvider {
  const paddle = new Paddle(apiKey, { environment: Environment.sandbox });
  const allowedPrices = new Set(prices);
  function checkoutUrl(value?: string | null): string {
    if (!value) return "";
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.origin !== checkoutOrigin ||
      url.username ||
      url.password
    )
      throw new Error("Unexpected payment page origin");
    return url.href;
  }
  return {
    async create(price) {
      if (!allowedPrices.has(price)) throw new Error("Invalid price");
      const item = await paddle.transactions.create({
        items: [{ priceId: price, quantity: 1 }],
        collectionMode: "automatic",
      });
      const url = checkoutUrl(item.checkout?.url);
      if (!url) throw new Error("Paddle checkout URL unavailable");
      return { id: item.id, url, state: "pending" };
    },
    async inspect(id) {
      const item = await paddle.transactions.get(id);
      if (
        item.id !== id ||
        item.collectionMode !== "automatic" ||
        item.items.length !== 1 ||
        item.items[0].quantity !== 1 ||
        !allowedPrices.has(item.items[0].price?.id ?? "")
      )
        return { id, url: "", state: "restricted" };
      if (item.status === "canceled") return { id, url: "", state: "free" };
      if (item.status === "draft" || item.status === "ready")
        return { id, url: checkoutUrl(item.checkout?.url), state: "pending" };
      if (
        item.status !== "completed" ||
        !item.subscriptionId ||
        !item.customerId
      )
        return { id, url: "", state: "restricted" };
      const subscription = await paddle.subscriptions.get(item.subscriptionId);
      if (
        subscription.id !== item.subscriptionId ||
        subscription.customerId !== item.customerId ||
        subscription.collectionMode !== "automatic"
      )
        return { id, url: "", state: "restricted" };
      if (subscription.status === "canceled")
        return { id, url: "", state: "free" };
      const periodEnd = subscription.currentBillingPeriod?.endsAt;
      const eligible =
        subscription.status === "active" &&
        periodEnd &&
        Date.parse(periodEnd) > Date.now() &&
        subscription.items.some(
          (item) =>
            item.recurring &&
            item.status === "active" &&
            item.quantity === 1 &&
            allowedPrices.has(item.price.id),
        );
      return { id, url: "", state: eligible ? "pro" : "restricted" };
    },
  };
}

export function postgresBillingStore(pool: Pool): BillingStore {
  async function transaction<T>(
    subject: string,
    write: boolean,
    action: (
      previous: string | null,
      save: (id: string) => Promise<void>,
    ) => Promise<T>,
  ) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.subject', $1, true)", [
        subject,
      ]);
      if (write)
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 421))",
          [subject],
        );
      const result = await client.query<{ transaction_id: string }>(
        "SELECT transaction_id FROM public.network_billing_checkouts WHERE owner_subject = $1",
        [subject],
      );
      const output = await action(
        result.rows[0]?.transaction_id ?? null,
        async (id) => {
          await client.query(
            "INSERT INTO public.network_billing_checkouts (owner_subject, transaction_id) VALUES ($1, $2) ON CONFLICT (owner_subject) DO UPDATE SET transaction_id = EXCLUDED.transaction_id",
            [subject, id],
          );
        },
      );
      await client.query("COMMIT");
      return output;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* Preserve original failure. */
      }
      throw error;
    } finally {
      client.release();
    }
  }
  return {
    get: (subject) => transaction(subject, false, async (previous) => previous),
    withCheckout: (subject, operation) =>
      transaction(subject, true, async (previous, save) => {
        const checkout = await operation(previous);
        if (checkout.id !== previous) await save(checkout.id);
        return checkout;
      }),
  };
}
