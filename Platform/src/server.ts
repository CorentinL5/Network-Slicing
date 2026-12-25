import { buildApp } from "./app.ts";
import { createOidcVerifier } from "./auth.ts";
import { readSettings } from "./config.ts";
import { PostgresProjects } from "./repository.ts";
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
  try {
    await repository.checkSecurity();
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
    });
    app.addHook("onClose", async () => repository.close());
    await app.listen({ host: settings.host, port: settings.port });
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.once(signal, () => {
        void app.close();
      });
    }
  } catch (error) {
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
