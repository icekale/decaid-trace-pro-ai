import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Demo } from '../src/demo.js'
import { analyze } from '../src/analysis.js'
import { brewFacts, tastingLog } from '../src/espresso.js'
import { dialMemory, nextSetting, plannedMill, snapshot, sameSetup, recommendation, dialHistory, eligible, matchKey } from '../src/memory.js'

function storage() {
  const items=new Map()
  return {getItem:key=>items.get(key),setItem:(key,value)=>items.set(key,value),removeItem:key=>items.delete(key)}
}
const ultra={name:'Ultra',burr:'98LS',zero:'1',kind:'variable',setting:'4.20',step:'0.10',rpm:'900',direction:'smaller'}

test('grinders keep precise scales, independent selections, calibration epochs and anonymous guest notes',()=>{
  const disk=storage()
  const memory=dialMemory({},disk)
  const mill=memory.saveMill(ultra)
  assert.equal(nextSetting(mill,'finer'),'4.10')
  assert.equal(nextSetting({...mill,setting:'21',step:'1'},'finer'),'20')
  assert.equal(nextSetting({...mill,setting:'0.1',step:'0.1'},'finer'),'0.0')
  assert.equal(nextSetting({...mill,setting:'4B'},'finer'),null)
  assert.equal(nextSetting({...mill,direction:'larger'},'finer'),'4.30')
  const hand=memory.saveMill({...ultra,name:'Hand',kind:'hand',setting:'2.4'})
  assert.equal(hand.rpm,'')
  memory.selectMill(mill.id)
  memory.selectPerson('guest')
  memory.selectMill(hand.id)
  const wife=memory.addPerson('B')
  assert.equal(memory.current().person.id,wife.id)
  memory.selectPerson('self')
  assert.equal(memory.current().mill.setting,'4.20')
  const updated=memory.saveMill({...mill,setting:'4.10'})
  assert.equal(updated.key,mill.key)
  const changed=memory.saveMill({...updated,zero:'2'})
  assert.notEqual(changed.key,mill.key)
  assert.notEqual(memory.saveMill({...changed,zero:'1'}).key,mill.key)
  assert.equal(dialMemory({},disk).current().mill.setting,'4.10')
  assert.equal(dialMemory({demo:true},disk).current().mill,undefined)
  assert.throws(()=>memory.saveMill({...changed,step:'-1'}))
  assert.throws(()=>memory.saveMill({...changed,rpm:'0'}))
})

test('planned settings never masquerade as actual settings and frozen profiles survive changes',()=>{
  const mem=dialMemory({demo:true})
  const mill=mem.saveMill(ultra)
  const row=new Demo(()=>{}).shots[0]
  const log=tastingLog({demo:true})
  const plan=snapshot(mem.current())
  log.save(row,plan,{})
  assert.equal(log.read(row).grind,undefined)
  assert.equal(log.read(row).rpm,undefined)
  assert.equal(log.read(row).plannedGrind,'4.20')
  mem.saveMill({...mill,burr:'other',setting:'24'})
  assert.equal(log.read(row).millKey,mill.key)
  assert.equal(log.read(row).plannedRpm,'900')
  assert.ok(!sameSetup(row,plan,row,snapshot(mem.current())))
  assert.ok(!sameSetup(row,plan,row,{...plan,drinker:'guest'}))
  assert.ok(!sameSetup(row,plan,row,{...plan,bag:'other',millKey:'else'}))
  const other=structuredClone(row)
  other.workflow.context.beanBatchId='x'
  assert.ok(!sameSetup(row,plan,other,plan))
  other.workflow=structuredClone(row.workflow)
  other.workflow.profile.steps[0].temperature++
  assert.ok(!sameSetup(row,plan,other,plan))
  assert.notEqual(matchKey(row,plan),matchKey(other,plan))
})

test('cross-day history favors confirmed happy shots, skips changed scales, crossed setups and future shots',async()=>{
  const demo=new Demo(()=>{})
  demo.online=true
  const log=tastingLog(demo)
  const mem=dialMemory(demo)
  mem.saveMill(ultra)
  const state=mem.current()
  const base={...snapshot(state),grind:'4.20',rpm:'900',taste:'repeat'}
  const source=demo.shots[0]
  demo.shots=[]
  function add(id,values,patch=()=>{}) {
    const row=structuredClone(source)
    row.id=id
    row.timestamp=new Date(Date.parse(source.timestamp)-demo.shots.length*86400000).toISOString()
    patch(row)
    demo.shots.push(row)
    log.save(row,{...base,...values},{})
  }
  add('latest',{taste:'ok',next:'try again'})
  add('guest',{drinker:'guest'})
  add('different',{millKey:'old'})
  add('failed',{excluded:'failed'})
  add('bad',{},shot=>{for (const m of shot.measurements.slice(-40)) m.scale.weight=0})
  add('previous',{taste:'ok'})
  add('favorite',{})
  add('old',{})
  const load=async(id='')=>dialHistory(demo,log,state,{workflow:source.workflow,id,signal:new AbortController().signal})
  const result=await load()
  assert.equal(result.current.record.id,'latest')
  assert.equal(result.reference.record.id,'favorite')
  assert.equal(result.previous.record.id,'previous')
  assert.equal(result.rows.some(row=>row.record.id==='guest'),false)
  assert.equal((await load('favorite')).reference.record.id,'old')
  const latest=demo.shots[0]
  log.save(latest,{...base,excluded:'failed'},log.read(latest))
  assert.equal((await load()).current.record.id,'previous')
  const interrupted=await dialHistory(demo,log,state,{workflow:source.workflow,latest:true,signal:new AbortController().signal})
  assert.equal(interrupted.current.record.id,'latest')
  mem.preferences({cadence:'testing',goal:'sweet',bag:''})
  const consecutive=await dialHistory(demo,log,mem.current(),{workflow:source.workflow,signal:new AbortController().signal})
  assert.equal(consecutive.reference.record.id,'favorite')
  log.save(latest,{...base,taste:'ok'},log.read(latest))
  const testing=await dialHistory(demo,log,mem.current(),{workflow:source.workflow,signal:new AbortController().signal})
  assert.equal(testing.reference.record.id,'previous')
  const failed=await load('failed')
  assert.equal(failed.current.record.id,'failed')
  assert.equal(failed.reference,null)
  assert.ok(!eligible(brewFacts(analyze(demo.shots[4])),{}))
  const controller=new AbortController()
  controller.abort()
  assert.equal(await dialHistory(demo,log,state,{workflow:source.workflow,signal:controller.signal}),null)
})

test('a single fast shot or an unconfirmed RPM cannot justify a grind change',()=>{
  const record=new Demo(()=>{}).shots[0]
  const shot=analyze(record)
  const facts={...brewFacts(shot),family:'classic',stop:'targetWeight',phaseStart:7,duration:31,windows:[{pump:'pressure',phase:3,from:8,to:11,pressure:9,inlet:1.6,outlet:1.3,target:9,temperature:93}]}
  const note={drinker:'self',mill:'Ultra',millKey:'a',direction:'smaller',grind:'4.1',rpm:'900',taste:'repeat'}
  const ref={record,shot,facts,note}
  const current={record:{...record,id:'next',timestamp:new Date(Date.parse(record.timestamp)+60000).toISOString()},shot,facts:{...facts,duration:23,windows:[{...facts.windows[0],pressure:8.99,inlet:2.2,outlet:1.9}]},note:{...note,speed:'fast',taste:'adjust',grind:'4.2'}}
  assert.equal(recommendation(current,ref).setting,'4.1')
  const asGuest=row=>({...row,note:{...row.note,drinker:'guest'}})
  assert.ok(!recommendation(asGuest(current),asGuest(ref)).setting)
  assert.ok(!recommendation(current,null).setting)
  assert.ok(!recommendation(current,{...ref,record:current.record}).setting)
  assert.ok(!recommendation(current,{...ref,record:{...record,timestamp:'2100-01-01'}}).setting)
  for (const fields of [{rpm:''},{rpm:'1200'},{drinker:'guest'},{millKey:'b'},{excluded:'test'},{taste:'ok'},{grind:'4B'}]) {
    assert.ok(!recommendation({...current,note:{...current.note,...fields}},ref).setting)
  }
  assert.ok(!recommendation({...current,facts:{...current.facts,windows:[]}},ref).setting)
  assert.ok(!recommendation({...current,facts:{...current.facts,stop:'appStop'}},ref).setting)
  assert.ok(!recommendation({...current,facts:{...current.facts,windows:[{...current.facts.windows[0],nearLimit:true}]}},ref).setting)
})

test('plans follow the person, grinder, recipe and batch, including after a restart',()=>{
  const disk=storage()
  const mem=dialMemory({},disk)
  const mill=mem.saveMill(ultra)
  const {workflow}=new Demo(()=>{})
  mem.plan(workflow,'4.10','850')
  const restored=dialMemory({},disk)
  const planned=()=>plannedMill(workflow,restored.current())
  assert.equal(planned().setting,'4.10')
  restored.selectPerson('guest')
  restored.selectMill(mill.id)
  assert.equal(planned().setting,'4.20')
  restored.selectPerson('self')
  assert.equal(planned().rpm,'850')
  const other=structuredClone(workflow)
  other.context.beanBatchId='other'
  assert.equal(plannedMill(other,restored.current()).setting,'4.20')
  other.context.beanBatchId=workflow.context.beanBatchId
  other.profile.steps[0].temperature++
  assert.equal(plannedMill(other,restored.current()).rpm,'900')
  restored.saveMill({...mill,zero:'2'})
  assert.equal(planned().setting,'4.20')
  assert.throws(()=>mem.plan(workflow,'4.00','850'))
})

test('history lists metadata only and handles a failing index for an explicit shot',async()=>{
  const host=new Demo(()=>{})
  host.online=true
  const log=tastingLog(host)
  const state=dialMemory(host).current()
  const opts={workflow:host.workflow,signal:new AbortController().signal}
  const request=host.request.bind(host)
  let requests=0
  host.request=(path,...args)=>{requests++;return request(path,...args)}
  const page=await dialHistory(host,log,state,{...opts,listOnly:true,limit:1})
  assert.ok(page.more)
  assert.equal(requests,1)
  host.request=(path,...args)=>{
    if(path.startsWith('shots?')) throw Error('index offline')
    return request(path,...args)
  }
  const result=await dialHistory(host,log,state,{...opts,id:host.shots[0].id})
  assert.equal(result.current.record.id,host.shots[0].id)
  assert.match(result.error.message,/offline/)
  assert.equal(result.reference,null)
})

test('large discrepancy between saved yield and the last scale sample goes to review',()=>{
  const record=new Demo(()=>{}).shots[0]
  const settled=record.annotations.actualYield
  record.annotations.actualYield=settled+2.9
  assert.ok(eligible(brewFacts(analyze(record)),{}))
  record.annotations.actualYield=settled+9.1
  const facts=brewFacts(analyze(record))
  assert.equal(facts.scaleIssue,true)
  assert.equal(eligible(facts,{}),false)
  assert.equal(facts.weight,settled+9.1)
})
