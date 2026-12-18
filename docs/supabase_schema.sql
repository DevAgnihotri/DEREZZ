-- Run this in your Supabase SQL Editor to set up multi-company storage for Derez.

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_name text not null default '',
  goal text not null default '',
  current_state text not null default '',
  weekly_hours integer not null default 15,
  context_id text,
  updated_at timestamptz not null default now()
);

-- If you ran an earlier version of this schema, migrate cleanly:
alter table public.companies add column if not exists context_id text;
alter table public.companies drop constraint if exists companies_user_id_key;
create unique index if not exists companies_user_company_uidx
  on public.companies (user_id, company_name);

alter table public.companies enable row level security;

drop policy if exists "Users can view their own company" on public.companies;
create policy "Users can view their own company"
  on public.companies for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own company" on public.companies;
create policy "Users can insert their own company"
  on public.companies for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own company" on public.companies;
create policy "Users can update their own company"
  on public.companies for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own company" on public.companies;
create policy "Users can delete their own company"
  on public.companies for delete
  using (auth.uid() = user_id);
