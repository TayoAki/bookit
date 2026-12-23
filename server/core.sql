BEGIN;
LOCK TABLE spaces IN ACCESS EXCLUSIVE MODE;
DROP TRIGGER IF EXISTS rental_index ON spaces;
DROP FUNCTION IF EXISTS sync_records();
CREATE TABLE IF NOT EXISTS core_version(v int primary key);

ALTER TABLE products ADD COLUMN IF NOT EXISTS position int;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS position int;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS position int;
CREATE TABLE IF NOT EXISTS r_kits(space uuid references spaces on delete cascade, id text, position int,record jsonb not null,primary key(space,id));
CREATE TABLE IF NOT EXISTS r_rules(space uuid references spaces on delete cascade, id text, position int,record jsonb not null,primary key(space,id));
CREATE TABLE IF NOT EXISTS r_tasks(space uuid references spaces on delete cascade, id text, position int,record jsonb not null,primary key(space,id));
CREATE TABLE IF NOT EXISTS r_blocks(space uuid references spaces on delete cascade, id text, position int,record jsonb not null,primary key(space,id));
CREATE TABLE IF NOT EXISTS r_groups(space uuid references spaces on delete cascade, id text, position int,record jsonb not null,primary key(space,id));
CREATE TABLE IF NOT EXISTS r_coupons(space uuid references spaces on delete cascade, id text, position int,record jsonb not null,primary key(space,id));
CREATE TABLE IF NOT EXISTS r_rulesets(space uuid references spaces on delete cascade, id text, position int,record jsonb not null,primary key(space,id));
CREATE TABLE IF NOT EXISTS r_documents(space uuid references spaces on delete cascade, id text, position int,record jsonb not null,primary key(space,id));
CREATE TABLE IF NOT EXISTS r_templates(space uuid references spaces on delete cascade, id text, position int,record jsonb not null,primary key(space,id));
CREATE TABLE IF NOT EXISTS r_holds(space uuid references spaces on delete cascade, id text, position int,record jsonb not null,primary key(space,id));
CREATE TABLE IF NOT EXISTS booking_lines(space uuid references spaces on delete cascade,booking int,seq int,product int,record jsonb,primary key(space,booking,seq));
ALTER TABLE products ADD COLUMN IF NOT EXISTS f_name text, ADD COLUMN IF NOT EXISTS f_sku text, ADD COLUMN IF NOT EXISTS f_rate numeric, ADD COLUMN IF NOT EXISTS f_stock numeric, ADD COLUMN IF NOT EXISTS f_visible boolean, ADD COLUMN IF NOT EXISTS f_deposit numeric, ADD COLUMN IF NOT EXISTS f_category text, ADD COLUMN IF NOT EXISTS f_barcode text;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS f_name text, ADD COLUMN IF NOT EXISTS f_email text, ADD COLUMN IF NOT EXISTS f_phone text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS f_status text, ADD COLUMN IF NOT EXISTS f_start text, ADD COLUMN IF NOT EXISTS f_end text, ADD COLUMN IF NOT EXISTS f_paid numeric, ADD COLUMN IF NOT EXISTS f_tax numeric, ADD COLUMN IF NOT EXISTS f_deposit numeric, ADD COLUMN IF NOT EXISTS f_held numeric, ADD COLUMN IF NOT EXISTS f_discount numeric;
ALTER TABLE booking_lines ADD COLUMN IF NOT EXISTS f_qty numeric, ADD COLUMN IF NOT EXISTS f_rate numeric, ADD COLUMN IF NOT EXISTS f_name text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS f_method text, ADD COLUMN IF NOT EXISTS f_date text;
DO $$ BEGIN IF EXISTS(SELECT FROM core_version WHERE v=1) AND NOT EXISTS(SELECT FROM core_version WHERE v=3) THEN
UPDATE products SET record=record - array_remove(ARRAY[CASE WHEN jsonb_typeof(record->'name')='string' THEN 'name' END,CASE WHEN jsonb_typeof(record->'sku')='string' THEN 'sku' END,CASE WHEN jsonb_typeof(record->'rate')='number' THEN 'rate' END,CASE WHEN jsonb_typeof(record->'stock')='number' THEN 'stock' END,CASE WHEN jsonb_typeof(record->'visible')='boolean' THEN 'visible' END,CASE WHEN jsonb_typeof(record->'deposit')='number' THEN 'deposit' END,CASE WHEN jsonb_typeof(record->'category')='string' THEN 'category' END,CASE WHEN jsonb_typeof(record->'barcode')='string' THEN 'barcode' END],NULL),
  f_name=CASE WHEN jsonb_typeof(record->'name')='string' THEN (record->>'name')::text END,
  f_sku=CASE WHEN jsonb_typeof(record->'sku')='string' THEN (record->>'sku')::text END,
  f_rate=CASE WHEN jsonb_typeof(record->'rate')='number' THEN (record->>'rate')::numeric END,
  f_stock=CASE WHEN jsonb_typeof(record->'stock')='number' THEN (record->>'stock')::numeric END,
  f_visible=CASE WHEN jsonb_typeof(record->'visible')='boolean' THEN (record->>'visible')::boolean END,
  f_deposit=CASE WHEN jsonb_typeof(record->'deposit')='number' THEN (record->>'deposit')::numeric END,
  f_category=CASE WHEN jsonb_typeof(record->'category')='string' THEN (record->>'category')::text END,
  f_barcode=CASE WHEN jsonb_typeof(record->'barcode')='string' THEN (record->>'barcode')::text END;
UPDATE customers SET record=record - array_remove(ARRAY[CASE WHEN jsonb_typeof(record->'name')='string' THEN 'name' END,CASE WHEN jsonb_typeof(record->'email')='string' THEN 'email' END,CASE WHEN jsonb_typeof(record->'phone')='string' THEN 'phone' END],NULL),
  f_name=CASE WHEN jsonb_typeof(record->'name')='string' THEN (record->>'name')::text END,
  f_email=CASE WHEN jsonb_typeof(record->'email')='string' THEN (record->>'email')::text END,
  f_phone=CASE WHEN jsonb_typeof(record->'phone')='string' THEN (record->>'phone')::text END;
UPDATE orders SET record=record - array_remove(ARRAY[CASE WHEN jsonb_typeof(record->'status')='string' THEN 'status' END,CASE WHEN jsonb_typeof(record->'start')='string' THEN 'start' END,CASE WHEN jsonb_typeof(record->'end')='string' THEN 'end' END,CASE WHEN jsonb_typeof(record->'paid')='number' THEN 'paid' END,CASE WHEN jsonb_typeof(record->'tax')='number' THEN 'tax' END,CASE WHEN jsonb_typeof(record->'deposit')='number' THEN 'deposit' END,CASE WHEN jsonb_typeof(record->'held')='number' THEN 'held' END,CASE WHEN jsonb_typeof(record->'discount')='number' THEN 'discount' END],NULL),
  f_status=CASE WHEN jsonb_typeof(record->'status')='string' THEN (record->>'status')::text END,
  f_start=CASE WHEN jsonb_typeof(record->'start')='string' THEN (record->>'start')::text END,
  f_end=CASE WHEN jsonb_typeof(record->'end')='string' THEN (record->>'end')::text END,
  f_paid=CASE WHEN jsonb_typeof(record->'paid')='number' THEN (record->>'paid')::numeric END,
  f_tax=CASE WHEN jsonb_typeof(record->'tax')='number' THEN (record->>'tax')::numeric END,
  f_deposit=CASE WHEN jsonb_typeof(record->'deposit')='number' THEN (record->>'deposit')::numeric END,
  f_held=CASE WHEN jsonb_typeof(record->'held')='number' THEN (record->>'held')::numeric END,
  f_discount=CASE WHEN jsonb_typeof(record->'discount')='number' THEN (record->>'discount')::numeric END;
UPDATE booking_lines SET record=record - array_remove(ARRAY[CASE WHEN jsonb_typeof(record->'qty')='number' THEN 'qty' END,CASE WHEN jsonb_typeof(record->'rate')='number' THEN 'rate' END,CASE WHEN jsonb_typeof(record->'name')='string' THEN 'name' END],NULL),
  f_qty=CASE WHEN jsonb_typeof(record->'qty')='number' THEN (record->>'qty')::numeric END,
  f_rate=CASE WHEN jsonb_typeof(record->'rate')='number' THEN (record->>'rate')::numeric END,
  f_name=CASE WHEN jsonb_typeof(record->'name')='string' THEN (record->>'name')::text END;
UPDATE payments SET record=record - array_remove(ARRAY[CASE WHEN jsonb_typeof(record->'method')='string' THEN 'method' END,CASE WHEN jsonb_typeof(record->'date')='string' THEN 'date' END],NULL),
  f_method=CASE WHEN jsonb_typeof(record->'method')='string' THEN (record->>'method')::text END,
  f_date=CASE WHEN jsonb_typeof(record->'date')='string' THEN (record->>'date')::text END;
END IF; END $$;
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
INSERT INTO core_version VALUES(3) ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS inventory_sku ON products(space,f_sku);
CREATE INDEX IF NOT EXISTS customer_email ON customers(space,lower(f_email));
CREATE INDEX IF NOT EXISTS rental_window ON orders(space,f_status,f_start,f_end);
-- What the worker follows up on (sweepAgreements in agreements.mjs).
CREATE INDEX IF NOT EXISTS orders_signing ON orders(space,id) WHERE record->'agreement'->>'status' in ('sent','viewed','expired') or record->'agreement'->>'payment'='pending';
CREATE INDEX IF NOT EXISTS lines_product ON booking_lines(space,product);
CREATE OR REPLACE FUNCTION core_load(s uuid,meta jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $$
 DECLARE result jsonb:=meta-'__keys'; keys text[]:=array(select jsonb_array_elements_text(meta->'__keys'));
 BEGIN
 IF 'products'=ANY(keys) THEN result=result||jsonb_build_object('products',coalesce((select jsonb_agg(((r.record||jsonb_strip_nulls(jsonb_build_object('name',r.f_name,'sku',r.f_sku,'rate',r.f_rate,'stock',r.f_stock,'visible',r.f_visible,'deposit',r.f_deposit,'category',r.f_category,'barcode',r.f_barcode)))||jsonb_build_object('id',r.id))-'__lots'||case when (r.record->>'__lots')::boolean then jsonb_build_object('lots',coalesce((select jsonb_agg(d.record order by seq) from inventory_movements d where d.space=s and d.product=r.id),'[]')) else '{}'::jsonb end order by position) from products r where r.space=s),'[]')); END IF;
IF 'people'=ANY(keys) THEN result=result||jsonb_build_object('people',coalesce((select jsonb_agg((r.record||jsonb_strip_nulls(jsonb_build_object('name',r.f_name,'email',r.f_email,'phone',r.f_phone)))||jsonb_build_object('id',r.id) order by position) from customers r where r.space=s),'[]')); END IF;
IF 'orders'=ANY(keys) THEN result=result||jsonb_build_object('orders',coalesce((select jsonb_agg((((r.record||jsonb_strip_nulls(jsonb_build_object('status',r.f_status,'start',r.f_start,'end',r.f_end,'paid',r.f_paid,'tax',r.f_tax,'deposit',r.f_deposit,'held',r.f_held,'discount',r.f_discount)))||jsonb_build_object('c',r.customer)||jsonb_build_object('id',r.id))-'__payments'||case when (r.record->>'__payments')::boolean then jsonb_build_object('payments',coalesce((select jsonb_agg((d.record||jsonb_strip_nulls(jsonb_build_object('method',d.f_method,'date',d.f_date))) order by seq) from payments d where d.space=s and d.booking=r.id),'[]')) else '{}'::jsonb end)-'__lines'||case when (r.record->>'__lines')::boolean then jsonb_build_object('lines',coalesce((select jsonb_agg((d.record||jsonb_strip_nulls(jsonb_build_object('qty',d.f_qty,'rate',d.f_rate,'name',d.f_name))) order by seq) from booking_lines d where d.space=s and d.booking=r.id),'[]')) else '{}'::jsonb end order by position) from orders r where r.space=s),'[]')); END IF;
IF 'kits'=ANY(keys) THEN result=result||jsonb_build_object('kits',coalesce((select jsonb_agg(r.record order by position) from r_kits r where r.space=s),'[]')); END IF;
IF 'rules'=ANY(keys) THEN result=result||jsonb_build_object('rules',coalesce((select jsonb_agg(r.record order by position) from r_rules r where r.space=s),'[]')); END IF;
IF 'tasks'=ANY(keys) THEN result=result||jsonb_build_object('tasks',coalesce((select jsonb_agg(r.record order by position) from r_tasks r where r.space=s),'[]')); END IF;
IF 'blocks'=ANY(keys) THEN result=result||jsonb_build_object('blocks',coalesce((select jsonb_agg(r.record order by position) from r_blocks r where r.space=s),'[]')); END IF;
IF 'groups'=ANY(keys) THEN result=result||jsonb_build_object('groups',coalesce((select jsonb_agg(r.record order by position) from r_groups r where r.space=s),'[]')); END IF;
IF 'coupons'=ANY(keys) THEN result=result||jsonb_build_object('coupons',coalesce((select jsonb_agg(r.record order by position) from r_coupons r where r.space=s),'[]')); END IF;
IF 'rulesets'=ANY(keys) THEN result=result||jsonb_build_object('rulesets',coalesce((select jsonb_agg(r.record order by position) from r_rulesets r where r.space=s),'[]')); END IF;
IF 'documents'=ANY(keys) THEN result=result||jsonb_build_object('documents',coalesce((select jsonb_agg(r.record order by position) from r_documents r where r.space=s),'[]')); END IF;
IF 'templates'=ANY(keys) THEN result=result||jsonb_build_object('templates',coalesce((select jsonb_agg(r.record order by position) from r_templates r where r.space=s),'[]')); END IF;
IF 'holds'=ANY(keys) THEN result=result||jsonb_build_object('holds',coalesce((select jsonb_agg(r.record order by position) from r_holds r where r.space=s),'[]')); END IF;
 RETURN result; END $$;
-- New orders, tasks and documents go to the front of their list. So their place is counted from
-- the end (the last is -1), or each new one would change the row of every other one.
 CREATE OR REPLACE FUNCTION core_save() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
 DECLARE s uuid:=new.id; payload jsonb:=new.data; fields text[]:=array(select k from jsonb_each(new.data) a(k,v) where k=ANY(array['orders','people','products','kits','rules','tasks','blocks','groups','coupons','rulesets','documents','templates','holds']));
 BEGIN
 IF payload?'products' THEN
 WITH incoming AS (SELECT s space,(x->>'id')::int id,n::int position,x-'id'-'lots'||jsonb_build_object('__lots',x?'lots') - array_remove(ARRAY[CASE WHEN jsonb_typeof(x->'name')='string' THEN 'name' END,CASE WHEN jsonb_typeof(x->'sku')='string' THEN 'sku' END,CASE WHEN jsonb_typeof(x->'rate')='number' THEN 'rate' END,CASE WHEN jsonb_typeof(x->'stock')='number' THEN 'stock' END,CASE WHEN jsonb_typeof(x->'visible')='boolean' THEN 'visible' END,CASE WHEN jsonb_typeof(x->'deposit')='number' THEN 'deposit' END,CASE WHEN jsonb_typeof(x->'category')='string' THEN 'category' END,CASE WHEN jsonb_typeof(x->'barcode')='string' THEN 'barcode' END],NULL) record,
  CASE WHEN jsonb_typeof(x->'name')='string' THEN (x->>'name')::text END,
  CASE WHEN jsonb_typeof(x->'sku')='string' THEN (x->>'sku')::text END,
  CASE WHEN jsonb_typeof(x->'rate')='number' THEN (x->>'rate')::numeric END,
  CASE WHEN jsonb_typeof(x->'stock')='number' THEN (x->>'stock')::numeric END,
  CASE WHEN jsonb_typeof(x->'visible')='boolean' THEN (x->>'visible')::boolean END,
  CASE WHEN jsonb_typeof(x->'deposit')='number' THEN (x->>'deposit')::numeric END,
  CASE WHEN jsonb_typeof(x->'category')='string' THEN (x->>'category')::text END,
  CASE WHEN jsonb_typeof(x->'barcode')='string' THEN (x->>'barcode')::text END FROM jsonb_array_elements(payload->'products') with ordinality a(x,n)),
 changed AS (INSERT INTO products AS prior(space,id,position,record,f_name,f_sku,f_rate,f_stock,f_visible,f_deposit,f_category,f_barcode) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record,f_name=excluded.f_name,f_sku=excluded.f_sku,f_rate=excluded.f_rate,f_stock=excluded.f_stock,f_visible=excluded.f_visible,f_deposit=excluded.f_deposit,f_category=excluded.f_category,f_barcode=excluded.f_barcode
 WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record) OR (prior.f_name,prior.f_sku,prior.f_rate,prior.f_stock,prior.f_visible,prior.f_deposit,prior.f_category,prior.f_barcode) IS DISTINCT FROM (excluded.f_name,excluded.f_sku,excluded.f_rate,excluded.f_stock,excluded.f_visible,excluded.f_deposit,excluded.f_category,excluded.f_barcode))
 DELETE FROM products a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'people' THEN
 WITH incoming AS (SELECT s space,(x->>'id')::int id,n::int position,x-'id' - array_remove(ARRAY[CASE WHEN jsonb_typeof(x->'name')='string' THEN 'name' END,CASE WHEN jsonb_typeof(x->'email')='string' THEN 'email' END,CASE WHEN jsonb_typeof(x->'phone')='string' THEN 'phone' END],NULL) record,
  CASE WHEN jsonb_typeof(x->'name')='string' THEN (x->>'name')::text END,
  CASE WHEN jsonb_typeof(x->'email')='string' THEN (x->>'email')::text END,
  CASE WHEN jsonb_typeof(x->'phone')='string' THEN (x->>'phone')::text END FROM jsonb_array_elements(payload->'people') with ordinality a(x,n)),
 changed AS (INSERT INTO customers AS prior(space,id,position,record,f_name,f_email,f_phone) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record,f_name=excluded.f_name,f_email=excluded.f_email,f_phone=excluded.f_phone
 WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record) OR (prior.f_name,prior.f_email,prior.f_phone) IS DISTINCT FROM (excluded.f_name,excluded.f_email,excluded.f_phone))
 DELETE FROM customers a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'orders' THEN
 WITH incoming AS (SELECT s space,(x->>'id')::int id,n::int-1-(SELECT jsonb_array_length(payload->'orders')) position,x-'id'-'c'-'lines'-'payments'||jsonb_build_object('__payments',x?'payments')||jsonb_build_object('__lines',x?'lines') - array_remove(ARRAY[CASE WHEN jsonb_typeof(x->'status')='string' THEN 'status' END,CASE WHEN jsonb_typeof(x->'start')='string' THEN 'start' END,CASE WHEN jsonb_typeof(x->'end')='string' THEN 'end' END,CASE WHEN jsonb_typeof(x->'paid')='number' THEN 'paid' END,CASE WHEN jsonb_typeof(x->'tax')='number' THEN 'tax' END,CASE WHEN jsonb_typeof(x->'deposit')='number' THEN 'deposit' END,CASE WHEN jsonb_typeof(x->'held')='number' THEN 'held' END,CASE WHEN jsonb_typeof(x->'discount')='number' THEN 'discount' END],NULL) record,(x->>'c')::int,
  CASE WHEN jsonb_typeof(x->'status')='string' THEN (x->>'status')::text END,
  CASE WHEN jsonb_typeof(x->'start')='string' THEN (x->>'start')::text END,
  CASE WHEN jsonb_typeof(x->'end')='string' THEN (x->>'end')::text END,
  CASE WHEN jsonb_typeof(x->'paid')='number' THEN (x->>'paid')::numeric END,
  CASE WHEN jsonb_typeof(x->'tax')='number' THEN (x->>'tax')::numeric END,
  CASE WHEN jsonb_typeof(x->'deposit')='number' THEN (x->>'deposit')::numeric END,
  CASE WHEN jsonb_typeof(x->'held')='number' THEN (x->>'held')::numeric END,
  CASE WHEN jsonb_typeof(x->'discount')='number' THEN (x->>'discount')::numeric END FROM jsonb_array_elements(payload->'orders') with ordinality a(x,n)),
 changed AS (INSERT INTO orders AS prior(space,id,position,record,customer,f_status,f_start,f_end,f_paid,f_tax,f_deposit,f_held,f_discount) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record,customer=excluded.customer,f_status=excluded.f_status,f_start=excluded.f_start,f_end=excluded.f_end,f_paid=excluded.f_paid,f_tax=excluded.f_tax,f_deposit=excluded.f_deposit,f_held=excluded.f_held,f_discount=excluded.f_discount
 WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record) OR prior.customer IS DISTINCT FROM excluded.customer OR (prior.f_status,prior.f_start,prior.f_end,prior.f_paid,prior.f_tax,prior.f_deposit,prior.f_held,prior.f_discount) IS DISTINCT FROM (excluded.f_status,excluded.f_start,excluded.f_end,excluded.f_paid,excluded.f_tax,excluded.f_deposit,excluded.f_held,excluded.f_discount))
 DELETE FROM orders a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'kits' THEN
 WITH incoming AS (SELECT s space,coalesce(x->>'id',x->>'c','row-'||n) id,n::int position,x record FROM jsonb_array_elements(payload->'kits') with ordinality a(x,n)),
 changed AS (INSERT INTO r_kits AS prior(space,id,position,record) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record))
 DELETE FROM r_kits a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'rules' THEN
 WITH incoming AS (SELECT s space,coalesce(x->>'id',x->>'c','row-'||n) id,n::int position,x record FROM jsonb_array_elements(payload->'rules') with ordinality a(x,n)),
 changed AS (INSERT INTO r_rules AS prior(space,id,position,record) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record))
 DELETE FROM r_rules a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'tasks' THEN
 WITH incoming AS (SELECT s space,coalesce(x->>'id',x->>'c','row-'||n) id,n::int-1-(SELECT jsonb_array_length(payload->'tasks')) position,x record FROM jsonb_array_elements(payload->'tasks') with ordinality a(x,n)),
 changed AS (INSERT INTO r_tasks AS prior(space,id,position,record) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record))
 DELETE FROM r_tasks a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'blocks' THEN
 WITH incoming AS (SELECT s space,coalesce(x->>'id',x->>'c','row-'||n) id,n::int position,x record FROM jsonb_array_elements(payload->'blocks') with ordinality a(x,n)),
 changed AS (INSERT INTO r_blocks AS prior(space,id,position,record) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record))
 DELETE FROM r_blocks a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'groups' THEN
 WITH incoming AS (SELECT s space,coalesce(x->>'id',x->>'c','row-'||n) id,n::int position,x record FROM jsonb_array_elements(payload->'groups') with ordinality a(x,n)),
 changed AS (INSERT INTO r_groups AS prior(space,id,position,record) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record))
 DELETE FROM r_groups a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'coupons' THEN
 WITH incoming AS (SELECT s space,coalesce(x->>'id',x->>'c','row-'||n) id,n::int position,x record FROM jsonb_array_elements(payload->'coupons') with ordinality a(x,n)),
 changed AS (INSERT INTO r_coupons AS prior(space,id,position,record) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record))
 DELETE FROM r_coupons a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'rulesets' THEN
 WITH incoming AS (SELECT s space,coalesce(x->>'id',x->>'c','row-'||n) id,n::int position,x record FROM jsonb_array_elements(payload->'rulesets') with ordinality a(x,n)),
 changed AS (INSERT INTO r_rulesets AS prior(space,id,position,record) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record))
 DELETE FROM r_rulesets a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'documents' THEN
 WITH incoming AS (SELECT s space,coalesce(x->>'id',x->>'c','row-'||n) id,n::int-1-(SELECT jsonb_array_length(payload->'documents')) position,x record FROM jsonb_array_elements(payload->'documents') with ordinality a(x,n)),
 changed AS (INSERT INTO r_documents AS prior(space,id,position,record) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record))
 DELETE FROM r_documents a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'templates' THEN
 WITH incoming AS (SELECT s space,coalesce(x->>'id',x->>'c','row-'||n) id,n::int position,x record FROM jsonb_array_elements(payload->'templates') with ordinality a(x,n)),
 changed AS (INSERT INTO r_templates AS prior(space,id,position,record) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record))
 DELETE FROM r_templates a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'holds' THEN
 WITH incoming AS (SELECT s space,coalesce(x->>'id',x->>'c','row-'||n) id,n::int position,x record FROM jsonb_array_elements(payload->'holds') with ordinality a(x,n)),
 changed AS (INSERT INTO r_holds AS prior(space,id,position,record) SELECT * FROM incoming ON CONFLICT(space,id) DO UPDATE SET position=excluded.position,record=excluded.record WHERE (prior.position,prior.record) IS DISTINCT FROM (excluded.position,excluded.record))
 DELETE FROM r_holds a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.id=a.id);
 END IF;
IF payload?'orders' THEN
 WITH incoming AS (SELECT s space,(x->>'id')::int parent,n::int seq,v - array_remove(ARRAY[CASE WHEN jsonb_typeof(v->'method')='string' THEN 'method' END,CASE WHEN jsonb_typeof(v->'date')='string' THEN 'date' END],NULL) record,(v->>'amount')::int,
  CASE WHEN jsonb_typeof(v->'method')='string' THEN (v->>'method')::text END,
  CASE WHEN jsonb_typeof(v->'date')='string' THEN (v->>'date')::text END FROM jsonb_array_elements(payload->'orders') x CROSS JOIN LATERAL jsonb_array_elements(x->'payments') WITH ORDINALITY q(v,n)),
 changed AS (INSERT INTO payments AS prior(space,booking,seq,record,cents,f_method,f_date) SELECT * FROM incoming ON CONFLICT(space,booking,seq) DO UPDATE SET record=excluded.record,cents=excluded.cents,f_method=excluded.f_method,f_date=excluded.f_date
 WHERE prior.record IS DISTINCT FROM excluded.record OR (prior.f_method,prior.f_date) IS DISTINCT FROM (excluded.f_method,excluded.f_date))
 DELETE FROM payments a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.parent=a.booking and b.seq=a.seq);
 END IF;
IF payload?'orders' THEN
 WITH incoming AS (SELECT s space,(x->>'id')::int parent,n::int seq,v - array_remove(ARRAY[CASE WHEN jsonb_typeof(v->'qty')='number' THEN 'qty' END,CASE WHEN jsonb_typeof(v->'rate')='number' THEN 'rate' END,CASE WHEN jsonb_typeof(v->'name')='string' THEN 'name' END],NULL) record,(v->>'id')::int,
  CASE WHEN jsonb_typeof(v->'qty')='number' THEN (v->>'qty')::numeric END,
  CASE WHEN jsonb_typeof(v->'rate')='number' THEN (v->>'rate')::numeric END,
  CASE WHEN jsonb_typeof(v->'name')='string' THEN (v->>'name')::text END FROM jsonb_array_elements(payload->'orders') x CROSS JOIN LATERAL jsonb_array_elements(x->'lines') WITH ORDINALITY q(v,n)),
 changed AS (INSERT INTO booking_lines AS prior(space,booking,seq,record,product,f_qty,f_rate,f_name) SELECT * FROM incoming ON CONFLICT(space,booking,seq) DO UPDATE SET record=excluded.record,product=excluded.product,f_qty=excluded.f_qty,f_rate=excluded.f_rate,f_name=excluded.f_name
 WHERE prior.record IS DISTINCT FROM excluded.record OR (prior.f_qty,prior.f_rate,prior.f_name) IS DISTINCT FROM (excluded.f_qty,excluded.f_rate,excluded.f_name))
 DELETE FROM booking_lines a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.parent=a.booking and b.seq=a.seq);
 END IF;
IF payload?'products' THEN
 WITH incoming AS (SELECT s space,(x->>'id')::int parent,n::int seq,v record FROM jsonb_array_elements(payload->'products') x CROSS JOIN LATERAL jsonb_array_elements(x->'lots') WITH ORDINALITY q(v,n)),
 changed AS (INSERT INTO inventory_movements AS prior(space,product,seq,record) SELECT * FROM incoming ON CONFLICT(space,product,seq) DO UPDATE SET record=excluded.record WHERE prior.record IS DISTINCT FROM excluded.record)
 DELETE FROM inventory_movements a WHERE a.space=s AND NOT EXISTS (select 1 from incoming b where b.parent=a.product and b.seq=a.seq);
 END IF;
 UPDATE spaces SET data=(payload-fields)||jsonb_build_object('__keys',fields) WHERE id=s;
 RETURN NEW;END $$;
 DROP TRIGGER IF EXISTS core_write ON spaces;
 CREATE TRIGGER core_write AFTER INSERT OR UPDATE OF data ON spaces FOR EACH ROW WHEN (NEW.data ?|array['orders','products','people']) EXECUTE FUNCTION core_save();
 UPDATE spaces SET data=data WHERE data?'products';
 
CREATE TABLE IF NOT EXISTS clients(cid int,email text not null,salt text,digest text,enabled int,space uuid default nullif(current_setting('relay.space',true),'')::uuid references spaces on delete cascade,primary key(space,cid));
CREATE TABLE IF NOT EXISTS membership(login int,customer int,label text,accepted bigint,terms text,space uuid default nullif(current_setting('relay.space',true),'')::uuid references spaces on delete cascade,primary key(space,login));
CREATE TABLE IF NOT EXISTS visitors(token text,cid int,expires bigint,space uuid default nullif(current_setting('relay.space',true),'')::uuid references spaces on delete cascade,primary key(space,token));
CREATE TABLE IF NOT EXISTS messages(code text,cid int,email text,kind text,expires bigint,space uuid default nullif(current_setting('relay.space',true),'')::uuid references spaces on delete cascade,primary key(space,code));
CREATE TABLE IF NOT EXISTS maildetail(code text,label text,subject text,body text,space uuid default nullif(current_setting('relay.space',true),'')::uuid references spaces on delete cascade,primary key(space,code));
CREATE UNIQUE INDEX IF NOT EXISTS unique_login ON clients(space,email);
-- Whether whoever has this login ever opened a link we sent to its address (null: made before
-- Relay kept that), and what a login that did not said about offers.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS proven boolean, ADD COLUMN IF NOT EXISTS offers jsonb;
DO $$ BEGIN
IF EXISTS(SELECT FROM pg_attribute WHERE attrelid='spaces'::regclass AND attname='customers' AND NOT attisdropped) THEN
 INSERT INTO clients SELECT (jsonb_populate_record(NULL::clients,v||jsonb_build_object('space',s.id))).* FROM spaces s CROSS JOIN LATERAL jsonb_array_elements(s.customers->'clients') v;
 INSERT INTO membership SELECT (jsonb_populate_record(NULL::membership,v||jsonb_build_object('space',s.id))).* FROM spaces s CROSS JOIN LATERAL jsonb_array_elements(s.customers->'membership') v;
 INSERT INTO visitors SELECT (jsonb_populate_record(NULL::visitors,v||jsonb_build_object('space',s.id))).* FROM spaces s CROSS JOIN LATERAL jsonb_array_elements(s.customers->'visitors') v;
 INSERT INTO messages SELECT (jsonb_populate_record(NULL::messages,v||jsonb_build_object('space',s.id))).* FROM spaces s CROSS JOIN LATERAL jsonb_array_elements(s.customers->'messages') v;
 INSERT INTO maildetail SELECT (jsonb_populate_record(NULL::maildetail,v||jsonb_build_object('space',s.id))).* FROM spaces s CROSS JOIN LATERAL jsonb_array_elements(s.customers->'maildetail') v;
 ALTER TABLE spaces DROP COLUMN customers;
END IF;
IF NOT EXISTS(SELECT FROM core_version WHERE v=2) THEN
 UPDATE visitors SET token=encode(sha256(convert_to(token,'UTF8')),'hex');
 INSERT INTO core_version VALUES(2);
END IF;
END $$;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON products;
 CREATE POLICY isolate ON products TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON products TO relay_scoped;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON customers;
 CREATE POLICY isolate ON customers TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON customers TO relay_scoped;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON orders;
 CREATE POLICY isolate ON orders TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON orders TO relay_scoped;
ALTER TABLE r_kits ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON r_kits;
 CREATE POLICY isolate ON r_kits TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON r_kits TO relay_scoped;
ALTER TABLE r_rules ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON r_rules;
 CREATE POLICY isolate ON r_rules TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON r_rules TO relay_scoped;
ALTER TABLE r_tasks ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON r_tasks;
 CREATE POLICY isolate ON r_tasks TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON r_tasks TO relay_scoped;
ALTER TABLE r_blocks ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON r_blocks;
 CREATE POLICY isolate ON r_blocks TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON r_blocks TO relay_scoped;
ALTER TABLE r_groups ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON r_groups;
 CREATE POLICY isolate ON r_groups TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON r_groups TO relay_scoped;
ALTER TABLE r_coupons ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON r_coupons;
 CREATE POLICY isolate ON r_coupons TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON r_coupons TO relay_scoped;
ALTER TABLE r_rulesets ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON r_rulesets;
 CREATE POLICY isolate ON r_rulesets TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON r_rulesets TO relay_scoped;
ALTER TABLE r_documents ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON r_documents;
 CREATE POLICY isolate ON r_documents TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON r_documents TO relay_scoped;
ALTER TABLE r_templates ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON r_templates;
 CREATE POLICY isolate ON r_templates TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON r_templates TO relay_scoped;
ALTER TABLE r_holds ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON r_holds;
 CREATE POLICY isolate ON r_holds TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON r_holds TO relay_scoped;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON payments;
 CREATE POLICY isolate ON payments TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON payments TO relay_scoped;
ALTER TABLE booking_lines ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON booking_lines;
 CREATE POLICY isolate ON booking_lines TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON booking_lines TO relay_scoped;
ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON inventory_movements;
 CREATE POLICY isolate ON inventory_movements TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON inventory_movements TO relay_scoped;
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON clients;
 CREATE POLICY isolate ON clients TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON clients TO relay_scoped;
ALTER TABLE membership ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON membership;
 CREATE POLICY isolate ON membership TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON membership TO relay_scoped;
ALTER TABLE visitors ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON visitors;
 CREATE POLICY isolate ON visitors TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON visitors TO relay_scoped;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON messages;
 CREATE POLICY isolate ON messages TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON messages TO relay_scoped;
ALTER TABLE maildetail ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS isolate ON maildetail;
 CREATE POLICY isolate ON maildetail TO relay_scoped USING(space=nullif(current_setting('relay.space',true),'')::uuid);
 GRANT SELECT,INSERT,UPDATE,DELETE ON maildetail TO relay_scoped;
ALTER TABLE booking_lines DROP CONSTRAINT IF EXISTS link_booking,ADD CONSTRAINT link_booking FOREIGN KEY(space,booking) REFERENCES orders(space,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS link_booking,ADD CONSTRAINT link_booking FOREIGN KEY(space,booking) REFERENCES orders(space,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS link_customer,ADD CONSTRAINT link_customer FOREIGN KEY(space,customer) REFERENCES customers(space,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE inventory_movements DROP CONSTRAINT IF EXISTS link_product,ADD CONSTRAINT link_product FOREIGN KEY(space,product) REFERENCES products(space,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE booking_lines DROP CONSTRAINT IF EXISTS link_product,ADD CONSTRAINT link_product FOREIGN KEY(space,product) REFERENCES products(space,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE membership DROP CONSTRAINT IF EXISTS link_login,ADD CONSTRAINT link_login FOREIGN KEY(space,login) REFERENCES clients(space,cid) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE visitors DROP CONSTRAINT IF EXISTS link_login,ADD CONSTRAINT link_login FOREIGN KEY(space,cid) REFERENCES clients(space,cid) ON DELETE CASCADE;
ALTER TABLE membership DROP CONSTRAINT IF EXISTS link_customer,ADD CONSTRAINT link_customer FOREIGN KEY(space,customer) REFERENCES customers(space,id) DEFERRABLE INITIALLY DEFERRED;

CREATE UNIQUE INDEX IF NOT EXISTS client_lower_email ON clients(space,lower(email));
CREATE INDEX IF NOT EXISTS visitor_login ON visitors(space,cid);
CREATE INDEX IF NOT EXISTS message_login ON messages(space,cid);
CREATE INDEX IF NOT EXISTS ticket_pending ON tickets(space,expires) WHERE purpose='invite';
DO $$ DECLARE t text; BEGIN
 IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='relay_runtime') THEN
  CREATE ROLE relay_runtime NOINHERIT NOLOGIN NOSUPERUSER NOBYPASSRLS;
 END IF;
 FOREACH t IN ARRAY ARRAY['spaces','products','customers','orders','payments','inventory_movements','booking_lines','r_kits','r_rules','r_tasks','r_blocks','r_groups','r_coupons','r_rulesets','r_documents','r_templates','r_holds','support','invoices','media','audit','jobs','contacts','carts','announcements','connections','texts','text_consents','store_domains','quickbooks','quickbooks_bookings'] LOOP
  EXECUTE format('DROP POLICY IF EXISTS service ON %I',t);
  EXECUTE format('CREATE POLICY service ON %I TO relay_runtime USING (true) WITH CHECK (true)',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON %I TO relay_runtime',t);
 END LOOP;
END $$;
GRANT USAGE ON SCHEMA public TO relay_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON staff,sessions,roles,tickets,limits,events,heartbeat,failed_hooks,alert_log,senders_gone,stats_gone TO relay_runtime;
GRANT USAGE ON SEQUENCE audit_id_seq,support_id_seq TO relay_runtime;
GRANT SELECT,INSERT,DELETE ON media_trash TO relay_runtime;
-- Item photos still kept inside the item, for the worker to move to media.
CREATE INDEX IF NOT EXISTS photos_to_move ON products(space,id) WHERE record->>'photo' LIKE 'data:image/%' AND NOT record ? 'photoStuck';
-- Which item uses a photo: asked for every picture of a store page, and for all of them when tidying up.
CREATE INDEX IF NOT EXISTS item_photos ON products USING gin((record->'photos') jsonb_path_ops) WITH (fastupdate=off);
GRANT relay_scoped TO relay_runtime WITH INHERIT FALSE;
GRANT relay_runtime TO CURRENT_USER WITH INHERIT FALSE;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS pending_until timestamptz;
CREATE TABLE IF NOT EXISTS recovery_codes (
 who uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
 digest text NOT NULL, PRIMARY KEY(who,digest)
);
GRANT SELECT,INSERT,DELETE ON recovery_codes TO relay_runtime;
CREATE INDEX IF NOT EXISTS session_owner ON sessions(who,expires);
-- "Subscribed to marketing emails" was a tick on the customer with no date. It becomes
-- a contact, which keeps when and where they agreed from now on.
INSERT INTO contacts(space,email,name,consent,source) SELECT space,lower(f_email),coalesce(f_name,''),now(),'Ticked before Relay kept dates' FROM customers WHERE record->>'marketing'='true' AND f_email LIKE '%@%' ON CONFLICT DO NOTHING;
UPDATE customers SET record=record-'marketing' WHERE record ? 'marketing';
-- A store's pages are made from its last reading for as long as its row in spaces is the same
-- (server/shelf.mjs). Saving a store changes that row. Whatever changes one of its lists by
-- itself, such as a statement typed by hand, gets a new version of the row from here.
CREATE OR REPLACE FUNCTION core_touch() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE spaces SET slug=slug WHERE id IN (SELECT space FROM changed);
 RETURN NULL;
END $$;
DO $$ DECLARE t text; op text; BEGIN
 FOREACH t IN ARRAY ARRAY['products','customers','orders','payments','inventory_movements','booking_lines','r_kits','r_rules','r_tasks','r_blocks','r_groups','r_coupons','r_rulesets','r_documents','r_templates','r_holds'] LOOP
  FOREACH op IN ARRAY ARRAY['insert','update','delete'] LOOP
   EXECUTE format('CREATE OR REPLACE TRIGGER %I AFTER %s ON %I REFERENCING %s TABLE AS changed FOR EACH STATEMENT WHEN (pg_trigger_depth()=0) EXECUTE FUNCTION core_touch()','touch_'||op,op,t,CASE op WHEN 'delete' THEN 'OLD' ELSE 'NEW' END);
  END LOOP;
 END LOOP;
END $$;
INSERT INTO core_version VALUES(1) ON CONFLICT DO NOTHING;COMMIT;
