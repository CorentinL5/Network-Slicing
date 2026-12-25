-- Run once as a database migration owner. Provision a separate login and grant it
-- membership in network_platform_app. Never use the migration owner for the API.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'network_platform_app') THEN
    CREATE ROLE network_platform_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'network_platform_app'
    AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolcanlogin)) THEN
    RAISE EXCEPTION 'Unsafe network_platform_app role';
  END IF;
END $$;

CREATE TABLE public.network_projects (
  owner_subject text NOT NULL CHECK (length(owner_subject) BETWEEN 1 AND 255),
  id uuid NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 128),
  topology jsonb NOT NULL CHECK (jsonb_typeof(topology) = 'object'),
  revision integer NOT NULL CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_subject, id)
);
CREATE TABLE public.network_project_revisions (
  owner_subject text NOT NULL,
  project_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  name text NOT NULL,
  topology jsonb NOT NULL CHECK (jsonb_typeof(topology) = 'object'),
  payload_bytes integer GENERATED ALWAYS AS (octet_length(topology::text) + octet_length(name)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_subject, project_id, revision),
  FOREIGN KEY (owner_subject, project_id) REFERENCES public.network_projects(owner_subject, id)
);
ALTER TABLE public.network_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_projects FORCE ROW LEVEL SECURITY;
ALTER TABLE public.network_project_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_project_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY project_subject ON public.network_projects
  USING (owner_subject = nullif(current_setting('app.subject', true), ''))
  WITH CHECK (owner_subject = nullif(current_setting('app.subject', true), ''));
CREATE POLICY revision_subject ON public.network_project_revisions
  USING (owner_subject = nullif(current_setting('app.subject', true), ''))
  WITH CHECK (owner_subject = nullif(current_setting('app.subject', true), ''));
REVOKE ALL ON public.network_projects, public.network_project_revisions FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO network_platform_app;
GRANT SELECT, INSERT, UPDATE ON public.network_projects TO network_platform_app;
GRANT SELECT, INSERT ON public.network_project_revisions TO network_platform_app;
