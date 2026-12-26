-- A decision applies to one immutable saved revision. A new revision requires a new review.
CREATE TABLE public.network_project_approvals (
  owner_subject text NOT NULL,
  project_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  decision text NOT NULL CHECK (decision IN ('approved','rejected')),
  reference text NOT NULL CHECK (length(reference) BETWEEN 1 AND 240),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_subject, project_id, revision),
  FOREIGN KEY (owner_subject, project_id, revision)
    REFERENCES public.network_project_revisions(owner_subject, project_id, revision)
);
ALTER TABLE public.network_project_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_project_approvals FORCE ROW LEVEL SECURITY;
CREATE POLICY approval_read ON public.network_project_approvals FOR SELECT USING (
  owner_subject = nullif(current_setting('app.subject', true), '') OR EXISTS (
    SELECT 1 FROM public.network_project_members m WHERE m.owner_subject = network_project_approvals.owner_subject
      AND m.project_id = network_project_approvals.project_id AND m.member_subject = nullif(current_setting('app.subject', true), '')
  )
);
CREATE POLICY approval_insert ON public.network_project_approvals FOR INSERT WITH CHECK (
  owner_subject = nullif(current_setting('app.subject', true), '') AND EXISTS (
    SELECT 1 FROM public.network_projects p WHERE p.owner_subject = network_project_approvals.owner_subject
      AND p.id = network_project_approvals.project_id AND p.revision = network_project_approvals.revision
  )
);
REVOKE ALL ON public.network_project_approvals FROM PUBLIC;
GRANT SELECT, INSERT ON public.network_project_approvals TO network_platform_app;
