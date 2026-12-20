import test from 'node:test'
import assert from 'node:assert/strict'
import { Gateway } from '../src/gateway.js'
import { defaults, readPreferences, savePreferences } from '../src/preferences.js'

test('Pro is the default and only recognized home layouts round-trip independently of theme',()=>{
  let saved
  const storage={getItem:()=>saved,setItem:(_,value)=>{saved=value}}
  assert.equal(defaults('unified').layout,'pro')
  assert.equal(readPreferences('unified',storage).layout,'pro')
  for (const layout of ['bad','constructor',null,['daybreak']]) {
    saved=JSON.stringify({layout})
    assert.equal(readPreferences('unified',storage).layout,'pro')
  }
  for (const layout of ['pro','classic','simple','daybreak']) for (const theme of ['day','night','auto']) {
    const prefs={...defaults('unified'),layout,theme}
    assert.ok(savePreferences('unified',prefs,storage))
    assert.deepEqual(readPreferences('unified',storage),prefs)
  }
})

test('legacy themes, edition isolation and invalid saved data', () => {
  const values = new Map([['trace-pro-ai:theme:night', 'day']])
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  const dark = readPreferences('night', storage)
  assert.equal(dark.theme, 'day')
  dark.inlet = false
  dark.threshold = 2
  assert.equal(savePreferences('night', dark, storage), true)
  assert.deepEqual(readPreferences('night', storage), dark)
  assert.equal(readPreferences('day', storage).inlet, true)
  values.set('trace-pro-ai:preferences:night', '{"inlet":"false","threshold":-1}')
  assert.equal(readPreferences('night', storage).threshold, 1)
  assert.equal(readPreferences('night', storage).inlet, true)
  values.set('trace-pro-ai:preferences:night', '{')
  assert.equal(readPreferences('night', storage).outlet, true)
  assert.equal(savePreferences('night', dark, {}), false)
})

function mock() {
  const gateway = new Gateway('http://localhost', () => {})
  Object.assign(gateway, { online: true, state: 'idle', machineTime: performance.now() })
  const settings = { gatewayMode: 'disabled', keepAwake: false }
  const writes = []
  gateway.request = async (path, method, body) => {
    if (path === 'machine/state') return { state: { state: gateway.state }, timestamp: new Date().toISOString() }
    assert.equal(path, 'settings')
    if (method === 'POST') {
      writes.push(body)
      Object.assign(settings, body)
    }
    return { ...settings }
  }
  return { gateway, settings, writes }
}

test('explicit changes send only the requested key and verify the result', async () => {
  const { gateway, settings, writes } = mock()
  const before = { ...settings }
  settings.keepAwake = true
  await gateway.saveSettings(before, { gatewayMode: 'tracking' })
  assert.deepEqual(writes, [{ gatewayMode: 'tracking' }])
  assert.equal(gateway.settings.keepAwake, true)
  assert.equal(gateway.settings.gatewayMode, 'tracking')
  assert.equal(gateway.busy, false)
})

test('stale settings, pending start, brewing and disconnect prevent writes', async () => {
  const { gateway, settings, writes } = mock()
  const before = { ...settings }
  const patch = { gatewayMode: 'tracking' }
  settings.gatewayMode = 'full'
  await assert.rejects(gateway.saveSettings(before, patch))
  settings.gatewayMode = 'disabled'
  gateway.pending = 'start'
  await assert.rejects(gateway.saveSettings(before, patch))
  gateway.pending = ''
  gateway.state = 'espresso'
  await assert.rejects(gateway.saveSettings(before, patch))
  gateway.state = 'idle'
  const request = gateway.request
  gateway.request = async (...args) => {
    gateway.forgetMachine()
    return request(...args)
  }
  await assert.rejects(gateway.saveSettings(before, patch))
  assert.deepEqual(writes, [])
})

test('an ignored or failed write is reported and releases the pending operation', async () => {
  const { gateway, settings } = mock()
  const request = gateway.request
  gateway.request = async (...args) => args[1] === 'POST' ? null : request(...args)
  await assert.rejects(gateway.saveSettings(settings, { gatewayMode: 'tracking' }))
  assert.equal(gateway.settings?.gatewayMode, 'disabled')
  gateway.request = async (...args) => {
    if (args[1] === 'POST') throw Error('timeout')
    return request(...args)
  }
  await assert.rejects(gateway.saveSettings(settings, { gatewayMode: 'tracking' }))
  assert.equal(gateway.busy, false)
  assert.equal(gateway.settings, null)
})
