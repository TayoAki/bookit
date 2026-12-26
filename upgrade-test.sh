#!/bin/bash
# The SQL files on a database that an earlier version made and filled: applied twice, every
# value that was there stays, and both the earlier and the new code can sign staff in.
# UPGRADE_DUMP=<file> tries a dump (pg_dump -Fc) of a real database instead of the samples.
set -euo pipefail
cd "$(dirname "$0")"
source envtest.sh
test -z "${DATABASE_URL:-}"
from=${UPGRADE_FROM:-a15d017}
files="schema commerce core recover desktop-role"
if ! git cat-file -e "$from:server/schema.sql" 2>/dev/null;then
 echo "SKIPPED the upgrade test: commit $from is not in this copy of the repository";exit 0
fi
export PGDATABASE=relayupgradetest PGOPTIONS='-c client_min_messages=warning'
dir=$(mktemp -d)
trap 'rm -rf "$dir";dropdb --if-exists relayupgradetest' EXIT
dropdb --if-exists relayupgradetest;createdb relayupgradetest
run(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
new(){ for f in $files;do run -f "server/$f.sql" >/dev/null;done; }

# An empty database first, twice.
new;new
dropdb relayupgradetest;createdb relayupgradetest

if [ -n "${UPGRADE_DUMP:-}" ];then pg_restore --no-owner -d relayupgradetest "$UPGRADE_DUMP"
else
 for f in $files;do git show "$from:server/$f.sql" >"$dir/$f.sql";run -f "$dir/$f.sql" >/dev/null;done
 run <<'SQL'
insert into spaces(id,slug,domain,config,emails,data) select ('00000000-0000-0000-0000-00000000000'||n)::uuid,'upgrade-'||n,'rent'||n||'.example.com',
 jsonb_build_object('live',jsonb_build_object('logo','10000000-0000-0000-0000-00000000000'||n)),'{"reply":"hello@example.com"}',
 '{"rev":3,"settings":{"name":"Upgrade","accounts":"Off","areas":[{"name":"Near","codes":["337"],"fee":2500,"minimum":0}],"question":"Which surface?"},
 "products":[{"id":1,"name":"Tent","visible":true,"photo":"data:image/png;base64,AAAA","log":[{"qty":4}]},{"id":2,"name":"Chair","visible":false}],
 "people":[{"id":1,"name":"Pat","email":"pat@example.com"}],
 "orders":[{"id":1024,"c":1,"lines":[{"id":1,"qty":1,"rate":9000}],"status":"Reserved","start":"2027-01-01","end":"2027-01-02","zip":"33701","payKeys":["0123456789abcdef"],"pays":[{"amount":500}]}]}'::jsonb from generate_series(1,2) n;
update spaces set prefs='{"account":"acct_upgrade","ready":true}' where slug='upgrade-1';
insert into staff(id,email,digest) values('20000000-0000-0000-0000-000000000001','owner@example.com','x'),('20000000-0000-0000-0000-000000000002','crew@example.com','x');
insert into roles(space,who,kind) values('00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Owner'),('00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','Crew');
insert into sessions(token,who,space) values('owner','20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001'),('crew','20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001');
insert into media(id,space,mime,src) select ('10000000-0000-0000-0000-00000000000'||n)::uuid,('00000000-0000-0000-0000-00000000000'||n)::uuid,'image/png','\x01' from generate_series(1,2) n;
insert into media(id,space,mime,object_key,bytes) values('10000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000001','application/pdf','store/contract',10);
insert into contacts(space,email,name,consent) values('00000000-0000-0000-0000-000000000001','pat@example.com','Pat',now());
-- Where the earlier version keeps the addresses of stores apart already, as it would have done it.
do $$ begin if to_regclass('store_domains') is not null then
 insert into store_domains(space,host,proof,state) select id,lower(domain),now(),'cert' from spaces where domain is not null;end if;end $$;
insert into jobs(id,space,recipient,subject,body,kind,booking) values('a','00000000-0000-0000-0000-000000000001','pat@example.com','Hello','Hello','reserved',1024);
SQL
fi
# Every table with the columns it has now, so that the same values can be read afterwards.
run -At -o "$dir/values.sql" <<'SQL'
select format('select %L,count(*),md5(coalesce(string_agg(x::text,chr(10) order by x::text),'''')) from (select %s from %I) x;',table_name,string_agg(quote_ident(column_name),',' order by ordinal_position),table_name)
from information_schema.columns join information_schema.tables using(table_schema,table_name) where table_schema='public' and table_type='BASE TABLE'
 -- When a page has to read its lists again: the SQL files renew that each time.
 and not (table_name='spaces' and column_name in ('lists','stamp')) group by table_name order by table_name;
select 'select ''the app''''s document'',count(*),md5(string_agg(core_load(id,data)::text,chr(10) order by id)) from spaces;';
SQL
run -At -f "$dir/values.sql" >"$dir/before"
# The new files on tables that were not upgraded: /health says so, and the worker says it and
# leaves everything alone.
health(){ node --input-type=module -e "const {GET}=await import('./app/health/route.js');const r=await GET();console.log(r.status,await r.text());process.exit()" 2>"$dir/said"; }
round(){ env NODE_NO_WARNINGS=1 "$@" node server/worker.mjs --once 2>&1; }
if [ -z "${UPGRADE_DUMP:-}" ];then
 test "$(health)" = '503 {"database":true,"tables":"outdated"}'
 grep -q 'SQL files of this version were not applied.*Missing: ' "$dir/said"
 refuses(){
  if round RELAY_BACKUPS="$dir/early" >"$dir/said";then echo "The worker went on with old tables";exit 1;fi
  grep -q 'needs attention The SQL files of this version were not applied.*Missing: ' "$dir/said"
  if grep 'failed\|rror' "$dir/said";then exit 1;fi
 }
 refuses
 # A database from before customer emails lacks this too, and the worker's first question needs it.
 run -c 'alter table jobs rename state to gone';refuses;run -c 'alter table jobs rename gone to state'
 test ! -e "$dir/early"
 run -At -f "$dir/values.sql" | diff "$dir/before" -
fi
new;new
run -At -f "$dir/values.sql" >"$dir/after"
diff "$dir/before" "$dir/after"
if [ -z "${UPGRADE_DUMP:-}" ];then
 # A store that took cards with Stripe still does, and one that took none takes none.
 run -Atc "select prefs from spaces order by slug" | NODE_NO_WARNINGS=1 node --input-type=module -e 'import {cardsNow} from "./app/cards.js";import {readFileSync} from "node:fs";
 const now=readFileSync(0,"utf8").trim().split("\n").map(v=>cardsNow(JSON.parse(v)));if(now.join()!=="stripe,")throw Error("Who takes the cards changed: "+now)'
fi
# The query behind every staff request, as the earlier version has it and as it is now.
query(){ sed -n 's/^ *"\(select s\.who,s\.space.*\)",$/\1/p'; }
git show "$from:server/db.mjs" | query >"$dir/earlier";query <server/db.mjs >"$dir/now"
for v in earlier now;do
 test -s "$dir/$v"
 test "$(run -At -c "prepare signed(text) as $(cat "$dir/$v")" -c "execute signed('$(run -Atc 'select token from sessions join roles using(space,who) where expires>now() order by kind desc limit 1')')" | grep -c '|')" = 1
done
if [ -z "${UPGRADE_DUMP:-}" ];then
 run <<'SQL' >/dev/null
create function expect(ok boolean,what text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Upgrade: %',what;end if;end $$;
select expect((select count(*)=3 from media where purpose='brand' and booking is null),'the files a store already has are its brand');
select expect((select array_agg(host||' '||d.state order by host)=array['rent1.example.com cert','rent2.example.com cert'] from store_domains d join spaces s on s.id=space and domain=host where proof is not null),'a store keeps the address it already proved');
insert into media(space,purpose,booking,kind,object_key) values('00000000-0000-0000-0000-000000000001','order',1024,'setup','store/setup');
begin;
select set_config('relay.space','00000000-0000-0000-0000-000000000001',true);
set local role relay_scoped;
update spaces set data=jsonb_set(core_load(id,data),'{rev}','4');
commit;
select expect((select count(*)=1 from media where booking=1024),'saving the store keeps the files of its orders');
begin;
update spaces set data=jsonb_set(core_load(id,data),'{orders}','[]') where slug='upgrade-1';
commit;
select expect((select count(*)=0 from media where booking=1024),'an order that goes takes its files with it');
select expect((select array_agg(key)=array['store/setup'] from media_trash),'and the worker is told to delete them');
select expect((select count(*)=2 from roles where crew is null),'everyone still sees every crew''s jobs');
select expect((select count(*)=0 from square_pages),'nothing of Square is there');
-- As it was while an address could have one cart.
alter table carts drop constraint if exists carts_space_email_key,add constraint carts_space_email_key unique(space,email);
insert into carts(space,id,email,cart) values('00000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','pat@example.com','{"lines":[]}');
SQL
 new;new
 run <<'SQL' >/dev/null
insert into carts(space,id,email,cart) values('00000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','pat@example.com','{"lines":[]}');
select expect((select count(*)=2 from carts where email='pat@example.com'),'an address keeps the cart it has and can have another');
delete from sessions;delete from roles;
delete from media where space='00000000-0000-0000-0000-000000000001';
select expect((select count(*)=2 from media_trash),'only files in S3 are put in the trash');
truncate spaces cascade;
SQL
 # A round on the upgraded tables, with a pg_dump that fails.
 mkdir "$dir/bin"
 printf '#!/bin/sh\necho half >"$4"\necho "pg_dump: error: server does not support SSL" >&2\nexit 1\n' >"$dir/bin/pg_dump"
 chmod +x "$dir/bin/pg_dump"
 round PATH="$dir/bin:$PATH" RELAY_BACKUPS="$dir/dumps" >"$dir/said"
 grep -q 'needs attention PostgreSQL backup failed: pg_dump: error: server does not support SSL' "$dir/said"
 test -z "$(ls "$dir/dumps")"
 round RELAY_BACKUPS="$dir/after/dumps" >"$dir/said"
 grep -q 'needs attention PostgreSQL backup failed: ENOTDIR' "$dir/said"
 round RELAY_BACKUPS="$dir/dumps" >"$dir/said"
 if grep 'needs attention' "$dir/said";then exit 1;fi
 test "$(ls "$dir/dumps" | wc -l | tr -d ' ')" = 1
 health | grep -q '"tables":"ok","worker":true'
fi
echo "Upgrade from $from: $(wc -l <"$dir/before" | tr -d ' ') tables and documents unchanged after applying the SQL twice"
