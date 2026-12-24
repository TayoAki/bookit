import {charge,cleanPlan,endless} from './app/pricing.js'
import assert from 'node:assert/strict'
const o={start:"2026-12-19",end:"2026-12-21"}
const check=(raw,expected,period=o,basis="Daily")=>assert.equal(charge({qty:1,basis,rate:10000,plan:cleanPlan(raw,basis)},period),expected)
const sat={days:[6],weekly:true,pct:20,mode:"Overlap"}
check({rules:[sat]},22000)
check({skip:[6]},10000)
check({skip:[0,6]},0)
check({rules:[sat,{...sat,compound:true}]},24200)
check({rules:[sat,{...sat,compound:false}]},24000)
check({rules:[{...sat,lower:49}]},20000)
check({rules:[{...sat,upper:47}]},20000)
const interval={start:o.start,end:o.start,mode:"Within",pct:-25}
check({rules:[interval]},15000)
check({rules:[{...interval,mode:"Spans"}]},20000)
check({rules:[{...interval,end:"2026-12-22",mode:"Spans"}]},15000)
const timed={...o,timed:true,fromTime:"18:30",toTime:"10:00"}
check({pickupFree:"18:00",returnFree:"11:00"},10000,timed)
check({pickupFull:"19:00",returnFull:"09:00"},30000,timed)
assert.throws(()=>cleanPlan({tiers:[{count:0,amount:5,unit:"Days"}]},"Tiered"))
// Longer than the last tier for nothing more has to be said.
const week={tiers:[{count:1,unit:"Weeks",amount:5000}],extra:{count:1,unit:"Days",amount:0}}
assert.throws(()=>cleanPlan(week,"Tiered"),/longer than the last tier/)
assert.equal(cleanPlan({...week,extra:{...week.extra,free:true}},"Tiered").extra.free,true)
const paid={...week,extra:{count:1,unit:"Days",amount:700}}
assert.equal(cleanPlan({...paid,extra:{...paid.extra,free:true}},"Tiered").extra.free,undefined)
assert.deepEqual([week,paid].map((plan)=>endless({basis:"Tiered",plan})),[true,false])
console.log("18 weekday, cut-off, compounding, bounds, containment and validation assertions passed")
