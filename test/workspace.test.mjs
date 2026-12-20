import test from 'node:test'
import assert from 'node:assert/strict'
import { Demo } from '../src/demo.js'
import { beanPatch, remaining, deduct, shotDose, saveMark } from '../src/inventory.js'
import { analyze, seriesAt, exportCsv, statsFor, catalogStats } from '../src/analysis.js'
import { defaults, readPreferences, saveBookmarks, loadBookmarks } from '../src/preferences.js'

function example() {
  const host = new Demo(()=>{})
  host.online = true
  return host
}

test('editing a bean preserves other fields changed remotely and rejects conflicting writes',()=>{
  const old = {name:'A',notes:'tea'}
  const remote = {...old,notes:'peach'}
  assert.deepEqual(beanPatch(old,remote,{name:'B',notes:'tea',region:''}),{name:'B'})
  assert.throws(()=>beanPatch(old,remote,{notes:'rose'}))
})

test('empty, invalid and insufficient stock cannot turn into a zero balance',()=>{
  for (const weight of ['',null,' ',NaN,Infinity,-1,10]) assert.throws(()=>remaining(weight,18))
  assert.equal(remaining('18',18),0)
  assert.equal(remaining('168',18),150)
})

test('best-shot marks toggle in place and a failed write keeps the previous mark',()=>{
  const marks = new Map([['bean','old']])
  assert.throws(()=>saveMark(marks,'bean','new',()=>{throw Error()}))
  assert.equal(marks.get('bean'),'old')
  saveMark(marks,'bean','new',()=>{})
  assert.equal(marks.get('bean'),'new')
  saveMark(marks,'bean','new',()=>{})
  assert.equal(marks.size,0)
})

test('one deduction per saved shot, even with overlapping requests, using actual dose first',async()=>{
  const host = example()
  const shot = host.shots[0]
  assert.equal(shotDose(shot),18)
  shot.annotations.actualDoseWeight = 17.5
  await Promise.all([deduct(host,shot),deduct(host,shot)])
  await deduct(host,shot)
  assert.equal(host.data['bean-batches'][0].weightRemaining,150.5)
})

test('a lost stock response never silently repeats the deduction',async()=>{
  const host = example()
  const request = host.request.bind(host)
  host.request = async (...args)=>{
    const result = await request(...args)
    if (args[1]==='PUT') throw Error('timeout')
    return result
  }
  await assert.rejects(deduct(host,host.shots[0]))
  await assert.rejects(deduct(host,host.shots[0]))
  assert.equal(host.data['bean-batches'][0].weightRemaining,150)
})

test('each thumbnail channel is bounded and preserves its own gaps',()=>{
  const record=example().shots[0]
  record.measurements[51].machine.pressure=null
  record.measurements[91].scale=null
  const {traces}=analyze(record,null,true)
  assert.deepEqual(Object.keys(traces),['pressure','inlet','outlet'])
  for (const [channel,trace] of Object.entries(traces)) {
    assert.ok(trace.length<=81*3)
    assert.equal(trace.some((value,index)=>index%3===2 && value===1),channel!=='inlet')
    assert.equal(trace[0],0)
    assert.equal(trace.at(-3),1)
  }
})

test('aligned samples never bridge gaps or extrapolate and chart uses net yield',()=>{
  const shot = analyze(example().shots[0])
  assert.equal(shot.stats.netWeight,36)
  assert.equal(shot.ratio,2)
  assert.equal(seriesAt(shot,0,true).time,shot.stats.first)
  assert.equal(seriesAt(shot,-1,false),null)
  assert.equal(seriesAt(shot,27,false),null)
  shot.points[2].gap = true
  assert.equal(seriesAt(shot,.15,false),null)
})

test('statistics exclude missing ratings and doses, preserve zero ratings and group profiles',()=>{
  const row = example().shots[0]
  const rows = [row,{...row,annotations:{enjoyment:0}},{}]
  assert.equal(statsFor(rows).rating,4)
  assert.equal(statsFor(rows).grams,36)
  assert.equal(catalogStats(rows).get('demo0').count,2)
  row.annotations.espressoNotes = '=cmd,"test"'
  assert.ok(exportCsv([analyze(row)]).includes("'=cmd,"))
})

test('v2 backups round-trip display controls, keeping automatic deduction local',async()=>{
  let saved
  const host = {request:async(path,method,data)=>method==='POST' ? saved=data : saved}
  const preferences = {...defaults('unified'),language:'zh-Hant',layout:'classic',hidden:['goal'],autoStock:true,focus:true,lowStock:72}
  const library = {pins:Array(5).fill(null),stars:['profile'],recent:[]}
  await saveBookmarks(host,{preferences,library,best:[],reference:'id'})
  const loaded = await loadBookmarks(host)
  assert.equal(saved.version,2)
  assert.equal(loaded.preferences.language,'zh-Hant')
  assert.equal(loaded.preferences.focus,true)
  assert.equal(loaded.preferences.autoStock,false)
  assert.equal(loaded.reference,'id')
  assert.deepEqual(readPreferences('unified',{getItem:()=>JSON.stringify(preferences)}),preferences)
})

test('a loaded DYE2 owns inventory by default and only explicitly disabling its deduction releases it',async()=>{
  const host = example()
  const request = host.request.bind(host)
  let enabled
  host.demo = false
  host.request = async (path,...args)=>{
    if (path==='plugins') return [{id:'dye2.reaplugin',loaded:true}]
    if (path==='plugins/dye2.reaplugin/settings') return {decrementBatchWeight:enabled}
    return request(path,...args)
  }
  await assert.rejects(deduct(host,host.shots[0]),/DYE2/)
  enabled = true
  await assert.rejects(deduct(host,host.shots[0]),/DYE2/)
  assert.equal(host.data['bean-batches'][0].weightRemaining,168)
  enabled = false
  await deduct(host,host.shots[0])
  assert.equal(host.data['bean-batches'][0].weightRemaining,150)
})

test('an incomplete backup never overwrites local settings',async()=>{
  const saved = {version:2,library:{pins:Array(5).fill(null),stars:[],recent:[]},best:[],preferences:{order:[]}}
  await assert.rejects(loadBookmarks({request:async()=>saved}))
})


test('backup accepts hidden metrics in tap order and rejects invalid or duplicate keys',async()=>{
  let saved
  const host = {request:async(path,method,data)=>method==='POST' ? saved=data : saved}
  const preferences = {...defaults('unified'),hidden:['temperature','pressure']}
  const library = {pins:Array(5).fill(null),stars:['profile'],recent:[]}
  await saveBookmarks(host,{preferences,library,best:[]})
  assert.deepEqual((await loadBookmarks(host)).preferences.hidden,['pressure','temperature'])
  for (const hidden of [['unknown'],['pressure','pressure']]) {
    saved.preferences.hidden = hidden
    await assert.rejects(loadBookmarks(host))
  }
})

test('v2 backups preserve sleep and wake choices and default missing confirmations to on',async()=>{
  let saved
  const host={request:async(path,method,data)=>method==='POST' ? saved=data : saved}
  const library={pins:Array(5).fill(null),stars:['profile'],recent:[]}
  const preferences={...defaults('unified'),confirmSleep:false,confirmWake:false}
  await saveBookmarks(host,{preferences,library,best:[]})
  const restored=await loadBookmarks(host)
  assert.equal(restored.preferences.confirmSleep,false)
  assert.equal(restored.preferences.confirmWake,false)
  delete saved.preferences.confirmSleep
  delete saved.preferences.confirmWake
  const legacy=await loadBookmarks(host)
  assert.equal(legacy.preferences.confirmSleep,true)
  assert.equal(legacy.preferences.confirmWake,true)
  saved.preferences.confirmWake='false'
  await assert.rejects(loadBookmarks(host))
  assert.equal(readPreferences('unified',{getItem:()=>JSON.stringify(saved.preferences)}).confirmWake,true)
})

test('v2 backups accept the old sound switch alone and retain a new sound choice',async()=>{
  const host=example()
  host.demo=false
  const library={pins:Array(5).fill(null),stars:['profile'],recent:[]}
  const preferences={...defaults('unified'),chime:false,chimeTone:'rise'}
  await saveBookmarks(host,{preferences,library,best:[]})
  assert.equal((await loadBookmarks(host)).preferences.chimeTone,'rise')
  delete host.store.get('store/trace-pro-ai/bookmarks').preferences.chimeTone
  const legacy=await loadBookmarks(host)
  assert.equal(legacy.preferences.chime,false)
  assert.equal(legacy.preferences.chimeTone,'ding')
  const invalid=readPreferences('unified',{getItem:()=>JSON.stringify({chimeTone:'toString'})})
  assert.equal(invalid.chimeTone,'ding')
})

test('history profile filters use original titles while keyword search accepts fragments',async()=>{
  const host = example()
  const title = host.shots[0].workflow.profile.title
  const filter = value=>host.request('shots?profileTitle='+encodeURIComponent(value))
  assert.equal((await filter(title)).total,1)
  assert.equal((await filter('Daybreak')).total,0)
  assert.equal((await host.request('shots?search=daybreak')).total,1)
})

test('automatic inventory follows a saved espresso with pouring, even without a scale',async()=>{
  const {stockSkipReason} = await import('../src/inventory.js')
  const record = example().shots[0]
  const recorder = {points:[{pouring:true}],scaleLost:true}
  assert.equal(stockSkipReason(record,recorder,false),'')
  assert.ok(stockSkipReason(record,{...recorder,partial:true},false))
  assert.ok(stockSkipReason(record,{...recorder,points:[]},false))
  assert.ok(stockSkipReason(record,recorder,true))
  assert.ok(stockSkipReason({...record,stopReason:'error'},recorder,false))
  record.workflow.profile.beverage_type='cleaning'
  assert.ok(stockSkipReason(record,recorder,false))
})
