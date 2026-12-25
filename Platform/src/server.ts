import { buildApp } from "./app.ts";
import { createOidcVerifier } from "./auth.ts";
import { readSettings } from "./config.ts";
import { PostgresProjects } from "./repository.ts";
import {
  monitoringServerFromEnvironment,
  postgresMonitoring,
} from "./monitoring.ts";
import type { Server } from "node:https";
import {
  checkBillingSecurity,
  paddleSandboxProvider,
  postgresBillingStore,
  readSandboxBillingSettings,
  SandboxBilling,
} from "./billing.ts";

async function main() {
  const settings = readSettings(process.env);
  const billingSettings = readSandboxBillingSettings(process.env);
  const repository = new PostgresProjects(settings.databaseUrl);
  let monitoringServer: Server | null = null;
  try {
    await repository.checkSecurity();
    const monitoring = postgresMonitoring(repository.pool);
    monitoringServer = monitoringServerFromEnvironment(process.env, monitoring);
    if (monitoringServer) {
      const result = await repository.pool.query(
        `SELECT relrowsecurity AND relforcerowsecurity AND NOT pg_has_role(current_user,relowner,'MEMBER')
          AND NOT has_table_privilege(current_user,oid,'TRUNCATE') AND NOT has_table_privilege(current_user,oid,'UPDATE')
          AND (SELECT count(*) FROM pg_policy WHERE polrelid=pg_class.oid)=1
          AND EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=pg_class.oid AND polname='monitor_subject') AS safe
          FROM pg_class WHERE oid='public.network_monitor_reports'::regclass`,
      );
      if (!result.rows[0]?.safe) throw new Error("Unsafe monitoring table");
    }
    let billing: SandboxBilling | undefined;
    if (billingSettings) {
      await checkBillingSecurity(repository.pool);
      billing = new SandboxBilling(
        postgresBillingStore(repository.pool),
        paddleSandboxProvider(
          billingSettings.apiKey,
          Object.values(billingSettings.prices),
          billingSettings.checkoutOrigin,
        ),
        billingSettings.prices,
      );
    }
    const app = buildApp({
      repository,
      verifyToken: createOidcVerifier(settings),
      billing,
      monitoring: monitoringServer ? monitoring : undefined,
    });
    app.addHook("onClose", async () => {
      const listener = monitoringServer;
      if (listener?.listening)
        await new Promise<void>((resolve, reject) =>
          listener.close((error) => (error ? reject(error) : resolve())),
        );
      await repository.close();
    });
    if (monitoringServer) {
      const listener = monitoringServer;
      await new Promise<void>((resolve, reject) => {
        listener.once("error", reject);
        listener.listen(9443, settings.host, () => {
          listener.removeListener("error", reject);
          resolve();
        });
      });
    }
    await app.listen({ host: settings.host, port: settings.port });
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.once(signal, () => {
        void app.close();
      });
    }
  } catch (error) {
    if (monitoringServer?.listening)
      await new Promise<void>((resolve) =>
        monitoringServer!.close(() => resolve()),
      );
    await repository.close();
    throw error;
  }
}
main().catch(() => {
  // Avoid printing connection strings or authentication material.
  console.error(
    "Platform startup failed. Check environment, database role and migrations.",
  );
  process.exitCode = 1;
});
