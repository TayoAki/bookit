BEGIN;
CREATE TABLE IF NOT EXISTS staff(id uuid primary key default gen_random_uuid(),email text unique not null,digest text not null);
CREATE TABLE IF NOT EXISTS spaces(id uuid primary key default gen_random_uuid(),slug text unique not null, data jsonb not null, customers jsonb not null default '{}', prefs jsonb not null default '{}');
CREATE TABLE IF NOT EXISTS roles(space uuid references spaces, who uuid references staff,kind text check(kind in ('Owner','Manager','Clerk','Crew','Viewer')),primary key(space,who));
-- Crew came later: an existing table gets it here.
ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_kind_check;
ALTER TABLE roles ADD CONSTRAINT roles_kind_check CHECK(kind in ('Owner','Manager','Clerk','Crew','Viewer'));
-- A Crew sign-in tied to one crew sees only that crew's jobs. Empty: every crew's.
ALTER TABLE roles ADD COLUMN IF NOT EXISTS crew text;
CREATE TABLE IF NOT EXISTS sessions(token text primary key,who uuid references staff,space uuid references spaces,expires timestamptz not null default now()+interval '7 days');
-- When somebody typed their password. Using Relay moves the end of a session, but never
-- further than 90 days from here (server/db.mjs).
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS started timestamptz not null default now();
CREATE TABLE IF NOT EXISTS tickets(token text primary key,email text not null,purpose text not null,space uuid references spaces,role text,details jsonb,expires timestamptz default now()+interval '1 hour');
CREATE TABLE IF NOT EXISTS audit(id bigserial primary key,space uuid references spaces,actor text,action text,at timestamptz default now());
CREATE TABLE IF NOT EXISTS jobs(id text primary key,space uuid references spaces,recipient text,subject text,body text,tries int default 0,due timestamptz default now(),sent timestamptz);
CREATE TABLE IF NOT EXISTS limits(bucket text primary key,hits int,expires timestamptz);
CREATE TABLE IF NOT EXISTS events(id text primary key,at timestamptz default now());
CREATE INDEX IF NOT EXISTS by_business ON audit(space,id DESC);
CREATE INDEX IF NOT EXISTS queue_due ON jobs(due) WHERE sent IS NULL;
COMMIT;
CREATE TABLE IF NOT EXISTS heartbeat(id int primary key,at timestamptz);
