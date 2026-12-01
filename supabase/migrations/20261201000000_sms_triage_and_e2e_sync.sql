-- Resumable Phone-to-Desktop SMS Import Inbox, Wording-Only Learned Templates Sync,
-- and Opt-In End-to-End Encrypted Unparsed SMS Clusters.
-- Safe, idempotent migration. Apply via `supabase db push` or SQL Editor.

begin;

-- ============================================================================
-- 1. fuloos_captured_alerts: add deduplication hash, batch_id, merchant_key, txn_type
-- ============================================================================

alter table public.fuloos_captured_alerts
  add column if not exists sms_hash text,
  add column if not exists batch_id text,
  add column if not exists merchant_key text,
  add column if not exists txn_type text;

-- Idempotent bulk uploads per user: duplicate sms_hash inserts are cleanly ignored.
create unique index if not exists idx_fuloos_captured_alerts_user_sms_hash
  on public.fuloos_captured_alerts (user_id, sms_hash)
  where sms_hash is not null and sms_hash <> '';

create index if not exists idx_fuloos_captured_alerts_user_status_merchant
  on public.fuloos_captured_alerts (user_id, status, merchant_key);

-- ============================================================================
-- 2. fuloos_learned_templates: cross-device sync of wording-only SMS skeletons
--    Contains ZERO user amounts, merchant names, or card/account digits — only
--    fixed bank wording and typed slot markers ({AMOUNT}, {CUR}, {MERCHANT}, etc.).
-- ============================================================================

create table if not exists public.fuloos_learned_templates (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  template_version integer not null default 1,
  sender_norm text not null default '',
  skeleton_hash text not null,
  pattern jsonb not null,
  field_map jsonb not null default '{}'::jsonb,
  direction text not null check (direction in ('debit', 'credit')),
  txn_type text not null default 'other',
  bank_id text,
  created_at timestamptz not null default now(),
  hits integer not null default 0,
  last_hit_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_fuloos_learned_templates_user_sender
  on public.fuloos_learned_templates (user_id, sender_norm);

alter table public.fuloos_learned_templates enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'fuloos_learned_templates'
      and policyname = 'fuloos_learned_templates_owner_all'
  ) then
    create policy fuloos_learned_templates_owner_all
      on public.fuloos_learned_templates
      for all
      to authenticated
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;
end $$;

-- ============================================================================
-- 3. fuloos_encrypted_sms_clusters: opt-in E2E-encrypted (AES-256-GCM) unparsed
--    SMS format clusters for desktop teaching. Supabase stores ONLY ciphertext,
--    IV, and salt; encryption keys never leave the user's devices.
-- ============================================================================

create table if not exists public.fuloos_encrypted_sms_clusters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cluster_hash text not null,
  sender_norm text not null default '',
  message_count integer not null default 1 check (message_count >= 1),
  salt_b64 text not null,
  iv_b64 text not null,
  ciphertext_b64 text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  unique (user_id, cluster_hash)
);

create index if not exists idx_fuloos_encrypted_sms_clusters_user_expires
  on public.fuloos_encrypted_sms_clusters (user_id, expires_at desc);

alter table public.fuloos_encrypted_sms_clusters enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'fuloos_encrypted_sms_clusters'
      and policyname = 'fuloos_encrypted_sms_clusters_owner_all'
  ) then
    create policy fuloos_encrypted_sms_clusters_owner_all
      on public.fuloos_encrypted_sms_clusters
      for all
      to authenticated
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;
end $$;

commit;
