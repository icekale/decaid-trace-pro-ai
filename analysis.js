import { planOf, pretty } from './recipe.js'
import { recordedShot, sampleIndex as pointIndex, summary } from './session.js'
import { shotDose } from './inventory.js'
import { alignProfile } from './espresso.js'

function previewTrace(points,duration,channel) {
  if (!(duration>0)) return null
  const trace = []
  const stride = Math.ceil(points.length/80)
  let gap = false
  for (let index = 0; index < points.length; index++) {
    const point = points[index]
    if (point.gap || point[channel]==null) gap = true
    if (point[channel]==null || (index%stride!==0 && index!==points.length-1)) continue
    trace.push(point.time/duration,point[channel],gap ? 1 : 0)
    gap = false
  }
  return trace.length>=6 ? new Float32Array(trace) : null
}

export function analyze(record, live = null, compact = false) {
  const plan = planOf(record.workflow)
  const shot = live || recordedShot(record)
  const stats = shot.summary ? shot.summary() : summary(shot.points,shot.finalMass)
  const dose = shotDose(record)
  const ratio = dose && stats.netWeight > 0 ? stats.netWeight / dose : null
  const delta = plan.weight > 0 && stats.netWeight != null ? stats.netWeight - plan.weight : null
  if (compact) {
    const {net,...values} = stats
    const {measurements,...metadata} = record
    const traces = {}
    for (const key of ['pressure','inlet','outlet']) {
      const trace = previewTrace(shot.points,stats.duration,key)
      if (trace) traces[key] = trace
    }
    return {record:metadata,plan,stats:values,dose,ratio,delta,title:plan.profile.title,traces}
  }
  const points = shot.points.map((point,i)=>({...point,weight:stats.net[i]}))
  const alignment = alignProfile(points,plan.profile)
  const trackedIssue = typeof shot.measurements==='function' && shot.measurements().read().issue
  const scaleIssue = stats.issue || trackedIssue || (shot.scaleLost ? 'lost' : '')
  return {record,plan,stats,points,dose,ratio,delta,title:plan.profile.title,alignment,partial:shot.partial,scaleIssue}
}

export function sampleIndex(shot, target) {
  const {points} = shot
  if (!points.length || target < 0 || target > shot.stats.duration) return -1
  const left = Math.min(pointIndex(points,target),points.length-1)
  const next = points[left]
  const prev = points[left-1]
  if (!prev || next.time === target) return left
  if (next.gap) return -1
  return next.time-target < target-prev.time ? left : left-1
}

export function seriesAt(shot, time, align) {
  const target = time + (typeof align==='number' ? align : align ? shot.stats.first : 0)
  return shot.points[sampleIndex(shot,target)] ?? null
}

export async function* historyPages(host,active,filters={}) {
  let offset = 0
  while (active()) {
    const query = new URLSearchParams({...filters,offset,limit:100})
    const page = await host.request('shots?'+query,'GET',undefined,12000)
    if (!active()) return
    yield page
    offset += page.items.length
    if (!page.items.length || offset>=page.total) break
  }
}

export async function metadata(host, active, filters = {}, since = 0) {
  const rows = new Map()
  for await (const page of historyPages(host,active,filters)) {
    for (const record of page.items) {
      if (since && Date.parse(record.timestamp) < since) return [...rows.values()]
      const {measurements,...meta} = record
      rows.set(record.id,meta)
    }
  }
  return [...rows.values()]
}

const summaries = new WeakMap()
const usage = new WeakMap()

export function invalidateUsage(host) {
  usage.delete(host)
}

export async function profileUsage(host,active) {
  const previous = usage.get(host)
  const recent = new Map()
  let offset = 0
  while (active()) {
    const page = await host.request('shots?limit=100&offset='+offset,'GET',undefined,12000)
    if (!active()) return null
    for (const row of page.items) {
      const {profileHash,profile} = row.workflow || {}
      recent.set(row.id,{workflow:{profileHash,profile:{title:profile?.title}},annotations:{enjoyment:row.annotations?.enjoyment}})
    }
    offset += page.items.length
    if (offset>=page.total || !page.items.length) break
    if (!previous || Date.now()-previous.time>300000) continue
    const last = page.items[page.items.length-1].id
    if (!previous.rows.has(last)) continue
    let count = previous.rows.size
    for (const id of recent.keys()) if (!previous.rows.has(id)) count++
    if (count!==page.total) continue
    for (const [id,row] of previous.rows) if (!recent.has(id)) recent.set(id,row)
    usage.set(host,{rows:recent,time:previous.time})
    return catalogStats(recent.values())
  }
  if (!active()) return null
  usage.set(host,{rows:recent,time:Date.now()})
  return catalogStats(recent.values())
}

const singleShotHosts = new WeakSet()

async function batchRecords(host,ids,signal) {
  const records = new Map()
  if (ids.length < 3 || singleShotHosts.has(host)) return records
  const query = new URLSearchParams()
  for (const id of ids) {
    if (!id || typeof id !== 'string' || id.includes(',')) return records
    query.append('ids',id)
  }
  try {
    const response = await host.request('shots?'+query,'GET',undefined,12000,signal)
    if (!Array.isArray(response) || response.length && !response.some(record=>Array.isArray(record?.measurements))) {
      singleShotHosts.add(host)
      return records
    }
    for (const record of response) {
      if (Array.isArray(record?.measurements)) records.set(record.id,record)
    }
  } catch (error) {
    if ([400,404,405].includes(error?.status)) singleShotHosts.add(host)
  }
  return records
}

export async function readShots(host,ids,active,accept,signal) {
  let index = 0
  async function worker() {
    while (active() && index < ids.length) {
      const start = index
      const batch = ids.slice(start,start+(singleShotHosts.has(host) ? 1 : 5))
      index += batch.length
      const records = await batchRecords(host,batch,signal)
      for (const [offset,id] of batch.entries()) {
        if (!active()) return
        let record = records.get(id)
        if (!record) {
          try { record = await host.request('shots/'+encodeURIComponent(id),'GET',undefined,5000,signal) }
          catch { record = null }
        }
        if (active()) accept(record?.id===id ? record : null,start+offset)
      }
    }
  }
  await Promise.all([worker(),worker()])
}

export async function detailsFor(host, rows, active, accept) {
  if (!summaries.has(host)) summaries.set(host,new Map())
  const cache = summaries.get(host)
  function process(record,index) {
    let value = null
    if (record) {
      try { value = analyze(record,null,true) } catch {}
      if (value && record.updatedAt) {
        cache.set(record.id,value)
        if (cache.size>500) cache.delete(cache.keys().next().value)
      }
    }
    accept(value,index)
  }
  const pending = []
  for (const [index,row] of rows.entries()) {
    if (!active()) return
    const hit = cache.get(row.id)
    if (row.updatedAt && hit?.record.updatedAt===row.updatedAt) accept(hit,index)
    else if (row.measurements?.length) process(row,index)
    else pending.push(index)
  }
  const ids = pending.map(index=>rows[index].id)
  await readShots(host,ids,active,(record,i)=>process(record,pending[i]))
}

export function catalogStats(rows) {
  const profiles = new Map()
  for (const row of rows) {
    const key = row.workflow?.profileHash || row.workflow?.profile?.title
    if (!key) continue
    if (!profiles.has(key)) profiles.set(key,{count:0,rating:row.annotations?.enjoyment,title:row.workflow.profile?.title})
    profiles.get(key).count++
  }
  return profiles
}

export function statsFor(rows) {
  let total = 0
  let rated = 0
  let highest
  let grams = null
  for (const row of rows) {
    const dose = shotDose(row)
    if (dose != null) grams = (grams ?? 0)+dose
    const score = row.annotations?.enjoyment
    if (!Number.isFinite(score)) continue
    rated++
    total += score
    if (!highest || score > highest.annotations.enjoyment) highest = row
  }
  const rating = rated ? total/rated : null
  let common
  for (const profile of catalogStats(rows).values()) {
    if (!common || profile.count > common.count) common = profile
  }
  return {rating,highest,common,grams}
}

export function deviation(values) {
  const valid = values.filter(Number.isFinite)
  if (valid.length < 2) return '—'
  const mean = valid.reduce((sum,v)=>sum+v,0)/valid.length
  return pretty(Math.sqrt(valid.reduce((sum,v)=>sum+(v-mean)**2,0)/valid.length))
}

export function exportCsv(shots) {
  const rows = [['id','timestamp','profile','coffee','grinder','setting','dose_g','yield_g','ratio','duration_s','first_s','peak_bar','cup_g_s','rating','notes']]
  for (const {record,plan,dose,ratio,stats} of shots) {
    const ctx = plan.context
    rows.push([record.id,record.timestamp,plan.profile.title,ctx.coffeeName,ctx.grinderModel,ctx.grinderSetting,dose,stats.netWeight,ratio,
      stats.duration,stats.first,stats.peak,stats.average,record.annotations?.enjoyment,record.annotations?.espressoNotes ?? record.shotNotes])
  }
  function escape(value) {
    const text = String(value ?? '').replace(/"/g,'""')
    const prefix = typeof value === 'string' && /^(\t|\r|\n|\s*[=+@-])/.test(text) ? "'" : ''
    return '"'+prefix+text+'"'
  }
  return '\ufeff'+rows.map(row=>row.map(escape).join(',')).join('\r\n')
}
