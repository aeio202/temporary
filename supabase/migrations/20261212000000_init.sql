-- NIBIRU Live Copilot — initial schema.
-- Coordinates (x, y, polygon) are pixels on the stitched 2D map image (origin top-left).
-- Writes go through the server with the service-role key (bypasses RLS).
-- The browser uses the anon key read-only (staff dashboard Realtime).

create extension if not exists unaccent with schema extensions;
create extension if not exists pgcrypto with schema extensions;

do $$ begin
  create type poi_category as enum (
    'venue','experience','sport','music_spot',
    'facility_toilet','facility_bar','facility_medical','facility_water','facility_atm',
    'facility_locker','facility_info',
    'food','cafe','fashion','partner','transport','parking','entrance');
exception when duplicate_object then null; end $$;

do $$ begin
  create type incident_type as enum ('medical','security','crowd','lost_person','technical','cleanliness','other');
exception when duplicate_object then null; end $$;
do $$ begin
  create type incident_status as enum ('open','assigned','resolved');
exception when duplicate_object then null; end $$;
do $$ begin
  create type incident_source as enum ('staff','fan_report','ai_alert');
exception when duplicate_object then null; end $$;

create table if not exists zones (
  id text primary key,
  name text not null,
  polygon jsonb not null default '[]'::jsonb,       -- [[x,y], ...]
  capacity_estimate int
);

create table if not exists pois (
  id text primary key,
  name text not null,
  category poi_category not null,
  legend_number text,
  x real,
  y real,
  zone_id text references zones(id) on delete set null,
  description text,
  tags text[] not null default '{}'
);
create index if not exists pois_category_idx on pois(category);

create table if not exists events (
  id text primary key,
  title text not null,
  artist text not null,
  venue_poi_id text references pois(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  genre text,
  description text
);
create index if not exists events_time_idx on events(starts_at, ends_at);

create table if not exists kb_chunks (
  id text primary key,
  source text not null,
  title text not null,
  content text not null,
  tsv tsvector
);
create index if not exists kb_chunks_tsv_idx on kb_chunks using gin(tsv);

create or replace function kb_chunks_tsv_trigger() returns trigger language plpgsql as $$
begin
  new.tsv :=
    setweight(to_tsvector('simple', extensions.unaccent(coalesce(new.title, ''))), 'A') ||
    setweight(to_tsvector('simple', extensions.unaccent(coalesce(new.content, ''))), 'B');
  return new;
end $$;
drop trigger if exists kb_chunks_tsv on kb_chunks;
create trigger kb_chunks_tsv before insert or update on kb_chunks
  for each row execute function kb_chunks_tsv_trigger();

-- Light RAG: OR of prefix terms (words truncated to 5 chars = poor man's Romanian stemming).
create or replace function search_kb(q text, k int default 4)
returns table (id text, source text, title text, content text, rank real)
language sql stable as $$
  with words as (
    select distinct left(w, 5) as w
    from regexp_split_to_table(lower(extensions.unaccent(q)), '[^a-z0-9]+') as w
    where length(w) >= 3
  ), query as (
    select to_tsquery('simple', string_agg(w || ':*', ' | ')) as tq from words
  )
  select c.id, c.source, c.title, c.content, ts_rank_cd(c.tsv, query.tq) as rank
  from kb_chunks c, query
  where query.tq is not null and c.tsv @@ query.tq
  order by rank desc
  limit k;
$$;

create table if not exists fan_messages (
  id uuid primary key default gen_random_uuid(),
  session_id text not null,
  text text not null,
  lang text,
  intent text,
  urgency smallint check (urgency between 0 and 3),
  zone_id text references zones(id) on delete set null,
  user_x real,
  user_y real,
  simulated boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists fan_messages_created_idx on fan_messages(created_at desc);
create index if not exists fan_messages_zone_idx on fan_messages(zone_id, created_at desc);

create table if not exists incidents (
  id uuid primary key default gen_random_uuid(),
  type incident_type not null,
  description text not null,
  x real,
  y real,
  zone_id text references zones(id) on delete set null,
  severity smallint not null default 2 check (severity between 1 and 3),
  status incident_status not null default 'open',
  source incident_source not null default 'staff',
  assigned_to text,
  simulated boolean not null default false,
  created_at timestamptz not null default now(),
  assigned_at timestamptz,
  resolved_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists incidents_status_idx on incidents(status, created_at desc);

create table if not exists alerts (
  id uuid primary key default gen_random_uuid(),
  zone_id text references zones(id) on delete set null,
  kind text not null,
  message text not null,
  evidence jsonb not null default '{}'::jsonb,
  suggested_action text not null default '',
  status incident_status not null default 'open',
  assigned_to text,
  simulated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- De-dup: one open alert per (zone, kind).
create unique index if not exists alerts_one_open_per_zone_kind
  on alerts(zone_id, kind) where status <> 'resolved';

-- RLS: anon can read everything (demo), only service role writes.
alter table zones enable row level security;
alter table pois enable row level security;
alter table events enable row level security;
alter table kb_chunks enable row level security;
alter table fan_messages enable row level security;
alter table incidents enable row level security;
alter table alerts enable row level security;

do $$
declare t text;
begin
  foreach t in array array['zones','pois','events','kb_chunks','fan_messages','incidents','alerts'] loop
    execute format('drop policy if exists "anon read" on %I', t);
    execute format('create policy "anon read" on %I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

-- Realtime for the staff dashboard.
do $$ begin
  alter publication supabase_realtime add table fan_messages, incidents, alerts;
exception when duplicate_object then null; when undefined_object then null; end $$;
