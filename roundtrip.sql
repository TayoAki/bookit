\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE original AS SELECT id,core_load(id,data) AS data FROM spaces;
UPDATE spaces SET data=core_load(id,data);
DO $$ BEGIN
IF EXISTS(SELECT FROM original o JOIN spaces s USING(id) WHERE core_load(s.id,s.data) IS DISTINCT FROM o.data)
THEN RAISE EXCEPTION 'Round trip mismatch'; END IF;
END $$;
SELECT count(*) as verified FROM original;
ROLLBACK;
