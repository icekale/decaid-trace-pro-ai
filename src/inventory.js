import { localizedError, t } from './i18n.js'
import { tenth } from './recipe.js'

export function beanPatch(original, fresh, values) {
  const patch = {}
  for (const [key,value] of Object.entries(values)) {
    if ((original[key] ?? '') === value || (fresh[key] ?? '') === value) continue
    if ((original[key] ?? '') !== (fresh[key] ?? '')) throw Error(t('豆子资料已变更，请重新打开后核对。'))
    patch[key] = value
  }
  return patch
}

export function saveMark(marks, bean, shot, persist) {
  const next = new Map(marks)
  if (next.get(bean) === shot) next.delete(bean)
  else next.set(bean,shot)
  persist([...next])
  if (next.has(bean)) marks.set(bean,shot)
  else marks.delete(bean)
}

export function shotDose(record) {
  const actual = record.annotations?.actualDoseWeight
  const dose = actual > 0 ? actual : record.workflow?.context?.targetDoseWeight
  return Number.isFinite(dose) && dose > 0 ? dose : null
}

export function stockSkipReason(record, recorder, interrupted) {
  if (interrupted || recorder.partial || recorder.points.some(point=>point.gap)) return t('记录中断，请核对批次余量。')
  if (record.workflow?.profile?.beverage_type!=='espresso' || !recorder.points.some(point=>point.pouring) ||
      ['error','disconnected','tareUnconfirmed','noScale'].includes(record.stopReason)) {
    return t('未确认正常萃取，请核对批次余量。')
  }
  if (!shotDose(record) || !record.workflow?.context?.beanBatchId) return t('缺少批次或粉量。')
  return ''
}

export function remaining(weight, dose) {
  if (weight == null || !String(weight).trim() || !Number.isFinite(+weight) || +weight < 0 || !Number.isFinite(dose) || dose <= 0) {
    throw localizedError('请输入有效克数。')
  }
  if (+weight < dose) throw localizedError('剩余库存不足一杯，请核对批次。')
  return tenth(+weight - dose)
}

export async function dyeManagesStock(host) {
  if (host.demo) return false
  const plugins = await host.request('plugins')
  const dye = plugins.find(plugin=>plugin.id==='dye2.reaplugin')
  if (!dye || dye.loaded===false) return false
  const settings = await host.request('plugins/dye2.reaplugin/settings')
  return settings?.decrementBatchWeight !== false
}

const ownerPath = 'store/trace-pro/stock-device'
const archivePath = 'store/trace-pro-archive'
const dosePath = 'store/trace-pro/dose-'
const otherDevice = '库存由另一台设备或另一款皮肤管理。'
const uncertain = '扣减结果待核对，请在批次中检查余量。'
const token = () => Date.now() + '-' + Math.random().toString(36).slice(2)
const read = (host, path) => host.request(path).catch(error => {
  if (error.status === 404) return null
  throw error
})

function deviceId(host) {
  if (host.stockDevice) return host.stockDevice
  try {
    const key = 'trace-pro:stock-device'
    if (!localStorage.getItem(key)) localStorage.setItem(key,token())
    host.stockDevice = localStorage.getItem(key)
  } catch {}
  return host.stockDevice
}

export async function stockOwner(host) {
  const owner = await read(host,ownerPath)
  if (!owner) return 'none'
  if (!owner.device) return 'disabled'
  return owner.device === deviceId(host) ? 'local' : 'remote'
}

export async function setStockDevice(host, enabled) {
  const device = deviceId(host)
  if (!device) throw Object.assign(localizedError('请允许本机存储后再开启自动扣库存。'),{storageUnavailable:true})
  if (!enabled && await stockOwner(host)!=='local') return
  await host.request(ownerPath,'POST',{device:enabled ? device : null})
  if (enabled && await stockOwner(host)!=='local') throw localizedError(otherDevice)
}

async function archived(host,id) {
  if (host.demo) return false
  const blocks = await host.request(archivePath)
  if (!blocks) return false
  host.stockArchive ??= new Map()
  for (const block of blocks) {
    if (!block.startsWith('archive-')) continue
    if (!host.stockArchive.has(block)) {
      const ids = await read(host,archivePath+'/'+encodeURIComponent(block))
      if (!Array.isArray(ids)) throw localizedError(uncertain)
      host.stockArchive.set(block,new Set(ids))
    }
    if (host.stockArchive.get(block).has(id)) return true
  }
  return false
}

export async function compactStock(host, now = Date.now()) {
  if (host.demo || await stockOwner(host)!=='local') return
  const entries = await host.request('store/trace-pro?full=1')
  if (!entries || Array.isArray(entries)) throw localizedError('归档需要支持完整读取的 Decaid 版本。')
  const cutoff = now - 90*86400000
  const ids = []
  for (const [key,entry] of Object.entries(entries)) {
    if (!key.startsWith('dose-')) continue
    const id = key.slice(5)
    const created = Number(String(entry?.token).split('-')[0])
    if (entry?.done && created > 0 && created < cutoff) ids.push(id)
    if (ids.length >= 100) break
  }
  if (!ids.length) return
  const path = archivePath+'/archive-'+token()
  await host.request(path,'POST',ids)
  const stored = await read(host,path)
  if (JSON.stringify(stored)!==JSON.stringify(ids)) throw localizedError(uncertain)
  for (const id of ids) {
    const key = dosePath+encodeURIComponent(id)
    if ((await read(host,key))?.done) await host.request(key,'DELETE')
  }
}

async function applyDose(host,record,automatic) {
  const batch = record.workflow?.context?.beanBatchId
  const dose = shotDose(record)
  if (!batch || !dose || !record.id) throw localizedError('缺少批次或粉量。')
  if (await dyeManagesStock(host)) {
    if (automatic) return 'dye'
    throw localizedError('库存由 DYE2 管理，请查看批次余量。')
  }
  const key = dosePath + encodeURIComponent(record.id)
  const path = 'bean-batches/' + encodeURIComponent(batch)
  async function alreadyDone() {
    const marker = await read(host,key)
    if (marker?.done) return true
    if (marker) throw localizedError(uncertain)
    return archived(host,record.id)
  }
  if (await alreadyDone()) return false
  if (!host.demo) {
    const owner = await stockOwner(host)
    if (owner==='disabled' && automatic) return 'disabled'
    if (owner==='remote') {
      if (automatic) return 'remote'
      throw localizedError(otherDevice)
    }
    if (automatic && owner==='none') await setStockDevice(host,true)
  }
  const before = await host.request(path)
  if (await alreadyDone()) return false
  const weightRemaining = remaining(before.weightRemaining,dose)
  const entry = {batch,dose,weightRemaining,token:token()}
  await host.request(key,'POST',entry)
  try {
    const check = await host.request(path)
    if (before.weightRemaining !== check.weightRemaining || before.updatedAt !== check.updatedAt) throw localizedError(uncertain)
    if (!host.demo) {
      const owner = await stockOwner(host)
      if (owner==='remote' || automatic && owner!=='local') throw localizedError(uncertain)
    }
    if ((await read(host,key))?.token !== entry.token) throw localizedError(uncertain)
    const result = await host.request(path,'PUT',{weightRemaining})
    if (result?.weightRemaining !== weightRemaining) throw localizedError(uncertain)
    await host.request(key,'POST',{...entry,done:true})
    return true
  } catch { throw localizedError(uncertain) }
}

let pending = Promise.resolve()
export function deduct(host,record,automatic=false) {
  const run = () => applyDose(host,record,automatic)
  const task = pending.then(()=>globalThis.navigator?.locks?.request('trace-pro:stock',run) ?? run())
  pending = task.catch(()=>{})
  return task
}
