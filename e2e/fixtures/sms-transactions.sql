-- Minimal disposable schema for the exact Supabase transaction write path.
create table public.fuloos_transactions (
  id uuid primary key, user_id uuid not null references auth.users,
  type text not null, account_id uuid not null, category_id uuid, to_account_id uuid,
  date date not null, amount bigint not null check (amount > 0), payee text, notes text
);
alter table public.fuloos_transactions enable row level security;
grant select, insert, update on public.fuloos_transactions to authenticated;
create policy own_transactions on public.fuloos_transactions to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- The production SMS migration adds the hash index and owner-scoped templates.
create table public.fuloos_captured_alerts (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users,
  source text, subject text, raw_text text, parsed_type text, parsed_amount bigint check (parsed_amount >= 0),
  parsed_date date, parsed_payee text, parsed_notes text, account_hint text, status text,
  created_at_iso timestamptz, account_id uuid, parsed_currency text
);
alter table public.fuloos_captured_alerts enable row level security;
grant select, insert, update on public.fuloos_captured_alerts to authenticated;
create policy own_alerts on public.fuloos_captured_alerts to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
