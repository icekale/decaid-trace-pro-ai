import test from 'node:test'
import assert from 'node:assert/strict'
import { Recorder } from '../src/session.js'
import { readPreferences, savePreferences } from '../src/preferences.js'
import { Demo } from '../src/demo.js'
import { Completion, Bell } from '../src/chime.js'

function shot(type='espresso', weights=[0,0,.4,.8,1.2,1.6]) {
  const recorder = new Recorder()
  const completion = new Completion()
  const plan = {profile:{beverage_type:type,steps:[]}}
  let count = 0
  let time = 0
  function emit(kind,frame) {
    if (kind === 'shot') recorder.shotEvent(frame)
    if (kind === 'machine') recorder.receive(frame, plan, frame.scale)
    if (completion.observe(kind,frame,recorder)) count++
  }
  function machine(state,substate='idle',weight=0) {
    const timestamp = new Date(1700000000000 + time++ * 100).toISOString()
    emit('machine',{state:{state,substate},timestamp,profileFrame:0,scale:{timestamp,weight}})
  }
  const finish = (shotId='cup') => emit('shot',{state:'finished',shotId})
  machine('idle')
  emit('shot',{state:'preheating',shotId:'cup'})
  machine('espresso','preparingForShot')
  for (const weight of weights) machine('espresso','pouring',weight)
  return {machine,emit,finish,count:()=>count}
}

test('one completion requires both matching shot finish and machine idle in either order', () => {
  for (const idleFirst of [false,true]) {
    const cup = shot()
    if (idleFirst) cup.machine('idle')
    else cup.finish()
    assert.equal(cup.count(),0)
    cup.finish('other')
    assert.equal(cup.count(),0)
    cup.machine('idle')
    cup.finish()
    cup.finish()
    cup.machine('idle')
    cup.emit('saved',{id:'cup'})
    assert.equal(cup.count(),1)
  }
})

test('preheat cancellation, no yield, cleaning, calibration, faults and reconnection stay silent', () => {
  for (const cup of [shot('espresso',[]),shot('espresso',[0,0,0,0]),shot('cleaning'),shot('calibrate')]) {
    cup.machine('idle')
    cup.finish()
    assert.equal(cup.count(),0)
  }
  for (const event of ['error','gap','machineChanged','shotGap','abort','terminal']) {
    const cup = shot()
    if (event === 'error') cup.machine('error')
    else if (['abort','terminal'].includes(event)) cup.emit('shot',{shotId:'cup',decision:{kind:event}})
    else cup.emit(event)
    cup.machine('idle')
    cup.finish()
    assert.equal(cup.count(),0,event)
  }
})

test('demo signals completion and the local switch defaults on and survives reload', () => {
  const memory = new Map()
  const storage = {getItem:key=>memory.get(key), setItem:(key,value)=>memory.set(key,value)}
  const preferences = readPreferences('unified',storage)
  assert.equal(preferences.chime,true)
  savePreferences('unified',{...preferences,chime:false},storage)
  assert.equal(readPreferences('unified',storage).chime,false)
  const done = new Completion()
  const recorder = new Recorder()
  let count = 0
  const demo = new Demo((kind,frame)=>{
    if (kind === 'machine') recorder.receive(frame,demo.plan,demo.latestScale())
    if (kind === 'shot') recorder.shotEvent(frame)
    if (done.observe(kind,frame,recorder)) count++
  })
  demo.connect()
  try {
    demo.change('espresso')
    for (let i=1;i<=60;i++) {
      demo.since = performance.now()-i*100
      demo.tick()
    }
    demo.change('idle')
    assert.equal(count,1)
  } finally { demo.disconnect() }
})

test('five short distinct envelopes play one buffer per cue, with the original ding as fallback',()=>{
  const bell=new Bell()
  const output=[]
  bell.context={
    state:'running',sampleRate:44100,
    createBuffer(channels,length){
      const samples=new Float32Array(length)
      return {getChannelData:()=>samples}
    },
    createBufferSource(){return {connect(){},stop(){},start(){output.push(this.buffer.getChannelData(0))}}}
  }
  for (const tone of ['ding','wood','soft','double','rise','unknown']) assert.ok(bell.play(tone))
  assert.equal(output.length,6)
  assert.deepEqual(output[0],output[5])
  const shapes=new Set()
  for (const data of output) {
    assert.ok(data.length<=44100*1.5)
    assert.ok(data.every(value=>Math.abs(value)<1))
    assert.ok(data.some(value=>Math.abs(value)>.05))
    assert.ok(Math.abs(data.at(-1))<.001)
    shapes.add(Buffer.from(data.buffer).toString('base64'))
  }
  assert.equal(shapes.size,5)
})

test('audio errors are contained and a disabled or locked context never schedules a delayed bell', async () => {
  const unavailable = new Bell()
  assert.equal(await unavailable.unlock(),false)
  assert.equal(unavailable.play(),false)
  let starts = 0
  const bell = new Bell()
  bell.context = {state:'suspended',resume:async()=>{throw Error('blocked')},createBufferSource(){starts++}}
  assert.equal(await bell.unlock(),false)
  assert.equal(bell.play(),false)
  assert.equal(starts,0)
})

test('losing only the scale channel while waiting for completion cancels the chime', () => {
  for (const idleFirst of [true,false]) {
    const cup = shot()
    if (idleFirst) cup.machine('idle')
    else cup.finish()
    cup.emit('scale',null)
    cup.emit('scale',{weight:1.6})
    cup.machine('idle')
    cup.finish()
    assert.equal(cup.count(),0)
  }
})

test('automatic audio preparation respects the switch and resumes a gesture-free WebView', async t => {
  let created = 0
  const original = globalThis.AudioContext
  t.after(() => {
    if (original) globalThis.AudioContext = original
    else delete globalThis.AudioContext
  })
  globalThis.AudioContext = class {
    constructor() { created++; this.state='suspended' }
    async resume() { this.state='running' }
  }
  const bell = new Bell()
  await bell.prepare(false)
  assert.equal(created,0)
  await bell.prepare(true)
  assert.equal(bell.context.state,'running')
  bell.context.state = 'suspended'
  await bell.prepare(true)
  assert.equal(bell.context.state,'running')
  assert.equal(created,1)
})

test('a first touch can unlock audio while the automatic attempt is still pending', async () => {
  const bell = new Bell()
  let calls = 0
  let release
  bell.context = {
    state:'suspended',
    async resume() {
      if (++calls === 1) await new Promise(resolve=>{ release = resolve })
      this.state = 'running'
    }
  }
  const startup = bell.prepare(true)
  assert.equal(await bell.unlock(),true)
  release()
  await startup
  assert.equal(calls,2)
})
