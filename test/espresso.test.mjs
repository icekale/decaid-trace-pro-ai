import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyze } from '../src/analysis.js'
import { brewFacts, grindChange, compareContext, roastLevel, tastingLog, confirmedFeedback } from '../src/espresso.js'
import { spokenFields } from '../src/dictation.js'
import { Demo } from '../src/demo.js'

const step = (pump,goal,seconds,limit=0,transition='fast')=>({
  name:'',pump,[pump]:String(goal),seconds,limiter:{value:limit},temperature:90,sensor:'coffee',transition
})
const fill = (seconds,pressure=4)=>({...step('flow',8,seconds),exit:{type:'pressure',condition:'over',value:pressure}})
function italian(legacy=false) {
  const soak = legacy ? [fill(8)] : [fill(2),fill(6)]
  return [...soak,step('pressure',9,3),step('pressure',9,32,4.5)]
}
function decline(bar=6,end=4,limit=4) {
  return [fill(2),fill(18),step('pressure',bar,3),step('pressure',bar,bar===6?13:7,limit),step('pressure',end,30,limit,'smooth')]
}
function adaptive() {
  return [step('flow',8,5),fill(12,3),{...step('pressure',3,12),exit:{type:'flow',condition:'under',value:3}},step('pressure',.1,6),
    {...step('pressure',11,6,3.5,'smooth'),exit:{type:'pressure',condition:'over',value:7.7}},
    {...step('flow',1.5,0,8.6),exit:{type:'pressure',condition:'over',value:0}},step('flow',3.5,60,8.6,'smooth')]
}
function sample(steps,spans) {
  const measurements = []
  for (const [phase,seconds,target,source=phase] of spans) {
    const pump = steps[source].pump
    for (let i=0;i<seconds*4;i++) {
      const time = measurements.length/4
      const timestamp = new Date(1700000000000+1000*time).toISOString()
      measurements.push({machine:{timestamp,state:{state:'espresso',substate:time<2?'preinfusion':'pouring'},profileFrame:phase,
        targetPressure:pump==='pressure'?target:-1,targetFlow:pump==='flow'?target:-1,pressure:pump==='pressure'?target:6,
        flow:pump==='flow'?target:2,mixTemperature:94,targetMixTemperature:93,groupTemperature:90,targetGroupTemperature:91},
        scale:{timestamp,weightFlow:time<4?0:1.2,weight:Math.max(0,time-4)*1.2}})
    }
  }
  const context = {beanBatchId:'batch',grinderId:'grinder',grinderBurrs:'flat',targetDoseWeight:18,grinderSetting:'14.30',targetYield:35}
  return {id:'s',timestamp:'2026-01-01',workflow:{profile:{title:'Any name',beverage_type:'espresso',steps},context},measurements,stopReason:'targetWeight'}
}
const classic = ()=>sample(italian(),[[0,2,8],[1,2,8],[2,3,9],[3,9,9]])

test('demo includes the selected temperature sensor and setpoint in a review',()=>{
  const shot=analyze(new Demo(()=>{}).shots[0])
  const window=brewFacts(shot).windows[0]
  assert.equal(window.sensor,'coffee')
  assert.equal(window.targetTemp,93)
  assert.ok(Math.abs(window.temperature-93)<.4)
})

test('classic uses real pressure hold, scale flow and group sensor, without inventing a decline',()=>{
  const facts = brewFacts(analyze(classic()))
  assert.equal(facts.family,'classic')
  assert.equal(facts.duration,15.75)
  assert.equal(facts.first+facts.output,facts.duration)
  assert.equal(facts.stop,'targetWeight')
  assert.equal(facts.phaseStart,7)
  assert.equal(facts.windows[0].from,8)
  assert.equal(facts.windows[0].to,11)
  assert.equal(facts.windows[0].pressure,9)
  assert.equal(facts.windows[0].inlet,2)
  assert.equal(facts.windows[0].outlet,1.2)
  assert.equal(facts.windows[0].sensor,'coffee')
  assert.equal(facts.windows[0].temperature,90)
  assert.equal(facts.windows[0].targetTemp,91)
  assert.equal(facts.decline,null)
  const old = sample(italian(true),[[0,4,8],[1,3,9],[2,5,9]])
  old.workflow.profile.steps.at(-1).sensor='water'
  old.workflow.profile.steps[0].flow=4.5
  assert.equal(brewFacts(analyze(old)).windows[0].temperature,94)
  assert.equal(brewFacts(analyze(old)).family,'classic')
})

test('gentle and best overall use the observed decline, not a transient dip or nominal endpoint',()=>{
  const record = sample(decline(),[[0,2,8],[1,4,8],[2,3,6],[3,10,6]])
  record.measurements.at(-8).machine.pressure=3.8
  const gentle = brewFacts(analyze(record))
  assert.equal(gentle.family,'gentle')
  assert.equal(gentle.decline,null)
  assert.equal(gentle.phaseStart,9)
  const early = sample([fill(20),...decline().slice(2)],[[0,3,4],[1,3,6],[2,13,6]])
  early.workflow.profile.steps[0].flow=4
  assert.equal(brewFacts(analyze(early)).family,'gentle')
  const overall = sample(decline(8.4,6,3.5),[[0,2,8],[1,2,8],[2,3,8.4],[3,7,8.4],[4,6,8]])
  overall.measurements.at(-1).machine.pressure=7.9
  const facts = brewFacts(analyze(overall))
  assert.equal(facts.family,'overall')
  assert.equal(facts.decline.start,14)
  assert.equal(facts.decline.seconds,5.75)
  assert.equal(facts.decline.target,8)
  assert.equal(facts.decline.pressure,7.9)
  assert.equal(facts.windows.at(-1).from,15)
  overall.workflow.profile.title='Best overall pressure profile'
  overall.workflow.profile.steps[4].pressure=7
  assert.equal(brewFacts(analyze(overall)).family,null)
})

test('adaptive v3 aligns the post-pressurization inlet target, including collapsed legacy frames',()=>{
  for (const legacy of [false,true]) {
    const spans = legacy ? [[0,2,8],[1,5,3,2],[2,6,.2,3],[3,4,8,4],[4,8,1.7,6]] :
      [[0,2,8],[1,2,8],[2,5,3],[3,6,.2],[4,4,8],[6,8,1.7]]
    const record = sample(adaptive(),spans)
    const shot = analyze(record)
    const facts = brewFacts(shot)
    assert.equal(facts.family,'adaptive')
    assert.equal(facts.inferred,legacy)
    assert.equal(facts.phaseStart,legacy ? 17 : 19)
    assert.equal(facts.transition.inlet,2)
    assert.equal(facts.transition.target,1.7)
    assert.equal(facts.windows.at(-1).from,facts.phaseStart+2)
    assert.equal(facts.windows.at(-1).to,facts.phaseStart+5)
    assert.equal(shot.points.at(-1).target,1.7)
    assert.equal(shot.points.at(-1).phase,6)
    assert.equal(record.measurements.at(-1).machine.profileFrame,legacy ? 4 : 6)
    record.workflow.profile.title='Adaptive v3'
    record.workflow.profile.steps[4].exit.value=8.8
    assert.equal(brewFacts(analyze(record)).family,null)
  }
})

test('a legacy v3 with the zero-duration stage omitted keeps the two distinct fill stages',()=>{
  const record=sample(adaptive(),[[0,2,8],[1,2,8],[2,5,3],[3,6,.18],[4,4,8],[5,8,1.7,6]])
  const inferred=brewFacts(analyze(record))
  assert.equal(inferred.inferred,true)
  assert.equal(inferred.phaseStart,19)
  assert.equal(inferred.transition.target,1.7)
  for (const m of record.measurements.slice(-32)) m.machine.targetFlow=-1
  const uncertain=brewFacts(analyze(record))
  assert.equal(uncertain.phaseStart,null)
  assert.equal(uncertain.transition,null)
})

test('a skipped preinfusion needs corroborated targets and an observed, continuous hold',()=>{
  const record=sample(italian(true),[[0,3,9,1],[1,12,9,2]])
  record.workflow.profile.steps[0].flow=4.5
  for (const [i,m] of record.measurements.slice(0,12).entries()) m.machine.targetPressure=Math.min(9,i+1)
  const facts=brewFacts(analyze(record))
  assert.equal(facts.inferred,true)
  assert.equal(facts.phaseStart,3)
  for (const m of record.measurements.slice(12)) m.machine.targetPressure=3
  assert.equal(brewFacts(analyze(record)).phaseStart,null)
})

test('remaps only consistent legacy signals and rejects contradictory, incomplete or interrupted stages',()=>{
  const legacy = sample(decline(),[[0,4,8],[1,3,6,2],[2,13,6,3],[3,8,5,4]])
  assert.equal(brewFacts(analyze(legacy)).decline.start,20)
  assert.equal(brewFacts(analyze(legacy)).inferred,true)
  const missing = sample(italian(true),[[0,3,9,1],[1,12,9,2]])
  assert.equal(brewFacts(analyze(missing)).conflict,true)
  assert.equal(brewFacts(analyze(missing)).phaseStart,null)
  const faulty = classic()
  for (const {machine} of faulty.measurements.slice(-30)) Object.assign(machine,{targetPressure:-1,targetFlow:2})
  assert.equal(brewFacts(analyze(faulty)).phaseStart,null)
  const gaps = classic()
  gaps.measurements.splice(36,7)
  const interrupted = brewFacts(analyze(gaps))
  assert.equal(interrupted.usable,false)
  assert.ok(!interrupted.windows.some(w=>w.from<9&&w.to>10))
  const failed = classic()
  failed.stopReason='error'
  assert.equal(brewFacts(analyze(failed)).usable,false)
  failed.stopReason='targetWeight'
  failed.workflow.profile.beverage_type='cleaning'
  assert.equal(brewFacts(analyze(failed)).usable,false)
  const short = classic()
  short.measurements=short.measurements.slice(20)
  assert.equal(brewFacts(analyze(short)).usable,false)
  assert.equal(brewFacts(analyze({})).duration,null)
})

test('scale loss and frozen samples keep the independent measurements',()=>{
  const row = classic()
  for (const m of row.measurements) m.scale=null
  const facts=brewFacts(analyze(row))
  assert.equal(facts.windows[0].outlet,null)
  assert.equal(facts.windows[0].pressure,9)
  assert.equal(facts.first,null)
  assert.equal(facts.output,null)
  const stuck=classic()
  for (const m of stuck.measurements.slice(32)) m.scale=stuck.measurements[31].scale
  assert.equal(brewFacts(analyze(stuck)).windows[0].outlet,null)
})

test('comparable shots need a real batch or a matching explicit bag, profile and known mill direction',()=>{
  const a = analyze(classic()), b = analyze(classic())
  const logA = {grind:'4.20',rpm:'800',direction:'smaller'}
  const logB = {...logA,grind:'4.10'}
  assert.equal(compareContext(a,b,logA,logB).sameBatch,true)
  assert.equal(grindChange(a,b,logA,logB),'finer')
  assert.equal(grindChange(b,a,logB,logA),'coarser')
  assert.equal(grindChange(a,b,logA,{...logB,rpm:''}),null)
  b.plan.context.beanBatchId=null
  a.plan.context.beanBatchId=null
  assert.equal(compareContext(a,b,logA,logB).sameBatch,false)
  assert.equal(compareContext(a,b,{bag:'July'},{bag:'July'}).sameBatch,true)
  b.plan.profile.steps.at(-1).temperature=92
  assert.equal(compareContext(a,b).sameRecipe,false)
  b.plan.profile.steps.at(-1).temperature=90
  b.plan.profile.target_volume_count_start=3
  assert.equal(compareContext(a,b).sameRecipe,false)
  b.plan.profile.target_volume_count_start=undefined
  b.plan.weight=45
  assert.equal(compareContext(a,b).sameRecipe,false)
  b.plan.weight=a.plan.weight
  b.record.workflow.context.targetWaterVolume=42
  assert.equal(compareContext(a,b).sameRecipe,false)
  b.record.workflow.context.targetWaterVolume=undefined
  b.plan.dose=17.5
  assert.equal(compareContext(a,b).sameRecipe,false)
  assert.equal(roastLevel('medium-light'),'medium-light')
  assert.equal(roastLevel('中深烘焙'),'medium-dark')
  assert.equal(roastLevel('unreported'),'')
  assert.deepEqual(confirmedFeedback({bag:'private',mill:'private',text:'private',grind:'23.00',rpm:'880',taste:'ok',speed:'fast',roast:'medium'}),
    {grind:'23.00',rpm:880,taste:'ok',speed:'fast',roast:'medium'})
  assert.deepEqual(confirmedFeedback({grind:'private',rpm:'undocumented',taste:'private',speed:'private',roast:'private',direction:'private'}),{})
})

test('stock stages require consistent timing, conditional exits and inlet or pressure caps',()=>{
  const row=sample(adaptive(),[[0,2,8],[1,2,8],[2,5,3],[3,6,.18],[4,4,8],[6,8,1.7]])
  row.workflow.profile.steps[2].exit.condition='over'
  assert.equal(brewFacts(analyze(row)).family,null)
  const altered=sample(decline(8.4,6,3.5),[[0,2,8],[1,2,8],[2,3,8.4],[3,7,8.4],[4,6,8]])
  altered.workflow.profile.steps[4].seconds=5
  assert.equal(brewFacts(analyze(altered)).family,null)
  const custom=classic()
  custom.workflow.profile.steps.at(-1).exit={type:'flow',condition:'under',value:2}
  assert.equal(brewFacts(analyze(custom)).family,null)
})

test('a hole in scale coverage and a replacement cup cannot produce confident cup feedback',()=>{
  const row=classic()
  for (const m of row.measurements.slice(34,40)) m.scale=null
  assert.equal(brewFacts(analyze(row)).windows[0].outlet,null)
  const changed=classic()
  changed.annotations={actualYield:32}
  for (const m of changed.measurements.slice(-12)) m.scale.weight=0
  assert.equal(brewFacts(analyze(changed)).first,null)
  assert.equal(brewFacts(analyze(changed)).windows[0].outlet,null)
  const legacy=classic()
  for (const {machine} of legacy.measurements) {
    machine.targetGroupTemperature=-1
    machine.groupTemperature=0
  }
  const window=brewFacts(analyze(legacy)).windows[0]
  assert.equal(window.temperature,null)
  assert.equal(window.targetTemp,null)
})

test('unknown and malformed plans do not trigger stock advice or disrupt legacy analysis',()=>{
  const missing=classic()
  missing.workflow.profile.steps=null
  assert.equal(brewFacts(analyze(missing)).phaseStart,null)
  const malformed=classic()
  malformed.workflow.profile.steps[3]=null
  assert.equal(brewFacts(analyze(malformed)).family,null)
  const unknown=classic()
  unknown.workflow.profile.steps[1].pump='steam'
  assert.equal(brewFacts(analyze(unknown)).family,null)
  const wrong=classic()
  for (const {machine} of wrong.measurements.slice(28)) machine.targetPressure=4
  assert.equal(brewFacts(analyze(wrong)).phaseStart,null)
  const gap=classic()
  gap.measurements.splice(24,6)
  const partial=brewFacts(analyze(gap))
  assert.equal(partial.phaseStart,null)
  assert.equal(partial.usable,false)
})

test('local observations round-trip precisely, isolate sessions and detect competing writes',()=>{
  const storage=new Map()
  const disk={getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}
  const row=classic()
  const log=tastingLog({demo:false},disk)
  const other=tastingLog({demo:false},disk)
  const draft=log.read(row)
  log.save(row,{bag:'A',grind:'23.00',excluded:'failed'},draft)
  assert.equal(other.read(row).grind,'23.00')
  assert.equal(other.read(row).excluded,'failed')
  assert.throws(()=>other.save(row,{grind:'25'},draft))
  assert.deepEqual(log.read({...row,timestamp:'2026-01-02'}),{})
  const demo=tastingLog({demo:true},disk)
  assert.deepEqual(demo.read(row),{})
  demo.save(row,{grind:'1.20'},{})
  assert.equal(demo.read(row).grind,'1.20')
  log.remove(row.id)
  assert.deepEqual(log.read(row),{})
  assert.equal(storage.size,0)
})

test('spoken observations distinguish past, plans, uncertainty, roast names and a separate preference',()=>{
  const note = spokenFields('昨天刻度十七，这杯刻度二十三，八百转，中深烘焙。味道还行，流速稍微快了一点。下杯想试二十。')
  assert.equal(note.grind,'23')
  assert.equal(note.rpm,'800')
  assert.equal(note.speed,'fast')
  assert.equal(note.taste,'ok')
  assert.equal(note.roast,'medium-dark')
  assert.equal(spokenFields('研磨刻度四点一零，转速没动').grind,'4.10')
  for (const phrase of ['刻度可能是19','昨天刻度24','下杯调到24','刻度4.2，刻度4.3','刻度忘了','是不是要磨到19？','刻度21，记不清了']) {
    assert.equal(spokenFields(phrase).grind,undefined,phrase)
  }
  assert.equal(spokenFields('中度烘焙 V3，满意想复现').roast,undefined)
  assert.equal(spokenFields('满意，想复现').taste,undefined)
  assert.deepEqual(spokenFields('想复现，流速正好，入口醇厚'),{speed:'right'})
  assert.deepEqual(spokenFields('今天刻度十一，流速比昨天快'),{grind:'11',speed:'fast'})
  assert.equal(spokenFields('感觉不快，转速没动').rpm,undefined)
})

test('spoken readings keep traditional decimals and the final value of explicit corrections',()=>{
  assert.deepEqual(spokenFields('刻度四點三，八百轉'),{grind:'4.3',rpm:'800'})
  assert.deepEqual(spokenFields('刻度十二點五'),{grind:'12.5'})
  assert.deepEqual(spokenFields('研磨刻度二十三點零五'),{grind:'23.05'})
  for (const phrase of ['刻度12调到11','刻度12改成11','刻度由12调到11','刻度十二換成十一','刻度12，调回了11']) {
    assert.deepEqual(spokenFields(phrase),{grind:'11'},phrase)
  }
  assert.deepEqual(spokenFields('這杯刻度從4.20調到4.10，轉速從八百轉調到九百轉，還想調'),{grind:'4.10',rpm:'900',taste:'adjust'})
  assert.deepEqual(spokenFields('轉速兩千改成一千兩百，刻度十三調到十二又調回十三'),{grind:'13',rpm:'1200'})
  assert.deepEqual(spokenFields('刻度12调整到11，轉速九百轉調高到一千轉'),{grind:'11',rpm:'1000'})
  for (const phrase of ['刻度12改成','刻度12换成多少忘了','刻度12调到11或10','刻度十二調細一點','下次刻度12改成11',
    '轉速八百轉改成','轉速八百轉調高','转速900 rpm 改高一点','刻度12调到11？','刻度四點二改成四點一嗎']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
})

test('dictation skips suggestions, negation and questions in both Chinese scripts',()=>{
  for (const phrase of [
    '建議刻度調到四點一','準備把刻度調到四點一','想讓刻度調到四點一','這杯刻度調到四點一會怎樣',
    '這杯刻度調到四點一會怎麼樣','別用刻度四點三','並非刻度四點三','應該刻度四點一','考慮試刻度四點三',
    '幾號刻度，是刻度四嗎','刻度12號','建议这杯刻度调到四点一','建議這杯刻度調到四點一',
    '是否要把刻度調到四點一','如果這杯刻度是四點三','計畫把轉速調到一千轉','別用九百轉',
    '建議用淺烘焙，刻度四點一','下一杯改成刻度十一，轉速八百轉','請把刻度調成四點三','下回用刻度四點三',
    '請問用刻度十二可以嗎','推薦刻度四點二','如果調到刻度十二呢','建议把转速提到八百转',
    '我想要刻度四点一','想提问，刻度四点二','要用刻度21','约刻度21','預計用刻度四點二','假設刻度四點三',
    '以後用刻度四點三','我會選刻度四點三','建議，今天用刻度四點一','我想問問，刻度四點二','试一下刻度四点二',
    '可以用刻度四点一','要把刻度調到四點一','提議先用刻度十二','應否用刻度十二','需要刻度四点一','这包豆昨天用刻度十二'
  ]) assert.deepEqual(spokenFields(phrase),{},phrase)
  assert.deepEqual(spokenFields('建議刻度四點三，實際用了刻度四點二，轉速九百轉'),{grind:'4.2',rpm:'900'})
  assert.deepEqual(spokenFields('上次是刻度四點三，現在刻度四點二'),{grind:'4.2'})
})

test('linked corrections use the last explicit setting and discard unresolved changes',()=>{
  for (const phrase of [
    '这杯刻度12，然后调到11','这杯刻度12，接着调到11','刻度12，后来改成11','刻度12，改11','刻度12往细调到11',
    '刻度12，然後往細調到11','刻度12後來又換成11','刻度12，之後改成十三，最後調回了十一','刻度12 调到 11',
    '刻度12，但是后来调成11','刻度12，然後我把它改到11','刻度12，後來調回11了','刻度十二，调细到十一'
  ]) assert.deepEqual(spokenFields(phrase),{grind:'11'},phrase)
  assert.deepEqual(spokenFields('刻度七點五，然後調到七點四零，轉速八百轉，接著改成九百轉'),{grind:'7.40',rpm:'900'})
  for (const phrase of ['刻度12，然后调到','刻度12，接着调细了一格','刻度12，後來改成多少忘了','刻度12，后来改成11还是10',
    '刻度12，然后调到11吗','刻度12，之后又改了','刻度12往细调了一点','轉速八百轉，接著改高了一百轉',
    '转速九百往细调到十一','刻度十二，调高到九百','刻度十二，往高调到九百转','刻度12，往细调1']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  assert.deepEqual(spokenFields('刻度12，后来转速改成900转'),{grind:'12',rpm:'900'})
  assert.deepEqual(spokenFields('刻度12，下一杯调到11'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，后来温度调到93度，转速800'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('转速九百，调细到十一'),{grind:'11'})
  assert.deepEqual(spokenFields('转速从八百转调高到了九百转，刻度从十调细到九'),{grind:'9',rpm:'900'})
  assert.deepEqual(spokenFields('转速九百，接着往低调到了八百转'),{rpm:'800'})
  assert.deepEqual(spokenFields('这杯刻度十二，转速八百转，味道还想再调一下'),{grind:'12',rpm:'800',taste:'adjust'})
  assert.deepEqual(spokenFields('昨天刻度十二，今天刻度十五，中途又調回十二，轉速八百'),{grind:'12',rpm:'800'})
  for (const phrase of ['刻度12，流速快了，后来调到11','刻度12，调整一阵后换成11','刻度12，然后改成11，或者10',
    '刻度12.3、12.5之间','刻度12，或者13','刻度12，后来又改过，记不清了','刻度12，疑似11',
    '刻度12，还是用11','刻度12，后来是11','刻度12，最后11','刻度12，可能十一','刻度12，然后变成11',
    '刻度12，中间磨细一格','刻度12，記不太清','刻度12，再往细磨一格','刻度12，后来磨细到11',
    '原本刻度十二，萃取之前调回十一']) {
    assert.equal(spokenFields(phrase).grind,undefined,phrase)
  }
})

test('only statements about the current shot can supply a dial or motor setting',()=>{
  for (const phrase of ['下一次刻度调到四点一','下一次刻度調到四點一','下一次用刻度四点一','下一回刻度四点一',
    '我会把刻度调到四点一','我會把刻度調到四點一','该把刻度调到四点一了','該把刻度調到四點一了',
    '应当把刻度调到四点一','得把刻度调到四点一','等会儿把刻度调到四点一','待會刻度調到四點一',
    '回头把刻度调到四点一','最好用刻度四点一','若刻度调到四点一','目标刻度四点一','明早刻度四点一',
    '后天刻度四点一','下一回，轉速九百轉','回頭，刻度四點二，九百轉','目標轉速八百轉','下次再用刻度十一',
    '酌情把刻度调到十二','能否用十，甚至刻度十一','例如转速九百转','某款磨豆机推荐的刻度十二',
    '目标是刻度四点一，转速900','下一个杯子刻度四点一，转速900']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  assert.deepEqual(spokenFields('今天刻度十二，八百转，下一次刻度十一，转速九百'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('上一次刻度十二，這杯刻度十三，轉速八百轉，流速有點兒快'),{grind:'13',rpm:'800',speed:'fast'})
  assert.deepEqual(spokenFields('下一回转速八百，这杯用的是刻度四点二零，转速九百'),{grind:'4.20',rpm:'900'})
  assert.deepEqual(spokenFields('我的研磨刻度是12，磨豆机转速900转'),{grind:'12',rpm:'900'})
  assert.deepEqual(spokenFields('这杯刻度4.20，九百转每分钟，味道还行'),{grind:'4.20',rpm:'900',taste:'ok'})
  assert.deepEqual(spokenFields('目标水温93，刻度十二，转速八百转'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('上一次刻度十二，剛才刻度十一，轉速八百'),{grind:'11',rpm:'800'})
})

test('a later unlabelled reading invalidates an earlier setting independently of the correction verb',()=>{
  for (const suffix of ['后来用了11','後來用了11','最后用的是11','最后定在11','后来设成11','实际是11',
    '更正为11','后面用11','接下来11','后来变到11','最终用了11','后来拧到11','实际上是十一点五',
    '纠正一下，是十一','应该是十一才对','后来用了11流速偏慢','實際用了十一，轉速八百轉',
    '其实到了11啊','后面用了十一磨的','后来重新设在11才是','不是这个数，是11呀']) {
    assert.equal(spokenFields('刻度12，'+suffix).grind,undefined,suffix)
  }
  assert.deepEqual(spokenFields('刻度12，转速800，后来用了11'),{})
  assert.deepEqual(spokenFields('刻度12，转速800，刻度后来设成11'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度4.20，转速八百，后来调到4.10'),{})
  assert.deepEqual(spokenFields('刻度12，转速800，后来调到11'),{})
  assert.deepEqual(spokenFields('刻度12，转速800，后来调高到900'),{grind:'12',rpm:'900'})
  assert.deepEqual(spokenFields('刻度12，转速800，后来调到900转'),{grind:'12',rpm:'900'})
  assert.deepEqual(spokenFields('转速800，后来调到900'),{rpm:'900'})
  assert.deepEqual(spokenFields('刻度12，后来温度93，压力8.4，18克粉，萃取28秒，液重34克，转速八百转'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，水温调到93，进水是2.1，杯流1.6，时间28'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('这次刻度十二，九百转，压力从八点四降到六，粉量18g，34秒，36克，流速快了一点'),
    {grind:'12',rpm:'900',speed:'fast'})
  assert.deepEqual(spokenFields('刻度十二，转速八百，口感一般般'),{grind:'12',rpm:'800',taste:'ok'})
  assert.equal(spokenFields('刻度十二，流速快了所以最后用了十一').grind,undefined)
  assert.equal(spokenFields('刻度12，流速快了之后才改到11').grind,undefined)
  assert.deepEqual(spokenFields('刻度12，转速800，流速快了就加了一百转'),{grind:'12',speed:'fast'})
  assert.deepEqual(spokenFields('刻度12，转速800，研磨度调细了一格'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，调整了压力到8.4bar'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，中度烘焙V3，口感还行，再来一杯'),{grind:'12',rpm:'800',taste:'ok'})
  assert.deepEqual(spokenFields('刻度12，后来调到了11，转速八百转'),{grind:'11',rpm:'800'})
})

test('a second RPM or a relative speed change invalidates only the previous RPM',()=>{
  for (const phrase of ['转速800，然后900转','转速800，后来900转','转速八百，最后用了九百转','转速八百，提高了一百转',
    '轉速八百，後來九百轉','转速800，后来用900转','八百转，后来九百转','转速800，后来是900转',
    '转速800，最后900rpm','这杯八百转，最后用了九百转','转速800，900转','转速八百，提高了100 RPM',
    '转速800，后来900转每分钟','转速八百，后来九百','转速八百，降了一百转，感觉流速稍快',
    '转速800，转速提高了一百转','转速八百，转速最后定在九百','转速800，转速加了100rpm']) {
    const result=spokenFields('刻度四点一零，'+phrase)
    assert.equal(result.rpm,undefined,phrase)
    if (phrase!=='转速八百，后来九百') assert.equal(result.grind,'4.10',phrase)
  }
  assert.deepEqual(spokenFields('转速800，刻度十二，最终用的900转'),{grind:'12'})
  assert.deepEqual(spokenFields('转速800，刻度十二，明天用900转'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('刻度十二，转速八百转，后来改到九百转'),{grind:'12',rpm:'900'})
  assert.deepEqual(spokenFields('今天刻度12，800转，昨天是900转，明早准备加100转'),{grind:'12',rpm:'800'})
})

test('a later correction supersedes earlier readings even after an aside or suggestion',()=>{
  for (const aside of ['觉得要调细一点','感觉该调细了','太快了得调细','我觉得调细会好些','感觉应该调细',
    '没想到流速这么快','是不是太粗了','流速太快需要调细','朋友建议调细','流速是不是太快了','打算调细',
    '想调细一点','希望流速慢一点','考虑到流速','等会儿发现太快','回头一看太快']) {
    assert.equal(spokenFields('刻度12，'+aside+'，后来用了11').grind,undefined,aside)
    assert.equal(spokenFields('刻度12，'+aside+'，最后定在11').grind,undefined,aside)
  }
  for (const phrase of ['转速800，觉得要调高，后来900转','转速800，感觉该调快，最后用了900转',
    '转速800，需要提高，后来900转','转速800，没想到太快，后来用了900转','转速800，想快一点，最后用了900转']) {
    assert.deepEqual(spokenFields('刻度12，'+phrase),{grind:'12'},phrase)
  }
  for (const phrase of ['刻度12，上一杯太快，所以用了11','刻度12，后来试了11','刻度12，后来试着调到11',
    '刻度12，流速是不是太快了，后来改成11','刻度12，想调细，实际用了11','刻度12，应该调细，结果又改了',
    '刻度12，想调细一点，不对是11','刻度12，想调细一点，后来转速800，刻度改11',
    '刻度12，比上次细了一点，后来用了11','刻度12，想调细，刻度不是12是11','刻度12，我觉得应该调细最后用了11',
    '刻度12，等一下，不对是11','刻度12，等一下，不对，我记错了','刻度12，想调细点不对是11']) {
    assert.equal(spokenFields(phrase).grind,undefined,phrase)
  }
  for (const suffix of ['感觉应该调细','觉得要调细一点','下次想试11','下一次刻度十一，转速九百','下周，转速九百转',
    '昨天用了刻度十一，转速九百','下一杯用的是刻度十一','上一杯刻度十一，转速900','觉得可以稍微调细一点',
    '等一下再调','稍后，压力9','下一杯用刻度十一，后来又调到十，九百转']) {
    assert.deepEqual(spokenFields('这杯刻度12，八百转，'+suffix),{grind:'12',rpm:'800'},suffix)
  }
  for (const phrase of ['下周，转速九百转','等一下，转速九百转','稍后，刻度十一，八百转','晚點，刻度十一',
    '下一杯，最后调到11，转速八百','昨天刻度12，后来用了11','这杯刻度调到四点一口感会更好',
    '我想试试，最后刻度十一，转速九百','等会儿，然后调到11，转速800','接下来，刻度四点二，转速九百',
    '试着，刻度四点二','应该，转速八百','如果，最后刻度十二','这杯据说刻度十二',
    '等会儿，最后刻度四点二，转速九百']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
})

test('a pause can signal a correction without supplying a new setting',()=>{
  for (const phrase of ['刻度12，等一下，刻度11','刻度十二，等一下，是十一点五','刻度12，等一下是11',
    '这杯刻度12，稍后，刻度11','刻度12，稍后刻度11','刻度12，先等一下是11','刻度12，等一下，11',
    '刻度12，等一下，不是12是11','刻度12，等一下，好像是11',
    '刻度12，等一下，应该是11','刻度12，等一下，我看看，是11','刻度12，等下是11','刻度十二，等一下，實際是十一']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  for (const phrase of ['八百转，等一下，九百转','转速800，等一下，是900转','八百转，等一下，转速900']) {
    assert.deepEqual(spokenFields('这杯刻度12，'+phrase),{grind:'12'},phrase)
  }
  assert.deepEqual(spokenFields('这杯刻度12，八百转，稍后，刻度11，九百转'),{})
  assert.deepEqual(spokenFields('这杯刻度12，稍后刻度11，九百转'),{})
  assert.deepEqual(spokenFields('刻度12，等一下，转速800，刻度11'),{})
  assert.deepEqual(spokenFields('刻度12，等一下，刻度11，转速800，味道还行'),{rpm:'800',taste:'ok'})
  assert.deepEqual(spokenFields('刻度12，等一下，11，转速800'),{rpm:'800'})
  for (const phrase of ['等下，转速900','稍后，刻度11，转速800','等一下，九百转']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
})

test('past comparisons cannot hide a later correction or supply values for the current cup',()=>{
  for (const aside of ['之前流速太快','上一杯太快','跟昨天一样','和上次一样','昨天也是12','昨天的豆子','上次太快']) {
    for (const change of ['后来调到11','后来用了11','后来调到了11','最后细了一格','不对是11','磨细了点','我改成了11']) {
      assert.deepEqual(spokenFields('刻度12，'+aside+'，'+change),{},aside+' '+change)
    }
  }
  assert.deepEqual(spokenFields('转速800，跟昨天一样，后来提高了'),{})
  assert.equal(spokenFields('刻度12，之前太快，后来调到11转速800').grind,undefined)
  assert.equal(spokenFields('刻度12，之前太快，调磨豆机的刻度为11').grind,undefined)
  assert.equal(spokenFields('刻度12，之前太快，刻度是11').grind,undefined)
  assert.equal(spokenFields('刻度12，上次太快，改到了11').grind,undefined)
  assert.equal(spokenFields('转速800，上次流速快，转速提高了').rpm,undefined)
  assert.deepEqual(spokenFields('这杯刻度12，转速800，之前太快，刻度是11'),{rpm:'800'})
  assert.deepEqual(spokenFields('这杯转速800，刻度12，上次太慢，转速是900'),{grind:'12'})
  assert.deepEqual(spokenFields('这杯刻度12，八百转，上一杯刻度十一，后来用了十，转速900'),{})
  assert.deepEqual(spokenFields('这杯刻度12，昨天是11'),{grind:'12'})
  assert.deepEqual(spokenFields('这杯刻度12，八百转，昨天转速九百，刻度11'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，昨天太快，今天转速800'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('这杯刻度12，下一杯试11，最后调到10'),{grind:'12'})
})

test('a grinder adjustment remains relevant in the same breath as a measurement or bean',()=>{
  for (const change of ['压力太低所以磨细了一点','流速太快后来调细了','进水太快后来往细调了一点','后来豆子磨细了',
    '压力峰值8.6后来细了一点','杯流太快就磨细了','水温93后来调细了','流速太快就调细了一格','磨豆机调细了']) {
    const {grind,rpm}=spokenFields('刻度12，八百转，'+change)
    assert.deepEqual({grind,rpm},{grind:undefined,rpm:'800'},change)
  }
  for (const change of ['流速太慢后来提高了','杯流太快所以转速降低了','后来把磨豆机转速调低了',
    '流速太快转速调低了','磨豆机转速后来改小了一点','压力太低转速又加快了']) {
    const {grind,rpm}=spokenFields('刻度12，转速800，'+change)
    assert.deepEqual({grind,rpm},{grind:'12',rpm:undefined},change)
  }
  for (const phrase of ['调高了水温','压力降低了一点','后来换了豆子','流速加快了','水温93，下一杯磨细一点',
    '压力后来降低了一点','流速后来快了一点','压力后来到了9']) {
    assert.deepEqual(spokenFields('刻度12，八百转，'+phrase),{grind:'12',rpm:'800'},phrase)
  }
  for (const phrase of ['压力不太确定','杯流记不清了','评分忘了','温度记错了','时间不对','水温后来调到93度']) {
    assert.deepEqual(spokenFields('刻度12，八百转，'+phrase),{grind:'12',rpm:'800'},phrase)
  }
})

test('uncertain memory and ambiguous changes clear affected readings regardless of punctuation',()=>{
  for (const caveat of ['不太确定','不是很确定','想不起来了','记不太得了','忘了是不是12','可能记错了',
    '没把握','存疑','不太記得','我不太確定','没记住','不清楚了']) {
    assert.deepEqual(spokenFields('刻度12，'+caveat),{},caveat)
    assert.deepEqual(spokenFields('刻度12，转速800，转速'+caveat),{grind:'12'},caveat)
  }
  for (const phrase of ['刻度12，转速800，后来调小了一点','刻度12，转速800，后来调大了一点','刻度12，八百转，后来往回调了一点',
    '刻度12，转速800后来调到11','刻度12，转速800后来调到9','转速800，刻度12后来调到900','刻度12转速800然后调到11']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  assert.deepEqual(spokenFields('刻度12，转速800，后来刻度调小了'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，后来又紧了一点'),{rpm:'800'})
  assert.deepEqual(spokenFields('转速800，刻度12，后来快了一点'),{grind:'12'})
  assert.deepEqual(spokenFields('转速800，刻度12，后来转速调快了'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，转速800后来调高到900'),{grind:'12',rpm:'900'})
  assert.deepEqual(spokenFields('刻度12，转速800后来调到150'),{})
  assert.deepEqual(spokenFields('刻度12，转速800直接调到900转'),{grind:'12'})
})

test('future experiments and tentative settings cannot become the saved shot by word order',()=>{
  for (const phrase of ['所以，刻度11，下次试试','刻度调到11，下次试试','刻度11，下次再试','晚上刻度调到11',
    '下次准备调细，所以，刻度11','这杯原定刻度12','这杯本应刻度12','这杯理论上刻度12','那杯刻度12，这杯11']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  assert.deepEqual(spokenFields('这杯刻度12，转速800，下次试试刻度11'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('这杯刻度12，转速800，下次试试'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，流速太快，下次试试'),{grind:'12',speed:'fast'})
  assert.deepEqual(spokenFields('刻度12，后来打算改11'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，后来想改成11'),{grind:'12'})
})

test('additional brew units and spoken motor shorthand stay separate from the raw dial',()=>{
  for (const note of ['粉重18','出液量36','峰值8.6','萃取量36','出杯36','流速最快2.5','进18出36','总水量50']) {
    assert.deepEqual(spokenFields('刻度12，转速800，'+note),{grind:'12',rpm:'800'},note)
  }
  for (const [spoken,rpm] of [['一千二','1200'],['八百五','850'],['两千一','2100'],['一千零二','1002'],['一千二百','1200']]) {
    assert.deepEqual(spokenFields('刻度十一点五，转速'+spoken),{grind:'11.5',rpm},spoken)
  }
  assert.deepEqual(spokenFields('刻度一千二'),{})
  assert.deepEqual(spokenFields('转速一千二调到900'),{rpm:'900'})
  assert.deepEqual(spokenFields('转速八百五后来调到九百'),{rpm:'900'})
  assert.deepEqual(spokenFields('原来是刻度十二，后来改成十一'),{grind:'11'})
  assert.deepEqual(spokenFields('刻度原来是12，后来调到11'),{grind:'11'})
  assert.deepEqual(spokenFields('刻度12，粉量18克，后来调到11克'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，粉量18克，后来调到11'),{})
  assert.deepEqual(spokenFields('粉量18克，刻度12，后来调到11'),{grind:'11'})
})

test('brew results after a grinder change cannot stand in for a final setting',()=>{
  for (const change of ['后来调了一下才25秒','调整之后28秒','调完之后28秒','调了以后28秒出36克',
    '后来又调了一下变成30秒','后来调了下25秒就出完了','粉重18克就调了一下','出液量36就改了',
    '峰值太高就调了一下','后来改了一下出液36克','调整以后萃取率20%','流速太快调了一下',
    '压力太高就改了','后来调了一下出了36克','后来调了一下，25秒','换了豆子又调了一下才25秒',
    '豆子太新调了一下','换豆子后改了']) {
    const {grind,rpm}=spokenFields('刻度12，八百转，'+change)
    assert.deepEqual({grind,rpm},{grind:undefined,rpm:undefined},change)
  }
  assert.deepEqual(spokenFields('刻度十二，後來調了一下才二十五秒'),{})
  assert.deepEqual(spokenFields('刻度12转速800后来又调了一下'),{})
  assert.deepEqual(spokenFields('刻度12转速800后来调了一下28秒出了36克'),{})
  assert.deepEqual(spokenFields('转速800，刻度12粉重18克后来调了一下'),{})
  assert.deepEqual(spokenFields('转速800，刻度1228秒后来改了'),{})
  assert.deepEqual(spokenFields('刻度12，转速800粉重18克后来调了一下'),{})
  assert.deepEqual(spokenFields('刻度12，转速800粉重18克后来调细了'),{})
  assert.deepEqual(spokenFields('刻度12转速800压力不够所以磨细了一点'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12压力不够所以细了一点'),{})
  assert.deepEqual(spokenFields('刻度12压力不够所以没磨细'),{grind:'12'})
})

test('a named grinder change and an explicit brew target have separate effects',()=>{
  for (const phrase of ['后来刻度调了一下才25秒','研磨度调整之后28秒','刻度调了一下28秒','刻度后来调了一下压力太低',
    '刻度后来调了一下','水温调高一度然后刻度调了一下','刻度改了再调高水温','刻度12不够，刻度11',
    '刻度动了一下才25秒','研磨度变了以后才25秒','压力不太高所以磨细了',
    '压力太低所以细了一点','压力不够所以细了一点','壓力不足於是磨細了','于是细了一格','接着粗了点','随后细了些',
    '之后粗了一点','后面细了点','稍细了一点','略粗了一点']) {
    assert.deepEqual(spokenFields('刻度12，八百转，'+phrase),{rpm:'800'},phrase)
  }
  for (const phrase of ['后来转速调了一下才25秒','转速调整之后28秒','上一杯太快，转速后来提了','转速变了些才25秒']) {
    assert.deepEqual(spokenFields('刻度12，八百转，'+phrase),{grind:'12'},phrase)
  }
  for (const phrase of ['粉量18克，后来调到11克','水温后来调到93度','后来调了一下水温','调高了水温',
    '调整了压力到8.4bar','总时长调到28秒','后来换了豆子','压力在8到9之间','后来调高了一度','预浸时间调到8秒',
    '压力不够所以没磨细','壓力不夠但未調整刻度','后来又调了下水温','后来调的是水温','改完水温93度',
    '后来调节了水温','这杯换了豆子','豆子换了','后来改用新豆子','我没有动刻度','转速没动']) {
    assert.deepEqual(spokenFields('刻度12，转速800，'+phrase),{grind:'12',rpm:'800'},phrase)
  }
})

test('uncertainty in a reading also applies to conflicting values that follow it',()=>{
  for (const phrase of ['刻度12不太确定，刻度11','刻度十二不太確定，刻度十一','刻度12，不太确定，刻度11',
    '转速800不太确定，转速900','刻度12，转速800，不太确定不对是11','刻度12，转速800，不太确定，不对是11',
    '刻度12，转速800，都不太确定','刻度十二，轉速八百，兩個都不確定']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  assert.deepEqual(spokenFields('刻度12，转速800不太确定，九百转'),{grind:'12'})
  assert.deepEqual(spokenFields('转速800，刻度12不太确定，刻度11'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，压力不太确定'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，八百转，不太确定所以细了一点'),{})
  assert.deepEqual(spokenFields('转速800，不太确定所以细了一点'),{})
  assert.deepEqual(spokenFields('刻度12，转速800，温度不确定所以细了一点'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，转速不确定后来刻度又改了'),{})
  assert.deepEqual(spokenFields('刻度12，转速800，转速记不清了后来提了'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，转速800，不太确定转速是多少'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12不够，刻度11'),{})
  assert.deepEqual(spokenFields('刻度12，转速800，转速不太确定不对是11'),{})
  for (const phrase of ['不太清楚','不大清楚','不是很清楚','拿不准','吃不准','不敢肯定','不太肯定',
    '记得不太清','没看清','没注意看','印象有点模糊','不一定对']) {
    assert.deepEqual(spokenFields('刻度12，八百转，刻度'+phrase),{rpm:'800'},phrase)
  }
})

test('a proposed pair and a later correction stay distinct from explicit current settings',()=>{
  for (const phrase of ['刻度12，转速800，下次再试','刻度11，九百转，下一次再试一下',
    '刻度12，下次试试慢一点，不对，是11','刻度12，下次注意，后来调到了11','刻度12，明天再试，后来调到了11',
    '刻度12，下次再说，其实是11','刻度12，下一杯试11，不对，这杯是11']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  for (const plan of ['下次再试','下一杯试11，最后调到10','下一杯，刻度11，转速900','下次，调细一点']) {
    assert.deepEqual(spokenFields('这杯刻度12，转速800，'+plan),{grind:'12',rpm:'800'},plan)
  }
  assert.deepEqual(spokenFields('刻度12，转速800，流速比上一杯慢'),{grind:'12',rpm:'800',speed:'slow'})
})

test('explicitly confirmed and fixed readings are tied to this shot',()=>{
  assert.deepEqual(spokenFields('今天刻度肯定是12，转速固定在800转，味道还行'),{grind:'12',rpm:'800',taste:'ok'})
  assert.deepEqual(spokenFields('這杯刻度確定是四點二零，轉速固定為八百轉'),{grind:'4.20',rpm:'800'})
  for (const phrase of ['平时转速固定在800转','转速一般固定在800转','转速固定在800转吗','转速固定在800转，下次再试',
    '下一杯转速固定在800转','刻度不太肯定是12','刻度肯定是12，后来调整过才25秒','刻度肯定是12还是11',
    '转速固定在800转，应该吧','刻度肯定是12，大概吧','刻度肯定是12，可能吧']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
})

test('motor changes supersede RPM on either side of a spoken brew result',()=>{
  for (const change of ['后来提速了','后来降速了','后来加速了','后来减速了','后来用了高速档','换成低速档',
    '快了一档','后来转快了一点','提速以后','提速之后','降速之后','后来转速提高了','后来提高了一点','后来加快了']) {
    for (const pause of ['','，']) {
      const phrase='刻度12，转速800，'+change+pause+'才25秒'
      assert.deepEqual(spokenFields(phrase),{grind:'12'},phrase)
    }
  }
  for (const phrase of ['刻度12，转速800，峰值太高就降速了','这杯刻度12，转速800，提速以后28秒',
    '刻度12，八百转，后来提速了才25秒','刻度12，转速800，换了豆子又加速了','刻度十二，八百轉，後來用了高速檔二十八秒']) {
    assert.deepEqual(spokenFields(phrase),{grind:'12'},phrase)
  }
  assert.deepEqual(spokenFields('刻度12，转速800，流速太慢就提速了'),{grind:'12',speed:'slow'})
  assert.deepEqual(spokenFields('刻度12，转速800，提速之后又调细了一格'),{})
  for (const phrase of ['转速800，刻度12出杯36九百转','转速800，刻度12萃取量36九百转',
    '转速800，粉重18九百转','转速800，水温93九百转','转速800，压力峰值8.6九百转']) {
    assert.equal(spokenFields(phrase).rpm,undefined,phrase)
  }
  for (const reading of ['流速加速了','杯流减速了','进水加速了','水流减速了']) {
    assert.deepEqual(spokenFields('刻度12，转速800，'+reading),{grind:'12',rpm:'800'},reading)
  }
})

test('a pause after an adjustment cannot restore the readings from before it',()=>{
  for (const change of ['调整之后','调完之后','调过之后','调了之后','调好之后','改了之后','调整了一下之后',
    '又调了一下之后','调整以后','调了以后','调了然后','調整之後','往回退了一点','后来动了一下','拧了一下']) {
    for (const pause of ['','，','。']) {
      for (const result of ['28秒出36克','流速正常了','口感好多了']) {
        const phrase='刻度12，八百转，'+change+pause+result
        assert.deepEqual(spokenFields(phrase),{},phrase)
      }
    }
  }
  assert.deepEqual(spokenFields('刻度12，调整之后，28秒'),{})
  assert.deepEqual(spokenFields('刻度十二，轉速八百，調整之後，二十八秒'),{})
  for (const change of ['动了一下刻度','动了刻度','往细拧了一下','刻度调完之后','调细了之后','研磨度调整之后']) {
    assert.deepEqual(spokenFields('刻度12，八百转，'+change+'，28秒'),{rpm:'800'},change)
  }
  for (const change of ['水温调高之后','调低了水温之后','调整了压力之后','换了豆子之后','调到93度之后','调完流速之后']) {
    assert.deepEqual(spokenFields('刻度12，八百转，'+change+'，28秒'),{grind:'12',rpm:'800'},change)
  }
})

test('a reported outcome right after an adjustment is distinct from an explicit brew target',()=>{
  for (const result of ['萃取率20%','峰值9巴','流速就慢了','压力就正常了','压力正常了','首滴6秒','评分8分',
    'TDS9.5','压力就高了','流量加快了']) {
    assert.deepEqual(spokenFields('刻度12，转速800，后来调了一下'+result),{},result)
  }
  for (const phrase of ['刻度12转速800调了以后才25秒','刻度12，转速800调了以后才25秒','刻度12转速800调整以后28秒',
    '刻度12转速800又调了一下才25秒','刻度12转速800稍微调了下才25秒','刻度12转速800往回调了点才25秒',
    '刻度12转速800粉重18克就改完','刻度12转速800就调整之后才25秒','刻度12转速800峰值太高就调整之后']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  for (const target of ['后来把流速调慢了','后来调了一下流速','后来调了一下压力','水温调到93度','粉量改到18克',
    '调到93度','调到了18克','后来调到18g','调到28秒','压力后来提高了一点','水温调高了一度','流速加快了']) {
    assert.deepEqual(spokenFields('刻度12，八百转，'+target),{grind:'12',rpm:'800'},target)
  }
  assert.deepEqual(spokenFields('刻度12，转速800，刻度调了一下流速就慢了'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，后来调细了流速就慢了'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，提速之后压力就高了'),{grind:'12'})
})

test('sensory descriptions and separate plans leave confirmed grinder readings intact',()=>{
  for (const phrase of ['口感略粗了一点','口感很协调','流速不太快了','压力不太高了','其他都不太确定','口感都不太确定',
    '下一杯试11，不对，下一杯试10','下次刻度11，说错了，下次刻度10','下次试11，不对，试10']) {
    assert.deepEqual(spokenFields('这杯刻度12，转速800，'+phrase),{grind:'12',rpm:'800'},phrase)
  }
  assert.deepEqual(spokenFields('刻度12转速800压力8.5口感很协调'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，口感略粗了一点所以磨细了'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，流速不太快所以提速了'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，转速800，压力不太高所以又调了一下'),{})
  assert.deepEqual(spokenFields('刻度12，转速800，两个都不太确定'),{})
})

test('an uncertain dial or motor reading stays unresolved when the speaker guesses',()=>{
  for (const doubt of ['说不好','心里没底','不知道对不对','我猜的','可能不对','没太注意','有点含糊','不确信','没准']) {
    assert.deepEqual(spokenFields('转速800，刻度12'+doubt+'，刻度11'),{rpm:'800'},doubt)
    assert.deepEqual(spokenFields('刻度12，八百转'+doubt+'，九百转'),{grind:'12'},doubt)
  }
})

test('completed trials after a change of plan cannot restore the old setting',()=>{
  for (const correction of ['不对','记错了','说错了','口误']) {
    const prefix='转速800，刻度12，下次试11，'+correction+'，'
    for (const result of ['试的是11','试的11','试了11','试过11','试过了是11','试出来是11','试了一下11']) {
      assert.deepEqual(spokenFields(prefix+result),{rpm:'800'},prefix+result)
      assert.equal(spokenFields('刻度12，转速800，下一杯试11，'+correction+'，'+result).grind,undefined,result)
    }
    for (const plan of ['试10','试试10','试一下10','试10吧','试刻度10','下一杯试10']) {
      assert.deepEqual(spokenFields(prefix+plan),{grind:'12',rpm:'800'},prefix+plan)
    }
  }
  assert.deepEqual(spokenFields('刻度12，下次试11，不对，试了11'),{})
  assert.deepEqual(spokenFields('轉速八百，刻度十二，下次試十一，記錯了，試的是十一'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，下次试900转，口误，试的是900转'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，转速800，下次试11，记错了，试了，是11'),{})
})

test('a completed trial is factual even without a preceding plan',()=>{
  for (const result of ['这杯试的是11','后来试的11','试出来是11','这次试过了是11','今天试了11','這杯試的是十一']) {
    assert.deepEqual(spokenFields('刻度12，'+result),{},result)
  }
  assert.deepEqual(spokenFields('刻度12，八百转，这杯试的是九百转'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，想试的是11'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，昨天试的是11'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，下次试的是11'),{grind:'12'})
})

test('a negative shot description can be followed by a real grinder adjustment with or without a pause',()=>{
  for (const reason of ['压力上不去','流速不稳','没出油脂','口感不好','味道不对劲','酸味没压住','甜感不明显','流速不对']) {
    for (const link of ['所以','后来','就','然后','于是','结果','但是']) {
      for (const pause of ['','，']) {
        const phrase='刻度12，转速800，'+reason+pause+link
        assert.deepEqual(spokenFields(phrase+'磨细了一点'),{rpm:'800'},phrase)
        assert.deepEqual(spokenFields(phrase+'降速了'),{grind:'12'},phrase)
        assert.deepEqual(spokenFields(phrase+'调了一下'),{},phrase)
        assert.deepEqual(spokenFields(phrase+'没磨细'),{grind:'12',rpm:'800'},phrase)
      }
    }
  }
  assert.deepEqual(spokenFields('刻度12转速800压力上不去所以磨细了一点'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度十二，八百轉，壓力上不去就提速了'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，八百转，压力上不去所以水温调高了'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，八百转，流速不稳所以想调细一点'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，八百转，压力上不去我磨细了一点'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，八百转，压力上不来调细了一点'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，八百转，流速不稳提速了'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，八百转，没出油脂调细了一点'),{rpm:'800'})
})

test('a negated adjustment ends at the next affirmative action',()=>{
  for (const phrase of ['没磨细后来提速了','我没动刻度但是提速了','口感不好所以没调细后来转速提高了',
    '压力不够所以没有调细然后就提速了','没改刻度不过降速了','壓力不夠所以沒磨細後來提速了',
    '没有马上就调刻度后来提速了','没立即就调细后来提速了','之前没动刻度但是提速了']) {
    assert.deepEqual(spokenFields('刻度12，转速800，'+phrase),{grind:'12'},phrase)
  }
  for (const phrase of ['转速没动但刻度调细了','流速不稳就没提速后来磨细了','没提速所以磨粗了一点','之前没调就磨细了']) {
    assert.deepEqual(spokenFields('刻度12，转速800，'+phrase),{rpm:'800'},phrase)
  }
  for (const phrase of ['不就是磨细了一点吗','没再调','没有动过刻度','转速没动','压力上不去但没调过',
    '流速不稳所以没提速','口感不好所以我没磨细','压力不够就没有再动刻度','壓力不夠但未調整刻度',
    '压力上不去所以未提速','流速不稳所以没动后来也没再调','刻度没变转速也没变','没太调过刻度',
    '流速不对所以没提速','压力上不去所以没有马上就调细','我没调到11','压力上不去所以没去调细',
    '压力不够所以不去改刻度','之前没动刻度后来也没提速','转速也没去调过']) {
    assert.deepEqual(spokenFields('刻度12，八百转，'+phrase),{grind:'12',rpm:'800'},phrase)
  }
})

test('shot and machine movement descriptions are distinct from grinder changes',()=>{
  for (const phrase of ['压力波动了一下','流速波动过','机器启动了','手柄有点松动了','粉饼动了','压力往回退了一点',
    '流速转慢了','流速转快了','流速后来加速了','流速又加速了','出液后来减速了','壓力波動了一下','機器啟動了']) {
    assert.deepEqual(spokenFields('刻度12，转速800，'+phrase),{grind:'12',rpm:'800'},phrase)
  }
  assert.deepEqual(spokenFields('刻度12，转速800，压力波动了一下所以提速了'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，转速800，机器启动了然后动了一下刻度'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，流速转慢了后来又调了一下'),{})
  assert.deepEqual(spokenFields('刻度12，转速800，压力波动所以调了一下'),{})
  assert.deepEqual(spokenFields('刻度12，转速800，流速转慢后来调了一下'),{})
  assert.deepEqual(spokenFields('刻度12，转速800，刻度不对劲应该是11'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，转速不对劲'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，转速800，刻度松动了'),{rpm:'800'})
  for (const pair of ['转速800，刻度12','刻度12，转速800','刻度12转速800']) {
    for (const ending of ['调了一下','调了一下才25秒','调了一下，才25秒']) {
      assert.deepEqual(spokenFields(pair+ending),{},pair+ending)
    }
  }
  assert.deepEqual(spokenFields('转速800，刻度12，刻度调了一下'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，转速调了一下'),{grind:'12'})
  assert.deepEqual(spokenFields('刻度12，转速800，峰值太高我就调，结果28秒'),{})
})

test('an ambiguous degree reading or an explicit reference to doubt leaves the dial unset',()=>{
  for (const phrase of ['后来调到11度','后来调整到十一度','调到了四点一度','压力不太确定，刻度也是',
    '其他都不太确定，包括刻度','其他都不确定，研磨度也是','其他都不太确定，刻度也是']) {
    assert.deepEqual(spokenFields('转速800，研磨度12，'+phrase),{rpm:'800'},phrase)
  }
  assert.deepEqual(spokenFields('刻度12，八百转，其他都不确定，转速也是'),{grind:'12'})
  for (const phrase of ['调到93度','后来调到九十三度','水温调到11度','温度后来调到四十度','后来调高了一度',
    '水温从93度调到11度','温度从九十三度改到四十度',
    '粉量改到11克','水温调高了，转速也是昨天的','其他都不太确定，味道也是']) {
    assert.deepEqual(spokenFields('刻度12，八百转，'+phrase),{grind:'12',rpm:'800'},phrase)
  }
})

test('negative corrections work across dictation punctuation and keep unrelated readings',()=>{
  for (const phrase of ['刻度12，不对是11','刻度12不对是11','刻度12，不是12是11','刻度十二不对十一',
    '刻度12，不对，是11','刻度12，其实不是12而是11','刻度十二，不對是十一','刻度12，说错了','刻度12，错了是11']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  for (const phrase of ['转速800，不对是900转','转速800不对是900','800转不对是900转','轉速八百，說錯了是九百轉']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  assert.deepEqual(spokenFields('刻度12，转速800，不对是900转'),{grind:'12'})
  assert.deepEqual(spokenFields('转速800，刻度12不对是11'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，流速不对，没调过'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('刻度12，转速800，这杯不是很快'),{grind:'12',rpm:'800'})
})

test('relative changes invalidate the affected setting without guessing a replacement',()=>{
  for (const change of ['后来再细一点','后来又细了点','后来细了一格','最后调细了一些','后来粗了一点',
    '后来稍微细了点','后来又磨细了一点','后来往细里拧了一点','後來往粗裡擰了一點','后来改粗一点',
    '改细了','后来细了一点压力高了','后来磨细了一点流速就慢了','后来就粗了点','最后细了些']) {
    assert.deepEqual(spokenFields('刻度12，八百转，'+change),{rpm:'800'},change)
  }
  for (const change of ['后来提高了','后来加快了','后来又提速了','后来提高了一些','后来降低了一点',
    '然后快了一档','最后用了高速档','后来又加了点','后来降速了','後來減慢了','后来再降一点','后来高了一点',
    '后来提高了一点流速变快','后来改成低速档']) {
    assert.deepEqual(spokenFields('刻度12，转速八百，'+change),{grind:'12'},change)
  }
  for (const change of ['流速快了一点','压力提高了','进水降低了','杯流加快了','水温调高了一度','转速没有调高','后来加了点粉',
    '比上次细了一点','转速比上杯高一点','感觉太粗了','流速比昨天快了一点','调高了压力','提高了水温']) {
    const {grind,rpm}=spokenFields('刻度12，转速800，'+change)
    assert.deepEqual({grind,rpm},{grind:'12',rpm:'800'},change)
  }
})

test('a clear sequence keeps the final reading and an unlabelled change of scale stays unresolved',()=>{
  for (const phrase of ['一开始刻度12，后来调到11','原来刻度12，后来改成11','本来刻度十二，后来改成十一',
    '开始是刻度12，后来调到11','先用刻度12，后来调到11','起初刻度12，然后调到11','刻度一开始12，后来调到11',
    '这杯刻度先是12，后来调到11','一開始刻度十二，後來調到十一','一开始刻度12后来调到11','本来刻度12调到11']) {
    assert.deepEqual(spokenFields(phrase),{grind:'11'},phrase)
  }
  assert.deepEqual(spokenFields('本来刻度4.20，后来调到4.15'),{grind:'4.15'})
  assert.deepEqual(spokenFields('原来转速八百，后来改成九百转'),{rpm:'900'})
  assert.deepEqual(spokenFields('一开始转速800，后来调到900转'),{rpm:'900'})
  for (const phrase of ['刻度4.1，然后调到900','转速800，然后调到11','刻度12，然后调到1200']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  assert.deepEqual(spokenFields('刻度4.1，转速900'),{grind:'4.1',rpm:'900'})
  assert.deepEqual(spokenFields('转速80，调高到1200转，刻度十一'),{rpm:'1200',grind:'11'})
})

test('shot descriptions can introduce settings without being mistaken for proposals',()=>{
  for (const phrase of ['我用的刻度是十二','刚才那杯刻度十二','这次萃取刻度十二','这杯耶加雪菲刻度十二',
    '粉量18克刻度12','今天早上刻度12','第一杯刻度十二','这杯咖啡刻度十二','这杯最好喝，刻度十二',
    '请记录，刻度12','請記錄，刻度十二','第一次尝试这款豆子，刻度十二']) {
    assert.deepEqual(spokenFields(phrase+'，转速八百'),{grind:'12',rpm:'800'},phrase)
  }
})

test('brew readings, ratios and equipment names do not override the grinder settings',()=>{
  assert.deepEqual(spokenFields('这杯刻度4.2，转速900，压力峰值8.6，水温93度，流速偏快，口感还行'),
    {grind:'4.2',rpm:'900',speed:'fast',taste:'ok'})
  assert.deepEqual(spokenFields('刻度十一点五，转速一千，压力大概八点五，杯流一点八'),{grind:'11.5',rpm:'1000'})
  for (const reading of ['粉液比1比2','粉水比1:2','18进36出','粉18，出36','流速大概2','压力最高9','水温大约93',
    '压力到了9','水温设在93','评分8','TDS 9.5','用的是EK43','58mm粉碗','这是第二次萃取','進水二點一',
    '一共两杯','压力从8.4降到6','压力到了9又降到6','流速提到了2','时间28秒','进水峰值在2.5','粉量18克，预浸8秒，萃取率20%']) {
    assert.deepEqual(spokenFields('刻度十二，轉速八百，'+reading),{grind:'12',rpm:'800'},reading)
  }
  assert.equal(spokenFields('刻度12，压力峰值8.6后来用了11').grind,undefined)
})

test('a digit at the start of a word is not a standalone grinder reading',()=>{
  for (const phrase of ['这杯刻度一样','这杯刻度一直是12','这杯刻度一开始是12','这杯刻度两次都是12',
    '這杯刻度一樣','刻度一模一样','刻度一共调了三次','刻度一会儿再记','刻度十几','刻度二十多','刻度12左右',
    '转速一样','轉速一開始是800','刻度一点也没动','研磨细了两格','转速提高了一百转','刻度十几转速八九百左右']) {
    assert.deepEqual(spokenFields(phrase),{},phrase)
  }
  assert.deepEqual(spokenFields('这杯刻度一样，转速800'),{rpm:'800'})
  assert.deepEqual(spokenFields('刻度一，转速两千转'),{grind:'1',rpm:'2000'})
  assert.deepEqual(spokenFields('今天刻度十二转速九百味道还行流速偏快'),{grind:'12',rpm:'900',taste:'ok',speed:'fast'})
  assert.deepEqual(spokenFields('這杯刻度十三轉速八百中深烘焙流速偏慢'),{grind:'13',rpm:'800',roast:'medium-dark',speed:'slow'})
  assert.deepEqual(spokenFields('這杯刻度十三轉速八百轉淺中烘焙'),{grind:'13',rpm:'800'})
  assert.deepEqual(spokenFields('研磨刻度4.20，转速900，一直没调过'),{grind:'4.20',rpm:'900'})
})

test('custom roast names and ranges never match an isolated suffix of the label',()=>{
  for (const name of ['浅中烘焙','淺中烘焙','深中烘焙','浅到中烘','淺至中度烘焙','中浅到中深烘焙','中偏深烘焙',
    '極深烘焙','中度烘焙或者浅烘焙','超浅烘','浅烘到中烘','very dark roast']) {
    assert.equal(roastLevel(name),'',name)
    assert.equal(spokenFields('这杯'+name).roast,undefined,name)
  }
  assert.deepEqual(spokenFields('這杯淺中烘焙，刻度十二，八百轉'),{grind:'12',rpm:'800'})
  assert.deepEqual(spokenFields('这包豆子是中浅烘焙，刻度十二'),{roast:'medium-light',grind:'12'})
})

test('five roast levels round-trip without leaking free text or treating profile names as roast observations',()=>{
  const levels={
    light:['light','Light roast','浅烘','浅度烘焙','淺烘焙'],
    'medium-light':['medium-light','Medium light roast','中浅烘','中淺烘焙'],
    medium:['medium','medium roast','中烘','中度烘焙'],
    'medium-dark':['medium-dark','medium-dark roast','中深烘焙'],
    dark:['dark','dark roast','深烘','深度烘焙']
  }
  for (const [roast,labels] of Object.entries(levels)) {
    assert.deepEqual(confirmedFeedback({roast}),{roast})
    for (const label of labels) {
      assert.equal(roastLevel(label),roast,label)
      if (/烘|roast/.test(label)) assert.equal(spokenFields('这杯'+label).roast,roast,label)
    }
  }
  assert.deepEqual(confirmedFeedback({roast:'personal blend'}),{})
  for (const phrase of ['淺烘焙或深烘焙','中度烘焙 V3','自適應淺烘焙曲線','極深烘焙','very dark roast']) {
    assert.equal(spokenFields(phrase).roast,undefined,phrase)
  }
})
