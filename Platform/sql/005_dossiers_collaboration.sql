-- Apply after 004 as the migration owner.
ALTER TABLE public.network_projects ADD COLUMN dossier jsonb
  CHECK (dossier IS NULL OR jsonb_typeof(dossier) = 'object');
ALTER TABLE public.network_project_revisions ADD COLUMN dossier jsonb
  CHECK (dossier IS NULL OR jsonb_typeof(dossier) = 'object');
-- Include dossier in the generated quota calculation.
ALTER TABLE public.network_project_revisions DROP COLUMN payload_bytes;
ALTER TABLE public.network_project_revisions ADD COLUMN payload_bytes integer
  GENERATED ALWAYS AS (octet_length(topology::text) + octet_length(name) + coalesce(octet_length(dossier::text), 0)) STORED;
GRANT UPDATE (dossier) ON public.network_projects TO network_platform_app;

CREATE TABLE public.network_project_activity (
  id uuid PRIMARY KEY,
  owner_subject text NOT NULL,
  project_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('created','updated','member_invited','invite_revoked','member_joined','member_removed','member_changed')),
  revision integer CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_subject, project_id) REFERENCES public.network_projects(owner_subject, id)
);
CREATE INDEX network_project_activity_project ON public.network_project_activity(owner_subject, project_id, created_at DESC);
CREATE TABLE public.network_project_invitations (
  id uuid PRIMARY KEY,
  owner_subject text NOT NULL,
  project_id uuid NOT NULL,
  invitee_subject text NOT NULL CHECK (length(invitee_subject) BETWEEN 1 AND 255 AND invitee_subject <> owner_subject),
  role text NOT NULL CHECK (role IN ('editor','viewer')),
  token_hash text NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  FOREIGN KEY (owner_subject, project_id) REFERENCES public.network_projects(owner_subject, id)
);
CREATE INDEX network_project_invitations_project ON public.network_project_invitations(owner_subject, project_id);
ALTER TABLE public.network_project_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_project_activity FORCE ROW LEVEL SECURITY;
ALTER TABLE public.network_project_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_project_invitations FORCE ROW LEVEL SECURITY;
CREATE POLICY activity_read ON public.network_project_activity FOR SELECT USING (
  owner_subject = nullif(current_setting('app.subject', true), '') OR EXISTS (
    SELECT 1 FROM public.network_project_members m WHERE m.owner_subject = network_project_activity.owner_subject
      AND m.project_id = network_project_activity.project_id AND m.member_subject = nullif(current_setting('app.subject', true), '')
  )
);
CREATE POLICY activity_insert ON public.network_project_activity FOR INSERT
  WITH CHECK (owner_subject = nullif(current_setting('app.subject', true), ''));
CREATE POLICY invitation_read ON public.network_project_invitations FOR SELECT
  USING (owner_subject = nullif(current_setting('app.subject', true), '') OR invitee_subject = nullif(current_setting('app.subject', true), ''));
CREATE POLICY invitation_insert ON public.network_project_invitations FOR INSERT
  WITH CHECK (owner_subject = nullif(current_setting('app.subject', true), ''));
CREATE POLICY invitation_update ON public.network_project_invitations FOR UPDATE
  USING (owner_subject = nullif(current_setting('app.subject', true), ''))
  WITH CHECK (owner_subject = nullif(current_setting('app.subject', true), ''));
REVOKE ALL ON public.network_project_activity, public.network_project_invitations FROM PUBLIC;
GRANT SELECT, INSERT ON public.network_project_activity, public.network_project_invitations TO network_platform_app;
GRANT UPDATE (accepted_at, revoked_at) ON public.network_project_invitations TO network_platform_app;
