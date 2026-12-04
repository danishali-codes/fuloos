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
