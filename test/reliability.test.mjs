import test from 'node:test'
import assert from 'node:assert/strict'
import { Gateway } from '../src/gateway.js'
import { Demo } from '../src/demo.js'
import { localizedError } from '../src/i18n.js'
import { fingerprint, patchOf, planOf } from '../src/recipe.js'
import { Recorder, recordedPoints, recordedShot, summary } from '../src/session.js'
import * as graph from '../src/graph.js'

function connected(state='espresso') {
  const host = new Gateway('http://localhost', () => {})
  Object.assign(host, {online:true, state, machineTime:performance.now(), machineId:'machine-a', info:{serialNumber:'A'}})
  return host
}

test('stop remains available for stalled or reconnecting snapshots and a pending start', async () => {
  for (const mode of ['stale','retry','starting','cleaning','descaling','steamRinse','airPurge']) {
    const host = connected()
    if (mode === 'stale') host.machineTime -= 3500
    else if (mode === 'retry') host.forgetMachine()
    else if (mode === 'starting') Object.assign(host,{state:'idle',pending:'start'})
    else host.state = mode
    const writes = []
    host.request = async (path,method) => {
      if (method === 'PUT') writes.push(path)
      if (path === 'machine/info') return {serialNumber:'A'}
    }
    assert.ok(host.canStop, mode)
    await host.stop()
    await assert.rejects(host.stop())
    assert.deepEqual(writes,['machine/state/idle'])
  }
})

test('a replacement machine never receives a stale stop request', async () => {
  const host = connected()
  host.forgetMachine()
  const writes = []
  host.request = async (path,method) => {
    if (method === 'PUT') writes.push(path)
    return {serialNumber:'B'}
  }
  await assert.rejects(host.stop())
  assert.deepEqual(writes,[])
  assert.equal(host.canStop,true)
})

test('a missing history target leaves current yield intact while explicit zero turns it off', () => {
  const current = {profile:{steps:[]},context:{targetYield:36,targetDoseWeight:18}}
  const past = planOf({profile:current.profile})
  assert.deepEqual(patchOf(current,past),{})
  past.weight = 0
  assert.deepEqual(patchOf(current,past),{context:{targetYield:0}})
})

test('validation and superseded writes are distinct from uncertain writes', async t => {
  const host = connected('idle')
  host.loadWorkflow = () => {}
  for (const status of [400,409,503]) {
    const fn = t.mock.method(globalThis,'fetch',async () => new Response('{}',{status}))
    const error = await host.writeWorkflow({}).catch(e=>e)
    assert.equal(error.status,status)
    assert.equal(Boolean(error.writeUnconfirmed),status === 503)
    fn.mock.restore()
  }
})

test('a workflow write is confirmed only when the normalized response carries every requested value', async t => {
  const host = connected('idle')
  host.loadWorkflow = () => {}
  const step = {name:'Hold',pump:'pressure',pressure:'9.0',seconds:30,temperature:93.5,sensor:'coffee',transition:'fast',volume:0}
  const patch = {profile:{title:'Lever',beverage_type:'espresso',steps:[step]},context:{targetYield:42,beanBatchId:null}}
  const saved = {id:'w',profile:{version:null,title:'Lever',notes:'',beverage_type:'espresso',steps:[{...step,pressure:9,exit:null,limiter:null,weight:null}]},context:{targetYield:42,targetDoseWeight:18}}
  const respond = body => t.mock.method(globalThis,'fetch',async () => Response.json(body))
  let fn = respond(saved)
  assert.deepEqual(await host.writeWorkflow(patch),saved)
  fn.mock.restore()
  const variants = [
    {...saved,context:{targetYield:36,targetDoseWeight:18}},
    {...saved,context:{targetYield:42,beanBatchId:'old'}},
    {...saved,profile:{...saved.profile,steps:[{...saved.profile.steps[0],pressure:6}]}},
    {...saved,profile:{...saved.profile,steps:[saved.profile.steps[0],saved.profile.steps[0]]}}
  ]
  for (const variant of variants) {
    fn = respond(variant)
    const error = await host.writeWorkflow(patch).catch(e=>e)
    assert.equal(error.writeUnconfirmed,true)
    fn.mock.restore()
  }
})

const stamp = index => new Date(1700000000000 + index*100).toISOString()
function samples(weights) {
  return weights.map((weight,i)=>({
    machine:{state:{state:'espresso',substate:i<50?'preinfusion':'pouring'},timestamp:stamp(i),profileFrame:i<50?0:1},
    scale:weight == null ? null : {timestamp:stamp(i),weight}
  }))
}

const readings = fn => Array.from({length:150},(_,i)=>fn(i) + Math.max(0,i-50)*.4)
const stats = weights => summary(recordedPoints({measurements:samples(weights)}))

test('replace a cup before flow, including a lighter, heavier or late cup, and recover from one missing reading', () => {
  for (const cup of [80,120,200,-100]) {
    const weights = readings(i=>i<20?120:i<25?0:cup)
    weights[40] = null
    const result = stats(weights)
    assert.equal(result.first,5.1)
    assert.equal(result.netWeight.toFixed(1),'39.6')
    assert.equal(result.average.toFixed(2),'4.04')
  }
  assert.equal(stats(readings(i=>i<5?0:300)).first,5.1)
})

test('a mid-flow cup change or lost baseline never reports gross mass as net yield', () => {
  for (const change of [100,-100]) {
    const weights = readings(i=>i<80?0:change)
    const result = stats(weights)
    assert.equal(result.first,5.1)
    assert.equal(result.netWeight,null)
    assert.equal(result.average,null)
    assert.ok(result.issue)
    assert.equal(summary(recordedPoints({measurements:samples(weights)}),39.6).netWeight,39.6)
  }
  assert.equal(stats([120,121,122,123]).netWeight,null)
})

test('stable post-stop drips update net mass without changing shot time or overriding a saved yield', () => {
  const recorder = new Recorder()
  for (const {machine,scale} of samples(readings(()=>120))) recorder.receive(machine,null,scale)
  recorder.shotId='shot'
  recorder.receive({state:{state:'idle'},timestamp:stamp(150)},null,null)
  for(let i=150;i<=169;i++) recorder.settle({weight:160.4,timestamp:stamp(i)})
  assert.equal(recorder.finalMass.toFixed(1),'40.4')
  assert.equal(recorder.points.at(-1).time,14.9)
  recorder.saved({id:'shot',annotations:{actualYield:40.6}})
  recorder.settle({weight:167,timestamp:stamp(170)})
  assert.equal(recorder.finalMass,40.6)
})

test('overlapping 44px handles select the nearest center', () => {
  const nodes = [[115,212],[130,204]].map(([x,y])=>({getBoundingClientRect:()=>({left:x-22,top:y-22,width:44,height:44})}))
  assert.equal(graph.nearestNode(nodes,115,212),0)
  assert.equal(graph.nearestNode(nodes,128,207),1)
})


test('Decaid backup round-trips bookmarks and rejects malformed values before replacing them', async () => {
  const { saveBookmarks, loadBookmarks } = await import('../src/preferences.js')
  let saved
  const host = {request:async (path,method,value)=>{
    assert.equal(path,'store/trace-pro-ai/bookmarks')
    if (method === 'POST') saved = structuredClone(value)
    return saved
  }}
  const data = {library:{pins:[{id:'lever',title:'Lever'},null,null,null,null],stars:['lever'],recent:[]},best:[['bean','shot']]}
  await saveBookmarks(host,data)
  assert.deepEqual(await loadBookmarks(host),data)
  saved.best = [['bean',{}]]
  await assert.rejects(loadBookmarks(host))
  await assert.rejects(saveBookmarks({...host,demo:true},data))
})

test('late callbacks from disconnected sockets cannot acknowledge a stop', async t => {
  const host = connected()
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  host.subscribe('machine','machine/snapshot')
  const socket = host.links.get('machine').socket
  host.disconnect()
  host.pending = 'stop'
  socket.onmessage({data:JSON.stringify({state:{state:'idle'},timestamp:stamp(1)})})
  assert.equal(host.pending,'stop')
})

test('a transient shot read failure retries once and loads only the requested shot', async t => {
  const host = connected('idle')
  const events = []
  let reads = 0
  host.notify = kind=>events.push(kind)
  host.request = async () => {
    if (++reads === 1) throw Error('unavailable')
    return {id:'one'}
  }
  t.mock.timers.enable({apis:['setTimeout']})
  host.loadRecord(host.epoch,'one')
  t.mock.timers.tick(480)
  await Promise.resolve()
  t.mock.timers.tick(1250)
  await Promise.resolve()
  assert.deepEqual(events,['saved'])
})


test('stop confirmation waits for a subsequent idle snapshot and reports the finalize reason', async t => {
  const host = connected()
  const events = []
  host.notify = event => events.push(event)
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  host.subscribe('machine','machine/snapshot')
  const frame = (state,index) => host.links.get('machine').socket.onmessage({data:JSON.stringify({state:{state},timestamp:stamp(index)})})
  host.request = async () => frame('idle',1)
  await host.stop()
  assert.equal(events.includes('stopped'),false)
  frame('idle',1)
  assert.equal(events.includes('stopped'),false)
  frame('idle',2)
  assert.equal(events.filter(event=>event === 'stopped').length,1)
  assert.equal(host.canStop,false)
  host.disconnect()
  const recorder = new Recorder()
  recorder.shotEvent({decision:{kind:'finalize',reason:'stoppingBackstop'}})
  assert.equal(recorder.reason,'stoppingBackstop')
})

test('an older idle snapshot delivered after Stop cannot confirm it or end the shot', async t => {
  const host = connected()
  const events = []
  host.notify = event => events.push(event)
  host.loadInfo = () => {}
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  host.subscribe('machine','machine/snapshot')
  const frame = (state,index) => host.links.get('machine').socket.onmessage({data:JSON.stringify({state:{state,substate:'pouring'},timestamp:stamp(index)})})
  frame('idle',0)
  for (let i=1;i<=10;i++) frame('espresso',i)
  host.request = async () => {}
  await host.stop()
  frame('idle',0)
  assert.equal(host.state,'espresso')
  assert.equal(host.pending,'stop')
  frame('espresso',11)
  assert.equal(host.canStop,true)
  assert.equal(events.includes('stopped'),false)
  frame('idle',12)
  assert.equal(events.filter(event=>event === 'stopped').length,1)
  host.disconnect()
})

const hostStamp = (ms,micro='417') => new Date(Date.UTC(2026,2,2,8) + ms).toISOString().slice(0,23) + micro

test('a snapshot in the same millisecond that changes state is applied and an exact repeat is ignored', async t => {
  const host = connected('idle')
  const events = []
  host.notify = event => events.push(event)
  host.loadInfo = () => {}
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  host.subscribe('machine','machine/snapshot')
  const send = (state,timestamp) => host.links.get('machine').socket.onmessage({data:JSON.stringify({state:{state,substate:'pouring'},timestamp})})
  send('espresso',hostStamp(0,'100'))
  send('espresso',hostStamp(120,'204'))
  send('idle',hostStamp(120,'731'))
  assert.equal(host.state,'idle')
  send('espresso',hostStamp(120,'204'))
  assert.equal(host.state,'idle')
  send('espresso',hostStamp(500,''))
  send('idle',hostStamp(500,''))
  assert.equal(host.state,'idle')
  const seen = events.length
  send('idle',hostStamp(500,''))
  assert.equal(events.length,seen)
  host.disconnect()
})

test('a host clock that steps back costs one snapshot, not a machine or scale gap', async t => {
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const host = new Gateway('http://localhost', () => {})
  const events = []
  host.notify = event => events.push(event)
  host.loadInfo = host.loadWorkflow = () => {}
  host.connect()
  const send = (kind,frame) => host.links.get(kind).socket.onmessage({data:JSON.stringify(frame)})
  for (let i=0;i<4;i++) {
    send('scale',{weight:10 + i,timestamp:hostStamp(i*250 - 100)})
    send('machine',{state:{state:'espresso',substate:'pouring'},timestamp:hostStamp(i*250)})
  }
  assert.equal(host.latestScale().weight,13)
  const back = -3600000
  send('scale',{weight:20,timestamp:hostStamp(back + 1000)})
  send('machine',{state:{state:'espresso',substate:'pouring'},timestamp:hostStamp(back + 1050)})
  assert.equal(host.scale.weight,13)
  send('scale',{weight:21,timestamp:hostStamp(back + 1100)})
  send('machine',{state:{state:'idle',substate:'idle'},timestamp:hostStamp(back + 1300)})
  assert.equal(host.state,'idle')
  assert.equal(host.latestScale().weight,21)
  t.mock.timers.tick(700)
  assert.equal(events.includes('gap'),false)
  assert.equal(host.fresh,true)
  host.disconnect()
})

test('a machine snapshot replayed when the socket reconnects neither confirms Stop nor counts as fresh', async t => {
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const host = new Gateway('http://localhost', () => {})
  const events = []
  host.notify = event => events.push(event)
  host.loadInfo = host.loadWorkflow = () => {}
  host.connect()
  const send = state => host.links.get('machine').socket.onmessage({data:JSON.stringify({state:{state,substate:'idle'},timestamp:stamp(index++)})})
  let index = 1
  send('idle')
  for (let i=0;i<5;i++) send('espresso')
  host.info = {serialNumber:'A'}
  host.request = async () => {}
  await host.stop()
  host.links.get('machine').socket.onclose()
  t.mock.timers.tick(650)
  index = 1
  send('idle')
  assert.equal(events.includes('stopped'),false)
  assert.equal(host.fresh,false)
  index = 9
  send('idle')
  assert.equal(events.filter(event=>event === 'stopped').length,1)
  host.disconnect()
})

test('fresh sleeping snapshots settle an unconfirmed start so Stop never sends a wake', async t => {
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  for (const mode of ['expired','pending','checking']) {
    const host = new Gateway('http://localhost', () => {})
    host.loadInfo = host.loadWorkflow = () => {}
    const writes = []
    const info = Promise.withResolvers()
    host.request = async (path,method) => {
      if (method === 'PUT') writes.push(path)
      if (mode === 'checking' && path === 'machine/info') return info.promise
      return {serialNumber:'A'}
    }
    host.connect()
    let index = 0
    const frame = state => host.links.get('machine').socket.onmessage({data:JSON.stringify({state:{state},timestamp:stamp(++index)})})
    frame('idle')
    host.info = {serialNumber:'A'}
    Object.assign(host,{pending:'start',deadline:performance.now() + (mode === 'pending' ? 5000 : -1)})
    if (mode !== 'pending') {
      host.machineTime -= 3500
      t.mock.timers.tick(350)
      assert.equal(host.unconfirmedStart,true,mode)
    }
    const stopping = mode === 'checking' ? host.stop() : null
    frame('sleeping')
    frame('sleeping')
    info.resolve({serialNumber:'A'})
    if (stopping) await assert.rejects(stopping)
    assert.equal(host.canStop,false,mode)
    assert.equal(host.sleeping,true,mode)
    await assert.rejects(host.stop())
    assert.deepEqual(writes,[],mode)
    host.disconnect()
  }
})

test('a failed Stop that restores a pending start never lets a second Stop wake a sleeping machine', async t => {
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  const host = connected('idle')
  host.loadInfo = () => {}
  host.subscribe('machine','machine/snapshot')
  let index = 0
  const frame = state => host.links.get('machine').socket.onmessage({data:JSON.stringify({state:{state},timestamp:stamp(++index)})})
  frame('idle')
  frame('idle')
  Object.assign(host,{pending:'start',deadline:performance.now() + 5000})
  const writes = []
  host.request = async (path,method) => {
    writes.push(path)
    frame('sleeping')
    frame('sleeping')
    throw Object.assign(new Error('busy'),{status:503})
  }
  await assert.rejects(host.stop())
  assert.equal(host.state,'sleeping')
  assert.equal(host.pending,'start')
  await assert.rejects(host.stop())
  assert.deepEqual(writes,['machine/state/idle'])
  host.disconnect()
})

test('an unanswered start keeps Stop and blocks another start until idle snapshots cover the settling time', async t => {
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  let clock = 1000
  t.mock.method(performance,'now',() => clock)
  const host = new Gateway('http://localhost', () => {})
  const events = []
  host.notify = event => events.push(event)
  host.loadInfo = host.loadWorkflow = () => {}
  const workflow = new Demo(()=>{}).workflow
  workflow.context.targetYield = 0
  const key = fingerprint(workflow)
  host.connect()
  host.setWorkflow(workflow)
  Object.assign(host,{info:{serialNumber:'A',GHC:false},settings:{gatewayMode:'tracking'}})
  const writes = []
  let latest, answer
  host.request = async (path,method) => {
    if (method === 'PUT') { writes.push(path); return answer() }
    return {workflow,'machine/info':host.info,settings:host.settings,'machine/state':latest}[path]
  }
  let index = 0
  const frame = state => {
    clock += 250
    latest = {state:{state,substate:'idle'},timestamp:stamp(++index)}
    host.links.get('machine').socket.onmessage({data:JSON.stringify(latest)})
    t.mock.timers.tick(250)
  }
  frame('idle')
  frame('idle')
  answer = () => Promise.reject(localizedError('等待 Decaid 超时'))
  await assert.rejects(host.start(key))
  await assert.rejects(host.start(key),/操作进行中/)
  answer = () => null
  await host.stop()
  for (let i=0;i<36;i++) frame('idle')
  assert.equal(events.includes('stopped'),false)
  assert.equal(host.unsettled,true)
  assert.equal(host.canStop,true)
  assert.equal(host.busy,true)
  await assert.rejects(host.start(key),/操作进行中/)
  frame('flush')
  for (let i=0;i<36;i++) frame('idle')
  assert.equal(host.busy,true)
  for (let i=0;i<8;i++) frame('idle')
  assert.equal(host.busy,false)
  assert.equal(host.canStop,false)
  assert.equal(events.includes('stopped'),false)
  await host.start(key)
  assert.deepEqual(writes,['machine/state/espresso','machine/state/idle','machine/state/espresso'])
  host.disconnect()
})

test('a scale reading outside the recorder window or older than the last one cannot satisfy start or tare', async t => {
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  const host = connected('idle')
  const workflow = {profile:{title:'Lever',beverage_type:'espresso',tank_temperature:0,target_volume_count_start:1,
    steps:[{name:'Hold',pump:'pressure',pressure:9,seconds:30,temperature:93,sensor:'coffee',transition:'fast',volume:0}]},context:{targetYield:36}}
  Object.assign(host,{loadInfo:() => {},workflowReady:true,plan:planOf(workflow),info:{serialNumber:'A',GHC:false},settings:{gatewayMode:'tracking'}})
  const writes = []
  host.request = async (path,method) => {
    if (method === 'PUT') writes.push(path)
    return path === 'machine/state' ? {state:{state:'idle'},timestamp:stamp(36000)} : {serialNumber:'A',GHC:false}
  }
  host.subscribe('machine','machine/snapshot')
  host.subscribe('scale','scale/snapshot')
  const send = (kind,frame) => host.links.get(kind).socket.onmessage({data:JSON.stringify(frame)})
  send('machine',{state:{state:'idle'},timestamp:stamp(35999)})
  send('machine',{state:{state:'idle'},timestamp:stamp(36000)})
  for (const index of [0,36030,35975]) {
    send('scale',{weight:90,timestamp:stamp(index)})
    assert.equal(host.latestScale(),null,index)
    assert.equal(host.startBlock,'scale',index)
    await assert.rejects(host.control('tare'),/主秤/)
    host.clearScale()
  }
  send('scale',{weight:90,timestamp:stamp(36000)})
  send('scale',{weight:12,timestamp:stamp(35999)})
  assert.equal(host.latestScale().weight,90)
  assert.equal(host.startBlock,'')
  assert.deepEqual(writes,[])
  await host.control('tare')
  assert.deepEqual(writes,['scale/tare'])
})

test('a cup lift after the first drop leaves comparison cells blank even when the saved yield is zero', () => {
  const record = recordedPoints({measurements:samples(readings(i=>i<70?120:220))})
  const result = summary(record,0)
  assert.equal(result.issue,'changed')
  assert.equal(result.netWeight,null)
})


test('settling timeout only supplies a fallback until the matching saved reason arrives', () => {
  for (const reason of ['targetWeight','apiStop']) {
    const recorder = new Recorder()
    recorder.reset(null,'cup')
    recorder.points = [{time:1,weight:30}]
    const finalize = {shotId:'cup',decision:{kind:'finalize',reason:'stoppingBackstop'}}
    recorder.shotEvent({shotId:'cup',decision:{kind:'stop',reason}})
    recorder.shotEvent(finalize)
    assert.equal(recorder.reason,reason)
    recorder.reason = ''
    recorder.shotEvent(finalize)
    assert.equal(recorder.reason,'stoppingBackstop')
    recorder.saved({id:'cup',stopReason:reason})
    recorder.shotEvent(finalize)
    assert.equal(recorder.reason,reason)
  }
})

test('a scale outage cannot hide a cup swap after first drop', () => {
  for (const [seconds, extra] of [[7,100],[3,40],[7,-100],[7,0]]) {
    const weights = Array.from({length:301}, (_,i) => {
      if (i >= 120 && i < 120 + seconds * 10) return null
      return 120 + Math.max(0, i - 60) * .15 + (i >= 120 ? extra : 0)
    })
    const result = stats(weights)
    assert.equal(result.first, 6.2)
    assert.equal(result.netWeight, extra ? null : 36)
    assert.equal(result.issue, extra ? 'changed' : '')
    if (extra) assert.equal(result.average, null)
  }
})

test('a scale reset behind a few missing readings still invalidates yield', () => {
  for (const [peak,resume] of [[5,0],[5,.3],[10,.5],[15,.9]]) for (const missing of [0,1,3,7,9]) {
    const flow = Array.from({length:peak*10+1},(_,i)=>i/10)
    const result = stats([...Array(50).fill(0),...flow,...Array(missing).fill(null),...[0,.1,.2,.3].map(value=>value+resume)])
    const label = peak+' g, '+missing+' missing, resumed at '+resume
    assert.equal(result.issue,'changed',label)
    assert.equal(result.netWeight,null,label)
    assert.equal(result.average,null,label)
    if (missing) assert.equal(result.net[51+peak*10],null,label)
  }
  for (const missing of [1,3]) {
    const flow = Array.from({length:23},(_,i)=>i/10)
    const result = stats([...Array(50).fill(0),...flow,...Array(missing).fill(null),...[0,.1,.2,.3].map(value=>value+.25)])
    assert.equal(result.issue,'changed','shallow reset after '+missing+' missing')
    assert.equal(result.netWeight,null)
    assert.equal(result.average,null)
  }
  for (const resume of [4.6,5.4]) {
    const flow = Array.from({length:51},(_,i)=>i/10)
    const result = stats([...Array(50).fill(0),...flow,null,null,null,...[0,.1,.2,.3].map(value=>value+resume)])
    assert.equal(result.issue,'',String(resume))
    assert.equal(result.netWeight.toFixed(1),(resume+.3).toFixed(1))
  }
})

test('a scale reset behind repeated stale readings invalidates yield live and in history', () => {
  const held = (weights,last) => samples(weights).map((item,i,all)=>({...item,scale:item.scale ?? all[last].scale}))
  const shots = measurements => {
    const recorder = new Recorder()
    for (const {machine,scale} of measurements) recorder.receive(machine,null,scale)
    return [['history',summary(recordedPoints({measurements}))],['live',summary(recorder.points)]]
  }
  for (const [peak,resume] of [[5,.3],[10,.6],[15,.9]]) for (const stale of [1,3,8,12]) {
    const flow = Array.from({length:peak*10+1},(_,i)=>i/10)
    const weights = [...Array(50).fill(0),...flow,...Array(stale).fill(null),...[0,.1,.2,.3].map(value=>value+resume)]
    for (const [path,result] of shots(held(weights,50+peak*10))) {
      const label = path+' '+peak+' g, '+stale+' stale, resumed at '+resume
      assert.equal(result.issue,'changed',label)
      assert.equal(result.netWeight,null,label)
      assert.equal(result.average,null,label)
    }
  }
  const jumped = [...Array(50).fill(0),...Array.from({length:101},(_,i)=>i/10),...Array(12).fill(null),25,25.1,25.2,25.3]
  for (const [path,result] of shots(held(jumped,150))) assert.equal(result.issue,'changed',path+' jump')
  const bumped = samples([...Array(50).fill(0),...Array.from({length:101},(_,i)=>i/10 + (i === 80 ? 3 : 0))])
  for (const [path,result] of shots(bumped.map((item,i)=>i === 70 ? {...item,scale:bumped[69].scale} : item))) {
    assert.equal(result.issue,'',path+' bump')
    assert.equal(result.netWeight.toFixed(1),'10.0')
  }
  for (const resume of [4.6,5.4]) for (const stale of [3,12]) {
    const flow = Array.from({length:51},(_,i)=>i/10)
    const weights = [...Array(50).fill(0),...flow,...Array(stale).fill(null),...[0,.1,.2,.3].map(value=>value+resume)]
    for (const [path,result] of shots(held(weights,100))) {
      assert.equal(result.issue,'',path+' '+resume+' '+stale)
      assert.equal(result.netWeight.toFixed(1),(resume+.3).toFixed(1))
    }
  }
  for (const cup of [0,120]) for (const every of [2,3]) {
    const weights = readings(i=>cup + (i > 60 && i % 7 === 3 ? -1 : 0))
    const measurements = samples(weights).map((item,i,all)=>({...item,scale:all[i - i % every].scale}))
    for (const [path,result] of shots(measurements)) {
      const label = path+' '+cup+' g cup, reading every '+every
      assert.equal(result.issue,'',label)
      assert.ok(Math.abs(result.netWeight - 39.6) < 1,label)
      assert.ok(result.average > 3.9,label)
    }
  }
})

test('history and the live recorder distinguish automatic gross readings from saved net yield', () => {
  const measurements = samples(readings(()=>120))
  const points = recordedPoints({measurements})
  const recorder = new Recorder()
  recorder.reset(null,'cup')
  recorder.points = points
  for (const [actualYield,expected] of [[159.6,39.6],[40.3,40.3]]) {
    const record = {id:'cup',measurements,annotations:{actualYield}}
    recorder.saved(record)
    const history = recordedShot(record)
    for (const shot of [recorder,history]) {
      const result = summary(shot.points,shot.finalMass)
      assert.equal(result.netWeight.toFixed(1),expected.toFixed(1))
      assert.equal(result.average.toFixed(2),(expected / 9.8).toFixed(2))
      assert.equal(shot.verified,actualYield === expected)
    }
  }
})

test('a saved last scale sample does not erase a cup change warning', () => {
  const measurements = samples(readings(i=>i<80?0:100))
  const shot = recordedShot({measurements,annotations:{actualYield:139.6}})
  const result = summary(shot.points,shot.finalMass)
  assert.equal(result.netWeight,null)
  assert.equal(result.issue,'changed')
})

test('a device dropout preserves the current shot until another machine is identified', async t => {
  const { machineWarning } = await import('../src/machine.js')
  const host = connected()
  const recorder = new Recorder()
  let replacements = 0
  host.notify = (kind, frame) => {
    if (kind === 'gap' && recorder.active) recorder.gap = true
    if (kind === 'machine') recorder.receive(frame,null,null)
    if (kind === 'machineChanged') { replacements++; recorder.reset() }
  }
  host.loadInfo = () => {}
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  for (const kind of ['machine','devices']) host.subscribe(kind,kind)
  const emit = (kind,frame) => host.links.get(kind).socket.onmessage({data:JSON.stringify(frame)})
  const device = (id,state) => emit('devices',{devices:[{id,state,type:'machine'}]})
  const frames = samples([0,0,0])
  emit('machine',{...frames[0].machine,timestamp:stamp(-1)})
  emit('machine',frames[0].machine)
  device('machine-a','disconnected')
  assert.equal(host.machineId,'machine-a')
  assert.equal(host.lastSerial,'A')
  assert.equal(host.canStop,true)
  assert.equal(replacements,0)
  assert.match(machineWarning(host),/咖啡机已断开/)
  emit('machine',{timestamp:stamp(1),state:{state:'idle'}})
  assert.equal(host.fresh,false)
  device('machine-a','connected')
  emit('machine',frames[2].machine)
  assert.equal(recorder.points.length,2)
  assert.ok(recorder.points[1].gap)
  assert.equal(machineWarning(host),'')
  device('machine-a','disconnected')
  device('machine-b','connected')
  assert.equal(replacements,1)
  assert.equal(recorder.points.length,0)
  assert.equal(host.canStop,false)
  assert.equal(host.lastSerial,null)
  host.disconnect()
})

test('a pour that outlasts a stop Decaid made itself warns only after the stop has had time to land', async t => {
  const { machineWarning } = await import('../src/machine.js')
  let clock = 1000
  t.mock.method(performance,'now',() => clock)
  const host = connected('idle')
  t.after(() => host.disconnect())
  host.loadInfo = () => {}
  host.request = async () => {}
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  for (const kind of ['machine','devices','shot']) host.subscribe(kind,kind)
  const emit = (kind,frame) => host.links.get(kind).socket.onmessage({data:JSON.stringify(frame)})
  const shot = (state,extra) => emit('shot',{event:'state',state,shotId:'cup',...extra})
  let index = 0
  const frame = (state,substate) => emit('machine',{timestamp:stamp(index++),state:{state,substate}})
  emit('devices',{devices:[{id:'machine-a',state:'connected',type:'machine'}]})
  frame('idle','idle')
  frame('idle','idle')
  shot('preheating')
  frame('espresso','preparingForShot')
  shot('pouring')
  frame('espresso','pouring')
  assert.equal(machineWarning(host),'')
  shot('pouring',{event:'decision',decision:{kind:'stop',reason:'targetVolume'}})
  shot('finished')
  shot('idle',{shotId:null})
  for (const step of [0,1500,3900]) {
    clock = 1000 + step
    frame('espresso','pouring')
    assert.equal(machineWarning(host),'',String(step))
  }
  clock = 5100
  frame('espresso','pouring')
  assert.match(machineWarning(host),/未跟踪本杯/)
  frame('idle','idle')
  assert.equal(machineWarning(host),'')
  shot('preheating',{shotId:'next'})
  frame('espresso','preparingForShot')
  shot('pouring',{shotId:'next'})
  frame('espresso','pouring')
  shot('pouring',{shotId:'next',event:'terminal',decision:{kind:'terminal',reason:'disconnected'}})
  frame('espresso','pouring')
  assert.match(machineWarning(host),/未跟踪本杯/)
})

test('a shot that keeps pouring after host tracking ends asks for a manual stop without a command', async t => {
  const { machineWarning } = await import('../src/machine.js')
  const host = connected('idle')
  const writes = []
  t.after(() => host.disconnect())
  host.loadInfo = () => {}
  host.request = async (path,method = 'GET') => { if (method !== 'GET') writes.push(path) }
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  for (const kind of ['machine','devices','shot']) host.subscribe(kind,kind)
  const emit = (kind,frame) => host.links.get(kind).socket.onmessage({data:JSON.stringify(frame)})
  const device = state => emit('devices',{devices:[{id:'machine-a',state,type:'machine'}]})
  const shot = (state,extra) => emit('shot',{event:'state',state,shotId:'cup',...extra})
  let index = 0
  const frame = (state,substate) => emit('machine',{timestamp:stamp(index++),state:{state,substate}})
  device('connected')
  shot('preheating')
  frame('espresso','preparingForShot')
  shot('pouring')
  frame('espresso','pouring')
  assert.equal(machineWarning(host),'')
  device('disconnected')
  assert.match(machineWarning(host),/咖啡机已断开/)
  shot('pouring',{event:'terminal',decision:{kind:'terminal',reason:'disconnected'}})
  device('connected')
  frame('espresso','pouring')
  assert.match(machineWarning(host),/未跟踪本杯/)
  shot('idle',{shotId:null})
  for (const substate of ['pouring','preinfusion']) {
    frame('espresso',substate)
    assert.match(machineWarning(host),/未跟踪本杯/)
  }
  host.disconnect()
  host.connect()
  frame('espresso','pouring')
  frame('espresso','pouring')
  assert.equal(machineWarning(host),'')
  shot('idle',{shotId:null})
  assert.match(machineWarning(host),/未跟踪本杯/)
  frame('espresso','pouringDone')
  assert.equal(machineWarning(host),'')
  frame('idle','idle')
  frame('espresso','preparingForShot')
  assert.equal(machineWarning(host),'')
  shot('preheating',{shotId:'next'})
  shot('pouring',{shotId:'next'})
  frame('espresso','pouring')
  assert.equal(machineWarning(host),'')
  assert.deepEqual(writes,[])
  host.disconnect()
})

test('stop warnings distinguish a stalled channel, a command and an active steam cooldown', async () => {
  const { machineWarning } = await import('../src/machine.js')
  const host = connected('steam')
  host.request = async () => ({serialNumber:'A'})
  host.forgetMachine()
  assert.match(machineWarning(host),/机器数据中断/)
  host.machineTime = performance.now()
  await host.stop()
  assert.match(machineWarning(host),/请求停机/)
  for (const substate of ['puffing','pausedSteam']) {
    host.snapshot = {state:{state:'steam',substate}}
    assert.match(machineWarning(host),/蒸汽/)
    assert.ok(host.deadline - performance.now() > 6000)
  }
})

test('a slow host can publish a shot on the fourth read and retries stop after disconnect', async t => {
  const host = connected('idle')
  const saved = []
  host.notify = (kind,frame) => { if (kind === 'saved') saved.push(frame.id) }
  let reads = 0
  host.request = async () => ({id: ++reads === 4 ? 'cup' : 'older'})
  t.mock.timers.enable({apis:['setTimeout']})
  host.loadRecord(host.epoch,'cup')
  for (const delay of [480,1250,3000,6000]) {
    t.mock.timers.tick(delay)
    await Promise.resolve()
  }
  assert.deepEqual(saved,['cup'])
  host.loadRecord(host.epoch,'another')
  host.disconnect()
  t.mock.timers.tick(20000)
  assert.equal(reads,4)
})

test('an empty tablet cannot silently replace a backup', async () => {
  const { saveBookmarks } = await import('../src/preferences.js')
  const empty = {library:{pins:Array(5).fill(null),stars:[],recent:[]},best:[]}
  const calls = []
  const host = {request:async (path,method) => calls.push(method)}
  assert.equal(await saveBookmarks(host,empty),false)
  empty.library.recent.push('recent-profile')
  assert.equal(await saveBookmarks(host,empty),false)
  assert.deepEqual(calls,[])
  await saveBookmarks(host,empty,true)
  assert.deepEqual(calls,['POST'])
})

test('unrecorded drips cannot turn the gross scale reading into a saved net yield', () => {
  const measurements = samples(readings(()=>120))
  const live = new Recorder()
  live.upcoming = 'cup'
  for (const {machine,scale} of measurements) live.receive(machine,null,scale)
  live.receive({state:{state:'idle'},timestamp:stamp(150)},null,null)
  for (let i=150;i<170;i++) live.settle({timestamp:stamp(i),weight:160.8})
  for (const actualYield of [159.1,159.7,160.2,160.8,169.6]) {
    const record = {id:'cup',measurements,annotations:{actualYield}}
    const history = recordedShot(record)
    live.saved(record)
    assert.equal(history.verified,false)
    assert.equal(summary(history.points,history.finalMass).netWeight.toFixed(1),'39.6')
    assert.equal(live.verified,false)
    assert.equal(live.finalMass.toFixed(1),'40.8')
  }
})

test('missing tail samples keep a tared saved yield but reject gross cup readings', () => {
  for (const offset of [0,120]) {
    const weights = readings(()=>offset).fill(null,140)
    const measurements = samples(weights)
    const shot = recordedShot({measurements,annotations:{actualYield:offset+35.6}})
    assert.equal(shot.verified,offset===0)
    assert.equal(summary(shot.points,shot.finalMass).netWeight,offset ? null : 35.6)
    const manual = recordedShot({measurements,annotations:{actualYield:36.2}})
    assert.equal(manual.finalMass,36.2)
  }
})

test('a late scale connection keeps distinct saved yields without inferring a first drop', () => {
  const measurements = samples(readings(()=>0).fill(null,0,80))
  for (const [actualYield,expected] of [[39.6,null],[39.65,null],[39.55,null],[39.7,39.7],[40,40],[41.6,41.6]]) {
    const record = {id:'late',measurements,annotations:{actualYield}}
    const shot = recordedShot(record)
    const stats = summary(shot.points,shot.finalMass)
    assert.equal(stats.netWeight,expected)
    assert.equal(stats.first,null)
    assert.equal(stats.average,null)
  }
})

test('resume accepts fresh snapshots but checks identity before stopping without device info', async t => {
  const host = connected()
  t.mock.property(globalThis,'WebSocket',class { close() {} })
  host.loadInfo = host.loadWorkflow = () => {}
  host.subscribe('devices','devices')
  host.links.get('devices').socket.onmessage({data:'{"devices":[]}'})
  assert.equal(host.machineDisconnected,true)
  host.disconnect()
  host.connect()
  try {
    for (const sample of samples([0,0])) host.links.get('machine').socket.onmessage({data:JSON.stringify(sample.machine)})
    assert.equal(host.fresh,true)
    assert.equal(host.lastSerial,'A')
    const writes = []
    host.request = async (path,method) => {
      if (method === 'PUT') writes.push(path)
      return {serialNumber:'B'}
    }
    await assert.rejects(host.stop())
    assert.deepEqual(writes,[])
  } finally { host.disconnect() }
})
