import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planOf, patchOf, checkPlan, baseline, changeTemp, changePump, rearrange, segments, setExit, fingerprint, DraftEdits } from '../src/recipe.js'
import { Recorder, scaleReading, readSample, statsAt, summary } from '../src/session.js'

const defaults = { sensor: 'coffee', transition: 'fast', temperature: '94', volume: 0, weight: 0 }
const wetting = { ...defaults, pump: 'flow', flow: '8.0', exit: { type: 'pressure', condition: 'over', value: '4' } }
const pressurized = { ...defaults, pump: 'pressure', pressure: '9' }
const profile = {
  title: 'Five stages', beverage_type: 'espresso', tank_temperature: 0, target_volume_count_start: 2,
  steps: [
    { ...wetting, name: 'Fill', seconds: '3' },
    { ...wetting, name: 'Soak', seconds: '17' },
    { ...pressurized, name: 'Rise', seconds: '5' },
    { ...pressurized, name: 'Hold', seconds: '9' },
    { ...pressurized, name: 'Decline', seconds: '20', pressure: '3', transition: 'smooth' }
  ]
}
const original = { profile, context:{ targetDoseWeight:18, targetYield:36, targetWaterVolume:48, grinderSetting:'4.5' }, unrelated:true }
const start = Date.parse('2026-03-02T00:00:00Z')
function machine(time, phase, extra = {}) {
  return { state:{state:'espresso',substate: phase < 2 ? 'preinfusion' : 'pouring'}, timestamp:new Date(start+time).toISOString(), profileFrame:phase, flow:7.9, pressure:8.8, targetPressure:9, targetFlow:8, mixTemperature:94, ...extra }
}

test('empty edit sends nothing; dose and yield are independent of water volume and profile targets', () => {
  const plan = planOf(original)
  assert.equal(checkPlan(plan), '')
  assert.equal(plan.profile.steps.length, 5)
  assert.deepEqual(patchOf(original, plan), {})
  plan.weight = 0
  plan.dose = 18.6
  assert.deepEqual(patchOf(original, plan), {context:{targetYield:0,targetDoseWeight:18.6}})
  assert.equal(original.context.targetYield, 36)
  assert.equal(planOf({profile}).weight, null)
  assert.equal(planOf({profile}).dose, null)
  assert.equal(planOf({profile,context:{targetYield:0}}).weight,0)
  assert.equal(fingerprint(original),fingerprint({...original,unrelated:false}))
  assert.notEqual(fingerprint(original),fingerprint({...original,context:{...original.context,targetYield:40}}))
})

test('reverting individual draft values restores original wire types, absent keys and optional limits',()=>{
  const workflow = {profile:structuredClone(profile)}
  delete workflow.profile.steps[0].weight
  const plan = planOf(workflow)
  const edits = new DraftEdits(plan)
  const step = plan.profile.steps[0]
  Object.assign(step,{seconds:8,flow:5,temperature:92,volume:20,weight:6,transition:'smooth',limiter:{value:6,range:1}})
  step.exit.value = 8
  plan.weight = 0
  plan.dose = 19
  const changes = edits.changes(plan)
  assert.equal(changes.length,10)
  for (const change of changes) change.revert()
  assert.deepEqual(plan,planOf(workflow))
  assert.deepEqual(patchOf(workflow,plan),{})
  assert.deepEqual(edits.changes(plan),[])
})

test('reverting a control mode restores compatible units and preserves independent exit and timing changes',()=>{
  const plan = planOf(original)
  const edits = new DraftEdits(plan)
  const step = plan.profile.steps[0]
  changePump(step,'pressure')
  step.pressure = 6
  step.limiter = {value:4,range:1}
  setExit(step,'flow-under')
  step.seconds = 7
  edits.changes(plan).find(row=>row.key==='mode').revert()
  assert.equal(step.pump,'flow')
  assert.equal(step.flow,'8.0')
  assert.equal(step.pressure,undefined)
  assert.equal(step.limiter,undefined)
  assert.equal(step.seconds,7)
  assert.equal(step.exit.type,'flow')
  for (const row of edits.changes(plan)) row.revert()
  assert.deepEqual(patchOf(original,plan),{})
})

test('whole recipe temperature and independent stage edits can be reverted in either order',()=>{
  for (const order of [['temperature','stageTemp'],['stageTemp','temperature']]) {
    const plan = planOf(original)
    const edits = new DraftEdits(plan)
    edits.changeTemperature(plan,95)
    edits.changeTemperature(plan,96)
    plan.profile.steps[1].temperature = 92
    const revert = key=>edits.changes(plan).find(row=>row.key===key).revert()
    revert(order[0])
    const temperatures = plan.profile.steps.map(step=>+step.temperature)
    assert.deepEqual(temperatures, order[0]==='temperature' ? [94,92,94,94,94] : [96,96,96,96,96])
    revert(order[1])
    assert.deepEqual(patchOf(original,plan),{})
  }
})

test('a newly loaded profile supplies its own restore point through disjoint workflow updates',()=>{
  const loaded = planOf(original)
  loaded.profile.title = 'Different profile'
  loaded.profile.steps[0].seconds = '8'
  const edits = new DraftEdits(loaded)
  loaded.profile.steps[0].seconds = 11
  const remote = planOf(original)
  remote.weight = 40
  const merged = {...loaded,weight:remote.weight}
  edits.rebase(planOf(original),merged,remote)
  const rows = edits.changes(merged)
  assert.deepEqual(rows.map(row=>row.key), ['duration'])
  rows[0].revert()
  assert.equal(merged.profile.steps[0].seconds,'8')
  assert.equal(merged.weight,40)
  assert.equal(merged.profile.title,'Different profile')
})

test('switching back manually keeps a removed custom cap off until its own revert',()=>{
  const plan = planOf(original)
  const step = plan.profile.steps[0]
  step.limiter = {value:6,range:.5}
  const edits = new DraftEdits(plan)
  step.limiter = null
  assert.ok(edits.switchMode(step,'pressure'))
  assert.ok(edits.switchMode(step,'flow'))
  assert.equal(step.limiter,null)
  const [cap] = edits.changes(plan)
  assert.equal(cap.key,'limit')
  cap.revert()
  assert.deepEqual(step.limiter,{value:6,range:.5})
})

test('copied stages inherit only the current shared temperature shift and retain their own overrides',()=>{
  const plan = planOf(original)
  const edits = new DraftEdits(plan)
  const stages = plan.profile.steps
  edits.changeTemperature(plan,96)
  const duplicate = stages[rearrange(plan,0,'copy')]
  edits.capture(duplicate,stages[0])
  const undo = key => edits.changes(plan).find(row=>row.key===key).revert()
  undo('temperature')
  assert.equal(duplicate.temperature,'94')
  assert.deepEqual(edits.changes(plan),[])
  edits.changeTemperature(plan,96)
  duplicate.temperature = 95
  undo('temperature')
  assert.equal(duplicate.temperature,95)
  undo('stageTemp')
  assert.equal(duplicate.temperature,'94')
  assert.deepEqual(edits.changes(plan),[])
})

test('a shared temperature revert identifies only the affected stages after overriding the first',()=>{
  const plan = planOf(original)
  const stages = plan.profile.steps
  stages[1].temperature = 92
  const edits = new DraftEdits(plan)
  edits.changeTemperature(plan,96)
  stages[0].temperature = 93
  const shift = edits.changes(plan).find(row=>row.key==='temperature')
  assert.match(shift.label,/2.*3.*4.*5/)
  assert.doesNotMatch(shift.label,/1/)
  shift.revert()
  assert.deepEqual(stages.map(step=>+step.temperature),[93,92,94,94,94])
})

test('a shared adjustment that brings a stage back to its source keeps the original temperature format',()=>{
  const plan = planOf(original)
  const edits = new DraftEdits(plan)
  const first = plan.profile.steps[0]
  first.temperature = 96
  edits.changeTemperature(plan,94)
  assert.equal(first.temperature,'94')
  edits.changes(plan).find(row=>row.key==='temperature').revert()
  assert.equal(first.temperature,96)
  edits.changes(plan).find(row=>row.key==='stageTemp').revert()
  assert.deepEqual(patchOf(original,plan),{})
})

test('matching stage overrides leave no temperature edit when the shared adjustment is reverted',()=>{
  const plan = planOf(original)
  const edits = new DraftEdits(plan)
  edits.changeTemperature(plan,96)
  plan.profile.steps[0].temperature = 94
  edits.changes(plan).find(row=>row.key==='temperature').revert()
  assert.deepEqual(edits.changes(plan),[])
  assert.deepEqual(patchOf(original,plan),{})
})

test('matching stage overrides leave no temperature edit when every stage is reset manually',()=>{
  const plan = planOf(original)
  const edits = new DraftEdits(plan)
  edits.changeTemperature(plan,96)
  for (const step of plan.profile.steps) {
    step.temperature = 94
    edits.matchSource(step,'stageTemp')
  }
  assert.deepEqual(edits.changes(plan),[])
  assert.deepEqual(patchOf(original,plan),{})
})

test('changing temperature retains offsets, zero placeholders, exit, limiter and all unedited attributes', () => {
  const plan = planOf(original)
  const steps = plan.profile.steps
  steps[1].temperature = 92.5
  steps[2].temperature = 0
  steps[1].limiter = {value:8.2,range:.6}
  steps[1].weight = 4
  assert.equal(baseline(plan),94)
  changeTemp(plan,94.5)
  const patch=patchOf(original,plan)
  assert.deepEqual(patch.profile.steps.map(step=>step.temperature),[94.5,93,0,94.5,94.5])
  assert.deepEqual(patch.profile.steps[1].limiter,{value:8.2,range:.6})
  assert.deepEqual(patch.profile.steps[1].exit,original.profile.steps[1].exit)
  assert.equal(patch.profile.steps[1].weight,4)
  assert.equal(patch.context, undefined)
  assert.equal(original.profile.steps[0].temperature,'94')
})

test('conditions and stage weight stay independent, changing control never reuses a limit in different units',()=>{
  const plan = planOf(original)
  const part=plan.profile.steps[1]
  part.weight=3.5
  part.limiter={value:4.5,range:.8}
  assert.equal(changePump(part,'pressure'),false)
  part.limiter=null
  assert.equal(changePump(part,'pressure'),true)
  assert.equal(part.pump,'pressure')
  assert.equal(part.flow,undefined)
  assert.equal(part.pressure,8)
  setExit(part,'flow-under')
  assert.equal(part.exit.condition,'under')
  assert.equal(part.exit.type,'flow')
  setExit(part,'time')
  assert.equal(part.exit,null)
  assert.equal(part.weight,3.5)
  assert.equal(plan.weight,36)
})

test('copy, remove and reorder retain full stages and the water-count boundary',()=>{
  const plan=planOf(original)
  const profile=plan.profile
  assert.equal(rearrange(plan,0,'copy'),1)
  assert.equal(profile.steps.length,6)
  assert.equal(profile.target_volume_count_start,3)
  assert.equal(rearrange(plan,1,'remove'),1)
  assert.equal(profile.target_volume_count_start,2)
  const finalName=profile.steps.at(-1).name
  assert.equal(rearrange(plan,4,'left'),3)
  assert.equal(profile.steps[3].name,finalName)
  assert.equal(segments(plan).at(-1).finish,54)
  assert.equal(segments(plan)[1].mode,'flow')
  assert.equal(segments(plan)[2].mode,'pressure')
  assert.equal(planOf(original).profile.steps.length,5)
})

test('invalid, non-espresso or out-of-bounds drafts cannot be submitted',()=>{
  for(const invalid of [null, {},{profile:{...profile,steps:[]}}, {profile:{...profile,beverage_type:'cleaning'}}]) assert.ok(checkPlan(planOf(invalid)))
  for(const override of [{pressure:100},{pressure:-1},{pump:'bogus'},{temperature:120},{seconds:-1},{seconds:135},{limiter:{value:90,range:1}},{exit:{type:'flow',condition:'over',value:'NaN'}}]){
    const plan=planOf(original)
    Object.assign(plan.profile.steps[2],override)
    assert.ok(checkPlan(plan))
  }
})

test('zero scale readings are real; missing, stale or negative targets are gaps, not invented zeros',()=>{
  const plan=planOf(original)
  const row=machine(0,0)
  const scale={weight:0,weightFlow:0,timestamp:row.timestamp}
  assert.equal(scaleReading(scale,start).weight,0)
  assert.equal(scaleReading(scale,start+5000).weight,null)
  assert.equal(readSample(row,plan,scale).target,8)
  assert.equal(readSample(row,plan,scale).difference,-.1)
  assert.equal(readSample(machine(1,2),plan,null).target,9)
  assert.equal(readSample(machine(1,2),plan,null).weight,null)
  assert.equal(readSample(machine(1,3,{targetPressure:-1}),plan,null).difference,null)
  assert.equal(readSample(machine(1,4,{targetPressure:0}),plan,null).target,0)
})

test('shot uses the actual timestamps and profile frames; no preheat time, no idle samples, new shot resets',()=>{
  const recorder=new Recorder()
  const plan=planOf(original)
  const prep=machine(-1000,0,{state:{state:'espresso',substate:'preparingForShot'}})
  const idle=machine(2000,0,{state:{state:'idle',substate:'idle'}})
  recorder.receive(prep,plan,null)
  assert.equal(recorder.points.length,0)
  recorder.receive(machine(0,0),plan,null)
  recorder.receive(machine(180,0,{flow:7.8}),plan,null)
  recorder.receive(machine(400,2),plan,null)
  recorder.receive(machine(320,2),plan,null)
  recorder.receive(machine(1510,2),plan,null)
  assert.equal(recorder.points.length,4)
  assert.equal(recorder.points.at(-1).time,1.51)
  assert.equal(recorder.points.at(-1).gap,true)
  assert.equal(recorder.points[2].phase,2)
  assert.equal(statsAt(recorder.points,1)[0].average,.15)
  plan.profile.steps[0].pump='pressure'
  assert.equal(recorder.plan.profile.steps[0].pump,'flow')
  recorder.receive(idle,plan,null)
  recorder.receive(idle,plan,null)
  assert.equal(recorder.active,false)
  assert.equal(recorder.points.length,4)
  recorder.receive(machine(4000,0),plan,null)
  assert.equal(recorder.points.length,1)
  assert.equal(recorder.points[0].time,0)
})

test('incremental summaries match full replay through scale gaps, settling, thinning and reset',()=>{
  const recorder=new Recorder()
  const plan=planOf(original)
  const weights=[120,120,120,120,120.4,120.6,121,null,121.5,122,123,123,124,110,111]
  for (const [i,weight] of weights.entries()) {
    const frame=machine(i*100,i<5?0:2,{pressure:9-Math.abs(i-6)})
    recorder.receive(frame,plan,weight==null?null:{weight,timestamp:frame.timestamp})
    assert.deepEqual(recorder.summary(),summary(recorder.points))
    assert.deepEqual(recorder.statsAt(i),statsAt(recorder.points,i))
    assert.deepEqual(recorder.statsAt(0),statsAt(recorder.points,0))
  }
  recorder.finalMass=4.2
  assert.deepEqual(recorder.summary(),summary(recorder.points,4.2))
  recorder.points=recorder.points.filter((_,i)=>i%2===0)
  assert.deepEqual(recorder.summary(),summary(recorder.points,4.2))
  assert.deepEqual(recorder.statsAt(recorder.points.length-1),statsAt(recorder.points,recorder.points.length-1))
  recorder.reset()
  assert.deepEqual(recorder.summary(),summary([]))
})

test('a delayed scale tare replaces the cup baseline before first drop', () => {
  const recorder = new Recorder()
  const plan = planOf(original)
  const weights = [...Array(12).fill(120), 0, 0, 0, 0, .4, .8, 1.2, 1.6]
  weights.forEach((weight, index) => {
    const frame = machine(index * 100, index < 12 ? 0 : 1)
    recorder.receive(frame, plan, {weight, timestamp:frame.timestamp})
  })
  const stats = summary(recorder.points)
  assert.equal(stats.first, 1.6)
  assert.equal(stats.output.toFixed(1), '0.3')
  assert.equal(stats.average.toFixed(2), '5.33')
})

test('lifting and replacing an untared cup before flow preserves its baseline', () => {
  for (const [lifted,placing] of [[1,[]], [5,[]], [15,[]], [5,[30,70,100]], [5,[60,126,123]]]) {
    const recorder = new Recorder()
    const plan = planOf(original)
    const weights = [
      ...Array(20).fill(120),
      ...Array(lifted).fill(.1),
      ...placing,
      ...Array.from({length:30 - lifted - placing.length}, (_,i) => 120 + (i % 3) * .06),
      ...Array.from({length:100}, (_,i) => 120 + i * .4)
    ]
    weights.forEach((weight, index) => {
      const frame = machine(index * 100, index < 30 ? 0 : 1)
      recorder.receive(frame, plan, {weight, timestamp:frame.timestamp})
    })
    const stats = summary(recorder.points)
    assert.equal(stats.first, 5.1)
    assert.equal(stats.netWeight.toFixed(1), '39.6')
    assert.equal(stats.average.toFixed(2), '4.04')
    assert.equal(summary(recorder.points.slice(0, 50)).first, null)
    assert.equal(summary(recorder.points.slice(0, 20 + lifted + placing.length)).first, null)
  }
})

test('a real tare clears the old offset even if the shot later reaches that weight', () => {
  for (const initial of [1.2, 5, 7, 120]) {
    const weights = [initial,initial,initial,initial,0,0,1,2,3,4,5,7,8]
    const points = weights.map((weight,index) => ({time:index/5,weight}))
    const stats = summary(points)
    assert.equal(stats.first, 1.2)
    assert.equal(stats.netWeight, 8)
  }
})

test('repeated machine frames cannot turn one scale reading into a stable baseline', () => {
  const recorder = new Recorder()
  const plan = planOf(original)
  const stale = {weight:7, timestamp:machine(0,0).timestamp}
  for (let i = 0; i < 4; i++) recorder.receive(machine(i * 100,0),plan,stale)
  for (let i = 4; i < 8; i++) {
    const frame = machine(i * 100,0)
    recorder.receive(frame,plan,{weight:7 + i / 10, timestamp:frame.timestamp})
  }
  assert.equal(summary(recorder.points).first,null)
})

test('only the matching saved shot can replace the last measured weight',()=>{
  const recorder=new Recorder()
  const plan=planOf(original)
  recorder.receive(machine(0,0),plan,null)
  recorder.shotEvent({shotId:'this-shot',state:'pouring'})
  const saved={ id:'this-shot',annotations:{actualYield:36.4},stopReason:'targetWeight' }
  recorder.saved(saved)
  assert.equal(recorder.finalMass,null)
  recorder.receive(machine(36000,0,{state:{state:'idle',substate:'idle'}}),plan,null)
  recorder.saved({...saved,id:'previous-shot'})
  assert.equal(recorder.finalMass,null)
  recorder.saved(saved)
  assert.equal(recorder.finalMass,36.4)
  assert.equal(recorder.reason,'targetWeight')
  assert.equal(recorder.verified,true)
  recorder.receive(machine(40000,0),plan,null)
  assert.equal(recorder.verified,false)
})

test('an interrupted stream never records the preceding cup under a new shot id',()=>{
  const recorder = new Recorder()
  const plan=planOf(original)
  recorder.receive(machine(0,1),plan,null)
  recorder.shotEvent({shotId:'older',state:'pouring'})
  recorder.gap=true
  recorder.shotEvent({shotId:'next',state:'pouring'})
  recorder.receive(machine(10000,2),plan,null)
  assert.equal(recorder.shotId,'next')
  assert.equal(recorder.points.length,1)
  assert.equal(recorder.points[0].time,0)
})

test('a resumed stream keeps its own shot but never absorbs the next one in either event order',()=>{
  const plan=planOf(original)
  for (const state of ['pouring','stopping','finished']) for (const order of ['machine','shot','same']) {
    const recorder = new Recorder()
    for (let i = 0; i < 50; i++) recorder.receive(machine(i * 100,2),plan,null)
    recorder.shotEvent({shotId:'older',state:'pouring'})
    recorder.gap=true
    if (order!=='shot') recorder.receive(machine(64700,2),plan,null)
    recorder.shotEvent({shotId:order==='same'?'older':'next',state})
    recorder.receive(machine(64800,2),plan,null)
    recorder.receive(machine(64900,2),plan,null)
    if (order==='same') {
      assert.equal(recorder.shotId,'older')
      assert.equal(recorder.points.length,53)
      continue
    }
    assert.equal(recorder.shotId,'next',state+' '+order)
    assert.ok(recorder.points.length && recorder.points.every(point=>point.time < 1),state+' '+order)
  }
})

test('a resumed stream that has ended keeps the previous cup in either event order',()=>{
  const plan=planOf(original)
  for (const state of ['pouring','stopping','finished']) for (const order of ['machine','shot','skipStep']) {
    const recorder = new Recorder()
    for (let i = 0; i < 50; i++) recorder.receive(machine(i * 100,2),plan,null)
    recorder.shotEvent({shotId:'older',state:'pouring'})
    recorder.gap=true
    const ending = machine(64700,0,{state:{state:order==='skipStep'?'skipStep':'idle',substate:'idle'}})
    if (order==='machine') recorder.receive(ending,plan,null)
    recorder.shotEvent({shotId:'next',state})
    if (order!=='machine') recorder.receive(ending,plan,null)
    assert.equal(recorder.active,false,state+' '+order)
    assert.equal(recorder.shotId,'older',state+' '+order)
    assert.equal(recorder.points.length,50,state+' '+order)
    recorder.receive(machine(70000,2),plan,null)
    assert.equal(recorder.points.length,1,state+' '+order)
  }
})

test('the next shot waits behind a finished cup until the machine closes its recording',()=>{
  const recorder = new Recorder()
  const plan=planOf(original)
  recorder.receive(machine(0,2),plan,null)
  recorder.shotEvent({shotId:'older',state:'pouring'})
  recorder.shotEvent({shotId:'older',state:'finished'})
  recorder.shotEvent({shotId:'next',state:'preheating'})
  recorder.receive(machine(100,2),plan,null)
  assert.equal(recorder.shotId,'older')
  assert.equal(recorder.points.length,2)
  recorder.receive(machine(200,0,{state:{state:'idle',substate:'idle'}}),plan,null)
  recorder.receive(machine(60000,2),plan,null)
  assert.equal(recorder.shotId,'next')
  assert.equal(recorder.points.length,1)
})

test('a shot event that arrives before its machine frame keeps its sticky flags',()=>{
  const plan=planOf(original)
  for (const resumed of [false,true]) {
    const recorder = new Recorder()
    if (resumed) {
      for (let i = 0; i < 50; i++) recorder.receive(machine(i * 100,2),plan,null)
      recorder.shotEvent({shotId:'older',state:'pouring'})
      recorder.gap=true
    }
    recorder.shotEvent({shotId:'next',state:'pouring',scaleLost:true,decision:{kind:'stop',reason:'targetVolume'}})
    recorder.receive(machine(64800,2),plan,null)
    assert.equal(recorder.shotId,'next',String(resumed))
    assert.equal(recorder.scaleLost,true,String(resumed))
    assert.equal(recorder.reason,'targetVolume',String(resumed))
    assert.equal(recorder.points.length,1,String(resumed))
  }
})

test('an event left by a shot that ended before the next one never carries into it',()=>{
  const plan=planOf(original)
  const idle = time => machine(time,0,{state:{state:'idle',substate:'idle'}})
  for (const order of ['machine','shot']) {
    const recorder = new Recorder()
    for (let i = 0; i < 50; i++) recorder.receive(machine(i * 100,2),plan,null)
    recorder.shotEvent({shotId:'one',state:'pouring'})
    recorder.gap=true
    recorder.shotEvent({shotId:'two',state:'stopping',event:'decision',scaleLost:true,decision:{kind:'stop',reason:'targetVolume'}})
    if (order==='machine') recorder.receive(idle(64700),plan,null)
    recorder.shotEvent({shotId:'two',state:'finished',event:'state',scaleLost:true})
    recorder.shotEvent({shotId:null,state:'idle',event:'state'})
    if (order==='shot') recorder.receive(idle(64700),plan,null)
    assert.equal(recorder.shotId,'one',order)
    assert.equal(recorder.points.length,50,order)
    recorder.receive(machine(90000,0,{state:{state:'espresso',substate:'preparingForShot'}}),plan,null)
    recorder.shotEvent({shotId:'three',state:'preheating',scaleLost:false})
    recorder.shotEvent({shotId:'three',state:'pouring',scaleLost:false})
    recorder.receive(machine(90100,2),plan,null)
    assert.equal(recorder.shotId,'three',order)
    assert.equal(recorder.scaleLost,false,order)
    assert.equal(recorder.reason,'',order)
    assert.equal(recorder.finished,false,order)
    assert.equal(recorder.upcoming,null,order)
    assert.equal(recorder.points.length,1,order)
  }
})
