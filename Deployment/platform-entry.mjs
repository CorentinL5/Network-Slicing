import { readFileSync } from "node:fs";

const password = readFileSync("/run/secrets/app_db_password", "utf8").trimEnd();
if (!password) throw new Error("Missing application database password");
process.env.DATABASE_URL = `postgresql://network_api:${encodeURIComponent(password)}@app-db:5432/network_studio`;
await import("/repo/Platform/src/server.ts");
