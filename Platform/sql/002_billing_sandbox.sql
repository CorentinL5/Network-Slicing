-- Optional sandbox billing migration. This table stores provider identifiers only.
CREATE TABLE public.network_billing_checkouts (
  owner_subject text PRIMARY KEY CHECK (length(owner_subject) BETWEEN 1 AND 255),
  transaction_id text UNIQUE NOT NULL CHECK (transaction_id ~ '^txn_[a-z0-9]{26}$')
);
ALTER TABLE public.network_billing_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_billing_checkouts FORCE ROW LEVEL SECURITY;
CREATE POLICY billing_subject ON public.network_billing_checkouts
  USING (owner_subject = nullif(current_setting('app.subject', true), ''))
  WITH CHECK (owner_subject = nullif(current_setting('app.subject', true), ''));
REVOKE ALL ON public.network_billing_checkouts FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.network_billing_checkouts TO network_platform_app;
