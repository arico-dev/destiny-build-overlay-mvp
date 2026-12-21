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

-- Likes compartidos entre usuarios (el voto se guarda hasheado, nunca el id tal cual).
create table if not exists public.build_likes (
  build_id text not null,
  voter_hash text not null,
  created_at timestamptz not null default now(),
  primary key (build_id, voter_hash)
);

alter table public.build_likes enable row level security;

-- Sesiones de visitante: sid hasheado + payload cifrado (AES-GCM) en el servidor.
create table if not exists public.sessions (
  sid_hash text primary key,
  data_enc text not null,
  expires_at bigint not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.sessions enable row level security;

-- Indices para el reaper de sesiones y el orden de builds.
create index if not exists sessions_expires_at_idx on public.sessions (expires_at);
create index if not exists admin_builds_created_at_idx on public.admin_builds (created_at);
