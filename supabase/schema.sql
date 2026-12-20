-- Destiny 2 Build Advisor: almacenamiento en Supabase (Postgres)
-- Ejecutar una vez en Supabase Dashboard -> SQL Editor -> Run.
-- El servidor Node accede con la secret key (service_role, salta RLS),
-- por eso no se crean politicas para anon/authenticated: sin acceso directo
-- desde el navegador, solo a traves de server.mjs.

create table if not exists public.admin_builds (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_allowlist (
  membership_id text primary key,
  created_at timestamptz not null default now()
);

alter table public.admin_builds enable row level security;
alter table public.admin_allowlist enable row level security;
