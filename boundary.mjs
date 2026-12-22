import {pool,tx,one} from "./server/db.mjs"
import {scope} from "./server/commercial.mjs"
import assert from 'node:assert/strict'
if(process.env.PGDATABASE!=='relaycoretest'||process.env.DATABASE_URL)throw Error('Use test database')
const {rows:[a,b]}=await pool.query("select id from spaces where jsonb_array_length(core_load(id,data)->'products')>0 limit 2")
await tx(async c=>{
await scope(c,a.id)
for(const table of ['spaces','products','orders','customers','inventory_movements','payments','media','jobs','support','invoices','clients','membership','visitors','maildetail','messages','booking_lines','contacts',...['kits','rules','tasks','blocks','groups','coupons','rulesets','documents','templates','holds'].map(k=>'r_'+k)]){
 const field=table==='spaces'?'id':'space'
 assert.equal((await c.query('select * from '+table+' where '+field+'<>$1',[a.id])).rowCount,0)
}
assert.equal((await c.query('update spaces set data=data where id=$1',[b.id])).rowCount,0)
assert.equal((await c.query("select * from spaces")).rowCount,1)
console.log("Scoped PostgreSQL role blocked foreign rows in 27 tables and a cross-business update")
})
await pool.end()
