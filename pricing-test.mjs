import {charge,cleanPlan} from './app/pricing.js'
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
console.log("13 weekday, cut-off, compounding, bounds, containment and validation assertions passed")
