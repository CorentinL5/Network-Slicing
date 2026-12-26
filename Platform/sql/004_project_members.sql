-- Apply after 001 as the migration owner. Project UUIDs must be globally unique.
ALTER TABLE public.network_projects ADD CONSTRAINT network_projects_id_unique UNIQUE (id);

CREATE TABLE public.network_project_members (
  owner_subject text NOT NULL,
  project_id uuid NOT NULL,
  member_subject text NOT NULL CHECK (length(member_subject) BETWEEN 1 AND 255),
  role text NOT NULL CHECK (role IN ('editor', 'viewer')),
  CHECK (owner_subject <> member_subject),
  PRIMARY KEY (owner_subject, project_id, member_subject),
  FOREIGN KEY (owner_subject, project_id) REFERENCES public.network_projects(owner_subject, id)
);
ALTER TABLE public.network_project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_project_members FORCE ROW LEVEL SECURITY;
CREATE POLICY member_read ON public.network_project_members FOR SELECT
  USING (owner_subject = nullif(current_setting('app.subject', true), '')
    OR member_subject = nullif(current_setting('app.subject', true), ''));
CREATE POLICY member_insert ON public.network_project_members FOR INSERT
  WITH CHECK (owner_subject = nullif(current_setting('app.subject', true), ''));
CREATE POLICY member_update ON public.network_project_members FOR UPDATE
  USING (owner_subject = nullif(current_setting('app.subject', true), ''))
  WITH CHECK (owner_subject = nullif(current_setting('app.subject', true), ''));
CREATE POLICY member_delete ON public.network_project_members FOR DELETE
  USING (owner_subject = nullif(current_setting('app.subject', true), ''));

DROP POLICY project_subject ON public.network_projects;
CREATE POLICY project_read ON public.network_projects FOR SELECT USING (
  owner_subject = nullif(current_setting('app.subject', true), '') OR EXISTS (
    SELECT 1 FROM public.network_project_members m WHERE m.owner_subject = network_projects.owner_subject
      AND m.project_id = network_projects.id AND m.member_subject = nullif(current_setting('app.subject', true), '')
  )
);
CREATE POLICY project_insert ON public.network_projects FOR INSERT
  WITH CHECK (owner_subject = nullif(current_setting('app.subject', true), ''));
CREATE POLICY project_update ON public.network_projects FOR UPDATE USING (
  owner_subject = nullif(current_setting('app.subject', true), '') OR EXISTS (
    SELECT 1 FROM public.network_project_members m WHERE m.owner_subject = network_projects.owner_subject
      AND m.project_id = network_projects.id AND m.member_subject = nullif(current_setting('app.subject', true), '') AND m.role = 'editor'
  )
) WITH CHECK (
  owner_subject = nullif(current_setting('app.subject', true), '') OR EXISTS (
    SELECT 1 FROM public.network_project_members m WHERE m.owner_subject = network_projects.owner_subject
      AND m.project_id = network_projects.id AND m.member_subject = nullif(current_setting('app.subject', true), '') AND m.role = 'editor'
  )
);
DROP POLICY revision_subject ON public.network_project_revisions;
CREATE POLICY revision_read ON public.network_project_revisions FOR SELECT USING (
  owner_subject = nullif(current_setting('app.subject', true), '') OR EXISTS (
    SELECT 1 FROM public.network_project_members m WHERE m.owner_subject = network_project_revisions.owner_subject
      AND m.project_id = network_project_revisions.project_id AND m.member_subject = nullif(current_setting('app.subject', true), '')
  )
);
CREATE POLICY revision_insert ON public.network_project_revisions FOR INSERT WITH CHECK (
  owner_subject = nullif(current_setting('app.subject', true), '') OR EXISTS (
    SELECT 1 FROM public.network_project_members m WHERE m.owner_subject = network_project_revisions.owner_subject
      AND m.project_id = network_project_revisions.project_id AND m.member_subject = nullif(current_setting('app.subject', true), '') AND m.role = 'editor'
  )
);
REVOKE ALL ON public.network_project_members FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON public.network_project_members TO network_platform_app;
GRANT UPDATE (role) ON public.network_project_members TO network_platform_app;
REVOKE UPDATE ON public.network_projects FROM network_platform_app;
GRANT UPDATE (name, topology, revision, updated_at) ON public.network_projects TO network_platform_app;
