# Network Studio Platform

Local API foundation for authenticated project storage. The service uses Fastify,
OIDC access tokens and PostgreSQL. It requires Node.js 24 or newer and the
Studio source tree in the same repository. The API imports Studio's pure topology
validator at runtime.

## Setup

1. Install dependencies with `npm ci` in this directory.
2. Run `sql/001_projects.sql` once against a fresh PostgreSQL database using a
   migration owner. The migration creates the non-login
   `network_platform_app` role and the tables and policies.
   Then run `sql/002_billing_sandbox.sql`, `sql/003_monitoring.sql`,
   `sql/004_project_members.sql` and `sql/005_dossiers_collaboration.sql` in order. Apply only migrations that are not
   already installed. Migration 004 requires globally unique project UUIDs and
   stops if existing IDs collide. Apply it before starting this API version.
3. Create a separate, unprivileged database login and grant it membership in
   `network_platform_app`. The login must inherit that role. Do not grant table
   ownership, superuser, role creation or RLS bypass. Set its password through
   your database administration tooling.
4. Set `DATABASE_URL` to that login's PostgreSQL connection URL. Set
   `OIDC_ISSUER` to the exact issuer claim, `OIDC_AUDIENCE` to the API audience,
   and `OIDC_JWKS_URL` to the issuer's trusted HTTPS JWKS endpoint. Issuer and
   JWKS URLs must use HTTPS. The default listener is `127.0.0.1:3000`.
5. Run `npm run check`, `npm test`, then `npm start`.

The service accepts signed RS256 or ES256 JWT access tokens with the configured
issuer and audience and required expiration and subject claims. It does not
perform interactive login. Configure the identity provider to issue access
tokens for this API.

## API

### Project sharing

Each project supports up to 50 collaborators. Grant access only to a verified OIDC subject. Viewer access permits copying the shared design; it does not grant monitoring access or write privileges.

`GET /session` returns the authenticated OIDC subject as `{ "subject": "..." }`.
Project responses include `role` with `owner`, `editor` or `viewer`. Owners
can list members with `GET /projects/:id/members`. Use
`PUT /projects/:id/members` with `{ "subject": "...", "role": "editor" }`
or `"viewer"` to add or change a member. Use
`DELETE /projects/:id/members` with `{ "subject": "..." }` to remove one.
Both mutations return 204. Only the owner can manage members. Obtain the exact
subject from the intended member's authenticated session. There is no email
invitation or user directory. Subjects must come from the same configured issuer.
Editors can update project content with the existing revision check. Viewers
can read content. Monitoring stays owner-only. Revoke access by removing the
member. This does not revoke copies already downloaded.

### V5 monitoring beta

Apply `sql/003_monitoring.sql` to existing installations using the migration owner. The optional monitoring listener serves `POST /metrics` on port 9443, with mandatory mutual TLS and an explicit certificate-fingerprint registry. Only normalized metrics are accepted. Each certificate is bound to an OIDC subject, a project UUID, an agent alias and a list of allowed target aliases. The normal authenticated API serves `GET /projects/:id/monitoring` and `GET /projects/:id/monitoring/:agentId`. The project owner can view the latest 12 snapshots. PostgreSQL retains at most 60 snapshots per active agent and prunes data older than seven days on new ingestion. Manual operational retention is required for retired agents. Each sample is capped at 256 KiB. See [Deployment](../Deployment/README.md).

The monitored project must already exist. The staging registry is administrator-controlled and is not a paid entitlement. Production paid access, certificate lifecycle automation and webhook reconciliation remain to be qualified.

Send `Authorization: Bearer <access-token>` with each request.

| Method | Path            | Body                                                                                 |
| ------ | --------------- | ------------------------------------------------------------------------------------ |
| GET    | `/projects`     | None                                                                                 |
| GET    | `/projects/:id` | None                                                                                 |
| POST   | `/projects`     | `{ "name": "...", "topology": { "nodes": [], "edges": [] } }`                        |
| PUT    | `/projects/:id` | `{ "name": "...", "topology": { "nodes": [], "edges": [] }, "expectedRevision": 1 }` |

Creation returns revision 1. Updates increment the revision and append an
immutable revision row in the same transaction. A stale revision returns 409.
Unknown or foreign project IDs return 404. Request bodies are limited to 1 MiB,
validated against a strict schema and checked with Studio's topology validator.
Each subject may create up to 100 projects. Each project may reach 1,000
revisions. The combined revision payload per subject is limited to 64 MiB of
canonical JSON and 10,000 revisions. This is a logical payload quota, not a
physical PostgreSQL storage limit. API responses use `Cache-Control: no-store`.

## Isolation and limitations

Each transaction sets a transaction-local subject derived from the verified
token. PostgreSQL RLS applies to project and revision rows. The API checks the
database role, forced RLS, expected policy names and certain excessive table
privileges at startup. Database credentials must remain private. A holder of the
application database credentials can set the session subject directly.

Subjects are scoped to one configured issuer per database. Changing the issuer
requires a separate database or an explicit identity migration. The API currently
exposes the latest revision only. Revision history is retained for recovery by
database operators. Project deletion, sharing, browser login integration,
rate limiting at the network edge, backups, audit logging and production
deployment remain outside this foundation. Add TLS termination, operational
quotas and monitoring before exposing the service publicly.

## PostgreSQL integration test

Set `TEST_DATABASE_URL` to the application login for a **disposable** database
with both SQL migrations installed, then run `npm test`. The integration tests create
two revisions under a random test subject and leaves those rows in the test
database. Without this variable, the PostgreSQL test is skipped. The remaining
tests use an injected repository and locally generated signing keys.

## Optional billing sandbox

Paddle replaces the earlier Lemon Squeezy proposal because Lemon Squeezy has
closed new sign-ups and announced its shutdown on March 31, 2027.
This implementation uses the official Paddle Node SDK in its sandbox only.
Billing is disabled unless `BILLING_MODE=sandbox` is set. Run
`sql/002_billing_sandbox.sql` before enabling it. Set `PADDLE_SANDBOX_API_KEY`,
`PADDLE_MONTHLY_PRICE_ID`, `PADDLE_YEARLY_PRICE_ID` and
`PADDLE_CHECKOUT_ORIGIN` using the sandbox account and its approved checkout
origin. The key stays on the server.

- `GET /billing/status` returns sandbox availability and the authenticated
  user's state (`free`, `pending`, `pro` or `restricted`).
- `POST /billing/checkout` accepts only `{ "term": "monthly" }` or
  `{ "term": "yearly" }`. The server chooses the catalog price and binds the
  transaction to the authenticated subject. Pending checkouts are reused.
- Subscription status is read directly from Paddle for the bound transaction.
  The service requires a completed transaction, matching customer, approved
  recurring price and active subscription within a billing period.

Checkout page initialization, customer portal, webhook reconciliation, live
account approval, payment lifecycle testing and production authorization of paid
features are required before charging customers. Sandbox state never grants
production paid rights. Existing project storage remains accessible in beta.

References: [Paddle pricing](https://www.paddle.com/pricing),
[transaction creation](https://developer.paddle.com/api-reference/transactions/create-transaction/),
[subscription provisioning](https://developer.paddle.com/build/subscriptions/provision-access-webhooks/).


## V0.7.14 project dossiers and collaboration

Apply migration 005 after 004 before starting the API. It adds optional project
dossier fields `client`, `reference`, `technician` and `scope` to project
and immutable revision storage. The existing revision and payload quotas include
dossier data. PUT replaces the complete project content, including the dossier.

All routes below require a verified bearer token from the configured issuer.
The project owner creates an invitation with
`POST /projects/:id/invitations` and `{ "subject": "...", "role": "editor" }`.
Roles are `editor` or `viewer`. The response contains an ID, a 64-character
hex token and an ISO expiry time. Share the token through a secure channel with
the intended person. The token is returned only once. The database stores its
SHA-256 hash. Invitations expire after 24 hours and can be used once. The
recipient signs in to the same issuer and submits `{ "token": "..." }` to
`POST /invitations/accept`. The API compares the exact authenticated subject
and returns `{ "projectId": "..." }` on success. Never put tokens in URLs or
logs. An invalid, expired or revoked invitation returns 404.

The owner can list invitations with GET and revoke a pending invitation with
DELETE at `/projects/:id/invitations/:inviteId`. GET
`/projects/:id/members` lists accepted members. PUT to that route changes
the role of an existing member only. DELETE removes a member and revokes their
pending invitations. The owner cannot grant access through PUT to a new subject.
Previously granted members from migration 004 remain valid.

Members can read `GET /projects/:id/history` and
`GET /projects/:id/history/:revision` for revision metadata and a full
snapshot. `GET /projects/:id/activity` returns the latest 100 events. These
events start at migration 005. The history contains at most 1,000 revisions.
Invitation lists return at most 100 records. Each project permits at most
1,000 invitation records. Database operators must plan retention and backups.

The internal `GET /healthz` endpoint returns `{"status":"ok"}` without
authentication. It checks process liveness only. Block this route at the public
reverse proxy if it is reserved for container health checks.


### V0.7.15 sandbox entitlements

Authenticated `GET /entitlements` returns the sandbox state, collaboration and monitoring flags, and whether billing is disabled (beta). When sandbox billing is configured, the server checks the owner's current Pro state before creating an invitation or reading monitoring reports. Existing project access, invitation acceptance, revocation and exports remain available. No payment is enabled in the default deployment.


### V0.7.16 revision review

Apply `sql/006_revision_approvals.sql` after migration 005. The owner can POST `/projects/:id/approval` with `{revision,decision,reference}` where `decision` is `approved` or `rejected`. The reference is a non-secret review identifier. One immutable decision per current revision is stored under RLS. Concurrent updates and decisions use the owner lock. A new revision has no decision until reviewed. GET history includes optional approval; existing collaborators can read it, unauthorized subjects cannot. A review is an owner declaration, not hardware certification.


### V0.7.17 review requests and dossier tracking

Apply `sql/007_review_requests.sql` after 006. An authenticated owner or editor can POST `/projects/:id/review-request` with `{revision,reference}`. The request belongs to one current saved revision, is immutable, and is readable only by authorized collaborators. An existing approval closes requests for that revision. The history contains optional `reviewRequest` and `approval`. Client metadata accepts a calendar date `dueDate` and a declared `stage` of planned, design, review, intervention or completed. These fields are revisioned with project content.
