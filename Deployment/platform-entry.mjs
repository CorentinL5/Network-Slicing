import { readFileSync } from "node:fs";

const password = readFileSync("/run/secrets/app_db_password", "utf8").trimEnd();
if (!password) throw new Error("Missing application database password");
process.env.DATABASE_URL = `postgresql://network_api:${encodeURIComponent(password)}@app-db:5432/network_studio`;
if (process.env.BILLING_MODE === "sandbox") {
  const key = readFileSync("/run/secrets/paddle_sandbox_api_key", "utf8").trim();
  if (!key.startsWith("pdl_sdbx_apikey_")) throw new Error("Missing Paddle sandbox key");
  process.env.PADDLE_SANDBOX_API_KEY = key;
}
await import("/repo/Platform/src/server.ts");
