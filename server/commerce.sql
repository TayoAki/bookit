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
-- An email that went to many people at once, and the carts customers asked a store to keep.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS announcement uuid;
CREATE INDEX IF NOT EXISTS mail_news ON jobs(space,announcement) WHERE announcement IS NOT NULL;
CREATE TABLE IF NOT EXISTS announcements(space uuid not null references spaces on delete cascade,id uuid not null default gen_random_uuid(),subject jsonb,body jsonb,button text not null default '',coupon text not null default '',audience jsonb not null default '{"who":"joined"}',state text not null default 'draft',due timestamptz,started timestamptz,ended timestamptz,note text not null default '',author text,created timestamptz not null default now(),primary key(space,id));
CREATE TABLE IF NOT EXISTS carts(space uuid not null references spaces on delete cascade,id uuid not null default gen_random_uuid(),email text not null,cart jsonb not null,created timestamptz not null default now(),changed timestamptz not null default now(),primary key(space,id));
-- A cart belongs to the browser that filled it. Anybody can type an address, so it can have several.
ALTER TABLE carts DROP CONSTRAINT IF EXISTS carts_space_email_key;
-- One store for each email domain.
CREATE UNIQUE INDEX IF NOT EXISTS mail_domain ON spaces((emails->'domain'->>'name')) WHERE emails->'domain'->>'id' IS NOT NULL;
-- The Connections page: one row for each service a store has set up (server/connections.mjs).
-- `secret` is sealed, and the role that serves a store may not read it.
CREATE TABLE IF NOT EXISTS connections(space uuid references spaces on delete cascade,kind text,state text not null default 'off',problem text,data jsonb not null default '{}',secret text,checked timestamptz,due timestamptz,tries int not null default 0,created timestamptz not null default now(),primary key(space,kind));
-- Text messages, both the queue and the history, and who agreed to get them.
CREATE TABLE IF NOT EXISTS texts(id text primary key,ref uuid not null unique default gen_random_uuid(),space uuid references spaces on delete cascade,phone text not null,customer int,booking int,kind text not null,body text not null,state text not null default 'queued',code int,detail text,provider text,parts int,tries int not null default 0,tried timestamptz,due timestamptz not null default now(),sent timestamptz,created timestamptz not null default now());
-- The dates and times a confirmation was about, to tell when it has to be sent again.
ALTER TABLE texts ADD COLUMN IF NOT EXISTS about text;
CREATE INDEX IF NOT EXISTS text_history ON texts(space,created DESC);
CREATE INDEX IF NOT EXISTS text_booking ON texts(space,booking) WHERE booking IS NOT NULL;
CREATE INDEX IF NOT EXISTS text_queue ON texts(due) WHERE state IN ('queued','sending');
CREATE TABLE IF NOT EXISTS text_consents(space uuid references spaces on delete cascade,phone text,consent timestamptz,source text,wording text,by text,stopped timestamptz,via text,created timestamptz not null default now(),primary key(space,phone));
-- What each customer said about their number, by their id: when they said yes, and "no" once
-- they took it back. A yes with nobody here came before this column, or by text.
ALTER TABLE text_consents ADD COLUMN IF NOT EXISTS said jsonb NOT NULL DEFAULT '{}';
-- A store's own web address. Only an address that was proven is reserved for its store.
CREATE TABLE IF NOT EXISTS store_domains(space uuid primary key references spaces on delete cascade,host text not null,other text,zone text,state text not null default 'waiting',proof timestamptz,live timestamptz,seen jsonb not null default '{}',problem text,fails int not null default 0,checked timestamptz,due timestamptz not null default now(),created timestamptz not null default now());
CREATE UNIQUE INDEX IF NOT EXISTS domain_host ON store_domains(host) WHERE proof IS NOT NULL;
CREATE INDEX IF NOT EXISTS domain_other ON store_domains(other);
-- An address checked by an earlier version is proven already. spaces.domain stays: it is the
-- address to put in links, and the earlier version finds stores by it.
INSERT INTO store_domains(space,host,proof,state) SELECT id,lower(domain),now(),'cert' FROM spaces WHERE domain IS NOT NULL ON CONFLICT DO NOTHING;
-- QuickBooks. These two have no policy for relay_scoped, so a store page can never reach them.
CREATE TABLE IF NOT EXISTS quickbooks(
 space uuid PRIMARY KEY REFERENCES spaces ON DELETE CASCADE,
 state text NOT NULL DEFAULT 'off' CHECK(state IN('off','setup','on','paused','stuck','lost')),
 realm text, realm_hash text, company text,
 tokens text, access_until timestamptz, refresh_until timestamptz,
 settings jsonb NOT NULL DEFAULT '{}', choices jsonb NOT NULL DEFAULT '{}',
 items jsonb NOT NULL DEFAULT '{}', problem text, grants int NOT NULL DEFAULT 0,
 nonce text, nonce_who uuid, nonce_until timestamptz,
 busy uuid, busy_until timestamptz, served timestamptz, retry timestamptz, told timestamptz, who text);
CREATE UNIQUE INDEX IF NOT EXISTS quickbooks_company ON quickbooks(realm_hash) WHERE state<>'off';
CREATE TABLE IF NOT EXISTS quickbooks_bookings(
 space uuid REFERENCES quickbooks ON DELETE CASCADE, realm_hash text, booking int, person int, customer text,
 status text NOT NULL DEFAULT 'waiting' CHECK(status IN('waiting','sent','problem','left')),
 want text, docs jsonb NOT NULL DEFAULT '{}', flight jsonb, tries int NOT NULL DEFAULT 0,
 first timestamptz DEFAULT now(), due timestamptz, sent timestamptz, code text, problem text, tid text,
 PRIMARY KEY(space,realm_hash,booking));
-- What the store looked like when its bookings were last gone through, and what a booking
-- comes to, for the list.
ALTER TABLE quickbooks ADD COLUMN IF NOT EXISTS planned text;
-- What was found there and is not on the list, by kind and booking, and how far Relay looked.
ALTER TABLE quickbooks ADD COLUMN IF NOT EXISTS seen jsonb;
ALTER TABLE quickbooks_bookings ADD COLUMN IF NOT EXISTS total int;
CREATE INDEX IF NOT EXISTS quickbooks_due ON quickbooks_bookings(space,due) WHERE status='waiting';
ALTER TABLE quickbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE quickbooks_bookings ENABLE ROW LEVEL SECURITY;
-- The card pages of stores whose cards Square takes (server/square-pay.mjs). A page is Relay's
-- own, so this table and not Square says whether it can still be paid. Not for the role of the store pages.
CREATE TABLE IF NOT EXISTS square_pages(
 id uuid primary key default gen_random_uuid(),
 space uuid not null references spaces on delete cascade,
 booking int not null,
 key text unique,
 merchant text not null, location text not null,
 amount int not null, currency text not null, hold boolean not null default false,
 name text not null, back text not null,
 until timestamptz not null,
 state text not null default 'open',
 tries int not null default 0,
 asked timestamptz,
 closes timestamptz,
 due timestamptz,
 sure boolean not null default true,
 payment text, answer jsonb,
 created timestamptz not null default now());
CREATE INDEX IF NOT EXISTS square_pages_due ON square_pages(due) WHERE due IS NOT NULL;
ALTER TABLE square_pages ENABLE ROW LEVEL SECURITY;
DO $$ DECLARE t text; BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='relay_scoped') THEN CREATE ROLE relay_scoped NOLOGIN;END IF;
 FOREACH t IN ARRAY ARRAY['spaces','products','customers','orders','payments','inventory_movements','support','invoices','media','audit','jobs','contacts','carts','announcements','connections','texts','text_consents','store_domains'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('DROP POLICY IF EXISTS isolate ON %I',t);
 EXECUTE format('CREATE POLICY isolate ON %I TO relay_scoped USING (%I=nullif(current_setting(''relay.space'',true),'''')::uuid)',t,case when t='spaces' then 'id' else 'space' end);
 END LOOP;
END $$;
GRANT USAGE ON SCHEMA public TO relay_scoped;
GRANT SELECT ON spaces,products,customers,orders,payments,inventory_movements,media,support,invoices TO relay_scoped;
GRANT UPDATE(data,prefs,config) ON spaces TO relay_scoped;
GRANT SELECT,INSERT,DELETE ON jobs TO relay_scoped;
-- To lock the emails a booking takes back (takeBack in carts.mjs); nothing changes this column there.
GRANT UPDATE(detail) ON jobs TO relay_scoped;
GRANT SELECT,INSERT,UPDATE,DELETE ON contacts,carts,text_consents TO relay_scoped;
GRANT SELECT,INSERT,DELETE ON texts TO relay_scoped;
GRANT SELECT(space,kind,state,problem,data) ON connections TO relay_scoped;
GRANT INSERT ON audit TO relay_scoped;
GRANT USAGE ON SEQUENCE audit_id_seq TO relay_scoped;
GRANT relay_scoped TO CURRENT_USER;
COMMIT;
-- Uploads: logos and icons ('brand'), pictures of items, and files of an order or an answer.
ALTER TABLE media ADD COLUMN IF NOT EXISTS object_key text, ADD COLUMN IF NOT EXISTS bytes int,
 ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'brand', ADD COLUMN IF NOT EXISTS booking int, ADD COLUMN IF NOT EXISTS kind text,
 ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS small bytea, ADD COLUMN IF NOT EXISTS shared boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS expires date, ADD COLUMN IF NOT EXISTS author text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS added timestamptz NOT NULL DEFAULT now();
ALTER TABLE media DROP CONSTRAINT IF EXISTS media_purpose, ADD CONSTRAINT media_purpose CHECK(purpose IN ('brand','item','order','answer'));
ALTER TABLE media DROP CONSTRAINT IF EXISTS link_booking, ADD CONSTRAINT link_booking FOREIGN KEY(space,booking) REFERENCES orders(space,id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX IF NOT EXISTS media_booking ON media(space,booking);
-- What still has to be deleted elsewhere after its row here is gone: files in S3, sending
-- domains at Resend and websites at the visitor counter.
CREATE TABLE IF NOT EXISTS media_trash(key text primary key,at timestamptz not null default now());
CREATE TABLE IF NOT EXISTS senders_gone(id text primary key,name text,tries int not null default 0,due timestamptz not null default now());
ALTER TABLE senders_gone ADD COLUMN IF NOT EXISTS since timestamptz not null default now();
CREATE TABLE IF NOT EXISTS stats_gone(id uuid primary key,tries int not null default 0,due timestamptz not null default now());
CREATE OR REPLACE FUNCTION trash_media() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN INSERT INTO media_trash(key) VALUES(old.object_key) ON CONFLICT DO NOTHING; RETURN NULL; END $$;
DROP TRIGGER IF EXISTS media_gone ON media;
CREATE TRIGGER media_gone AFTER DELETE ON media FOR EACH ROW WHEN (old.object_key IS NOT NULL) EXECUTE FUNCTION trash_media();
GRANT INSERT, DELETE, UPDATE(booking,name,shared) ON media TO relay_scoped;
GRANT INSERT ON media_trash TO relay_scoped;
CREATE TABLE IF NOT EXISTS failed_hooks(id text primary key,kind text,at timestamptz default now());
CREATE TABLE IF NOT EXISTS alert_log(id text primary key,at timestamptz default now());
