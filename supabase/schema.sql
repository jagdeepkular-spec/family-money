-- Family money: everything here is named family_money_* and touches no other app's tables.
-- Run once in the Supabase SQL Editor, then add each family member's email:
--   insert into public.family_money_members (email) values ('name@example.com');

-- Who may open the app. Only a signed-in person whose email is in this table sees anything.
create table public.family_money_members (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);
alter table public.family_money_members enable row level security;
revoke all on public.family_money_members from anon, authenticated;

-- One row per bill, deposit, bank account, statement, or document waiting to be read.
create table public.family_money_records (
  kind text not null check (kind in ('bills','deposits','accounts','funds','proposals','statements','inbox','meta','removed')),
  id text not null check (length(id) between 1 and 120),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (kind, id)
);
alter table public.family_money_records enable row level security;
revoke all on public.family_money_records from anon;
grant select, insert, update, delete on public.family_money_records to authenticated;

-- The key the daily email check uses to add a locked statement. Nobody can read it through the web API.
create table public.family_money_secret (key text primary key default encode(extensions.gen_random_bytes(32), 'hex'));
alter table public.family_money_secret enable row level security;
revoke all on public.family_money_secret from anon, authenticated;
insert into public.family_money_secret default values;

create function public.family_money_is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u join public.family_money_members m on m.email = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null)
$$;
revoke execute on function public.family_money_is_member() from public, anon;
grant execute on function public.family_money_is_member() to authenticated;

create policy "members only" on public.family_money_records for all to authenticated
  using ((select public.family_money_is_member())) with check ((select public.family_money_is_member()));

-- Adds a record, or changes only the given fields of one that exists.
create function public.family_money_save(p_kind text, p_id text, p_data jsonb) returns void
language sql security invoker set search_path = '' as $$
  insert into public.family_money_records as r (kind, id, data) values (p_kind, p_id, p_data)
  on conflict (kind, id) do update set data = r.data || excluded.data, updated_at = now()
$$;
revoke execute on function public.family_money_save(text, text, jsonb) from public, anon;
grant execute on function public.family_money_save(text, text, jsonb) to authenticated;

-- The app looks for the same item before saving. These stop a second copy even if two devices save at once.
create unique index family_money_one_deposit on public.family_money_records (lower(split_part(data->>'bank', ' ', 1)), (data->>'last4'), coalesce(data->>'currency', 'INR'), (data->>'booked'), ((data->>'principal')::numeric))
  where kind = 'deposits' and data->>'last4' <> '' and data->>'booked' is not null and data->>'principal' is not null;
create unique index family_money_one_deposit_no_start on public.family_money_records (lower(split_part(data->>'bank', ' ', 1)), (data->>'last4'), coalesce(data->>'currency', 'INR'), ((data->>'principal')::numeric))
  where kind = 'deposits' and data->>'last4' <> '' and data->>'booked' is null and data->>'principal' is not null;
create unique index family_money_one_bill on public.family_money_records (lower(data->>'biller'), coalesce(data->>'property', ''), coalesce(data->>'last4', ''), coalesce(data->>'currency', 'INR'), (data->>'due'), ((data->>'amount')::numeric))
  where kind = 'bills' and data->>'due' is not null and data->>'amount' is not null;
create unique index family_money_one_account on public.family_money_records (lower(split_part(data->>'bank', ' ', 1)), (data->>'last4'), coalesce(data->>'currency', 'INR'))
  where kind = 'accounts' and data->>'last4' <> '';
create unique index if not exists family_money_one_fund on public.family_money_records (lower(split_part(data->>'bank',' ',1)), lower(coalesce(data->>'owner','')), lower(coalesce(data->>'name','')), coalesce(data->>'currency','INR'), ((data->>'principal')::numeric), coalesce(data->>'booked',''))
  where kind = 'funds' and data->>'principal' is not null;

-- Private folder for statements that are still password protected.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('family-money', 'family-money', false, 12582912, array['application/pdf']);
create policy "family money members read" on storage.objects for select to authenticated
  using (bucket_id = 'family-money' and (select public.family_money_is_member()));
create policy "family money members delete" on storage.objects for delete to authenticated
  using (bucket_id = 'family-money' and (select public.family_money_is_member()));

-- Saved statement passwords. The browser encrypts them first, so this table only ever holds scrambled text.
create table public.family_money_vault (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) < 100000),
  updated_at timestamptz not null default now()
);
alter table public.family_money_vault enable row level security;
revoke all on public.family_money_vault from anon, authenticated;
grant select, insert, update on public.family_money_vault to authenticated;
create policy "own row only" on public.family_money_vault for all to authenticated
  using (user_id = (select auth.uid()) and (select public.family_money_is_member()))
  with check (user_id = (select auth.uid()) and (select public.family_money_is_member()));
