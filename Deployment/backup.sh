#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# != 2 ]]; then
  printf 'Usage: %s <existing-backup-directory> <age-recipient>\n' "$0" >&2
  exit 2
fi
destination=$(realpath -- "$1")
recipient=$2
[[ -d "$destination" && "$recipient" == age1* ]] || exit 2
command -v age >/dev/null
cd -- "$(dirname -- "$0")"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
work=$(mktemp -d -- "$destination/.network-studio-${stamp}-XXXXXX")

# Each stream is encrypted immediately. The temporary directory contains only ciphertext.
docker compose exec -T app-db pg_dump -U postgres -d network_studio -Fc | age -r "$recipient" -o "$work/app-db.dump.age"
docker compose exec -T idp-db pg_dump -U postgres -d keycloak -Fc | age -r "$recipient" -o "$work/idp-db.dump.age"
docker compose exec -T web tar -C /data -cf - . | age -r "$recipient" -o "$work/caddy-data.tar.age"
(cd "$work" && sha256sum ./*.age > SHA256SUMS)
final="$destination/network-studio-$stamp"
[[ ! -e "$final" ]] || { printf 'Backup directory already exists.\n' >&2; exit 1; }
mv -T -n -- "$work" "$final"
[[ ! -e "$work" ]] || { printf 'Backup directory already exists.\n' >&2; exit 1; }
printf 'Encrypted backup created: %s\n' "$final"
