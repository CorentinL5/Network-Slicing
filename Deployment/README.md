# Network Studio staging on a VPS

This template builds the Studio, Platform API and Keycloak. Caddy terminates HTTPS. Two PostgreSQL containers use separate volumes, networks and login roles. Only Caddy publishes ports. Billing is disabled. This is a staging template. The complete stack has not been started or tested in this workspace.

## Requirements

Use a Linux VPS with Docker Engine and Docker Compose v2. Point two public DNS names to the VPS. Allow inbound TCP ports 80 and 443. Allow outbound HTTPS and DNS. Use a supported Docker release and keep the host patched.

Set `ADMIN_CIDR` to the public IP range of the administrator before deployment. Caddy restricts Keycloak's `/admin` routes to that range. The default loopback range denies public access. If another proxy sits in front of Caddy, review the client IP policy before you use this template.

## Prepare

Run these commands from `Deployment` on the VPS. They create local secret files. Keep the directory out of version control and backups without encryption.

```sh
cp .env.example .env
mkdir -p secrets
chmod 700 secrets
umask 077
for name in app-db-admin app-db idp-db-admin idp-db idp-admin; do
  openssl rand -hex 32 > "secrets/$name"
  chmod 444 "secrets/$name"
done
```

Edit `.env` with the two real DNS names, the administrator CIDR and the bootstrap administrator username. Use distinct hostnames without schemes or paths. The files are readable inside containers by their non-root users. The host directory limits access to its owner. Compose file-backed secrets use bind mounts and do not reliably apply UID or mode overrides.

Check the configuration without starting services.

```sh
docker compose --env-file .env config --quiet
```

## Start and verify

After you approve the staging deployment, build and start it.

```sh
docker compose --env-file .env up -d --build
docker compose --env-file .env ps
```

Check Caddy and service logs. Open the Studio HTTPS origin. Sign in through Keycloak and create a cloud project. Reload the page, sign in again and confirm that the project remains available. The browser keeps access tokens in memory, so a reload requires a new sign-in. Test with two users and confirm that each sees only their own projects. Create users through the restricted Keycloak administration console. Public registration is disabled.

Verify the realm discovery document at `https://AUTH_HOST/realms/network-studio/.well-known/openid-configuration`. The issuer must equal `https://AUTH_HOST/realms/network-studio`. The public client is `network-studio-web` with authorization code flow and PKCE S256. Its audience mapper adds `network-studio-api` to access tokens. The API requires that exact audience and issuer and fetches signing keys from the realm's HTTPS certificate endpoint. Do not copy tokens into logs or online decoders.

The Studio build uses `VITE_OIDC_AUTHORITY`, `VITE_OIDC_CLIENT_ID` and `VITE_API_BASE_URL=/api`. Caddy removes the `/api` prefix before forwarding to Platform. The realm permits redirects only under the configured Studio origin because the client uses the current page pathname for its callback. The browser and API use the same public issuer. The Docker network alias resolves the authentication hostname to Caddy inside the stack.

## Operations

### V5 monitoring staging

Fresh databases include `003_monitoring.sql`, `004_project_members.sql`, `005_dossiers_collaboration.sql`, `006_revision_approvals.sql` and `007_review_requests.sql`. For an existing volume, apply each missing migration once using the migration owner before starting the updated API. Issue a TLS server certificate for the monitoring DNS hostname, and a distinct client certificate for each agent using a trusted client CA. Keep the CA signing key offline. Create a restricted registry JSON file containing an array of entries with `fingerprint` (SHA-256 of the certificate DER, hexadecimal without colons), `subject` (verified OIDC subject), `projectId` (existing project UUID), `agentId` and `targets` (explicit aliases). Registry files and keys are deployment secrets. Revocation requires removing the fingerprint and restarting Platform; use short-lived certificates. Do not rely on a transmitted subject header.

Set `MONITOR_TLS_CERT_FILE`, `MONITOR_TLS_KEY_FILE`, `MONITOR_CLIENT_CA_FILE`, and `MONITOR_REGISTRY_FILE` to the corresponding local files. Ensure the container's restricted user can read them. Validate the optional overlay with `docker compose -f compose.yaml -f compose.monitoring.yaml config --quiet`. After authorized staging validation, use the same two Compose files to start the stack. The agent targets `https://<monitor-host>:9443/metrics` with a client certificate and key. Restrict firewall access to known agent networks where practical. The optional overlay exposes only the dedicated mutually authenticated port. No cloud-initiated network-device commands exist.

### Encrypted VPS backups

Use the Linux script `bash backup.sh /restricted/backups age1...` from an authorized scheduled task. It streams the two database dumps and Caddy data directly through age encryption. Verify `SHA256SUMS` and decryption in an isolated environment, recreate the database roles with the deployment initialization scripts, and test `pg_restore` on disposable databases. Keep the recipient's private identity offline. Do not use the script as evidence that a production restoration has succeeded.

### Disposable restore drill

Run `bash verify-backup.sh /restricted/backups/network-studio-YYYYMMDDTHHMMSSZ /secure/age-identity` on an isolated Linux test host with `age`, Docker and GNU core utilities. The PostgreSQL image pinned in `compose.yaml` must already exist locally. The script never pulls an image or connects to the deployed Compose databases. It validates the fixed checksum manifest, decrypts and lists the Caddy archive without extracting it, and restores both database dumps into a temporary PostgreSQL container. The container has no external network, host mounts or published ports. The script removes it on exit.

The drill needs up to 3 GiB of container memory and 2 GiB of temporary database storage in memory. Larger dumps can exceed these limits. Use a protected age identity file and restrict access to the test host. The identity decrypts sensitive backups. The script checks required tables without displaying records. It does not verify application login, restored permissions, Caddy certificate validity or recovery time. Test those separately in an authorized staging environment. A process kill or Docker failure can leave a disposable container behind. Inspect its ID before removing it.

Database initialization scripts run only on empty volumes. Keycloak imports the realm only when it does not already exist. Changes to secrets or the realm JSON do not update existing databases. Rotate database passwords in PostgreSQL and update the corresponding secret files together. Manage existing realm settings in Keycloak. Replace the bootstrap administrator with a named administrator and remove the bootstrap account after setup. Keep the bootstrap secret private.

Back up both databases and Caddy's data volume. Test restoration on a separate system. Monitor certificate renewal, disk space and service health. Apply security updates to the pinned images after testing new digests. Add edge rate limits, monitoring and an operational access policy before public use. The API database is tied to one issuer. A change of issuer requires an identity migration.

The API starts with a restricted database login and checks row-level security. The Keycloak login can create objects only in its own database's public schema. No database or API port is published. The billing sandbox migration and provider credentials are intentionally absent.

For local troubleshooting, inspect service logs with care. Do not share tokens, secret files or connection strings. To stop the stack without deleting data, use `docker compose --env-file .env down`. Do not add `-v` unless you intend to delete the persistent data.


## V0.7.14 staging acceptance

- Verify the internal Platform health check and the public `/api/healthz` returning 404.
- Test OIDC sign-in and logout, owner/editor/viewer isolation, invitation expiry, wrong subject, token replay and revocation, and concurrent edits using revision checks.
- Restore both databases from a protected backup to a separate disposable environment. Verify revision history and invitations after restoration.
- Verify DNS, TLS, security headers, private DB ports, resource use and renewal alerts. Keep payment sandbox-only. Schedule an independent authorized security test before public registration.
- Existing database volumes require migration 005 before API upgrade. A clean PostgreSQL volume runs it during initialization.

## Deployment preflight and staging monitoring

Run `node preflight.mjs --env .env --backup /restricted/backups/network-studio-YYYYMMDDTHHMMSSZ` from `Deployment`. Replace the backup directory with an existing encrypted backup. The offline check validates the two distinct DNS host names, restricted administrator CIDR, backup timestamp and ciphertext checksums. It reads public settings without expanding or printing secrets. The backup argument is optional and its absence is reported as skipped. Set `--max-backup-hours 48` to change the freshness limit.

On an authorized staging host with the Compose stack already running, add `--live`. This performs DNS and verified HTTPS checks, checks that certificates have at least 14 days remaining, verifies the OIDC issuer and the private health endpoint's public 404, and reads Compose service status. The command never starts or changes services. A failed check exits with status 1. Services without a configured health check are checked for running state only. The offline checksum check verifies file integrity against the supplied manifest. Use `verify-backup.sh` for a disposable database restore drill.

Run the offline unit tests with `node --test tests/preflight.test.mjs`. Schedule live checks from an authorized monitoring host with access to the staging Compose installation. Configure alerts on nonzero exit status and monitor certificate renewal, disk space and backup delivery separately.

## Optional Paddle sandbox overlay (V0.7.16)

Configure the sandbox only after creating the test price IDs and a test checkout origin in Paddle. Store the sandbox API key in a protected file readable by the restricted Platform container. Set `PADDLE_SANDBOX_API_KEY_FILE`, `PADDLE_MONTHLY_PRICE_ID`, `PADDLE_YEARLY_PRICE_ID`, and `PADDLE_CHECKOUT_ORIGIN` in the protected deployment environment. The overlay mounts the API key as a secret. The default stack keeps billing disabled.

Validate with `docker compose -f compose.yaml -f compose.billing-sandbox.yaml config --quiet`. Existing database volumes require migration `002_billing_sandbox.sql` before the overlay starts. Exercise free, pending, active, past-due, canceled, expired and provider-outage scenarios using test accounts and verify that authorization remains server-side. Do not configure production keys. Migration 006 is required for approval history on all deployments.


## V0.7.17 account recovery and preproduction acceptance

- Apply migration 007 before starting the updated API with existing database volumes. Confirm the application database role cannot modify or delete requests or decisions, or see an unrelated project. Test simultaneous requests and updates.
- Account recovery is administered in the identity provider. Use the existing realm and keep the original account subject. Never create a replacement account with an assumed identity to regain project access. Verify the requesting person using the organization's existing recovery procedure before initiating a password reset; use the identity provider's short-lived recovery workflow. Never publish or log recovery links, tokens or passwords.
- Test recovery using a disposable staging account, trusted SMTP configured by the administrator, verified destination, expired/used links, sign-in after reset, and project access. Public registration remains disabled until these tests and the independent review pass.
- Use the offline preflight before any authorized staging start, then use its live checks and the disposable restoration drill. Test sandbox billing state transitions and provider outage; no Pro features may be granted when status cannot be established.
