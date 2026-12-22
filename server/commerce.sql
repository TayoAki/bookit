BEGIN;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS otp text, ADD COLUMN IF NOT EXISTS pending_otp text, ADD COLUMN IF NOT EXISTS last_otp bigint;
ALTER TABLE spaces ADD COLUMN IF NOT EXISTS trial timestamptz DEFAULT now()+interval '30 days', ADD COLUMN IF NOT EXISTS plan text DEFAULT 'Growth', ADD COLUMN IF NOT EXISTS state text DEFAULT 'trialing', ADD COLUMN IF NOT EXISTS grace timestamptz, ADD COLUMN IF NOT EXISTS suspended boolean DEFAULT false, ADD COLUMN IF NOT EXISTS stripe text UNIQUE, ADD COLUMN IF NOT EXISTS subscription text, ADD COLUMN IF NOT EXISTS domain text UNIQUE, ADD COLUMN IF NOT EXISTS config jsonb NOT NULL DEFAULT '{}', ADD COLUMN IF NOT EXISTS contracts jsonb NOT NULL DEFAULT '[]';
CREATE TABLE IF NOT EXISTS invoices(id text primary key, space uuid references spaces on delete cascade,amount int,status text,url text,at timestamptz default now());
CREATE TABLE IF NOT EXISTS support(id bigserial primary key,space uuid references spaces on delete cascade,author text,topic text,reply text,at timestamptz default now());
CREATE TABLE IF NOT EXISTS media(id uuid primary key default gen_random_uuid(),space uuid references spaces on delete cascade,mime text,src bytea);
CREATE TABLE IF NOT EXISTS products(space uuid references spaces on delete cascade,id int,record jsonb,primary key(space,id));
CREATE TABLE IF NOT EXISTS customers(space uuid references spaces on delete cascade,id int,record jsonb,primary key(space,id));
CREATE TABLE IF NOT EXISTS orders(space uuid references spaces on delete cascade,id int,customer int,record jsonb,primary key(space,id));
CREATE TABLE IF NOT EXISTS payments(space uuid references spaces on delete cascade,booking int,seq int,cents int,record jsonb,primary key(space,booking,seq));
CREATE TABLE IF NOT EXISTS inventory_movements(space uuid references spaces on delete cascade,product int,seq int,record jsonb,primary key(space,product,seq));
-- The store's own email wording, timing, sending hours and sign-up form (app/emails.js).
ALTER TABLE spaces ADD COLUMN IF NOT EXISTS emails jsonb NOT NULL DEFAULT '{}';
-- jobs is both the queue and, for emails to customers (kind), the history a store sees.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS kind text, ADD COLUMN IF NOT EXISTS customer int, ADD COLUMN IF NOT EXISTS booking int, ADD COLUMN IF NOT EXISTS offer boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS html text, ADD COLUMN IF NOT EXISTS created timestamptz DEFAULT now(), ADD COLUMN IF NOT EXISTS state text, ADD COLUMN IF NOT EXISTS detail text, ADD COLUMN IF NOT EXISTS provider text;
CREATE INDEX IF NOT EXISTS mail_history ON jobs(space,created DESC) WHERE kind IS NOT NULL;
CREATE INDEX IF NOT EXISTS mail_provider ON jobs(provider) WHERE provider IS NOT NULL;
CREATE INDEX IF NOT EXISTS mail_offers ON jobs(space,lower(recipient),created) WHERE offer;
-- One row for each address a store knows something about: when and where they agreed to
-- get offers, that they unsubscribed, or that email to them bounces. `key` is what their
-- unsubscribe links carry.
CREATE TABLE IF NOT EXISTS contacts(space uuid references spaces on delete cascade,email text,name text not null default '',consent timestamptz,source text,wording text,unsubscribed timestamptz,via text,bounced timestamptz,note text,key text not null default replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),created timestamptz not null default now(),primary key(space,email));
CREATE UNIQUE INDEX IF NOT EXISTS contact_key ON contacts(key);
DO $$ DECLARE t text; BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='relay_scoped') THEN CREATE ROLE relay_scoped NOLOGIN;END IF;
 FOREACH t IN ARRAY ARRAY['spaces','products','customers','orders','payments','inventory_movements','support','invoices','media','audit','jobs','contacts'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('DROP POLICY IF EXISTS isolate ON %I',t);
 EXECUTE format('CREATE POLICY isolate ON %I TO relay_scoped USING (%I=nullif(current_setting(''relay.space'',true),'''')::uuid)',t,case when t='spaces' then 'id' else 'space' end);
 END LOOP;
END $$;
GRANT USAGE ON SCHEMA public TO relay_scoped;
GRANT SELECT ON spaces,products,customers,orders,payments,inventory_movements,media,support,invoices TO relay_scoped;
GRANT UPDATE(data,prefs,config) ON spaces TO relay_scoped;
GRANT SELECT,INSERT,DELETE ON jobs TO relay_scoped;
GRANT SELECT,INSERT,UPDATE,DELETE ON contacts TO relay_scoped;
GRANT INSERT ON audit TO relay_scoped;
GRANT USAGE ON SEQUENCE audit_id_seq TO relay_scoped;
GRANT relay_scoped TO CURRENT_USER;
COMMIT;
ALTER TABLE media ADD COLUMN IF NOT EXISTS object_key text,ADD COLUMN IF NOT EXISTS bytes int;
CREATE TABLE IF NOT EXISTS failed_hooks(id text primary key,kind text,at timestamptz default now());
CREATE TABLE IF NOT EXISTS alert_log(id text primary key,at timestamptz default now());
