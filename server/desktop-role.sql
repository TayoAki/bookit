BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='relay_desktop') THEN
  CREATE ROLE relay_desktop LOGIN NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 END IF;
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='relay_desktop' AND (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolinherit OR rolreplication)) THEN
  RAISE EXCEPTION 'Unsafe Relay desktop login';
 END IF;
END $$;
GRANT relay_runtime TO relay_desktop WITH INHERIT FALSE;
COMMIT;
