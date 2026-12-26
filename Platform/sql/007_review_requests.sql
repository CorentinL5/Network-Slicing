-- A review request applies to a single saved revision and is immutable.
CREATE TABLE public.network_project_review_requests (
  owner_subject text NOT NULL,
  project_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  requester_subject text NOT NULL CHECK (length(requester_subject) BETWEEN 1 AND 255),
  reference text NOT NULL CHECK (length(reference) BETWEEN 1 AND 240),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_subject, project_id, revision),
  FOREIGN KEY (owner_subject, project_id, revision)
    REFERENCES public.network_project_revisions(owner_subject, project_id, revision)
);
ALTER TABLE public.network_project_review_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_project_review_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY review_request_read ON public.network_project_review_requests FOR SELECT USING (
  owner_subject = nullif(current_setting('app.subject', true), '') OR EXISTS (
    SELECT 1 FROM public.network_project_members m WHERE m.owner_subject = network_project_review_requests.owner_subject
      AND m.project_id = network_project_review_requests.project_id AND m.member_subject = nullif(current_setting('app.subject', true), '')
  )
);
CREATE POLICY review_request_insert ON public.network_project_review_requests FOR INSERT WITH CHECK (
  requester_subject = nullif(current_setting('app.subject', true), '') AND
  (owner_subject = requester_subject OR EXISTS (
    SELECT 1 FROM public.network_project_members m WHERE m.owner_subject = network_project_review_requests.owner_subject
      AND m.project_id = network_project_review_requests.project_id AND m.member_subject = network_project_review_requests.requester_subject AND m.role = 'editor'
  )) AND EXISTS (
    SELECT 1 FROM public.network_projects p WHERE p.owner_subject = network_project_review_requests.owner_subject
      AND p.id = network_project_review_requests.project_id AND p.revision = network_project_review_requests.revision
  ) AND NOT EXISTS (
    SELECT 1 FROM public.network_project_approvals a WHERE a.owner_subject = network_project_review_requests.owner_subject
      AND a.project_id = network_project_review_requests.project_id AND a.revision = network_project_review_requests.revision
  )
);
REVOKE ALL ON public.network_project_review_requests FROM PUBLIC;
GRANT SELECT, INSERT ON public.network_project_review_requests TO network_platform_app;
