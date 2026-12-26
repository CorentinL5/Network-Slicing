import { readFile, lstat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { resolve, basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lookup } from "node:dns/promises";
import { connect } from "node:tls";
import { request } from "node:https";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const expectedFiles = ["app-db.dump.age", "idp-db.dump.age", "caddy-data.tar.age"];

/** Read only the public settings required for validation. Never expand variables. */
export function readPublicSettings(raw) {
  const settings = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = /^\s*(STUDIO_HOST|AUTH_HOST|ADMIN_CIDR)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    if (Object.hasOwn(settings, match[1])) throw new Error("Duplicate public setting");
    settings[match[1]] = match[2];
  }
  for (const key of ["STUDIO_HOST", "AUTH_HOST"]) {
    const host = settings[key];
    if (!host || host.length > 253 || isIP(host) || !host.includes(".") ||
        !host.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)) ||
        /(^|\.)(localhost|example|invalid|test)$|(^|\.)example\.(com|net|org)$/i.test(host))
      throw new Error(`Invalid or placeholder ${key}`);
  }
  if (settings.STUDIO_HOST.toLowerCase() === settings.AUTH_HOST.toLowerCase()) throw new Error("Hosts must differ");
  const [address, prefix, extra] = (settings.ADMIN_CIDR ?? "").split("/");
  const family = isIP(address);
  if (!family || extra !== undefined || !/^\d{1,3}$/.test(prefix ?? "") || Number(prefix) > (family === 4 ? 32 : 128) || Number(prefix) === 0)
    throw new Error("Invalid or unrestricted ADMIN_CIDR");
  return { studio: settings.STUDIO_HOST, auth: settings.AUTH_HOST };
}

export async function verifyBackup(directory, maxHours, now = Date.now()) {
  if (!Number.isFinite(maxHours) || maxHours <= 0) throw new Error("Invalid backup age limit");
  const stamp = /^network-studio-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(basename(resolve(directory)));
  if (!stamp) throw new Error("Invalid backup directory name");
  const [, y, m, d, h, min, sec] = stamp;
  const time = Date.parse(`${y}-${m}-${d}T${h}:${min}:${sec}Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "") !== `${y}${m}${d}T${h}${min}${sec}Z` || time > now || now - time > maxHours * 3600000)
    throw new Error("Backup timestamp is invalid or stale");
  const manifestPath = join(directory, "SHA256SUMS");
  const manifestStat = await lstat(manifestPath);
  if (!manifestStat.isFile() || manifestStat.size > 4096) throw new Error("Invalid checksum manifest");
  const lines = (await readFile(manifestPath, "utf8")).trim().split(/\r?\n/);
  const entries = new Map();
  for (const line of lines) {
    const match = /^([0-9a-f]{64})\s+\.\/([a-z0-9.-]+)$/.exec(line);
    if (!match || !expectedFiles.includes(match[2]) || entries.has(match[2])) throw new Error("Invalid checksum entry");
    entries.set(match[2], match[1]);
  }
  if (entries.size !== expectedFiles.length) throw new Error("Incomplete checksum manifest");
  for (const file of expectedFiles) {
    const path = join(directory, file);
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size === 0) throw new Error("Invalid encrypted backup file");
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    if (hash.digest("hex") !== entries.get(file)) throw new Error("Backup checksum mismatch");
  }
  return Math.floor((now - time) / 3600000);
}

export function certificateDays(validTo, now = Date.now()) {
  const expiry = Date.parse(validTo);
  if (!Number.isFinite(expiry)) throw new Error("Invalid certificate expiry");
  return Math.floor((expiry - now) / 86400000);
}

async function checkTls(host) {
  await lookup(host);
  return new Promise((resolveDays, reject) => {
    const socket = connect({ host, port: 443, servername: host, rejectUnauthorized: true });
    socket.setTimeout(10000, () => socket.destroy(new Error("TLS timeout")));
    socket.once("error", reject);
    socket.once("secureConnect", () => {
      try { resolveDays(certificateDays(socket.getPeerCertificate().valid_to)); }
      catch (error) { reject(error); }
      finally { socket.end(); }
    });
  });
}

async function checkHttps(host, path, expected, issuer) {
  await new Promise((resolveRequest, reject) => {
    const req = request({ hostname: host, path, method: "GET", timeout: 10000 }, response => {
      if (response.statusCode !== expected) { response.resume(); reject(new Error("Unexpected status")); return; }
      if (!issuer) { response.resume(); resolveRequest(); return; }
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => { body += chunk; if (body.length > 262144) response.destroy(new Error("Response too large")); });
      response.on("error", reject);
      response.on("end", () => {
        try { if (JSON.parse(body).issuer !== issuer) throw new Error("Issuer mismatch"); resolveRequest(); }
        catch (error) { reject(error); }
      });
    });
    req.on("timeout", () => req.destroy(new Error("HTTPS timeout")));
    req.on("error", reject);
    req.end();
  });
}

async function checkCompose(envFile) {
  const { stdout } = await exec("docker", ["compose", "--env-file", envFile, "ps", "--all", "--format", "json"], { cwd: fileURLToPath(new URL(".", import.meta.url)), timeout: 15000, maxBuffer: 1024 * 1024 });
  const trimmed = stdout.trim();
  const rows = !trimmed ? [] : trimmed.startsWith("[") ? JSON.parse(trimmed) : trimmed.split(/\r?\n/).map(line => JSON.parse(line));
  for (const service of ["web", "platform", "keycloak", "app-db", "idp-db"]) {
    const matches = rows.filter(row => row.Service === service);
    const requiresHealth = ["platform", "app-db", "idp-db"].includes(service);
    if (!matches.length || matches.some(row => row.State !== "running" ||
        (requiresHealth && row.Health !== "healthy") || (row.Health && row.Health !== "healthy")))
      throw new Error("Compose service unavailable");
  }
}

async function main(args) {
  let envFile, backup, live = false, hours = 48;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--live") live = true;
    else if (["--env", "--backup", "--max-backup-hours"].includes(flag) && args[i + 1] && !args[i + 1].startsWith("--")) {
      const value = args[++i];
      if (flag === "--env") envFile = resolve(value);
      else if (flag === "--backup") backup = resolve(value);
      else hours = Number(value);
    } else throw new Error("Usage: node preflight.mjs --env FILE [--backup DIR] [--max-backup-hours N] [--live]");
  }
  if (!envFile) throw new Error("An explicit --env file is required");
  const settings = readPublicSettings(await readFile(envFile, "utf8"));
  console.log("PASS public host and admin network settings");
  if (backup) console.log(`PASS encrypted backup checksums and age (${await verifyBackup(backup, hours)} h)`);
  else console.log("SKIP backup freshness and checksums (no backup directory supplied)");
  if (!live) { console.log("SKIP DNS, TLS, HTTPS and Compose (offline mode)"); return; }
  let failed = false;
  async function check(label, operation) {
    try { await operation(); console.log(`PASS ${label}`); }
    catch { failed = true; console.log(`FAIL ${label}`); }
  }
  for (const [label, host] of [["Studio", settings.studio], ["Auth", settings.auth]]) {
    await check(`${label} DNS and verified TLS expiry >= 14 days`, async () => {
      if (await checkTls(host) < 14) throw new Error("Certificate expires soon");
    });
  }
  await check("Studio HTTPS", () => checkHttps(settings.studio, "/", 200));
  await check("API health endpoint blocked at edge", () => checkHttps(settings.studio, "/api/healthz", 404));
  await check("OIDC discovery issuer", () => checkHttps(settings.auth, "/realms/network-studio/.well-known/openid-configuration", 200, `https://${settings.auth}/realms/network-studio`));
  await check("Compose services running and healthy where configured", () => checkCompose(envFile));
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).catch(error => {
    // Only controlled validation messages are printed. Files and command output may contain secrets.
    const safe = /^(Usage:|An explicit|Duplicate public|Invalid |Hosts must|Backup |Incomplete |Encrypted )/.test(error.message);
    console.error(safe ? error.message : "Preflight failed. Check file access and local prerequisites.");
    process.exitCode = 1;
  });
}
