CREATE TABLE public.network_monitor_reports (
  owner_subject text NOT NULL,
  project_id uuid NOT NULL,
  agent_id text NOT NULL CHECK (agent_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'),
  collected_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  sample jsonb NOT NULL CHECK (jsonb_typeof(sample) = 'object'),
  PRIMARY KEY (owner_subject, project_id, agent_id, collected_at),
  FOREIGN KEY (owner_subject, project_id) REFERENCES public.network_projects(owner_subject, id)
);
ALTER TABLE public.network_monitor_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_monitor_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY monitor_subject ON public.network_monitor_reports
  USING (owner_subject = nullif(current_setting('app.subject', true), ''))
  WITH CHECK (owner_subject = nullif(current_setting('app.subject', true), ''));
REVOKE ALL ON public.network_monitor_reports FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON public.network_monitor_reports TO network_platform_app;
