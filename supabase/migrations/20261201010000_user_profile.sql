-- User profile fields (display name, short bio, avatar photo, accent color).
-- Safe, idempotent migration. Apply to Supabase Postgres via `supabase db push` or SQL Editor.

begin;

alter table public.fuloos_user_settings
  add column if not exists display_name text,
  add column if not exists bio text,
  add column if not exists avatar_data text,
  add column if not exists avatar_accent text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'fuloos_user_settings_display_name_len_chk'
      and conrelid = 'public.fuloos_user_settings'::regclass
  ) then
    alter table public.fuloos_user_settings
      add constraint fuloos_user_settings_display_name_len_chk
      check (display_name is null or length(display_name) <= 60);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'fuloos_user_settings_bio_len_chk'
      and conrelid = 'public.fuloos_user_settings'::regclass
  ) then
    alter table public.fuloos_user_settings
      add constraint fuloos_user_settings_bio_len_chk
      check (bio is null or length(bio) <= 90);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'fuloos_user_settings_avatar_data_len_chk'
      and conrelid = 'public.fuloos_user_settings'::regclass
  ) then
    alter table public.fuloos_user_settings
      add constraint fuloos_user_settings_avatar_data_len_chk
      check (avatar_data is null or length(avatar_data) <= 150000);
  end if;
end $$;

commit;
