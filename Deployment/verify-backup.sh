#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# != 2 ]]; then
  printf 'Usage: %s <encrypted-backup-directory> <age-identity-file>\n' "$0" >&2
  exit 2
fi

for tool in age docker realpath sha256sum tar; do
  command -v "$tool" >/dev/null || { printf 'Missing command: %s\n' "$tool" >&2; exit 2; }
done
backup=$(realpath -- "$1")
identity=$(realpath -- "$2")
[[ -d "$backup" && -f "$identity" && -r "$identity" ]] || { printf 'Invalid backup directory or identity.\n' >&2; exit 2; }
for file in SHA256SUMS app-db.dump.age idp-db.dump.age caddy-data.tar.age; do
  [[ -f "$backup/$file" && ! -L "$backup/$file" ]] || { printf 'Missing or unsafe backup file: %s\n' "$file" >&2; exit 2; }
done

# Accept only the three filenames produced by backup.sh. Never let a manifest
# choose arbitrary paths for sha256sum to read.
declare -A hashes=()
while read -r digest filename extra; do
  [[ "$digest" =~ ^[0-9a-f]{64}$ && -z "${extra:-}" ]] || { printf 'Invalid checksum manifest.\n' >&2; exit 2; }
  case "$filename" in
    ./app-db.dump.age|./idp-db.dump.age|./caddy-data.tar.age) ;;
    *) printf 'Unexpected checksum filename.\n' >&2; exit 2 ;;
  esac
  [[ -z "${hashes[$filename]+present}" ]] || { printf 'Duplicate checksum entry.\n' >&2; exit 2; }
  hashes[$filename]=$digest
done < "$backup/SHA256SUMS"
[[ ${#hashes[@]} == 3 ]] || { printf 'Incomplete checksum manifest.\n' >&2; exit 2; }
(cd -- "$backup" && sha256sum --check --strict --status SHA256SUMS)
printf 'Encrypted file checksums verified.\n'

# Verify decryption and the Caddy archive without extracting private material.
age -d -i "$identity" "$backup/caddy-data.tar.age" | tar -tf - >/dev/null
printf 'Caddy archive decrypted and listed.\n'

# Use the same pinned PostgreSQL image as compose.yaml. Never pull an image
# automatically. No network, host mounts or published ports are provided.
image='postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325'
docker image inspect "$image" >/dev/null 2>&1 || { printf 'Pinned PostgreSQL image is not available locally.\n' >&2; exit 2; }
container_id=''
cleanup() {
  if [[ -n "$container_id" ]]; then
    docker rm -f -v -- "$container_id" >/dev/null || printf 'Could not remove the disposable container.\n' >&2
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
container_id=$(docker create --pull=never --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true --pids-limit 256 --memory 3g --cpus 2 \
  --user postgres --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=2g,uid=70,gid=70 \
  --tmpfs /var/run/postgresql:rw,nosuid,nodev,size=16m,uid=70,gid=70 \
  --tmpfs /tmp:rw,nosuid,nodev,size=64m,uid=70,gid=70 \
  -e POSTGRES_HOST_AUTH_METHOD=trust "$image")
docker start "$container_id" >/dev/null
ready=false
for ((attempt=0; attempt<60; attempt++)); do
  if docker exec "$container_id" pg_isready -h 127.0.0.1 -U postgres -d postgres >/dev/null 2>&1; then ready=true; break; fi
  sleep 1
done
[[ "$ready" == true ]] || { printf 'Disposable PostgreSQL did not become ready.\n' >&2; exit 1; }

# RLS policies refer to this role. It has no login or elevated privileges.
docker exec "$container_id" psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -c 'CREATE ROLE network_platform_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS' >/dev/null
for database in network_studio keycloak; do
  docker exec "$container_id" createdb -U postgres "$database"
done
age -d -i "$identity" "$backup/app-db.dump.age" | docker exec -i "$container_id" \
  pg_restore -U postgres -d network_studio --no-owner --no-acl --exit-on-error
age -d -i "$identity" "$backup/idp-db.dump.age" | docker exec -i "$container_id" \
  pg_restore -U postgres -d keycloak --no-owner --no-acl --exit-on-error

# Check required schemas without printing user records.
for table in network_projects network_project_revisions network_project_members network_project_activity network_project_invitations network_project_approvals network_project_review_requests; do
  found=$(docker exec "$container_id" psql -U postgres -d network_studio -At -v ON_ERROR_STOP=1 \
    -c "SELECT to_regclass('public.$table') IS NOT NULL")
  [[ "$found" == t ]] || { printf 'Missing Studio table: %s\n' "$table" >&2; exit 1; }
done
found=$(docker exec "$container_id" psql -U postgres -d keycloak -At -v ON_ERROR_STOP=1 \
  -c "SELECT to_regclass('public.realm') IS NOT NULL")
[[ "$found" == t ]] || { printf 'Missing Keycloak realm table.\n' >&2; exit 1; }
printf 'Restore drill passed for both databases. Disposable container will be removed.\n'
