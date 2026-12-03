-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Passwords are stored hashed by Supabase in auth.users.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  email text not null,
  created_at timestamptz not null default now()
);

create table public.products (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  brand text,
  category text,
  purchase_date date,
  price numeric default 0,
  warranty_months int,
  data jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.profiles enable row level security;
alter table public.products enable row level security;

create policy "read own profile" on public.profiles
  for select to authenticated using (auth.uid() = id);

create policy "manage own products" on public.products
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.products to authenticated;

-- Create a profile row automatically when someone registers.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', new.email), new.email);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
