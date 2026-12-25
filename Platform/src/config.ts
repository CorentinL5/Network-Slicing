export interface Settings {
  databaseUrl: string;
  issuer: string;
  audience: string;
  jwksUrl: string;
  host: string;
  port: number;
}

export function readSettings(env: NodeJS.ProcessEnv): Settings {
  function required(key: string): string {
    const value = env[key]?.trim();
    if (!value) throw new Error(`Missing environment variable ${key}`);
    return value;
  }
  function httpsUrl(key: string): string {
    const value = required(key);
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.hash ||
      url.search
    )
      throw new Error(
        `${key} must be an HTTPS URL without credentials, query or fragment`,
      );
    return value;
  }
  const databaseUrl = required("DATABASE_URL");
  const database = new URL(databaseUrl);
  if (
    !["postgres:", "postgresql:"].includes(database.protocol) ||
    !database.hostname ||
    !database.pathname.slice(1)
  )
    throw new Error("DATABASE_URL must identify a PostgreSQL database");
  const port = Number(env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid PORT");
  return {
    databaseUrl,
    issuer: httpsUrl("OIDC_ISSUER"),
    audience: required("OIDC_AUDIENCE"),
    jwksUrl: httpsUrl("OIDC_JWKS_URL"),
    host: env.HOST?.trim() || "127.0.0.1",
    port,
  };
}
