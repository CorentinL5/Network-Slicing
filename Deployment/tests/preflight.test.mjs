import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { readPublicSettings, verifyBackup, certificateDays } from "../preflight.mjs";

const env = "STUDIO_HOST=studio.network-tools.net\nAUTH_HOST=auth.network-tools.net\nADMIN_CIDR=192.0.2.0/24\nPRIVATE_SECRET=never-read\n";
test("public settings reject placeholders, duplicate hosts and unrestricted access", () => {
  assert.deepEqual(readPublicSettings(env), { studio: "studio.network-tools.net", auth: "auth.network-tools.net" });
  for (const invalid of [env.replace("studio.network-tools.net", "studio.example.org"), env.replace("auth.network-tools.net", "studio.network-tools.net"), env.replace("/24", "/0"), env + "AUTH_HOST=another.net\n"]) {
    assert.throws(() => readPublicSettings(invalid));
  }
  assert.equal(certificateDays("2026-02-01T00:00:00Z", Date.parse("2026-01-01T00:00:00Z")), 31);
});

test("backup verification checks timestamps, exact manifest and ciphertext hashes", async t => {
  const root = await mkdtemp(join(tmpdir(), "studio-preflight-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "network-studio-20260101T000000Z");
  await mkdir(directory);
  const names = ["app-db.dump.age", "idp-db.dump.age", "caddy-data.tar.age"];
  const digest = createHash("sha256").update("encrypted fixture").digest("hex");
  for (const name of names) await writeFile(join(directory, name), "encrypted fixture");
  await writeFile(join(directory, "SHA256SUMS"), names.map(name => `${digest}  ./${name}`).join("\n") + "\n");
  const now = Date.parse("2026-01-01T01:00:00Z");
  assert.equal(await verifyBackup(directory, 48, now), 1);
  await assert.rejects(verifyBackup(directory, 0.5, now), /stale/);
  await writeFile(join(directory, names[0]), "corrupt");
  await assert.rejects(verifyBackup(directory, 48, now), /checksum/);
  await writeFile(join(directory, "SHA256SUMS"), `${digest}  ./../secret\n`);
  await assert.rejects(verifyBackup(directory, 48, now), /entry/);
});
