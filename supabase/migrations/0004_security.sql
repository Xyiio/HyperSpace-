-- Security review, December 2026. Closes gaps found before the backend was first deployed.

-- Installs: anyone could call count_install without limit, and each call was worth a point.
-- Now an install counts once per signed-in wallet, never for the author, and only through the server.
drop function public.count_install(uuid);

create table public.script_installs (
  script_id uuid not null references public.scripts(id) on delete cascade,
  address text not null check (address ~ '^0x[0-9a-f]{40}$'),
  created_at timestamptz not null default now(),
  primary key (script_id, address)
);
alter table public.script_installs enable row level security;

create function public.record_install(sid uuid, wallet text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.script_installs (script_id, address)
  select s.id, wallet from public.scripts s where s.id = sid and s.author <> wallet
  on conflict do nothing;
  if found then
    update public.scripts set installs = installs + 1 where id = sid;
  end if;
end $$;
revoke execute on function public.record_install(uuid, text) from public, anon, authenticated;
grant execute on function public.record_install(uuid, text) to service_role;

-- Moderation: add a wallet here (Supabase dashboard, Table editor) to stop it posting anything.
create table public.banned_wallets (
  address text primary key check (address ~ '^0x[0-9a-f]{40}$'),
  reason text not null default '',
  created_at timestamptz not null default now()
);
alter table public.banned_wallets enable row level security;
-- No policies on either table: only the service role can read or write them.
