import test from 'node:test'
import assert from 'node:assert/strict'
import { titles, categories } from '../src/catalog.js'
import { DraftEdits, planOf, patchOf, fingerprint, stageName, shortName, rearrange } from '../src/recipe.js'
import { firstDrop, summary, recordedPoints } from '../src/session.js'
import { Gateway } from '../src/gateway.js'
import { Demo } from '../src/demo.js'
import { journal } from '../src/journal.js'
import * as studio from '../src/studio.js'
import * as graph from '../src/graph.js'
import { cupLevel } from '../src/cup.js'
import { tankFill, tankReading, waterLevel } from '../src/machine.js'

test('tank gauge uses the stock volume or an explicit full height, never stale data',()=>{
  const host = {fresh:true,water:{currentLevel:48},info:{model:'DE1Pro'}}
  assert.equal(tankFill(tankReading(host),0),1559/2058)
  assert.equal(tankFill(tankReading(host),60),.8)
  assert.equal(tankFill(tankReading(host),36),1)
  host.info.model='Bengle'
  assert.equal(tankFill(tankReading(host),0),null)
  assert.equal(tankFill(tankReading(host),60),.8)
  host.fresh=false
  assert.equal(tankFill(tankReading(host),60),null)
})

test('DE1 tank volume uses the corrected whole millimeter in the CAD table, independently of calibration and refill',()=>{
  const host = {fresh:true,info:{model:'DE1Pro'}}
  for (const [currentLevel,ml] of [[0,124],[4,233],[6,288],[12,453],[18,620],[34,1070],[35,1104],[48,1559],[48.75,1559],[50,1630],[62,2058]]) {
    host.water = {currentLevel,refillLevel:6}
    const label = currentLevel <= 6 ? '请加水 ' : '水位 '
    assert.equal(waterLevel(host,{}).replace(/\s+/g,' '),label+currentLevel+' mm ≈'+ml+' mL')
  }
  host.water = {currentLevel:18,refillLevel:18}
  assert.match(waterLevel(host,{fullLevel:36}),/^请加水 50%\s+≈620 mL$/)
  host.water.refillLevel = 17.99
  assert.match(waterLevel(host,{fullLevel:12}),/^水位 100%\s+≈620 mL$/)
})

test('a water level above the DE1 table keeps its height, refill threshold and calibration',()=>{
  const host = {fresh:true,info:{model:'DE1Pro'}}
  for (const currentLevel of [62.996,63,70,255.996,65535/256]) {
    host.water = {currentLevel,refillLevel:6}
    assert.deepEqual(tankReading(host),{level:currentLevel,refill:false,volume:'≈2058 mL'})
    assert.match(waterLevel(host,{fullLevel:currentLevel}),/^水位 100%\s+≈2058 mL$/)
  }
  host.water = {currentLevel:63,refillLevel:64}
  assert.match(waterLevel(host,{}),/^请加水 63 mm\s+≈2058 mL$/)
})

test('the stock tank estimate is limited to known DE1 models and valid live readings',()=>{
  const host = {fresh:true,water:{currentLevel:48,refillLevel:6}}
  for (const model of ['DE1','DE1Plus','DE1+','DE1Pro','DE1 PRO','DE1XL','DE1Cafe','DE1XXL','DE1XXXL']) {
    host.info = {model}
    assert.match(waterLevel(host,{}),/≈1559 mL$/,model)
  }
  for (const model of [undefined,null,'Unknown','Bengle','DE1 Bengle','DE10','DE1Custom','Trace Pro Demo']) {
    host.info = {model}
    assert.equal(waterLevel(host,{}),'水位 48 mm',model)
    assert.equal(waterLevel(host,{fullLevel:60}),'水位 80%',model)
  }
  host.info = {model:'DE1Pro'}
  host.fresh = false
  assert.equal(waterLevel(host,{}),'等待连接')
  host.fresh = true
  for (const currentLevel of [undefined,null,'48','',true,NaN,Infinity,-Infinity,-0.1,256,999]) {
    host.water = {currentLevel,refillLevel:6}
    assert.equal(waterLevel(host,{fullLevel:48}),'水位 —',String(currentLevel))
  }
  host.water = {currentLevel:0,refillLevel:0}
  assert.equal(waterLevel(host,{}),'水位 —')
  host.water = {currentLevel:4,refillLevel:'6'}
  assert.match(waterLevel(host,{}),/^水位 4 mm\s+≈233 mL$/)
})

test('cup level reaches the target only at the goal, with headroom for extra yield',()=>{
  const empty = cupLevel(null,36)
  const near = cupLevel(32.4,36)
  const full = cupLevel(36,36)
  const extra = cupLevel(39.6,36)
  assert.equal(empty.percent,'')
  assert.equal(near.percent,'90%')
  assert.equal(cupLevel(35.99,36).percent,'99%')
  assert.equal(full.percent,'100%')
  assert.equal(extra.percent,'110%')
  assert.ok(empty.surface > near.surface && near.surface > full.surface && full.surface > extra.surface)
  assert.equal(cupLevel(40,0).percent,'')
  assert.ok(cupLevel(40,0).surface < cupLevel(20,0).surface)
})

test('reference overlays extend plotted axes without changing the current temperature range', () => {
  const points = [{ phase: -1, time: 1, temperature: 78 }, { phase: -1, time: 2, temperature: 94 }]
  const ghost = [{ time: 1, temperature: 30 }, { time: 19, temperature: 107, pressure: 11, weight: 67 }]
  const current = graph.scales({ points })
  const overlay = graph.scales({ points, ghost })
  assert.deepEqual([current.tempLow, current.tempHigh], [75, 100])
  assert.deepEqual([overlay.tempLow, overlay.tempHigh], [current.tempLow, current.tempHigh])
  assert.deepEqual([overlay.levelMax, overlay.weightMax, overlay.extent], [12, 70, 20])
})

test('milestones order positive timestamps and label durations separately', () => {
  const stats = { first: 5.4, main: 4.1, peakTime: 6.8, decline: 8.6, duration: 9.7, output: 4.3 }
  const events = '主萃 4.1s · 首滴≈ 5.4s · 峰压 6.8s · 降压 8.6s'
  assert.deepEqual(studio.milestones(stats, true), [events, '总时长 9.7s · 出液时长 4.3s'])
  assert.deepEqual(studio.milestones(stats, false), [events, '出液时长 4.3s'])
  assert.deepEqual(studio.milestones(summary([]), false), ['', ''])
  assert.deepEqual(studio.milestones({ main: 0, peakTime: 0, duration: 2, output: null }, true), ['', '总时长 2.0s'])
})

test('shot comparison aligns precision and signs with displayed measurements', () => {
  const append = (tag, text, parent) => {
    const node = { tag, text, children: [] }
    parent.children.push(node)
    return node
  }
  const panel = { children: [] }
  journal({ gateway: { demo: true }, append }).comparison(panel,
    { first: 6.2, peak: 6, average: 1.97, duration: 20.7, weight: 23.601 },
    { first: 5.4, peak: 8.5, average: 5.49, duration: 9.7, output: 4.3, weight: 23.6 })
  assert.equal(panel.children[0].children[5].children[0].text, '出液时长 s')
  const rows = panel.children[0].children.slice(1).map(row => row.children.slice(1).map(cell => cell.text))
  assert.deepEqual(rows, [
    ['6.2', '5.4', '−0.8'], ['6.00', '8.50', '+2.50'], ['1.97', '5.49', '+3.52'],
    ['20.7', '9.7', '−11.0'], ['—', '4.3', '—'], ['23.6', '23.6', '0.0']
  ])
})

test('comparison uses the same net yield as average flow and preserves the raw scale reading', () => {
  const points = [200,200,200,200,200.4,201,201.6,239.6].map((weight,index)=>({weight,time:index === 7 ? 11 : index/5}))
  const current = summary(points)
  assert.equal(current.weight,239.6)
  assert.equal(current.netWeight.toFixed(1),'39.6')
  assert.equal(summary(points,40).netWeight,40)
  const rows = []
  const append = (tag,text) => {
    if (tag === 'tr') rows.push([])
    if (tag === 'td') rows.at(-1).push(text)
  }
  journal({gateway:{demo:true},append}).comparison({}, {weight:38.6},current)
  assert.deepEqual(rows.at(-1),['液重 g','38.6','39.6','+1.0'])
})

test('94 unique translations and classified library', () => {
  assert.equal(Object.keys(titles).length, 94)
  for (const text of Object.values(titles)) assert.match(text, /[一-龥]/)
  assert.ok(categories({title:'Traditional lever machine',beverage_type:'espresso',steps:[]}).includes('杠杆'))
})

test('library filters distinguish flow preinfusion, flat extraction and a pressure decline', () => {
  const fill = {pump:'flow', flow:8}
  const peak = {pump:'pressure', pressure:9}
  const profile = {beverage_type:'espresso', target_volume_count_start:1, steps:[fill,peak,peak]}
  assert.deepEqual(categories(profile), ['意式','控压','恒压'])
  profile.steps.push({pump:'pressure',pressure:0})
  assert.deepEqual(categories(profile), ['意式','控压'])
  profile.steps = [fill,{pump:'pressure', pressure:6.000000000000003}]
  assert.deepEqual(categories(profile), ['意式','控压','低压','恒压'])
  profile.steps = [fill,{pump:'flow',flow:3}]
  assert.deepEqual(categories(profile), ['意式','控流'])
  assert.deepEqual(categories({...profile,beverage_type:'cleaning'}),['清洁'])
})

test('draft summary covers every workflow patch including a loaded plan and changes with no editable field',()=>{
  const demo=new Demo(()=>{})
  const plan=planOf(demo.workflow)
  const edits=new DraftEdits(plan)
  const summary=()=>edits.summary(demo.workflow,plan)
  assert.equal(summary().rows.length,0)
  rearrange(plan,0,'right')
  assert.deepEqual(summary().rows.map(row=>row.key),['order'])
  assert.deepEqual([...summary().stages],[0,1])
  rearrange(plan,1,'left')
  const added=rearrange(plan,1,'copy')
  edits.capture(plan.profile.steps[added],plan.profile.steps[1])
  assert.deepEqual(summary().rows.map(row=>row.key),['added'])
  rearrange(plan,added,'remove')
  assert.equal(summary().rows.length,0)
  rearrange(plan,0,'remove')
  assert.deepEqual(summary().rows.map(row=>row.key),['removed'])
  const loaded=planOf({...demo.workflow,profile:demo.library[1].profile})
  const selection=new DraftEdits(loaded)
  assert.deepEqual(selection.changes(loaded),[])
  assert.deepEqual(selection.summary(demo.workflow,loaded).rows.map(row=>row.key),['profile'])
  const history=planOf(demo.workflow)
  Object.assign(history,{dose:17,weight:34})
  Object.assign(history.context,{coffeeName:'Other',beanBatchId:'new',grinderId:'g',grinderSetting:'4.1'})
  const restored=new DraftEdits(history)
  const changes=restored.summary(demo.workflow,history).rows
  assert.deepEqual(changes.map(row=>row.key),['dose','weight','beans','grinder'])
  for (const row of changes) row.revert()
  assert.deepEqual(patchOf(demo.workflow,history),{})
  assert.equal(restored.summary(demo.workflow,history).rows.length,0)
  for (const key of Object.keys(history.context)) {
    const draft=planOf(demo.workflow)
    draft.context[key]='new'
    assert.ok(new DraftEdits(draft).summary(demo.workflow,draft).rows.length,key)
  }
  history.profile.notes='Changed'
  assert.equal(restored.summary(demo.workflow,history).rows.length,1)
  const swapped=planOf(demo.workflow)
  swapped.profile.steps[0].seconds=8
  const sameTitle=new DraftEdits(swapped).summary(demo.workflow,swapped)
  assert.equal(sameTitle.rows.length,1)
  assert.equal(sameTitle.rows[0].index,0)
  assert.equal(sameTitle.rows[0].label,'最长时长')
  assert.equal(sameTitle.rows[0].to,'5 s')
  assert.equal(sameTitle.rows[0].from,'8 s')
  assert.equal(sameTitle.rows[0].revert,undefined)
  assert.deepEqual([...sameTitle.stages],[0])
})

test('translate numbered stages and scans without renaming custom recipes', () => {
  assert.equal(stageName('Pressure rise 4'), '升压 4')
  assert.equal(stageName('Scan 1.2 mL.s'), '扫描 1.2 mL/s')
  assert.equal(stageName('My stage 3'), 'My stage 3')
  assert.equal(shortName('Bloom'), 'Bloom')
})

test('detect sustained output without counting noise, missing weights or gaps', () => {
  const points = [0, .1, 0, .4, .7, 1].map((weight,time)=>({weight,time,pressure:time}))
  assert.equal(firstDrop(points),3)
  assert.equal(summary(points).peak,5)
  points[4].gap=true
  assert.equal(firstDrop(points),null)
  assert.equal(firstDrop([{weight:null},{weight:2},{weight:2}]),null)
  assert.deepEqual(recordedPoints({}),[])
})

test('bean and grinder context changes are minimal and participate in conflict detection', () => {
  const workflow={profile:{steps:[]},context:{beanBatchId:'old',coffeeName:'test',grinderSetting:'2',extras:{keep:true}}}
  const next=planOf(workflow)
  next.context.beanBatchId='new'
  next.context.grinderSetting='4'
  assert.deepEqual(patchOf(workflow,next),{context:{beanBatchId:'new',grinderSetting:'4'}})
  assert.notEqual(fingerprint(workflow),fingerprint({...workflow,context:{...workflow.context,beanBatchId:'new'}}))
})

test('device controls refuse stale, unknown GHC, changed settings and overlapping commands',async()=>{
  const host = new Gateway('http://localhost',()=>{})
  Object.assign(host,{online:true, state:'idle',machineTime:performance.now(),workflowReady:true,info:{GHC:false},settings:{gatewayMode:'tracking'},workflow:{rinseData:{duration:3,targetTemperature:90}}})
  const responses={'machine/state':{state:{state:'idle'},timestamp:new Date().toISOString()},'machine/info':host.info,settings:host.settings,workflow:host.workflow}
  const writes=[]
  host.request=async (path,method)=>method==='PUT'?writes.push(path):responses[path]
  await assert.rejects(host.control('flush',{duration:4}))
  host.info.GHC=undefined
  await assert.rejects(host.control('flush',{duration:3,targetTemperature:90}))
  host.info.GHC=false
  host.state='espresso'
  await assert.rejects(host.control('tare'))
  host.state='idle'
  await Promise.all([host.control('flush',{duration:3,targetTemperature:90}),assert.rejects(host.control('flush',{duration:3,targetTemperature:90}))])
  assert.deepEqual(writes,['machine/state/flush'])
})

test('steam starts only inside the enabled Decaid range for the machine model',async()=>{
  const host = new Gateway('http://localhost',()=>{})
  const steamSettings = {targetTemperature:120,duration:50,flow:.8}
  Object.assign(host,{online:true,state:'idle',machineTime:performance.now(),workflowReady:true,info:{GHC:false,model:'DE1'},settings:{gatewayMode:'tracking'},workflow:{steamSettings}})
  const responses={'machine/state':{state:{state:'idle'},timestamp:new Date().toISOString()},'machine/info':host.info,settings:host.settings,workflow:host.workflow}
  const writes=[]
  host.request=async (path,method)=>method==='PUT'?writes.push(path):responses[path]
  for (const temperature of [120,134,161]) {
    steamSettings.targetTemperature = temperature
    await assert.rejects(host.control('steam',{...steamSettings}),/135–160 °C/,String(temperature))
  }
  assert.deepEqual(writes,[])
  host.info.model = 'Bengle'
  steamSettings.targetTemperature = 165
  await host.control('steam',{...steamSettings})
  assert.deepEqual(writes,['machine/state/steam'])
})

test('verify the saved operation against the host after a successful write response',async()=>{
  const host = new Gateway('http://localhost',()=>{})
  const rinseData = {duration:3,targetTemperature:90}
  const workflow = {profile:{steps:[]},rinseData}
  Object.assign(host,{online:true,state:'idle',machineTime:performance.now(),info:{GHC:false}})
  host.setWorkflow(workflow)
  const responses = {'machine/state':{state:{state:'idle'},timestamp:new Date().toISOString()},'machine/info':host.info,settings:{gatewayMode:'tracking'},workflow}
  host.request = async (path,method) => method === 'PUT' ? {...workflow,rinseData:{...rinseData,duration:6}} : responses[path]
  await assert.rejects(host.control('flush',rinseData,{duration:6}),/回读/)
  assert.equal(host.workflow.rinseData.duration,3)
  assert.equal(host.busy,false)
})

test('demo uses an isolated workflow, history and inventory', async()=>{
  const demo=new Demo(()=>{})
  demo.connect()
  try {
    assert.ok((await demo.profiles()).length>=3)
    const beans=await demo.request('beans')
    assert.ok(beans.length)
    const {items}=await demo.request('shots?limit=20')
    assert.ok(recordedPoints(await demo.request('shots/'+items[0].id)).length>20)
    await assert.rejects(demo.request('unhandled'))
  } finally { demo.disconnect() }
})

test('the demo reports host tracking during its shot and returns to idle afterwards', () => {
  const demo=new Demo(()=>{})
  demo.connect()
  try {
    demo.change('espresso')
    assert.equal(demo.sequence,'pouring')
    demo.change('idle')
    assert.equal(demo.sequence,'idle')
    assert.equal(demo.idle,true)
  } finally { demo.disconnect() }
})

test('pin management can move a profile both ways without a drag gesture', async () => {
  const { library } = await import('../src/library.js')
  const controls = []
  const parentElement = {classList:{toggle(){}}}
  const curves = library({
    gateway:{demo:true}, slots:{replaceChildren() {},parentElement}, append:()=>({}),
    sheet:()=>{ controls.length = 0; return {} },
    button(parent,label,onclick) {
      const node = {label,onclick,dataset:{}}
      if (label) controls.push(node)
      return node
    }
  })
  curves.restore({pins:[{id:'a',title:'A'},{id:'b',title:'B'},null,null,null],stars:[],recent:[]})
  curves.manage(0)
  assert.ok(controls.find(node=>node.label==='左移').disabled)
  controls.find(node=>node.label==='右移').onclick()
  assert.deepEqual(curves.snapshot().pins.map(pin=>pin?.id),['b','a',undefined,undefined,undefined])
  controls.find(node=>node.label==='左移').onclick()
  assert.equal(curves.snapshot().pins[0].id,'a')
})

test('idle frames redraw only for visible changes while live frames always redraw', async () => {
  const { idleReadings } = await import('../src/machine.js')
  const host = new Gateway('http://localhost',()=>{})
  Object.assign(host,{online:true,state:'idle',machineTime:performance.now(),scaleTime:performance.now(),scaleConnected:true,
    snapshot:{mixTemperature:92.01,pressure:0,flow:0},scale:{weight:1.02,weightFlow:0,battery:87}})
  const initial = idleReadings(host,2)
  assert.ok(initial)
  host.scale.weight = 1.03
  host.snapshot.mixTemperature = 92.02
  assert.equal(idleReadings(host,2),initial)
  host.snapshot.targetMixTemperature = 94
  assert.notEqual(idleReadings(host,2),initial)
  host.snapshot.targetMixTemperature = 93.04
  const sameTarget = idleReadings(host,2)
  host.snapshot.targetMixTemperature = 92.96
  assert.notEqual(idleReadings(host,2),sameTarget)
  delete host.snapshot.targetMixTemperature
  host.scale.weight = 1.2
  assert.notEqual(idleReadings(host,2),initial)
  host.pending = 'start'
  assert.equal(idleReadings(host,2),null)
  host.pending = ''
  host.state = 'espresso'
  assert.equal(idleReadings(host,2),null)
})
