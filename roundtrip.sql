\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE original AS SELECT id,core_load(id,data) AS data FROM spaces;
UPDATE spaces SET data=core_load(id,data);
DO $$ BEGIN
IF EXISTS(SELECT FROM original o JOIN spaces s USING(id) WHERE core_load(s.id,s.data) IS DISTINCT FROM o.data)
THEN RAISE EXCEPTION 'Round trip mismatch'; END IF;
END $$;
-- What is new goes to the front of these lists, and leaves the rows of all others as they are.
INSERT INTO spaces(slug,data) SELECT 'roundtrip-front',jsonb_build_object('products','[]'::jsonb,'people','[]'::jsonb,'orders',list,'tasks',list,'documents',list)
  FROM (SELECT jsonb_agg(jsonb_build_object('id',n,'note','n'||n) ORDER BY n DESC) AS list FROM generate_series(1,20) n) v;
CREATE TEMP TABLE places AS SELECT 'orders' AS t,id::text,ctid AS at FROM orders WHERE space=(SELECT id FROM spaces WHERE slug='roundtrip-front')
  UNION ALL SELECT 'tasks',id,ctid FROM r_tasks WHERE space=(SELECT id FROM spaces WHERE slug='roundtrip-front')
  UNION ALL SELECT 'documents',id,ctid FROM r_documents WHERE space=(SELECT id FROM spaces WHERE slug='roundtrip-front');
UPDATE spaces SET data=(SELECT jsonb_object_agg(k,CASE WHEN k IN ('orders','tasks','documents') THEN '[{"id":21,"note":"n21"}]'::jsonb||v ELSE v END) FROM jsonb_each(core_load(id,data)) d(k,v)) WHERE slug='roundtrip-front';
DO $$ DECLARE s uuid:=(SELECT id FROM spaces WHERE slug='roundtrip-front'); k text; BEGIN
IF (SELECT count(*) FROM places)<>60 OR EXISTS(SELECT FROM places p WHERE NOT EXISTS(
  SELECT FROM orders WHERE p.t='orders' AND space=s AND id::text=p.id AND ctid=p.at
  UNION ALL SELECT FROM r_tasks WHERE p.t='tasks' AND space=s AND id=p.id AND ctid=p.at
  UNION ALL SELECT FROM r_documents WHERE p.t='documents' AND space=s AND id=p.id AND ctid=p.at))
THEN RAISE EXCEPTION 'A new order, task or document changed the rows of others'; END IF;
FOREACH k IN ARRAY ARRAY['orders','tasks','documents'] LOOP
 IF (SELECT array_agg((x->>'id')::int ORDER BY n) FROM spaces v,jsonb_array_elements(core_load(v.id,v.data)->k) WITH ORDINALITY a(x,n) WHERE v.id=s) IS DISTINCT FROM (SELECT array_agg(n ORDER BY n DESC) FROM generate_series(1,21) n)
 THEN RAISE EXCEPTION 'The % are in another order',k; END IF;
END LOOP;
END $$;
SELECT count(*) as verified FROM original;
ROLLBACK;
