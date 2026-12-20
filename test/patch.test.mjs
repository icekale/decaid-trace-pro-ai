import test from 'node:test'
import assert from 'node:assert/strict'
import { Gateway } from '../src/gateway.js'
import { Demo } from '../src/demo.js'
import { checkPlan, fingerprint, planOf, patchOf, mergePlan } from '../src/recipe.js'
import { deduct, setStockDevice, compactStock, stockOwner } from '../src/inventory.js'
import { detailsFor, profileUsage } from '../src/analysis.js'

test('scheduled idle accepts verified settings and start but still enforces GHC and scale',async()=>{
  const host = new Gateway('http://localhost',()=>{})
  const workflow = new Demo(()=>{}).workflow
  host.setWorkflow(workflow)
  const settings = {gatewayMode:'tracking',blockOnNoScale:true}
  Object.assign(host,{settings,info:{serialNumber:'A',GHC:false},online:true,state:'schedIdle',machineTime:performance.now()})
  const writes = []
  host.request=async(path,method,data)=>{
    if (method) writes.push(path)
    if (path==='settings') return Object.assign(settings,data)
    if (path==='machine/info') return host.info
    if (path==='workflow') return workflow
    if (path==='machine/state') return {state:{state:host.state},timestamp:new Date().toISOString()}
  }
  assert.equal(host.startBlock,'scale')
  host.latestScale=()=>({weight:0})
  host.info.GHC=true
  assert.equal(host.startBlock,'manual')
  host.info.GHC=false
  await host.saveSettings({...settings},{blockOnNoScale:false})
  await host.start(fingerprint(workflow))
  assert.deepEqual(writes,['settings','machine/state/espresso'])
})

test('a 20 mL/s flow limiter is accepted only on pressure stages of a Bengle',async()=>{
  const host = new Gateway('http://localhost',()=>{})
  const workflow = new Demo(()=>{}).workflow
  const [fill,hold] = workflow.profile.steps
  hold.limiter = {value:20,range:1}
  host.setWorkflow(workflow)
  Object.assign(host,{online:true,state:'idle',machineTime:performance.now()})
  host.latestScale=()=>({weight:0})
  const responses = {'machine/info':{serialNumber:'A',GHC:false,model:'Bengle'},settings:{gatewayMode:'tracking'}}
  host.request=async path=>responses[path]
  const load = async capabilities=>{
    responses['machine/capabilities'] = {capabilities}
    await host.loadInfo()
    return host.startBlock
  }
  assert.equal(await load([]),'profile')
  assert.equal(await load(['cupWarmer','integratedScale','stopAtWeight']),'')
  hold.limiter.value = 20.1
  assert.ok(checkPlan(planOf(workflow)))
  hold.limiter.value = 20
  fill.limiter = {value:13,range:1}
  assert.ok(checkPlan(planOf(workflow)))
  delete fill.limiter
  assert.equal(checkPlan(planOf(workflow)),'')
  host.request=async path=>{
    if (path==='machine/capabilities') throw Error('missing')
    return responses[path]
  }
  await host.loadInfo()
  assert.equal(host.startBlock,'profile')
})

test('presence heartbeats are throttled and only sent online for real interaction in foreground',()=>{
  const host = new Gateway('http://localhost',()=>{})
  const calls=[]
  host.request=async (...args)=>calls.push(args)
  host.heartbeat(true,true,0)
  host.online=true
  host.heartbeat(false,true,0)
  host.heartbeat(true,false,0)
  host.heartbeat(true,true,0)
  host.heartbeat(true,true,29999)
  host.state='sleeping'
  host.heartbeat(true,true,30000)
  assert.equal(calls.length,1)
  host.state='idle'
  host.heartbeat(true,true,30000)
  host.demo=true
  host.heartbeat(true,true,60000)
  assert.deepEqual(calls,[['machine/heartbeat','POST'],['machine/heartbeat','POST']])
})

test('merging a draft preserves disjoint edits and never silently replaces a changed profile',()=>{
  const original=new Demo(()=>{}).workflow
  const remote=structuredClone(original)
  const draft=planOf(original)
  draft.dose=19
  remote.context.grinderSetting='4.7'
  const merged=mergePlan(original,draft,remote)
  assert.equal(merged.context.grinderSetting,'4.7')
  assert.deepEqual(patchOf(remote,merged),{context:{targetDoseWeight:19}})
  remote.context.targetDoseWeight=21
  assert.equal(mergePlan(original,draft,remote),null)
  assert.equal(mergePlan(original,draft,remote,true).context.grinderSetting,'4.7')
  remote.profile.title='Different'
  assert.equal(mergePlan(original,draft,remote),null)
})

function inventory() {
  const data=new Map([['bean-batches/batch',{weightRemaining:168}]])
  const client=stockDevice=>({stockDevice,request:async(path,method='GET',body)=>{
    if (path==='plugins') return []
    if (path==='store/trace-pro?full=1') return Object.fromEntries([...data].map(([key,value])=>[key.split('/').pop(),value]))
    if (path==='store/trace-pro-archive') return [...data.keys()].filter(key=>key.startsWith(path+'/')).map(key=>key.split('/').pop())
    if (method==='DELETE') data.delete(path)
    else if (method!=='GET') data.set(path,structuredClone(body))
    return structuredClone(data.get(path)??null)
  }})
  return {data,client,shot:new Demo(()=>{}).shots[0]}
}

test('a stale empty marker from another client cannot debit a completed shot',async()=>{
  const {deduct:other}=await import('../src/inventory.js?second')
  const {data,client,shot}=inventory()
  const early=client('A')
  const late=client('A')
  const request=late.request
  let release,observed
  const paused=new Promise(resolve=>{release=resolve})
  const ready=new Promise(resolve=>{observed=resolve})
  late.request=async(path,...args)=>{
    const result=await request(path,...args)
    if (path==='store/trace-pro/dose-example' && !result) {observed();await paused}
    return result
  }
  const delayed=other(late,shot)
  await ready
  assert.equal(await deduct(early,shot),true)
  release()
  assert.equal(await delayed,false)
  assert.equal(data.get('bean-batches/batch').weightRemaining,150)
})

test('a missing stock key answered with 404 reads as empty',async()=>{
  const {data,client,shot}=inventory()
  const host=client('A')
  const request=host.request
  host.request=async(path,method='GET',body)=>{
    if (method==='GET' && path.startsWith('store/trace-pro/') && !data.has(path)) throw Object.assign(Error('Decaid 请求失败（404）'),{status:404})
    return request(path,method,body)
  }
  assert.equal(await stockOwner(host),'none')
  assert.equal(await deduct(host,shot,true),true)
  assert.equal(data.get('bean-batches/batch').weightRemaining,150)
  assert.equal(await stockOwner(host),'local')
  assert.equal(await deduct(host,shot,true),false)
  assert.equal(data.get('bean-batches/batch').weightRemaining,150)
})

test('stock ownership transfers explicitly and compacted markers still prevent a second debit',async()=>{
  const {data,client,shot}=inventory()
  const a=client('A'), b=client('B')
  await setStockDevice(a,true)
  await assert.rejects(deduct(b,shot))
  await setStockDevice(b,true)
  await assert.rejects(deduct(a,shot))
  assert.equal(await deduct(b,shot),true)
  data.set('store/trace-pro/dose-incomplete',{token:'uncertain'})
  await compactStock(b,Date.now()+100*86400000)
  assert.equal(data.has('store/trace-pro/dose-example'),false)
  assert.equal(data.has('store/trace-pro/dose-incomplete'),true)
  assert.equal(await deduct(b,shot),false)
  assert.equal(data.get('bean-batches/batch').weightRemaining,150)
})

test('summary cache excludes curves, invalidates by updatedAt and stays scoped to the host',async()=>{
  const record=new Demo(()=>{}).shots[0]
  const row={...record,measurements:undefined,updatedAt:'1'}
  let calls=0
  const host={request:async()=>{calls++;return {...record,updatedAt:row.updatedAt}}}
  const read=target=>detailsFor(target,[row],()=>true,value=>{
    assert.equal(value.stats.netWeight,36)
    assert.equal(value.stats.net,undefined)
    assert.equal(value.points,undefined)
    assert.equal(value.record.measurements,undefined)
  })
  await read(host)
  await read(host)
  assert.equal(calls,1)
  row.updatedAt='2'
  await read(host)
  await read({...host})
  assert.equal(calls,3)
})

test('batched shot summaries match IDs in any order, retry omissions and reuse fresh summaries',async()=>{
  const sample=new Demo(()=>{}).shots[0]
  const rows=['a+b','b/c','deleted','missing','e'].map(id=>({id,updatedAt:'1'}))
  const calls=[]
  const record=id=>({...sample,id,updatedAt:'1'})
  const host={request:async path=>{
    calls.push(path)
    if (path==='shots/deleted') throw Error('deleted')
    if (path==='shots/missing') return record('missing')
    const ids=new URL(path,'http://host/').searchParams.getAll('ids')
    return ids.filter(id=>!['deleted','missing'].includes(id)).reverse().map(record)
  }}
  const results=[]
  const read=()=>detailsFor(host,rows,()=>true,(value,i)=>{results[i]=value?.record.id ?? null})
  await read()
  assert.deepEqual(results,['a+b','b/c',null,'missing','e'])
  assert.equal(calls.length,3)
  calls.length=0
  await read()
  assert.deepEqual(calls,['shots/deleted'])
})

test('old hosts fall back to single shots and closing the panel cancels queued work',async()=>{
  const sample=new Demo(()=>{}).shots[0]
  const rows=Array.from({length:30},(_,i)=>({id:String(i)}))
  const calls=[]
  const host={request:async path=>{
    calls.push(path)
    if (path.startsWith('shots?')) return {items:rows}
    return {...sample,id:path.slice(6)}
  }}
  const results=[]
  await detailsFor(host,rows,()=>true,(shot,i)=>{results[i]=shot.record.id})
  assert.deepEqual(results,rows.map(row=>row.id))
  calls.length=0
  await detailsFor(host,rows.slice(0,5),()=>true,()=>{})
  assert.equal(calls.length,5)
  let active=true
  calls.length=0
  const panel={request:async path=>{active=false;return host.request(path)}}
  await detailsFor(panel,rows,()=>active,()=>assert.fail('closed panel'))
  assert.equal(calls.length,1)
})

test('profile counts reuse old pages and include a newly saved shot',async()=>{
  const rows=Array.from({length:201},(_,i)=>({id:String(i),workflow:{profileHash:'p'}}))
  let reads=0
  const host={request:async path=>{
    reads++
    const offset=Number(new URL(path,'http://host/').searchParams.get('offset'))
    return {items:rows.slice(offset,offset+100),total:rows.length}
  }}
  const count=async()=> (await profileUsage(host,()=>true)).get('p').count
  assert.equal(await count(),201)
  rows.unshift({id:'new',workflow:{profileHash:'p'}})
  assert.equal(await count(),202)
  assert.equal(reads,4)
})
