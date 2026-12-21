BEGIN;
CREATE TABLE IF NOT EXISTS recovery_cases(
 id uuid primary key default gen_random_uuid(),who uuid not null references staff on delete cascade,
 stage text not null check(stage in ('email','review','approved','setup','denied','canceled','completed','expired')),
 fingerprint text not null, link_hash text unique,cancel_hash text unique, handoff_hash text, pending text,
 created timestamptz not null default now(),expires timestamptz not null,
 reviewer uuid references staff on delete set null, method text, evidence text, decided timestamptz,
 attempts int not null default 0
);
CREATE INDEX IF NOT EXISTS cases_owner ON recovery_cases(who,stage);
CREATE UNIQUE INDEX IF NOT EXISTS cases_active ON recovery_cases(who) WHERE stage IN ('email','review','approved','setup');
GRANT SELECT,INSERT,UPDATE,DELETE ON recovery_cases TO relay_runtime;
CREATE OR REPLACE FUNCTION close_old_recoveries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE recovery_cases SET stage='canceled',link_hash=null,cancel_hash=null,handoff_hash=null,pending=null WHERE who=new.id AND stage IN ('email','review','approved','setup');
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS credentials_changed ON staff;
CREATE TRIGGER credentials_changed AFTER UPDATE OF digest,otp ON staff FOR EACH ROW WHEN (old.digest IS DISTINCT FROM new.digest OR old.otp IS DISTINCT FROM new.otp) EXECUTE FUNCTION close_old_recoveries();
COMMIT;
