#!/bin/sh
(
set -eu
IDP_DB_PASSWORD="$(cat /run/secrets/idp_db_password)"
export IDP_DB_PASSWORD
psql --set=ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv idp_password IDP_DB_PASSWORD
CREATE ROLE keycloak LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'idp_password';
GRANT CONNECT ON DATABASE keycloak TO keycloak;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO keycloak;
SQL
unset IDP_DB_PASSWORD
)
