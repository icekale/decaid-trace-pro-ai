import { idleState } from './gateway.js'
import { copy, metric } from './recipe.js'
import { t } from './i18n.js'

const settlingLoss = .5
const settlingGain = 10

export const reasons = { stoppingBackstop:'液重稳定等待结束', targetWeight: '达到目标液重', targetVolume: '达到目标水量', apiStop: '手动停止', appStop: 'App 停止',
  machineEnded: '机器结束', noScale: '未连接秤', tareUnconfirmed: '秤未归零', disconnected: '设备断开', error: '机器报错' }

export function weightNotice(issue) {
  return issue === 'changed' ? t('检测到换杯或重量突变，液重和平均杯流无法确认。') : t('秤数据不足，暂时无法确认净液重。')
}

export function scaleReading(frame, at) {
  const scaleTime = Date.parse(frame?.timestamp)
  const age = at - scaleTime
  if (!frame || !Number.isFinite(age) || age > 1500 || age < -750) return { weight: null, outlet: null }
  return { weight: metric(frame.weight), outlet: metric(frame.weightFlow), scaleTime }
}

export function readSample(frame, plan, scale, timestamp = Date.parse(frame.timestamp)) {
  const phase = Number.isInteger(frame.profileFrame) ? frame.profileFrame : -1
  const step = plan?.profile.steps[phase]
  const flow = step?.pump === 'flow'
  const pressure = metric(frame.pressure)
  const inlet = metric(frame.flow)
  const requested = metric(flow ? frame.targetFlow : frame.targetPressure)
  const target = step && requested != null && requested >= 0 ? requested : null
  const measured = flow ? inlet : pressure
  const difference = measured == null || target == null ? null : Math.round((measured - target) * 100) / 100
  return { timestamp, phase, pouring: frame.state?.substate === 'pouring', flow, target, pressure, inlet, temperature: metric(frame.mixTemperature),
    targetTemp: metric(frame.targetMixTemperature), groupTemperature: metric(frame.groupTemperature), targetGroupTemperature: metric(frame.targetGroupTemperature),
    targetFlow: metric(frame.targetFlow), targetPressure: metric(frame.targetPressure), difference, ...scaleReading(scale, timestamp) }
}

export function statsAt(points, until) {
  return extendStats([], points, 0, until)
}

export function sampleIndex(points, time) {
  let left = 0
  let right = points.length
  while (left < right) {
    const mid = Math.floor((left+right)/2)
    if (points[mid].time < time) left = mid+1
    else right = mid
  }
  return left
}

function extendStats(stats, points, from, until) {
  for (let index = from; index <= until; index++) {
    const point = points[index]
    if (point.phase < 0) continue
    const result = stats[point.phase] ??= { sum: 0, count: 0, average: null, start: point.time, finish: point.time }
    result.finish = point.time
    if (point.difference == null) continue
    result.count++
    result.sum += Math.abs(point.difference)
    result.average = Math.round(result.sum / result.count * 1000) / 1000
  }
  return stats
}

export class Recorder {
  constructor() {
    this.reset()
  }

  reset(plan = null, shotId = null) {
    this.plan = plan ? copy(plan) : null
    this.points = []
    this.analysis = null
    this.active = false
    this.shotId = shotId
    this.gap = false
    this.resumed = false
    this.finished = false
    this.superseded = false
    this.partial = false
    this.reason = ''
    this.scaleLost = false
    this.lastScaleBeforeLoss = null
    this.endedAt = null
    this.finalMass = null
    this.tail = []
    this.tailClosed = false
    this.verified = false
    this.upcoming = null
    this.upcomingEvent = null
  }

  measurements() {
    if (this.analysis?.points !== this.points) this.analysis = trackShot(this.points)
    return this.analysis
  }

  summary() {
    return this.measurements().summary(this.finalMass)
  }

  statsAt(index) {
    return this.measurements().statsAt(index)
  }

  restore(record,plan) {
    const shot = recordedShot(record)
    if (!shot.points.length) return false
    this.reset(plan,record.id)
    this.points = shot.points
    this.partial = shot.partial
    this.finalMass = shot.finalMass
    this.verified = shot.verified
    this.reason = record.stopReason || ''
    this.tailClosed = true
    return true
  }

  loseScale() {
    this.scaleLost = true
    this.lastScaleBeforeLoss = this.points[this.points.length - 1]?.scaleTime
  }

  get awaitingScale() {
    return this.lastScaleBeforeLoss != null && this.points[this.points.length - 1]?.scaleTime === this.lastScaleBeforeLoss
  }

  shotEvent(frame) {
    if (frame.state === 'idle') this.upcoming = this.upcomingEvent = null
    if (frame.shotId && frame.shotId !== this.shotId && this.active && this.shotId && (this.gap || this.resumed)) {
      this.superseded = true
      this.upcoming = frame.shotId
      this.upcomingEvent = frame
      return
    }
    if (frame.shotId && frame.shotId !== this.shotId && ['pouring', 'preheating'].includes(frame.state)) {
      if (!this.active || this.finished) { this.upcoming = frame.shotId; this.upcomingEvent = frame; return }
      this.shotId = frame.shotId
    }
    if (this.shotId && frame.shotId && frame.shotId !== this.shotId) return
    if (frame.shotId) this.resumed = false
    if (frame.state === 'finished' && this.shotId && frame.shotId === this.shotId) this.finished = true
    const disconnected = frame.scaleConnected === false && frame.shotId && this.active && this.plan?.weight > 0
    if (disconnected || frame.scaleLost && !this.scaleLost) this.loseScale()
    const decision = frame.decision
    if (['stop', 'abort', 'terminal'].includes(decision?.kind)) this.reason = decision.reason
    if (decision?.kind === 'finalize' && !this.reason) this.reason = decision.reason
  }

  receive(frame, plan, scale) {
    const { state, substate } = frame.state
    const isShot = state === 'espresso' || state === 'skipStep' && this.active && !this.superseded
    const timestamp = Date.parse(frame.timestamp)
    if (!Number.isFinite(timestamp)) return
    if (!isShot) {
      if (this.active) this.endedAt ??= timestamp
      this.active = false
      if (idleState(state)) this.settle(scale)
      else this.tailClosed = true
      this.gap = false
      return
    }
    const prep = substate === 'preparingForShot'
    if (!this.active || this.superseded || this.gap && prep && this.points.length) {
      const event = this.upcomingEvent
      this.reset(plan, this.upcoming)
      this.active = true
      this.partial = !prep && frame.profileFrame > 0
      if (event?.shotId === this.shotId) this.shotEvent(event)
    }
    if (!this.plan && plan) this.plan = copy(plan)
    if (this.points.length && (substate === 'pouringDone' || substate === 'idle')) this.endedAt ??= timestamp
    if (this.endedAt != null) this.settle(scale)
    if (!['preinfusion', 'pouring'].includes(substate) || this.endedAt != null) return
    const previous = this.points[this.points.length - 1]
    if (previous && timestamp <= previous.timestamp) return
    const time = (timestamp - (this.points[0]?.timestamp ?? timestamp)) / 1000
    const gap = this.gap || Boolean(previous && timestamp - previous.timestamp > 850)
    if (this.gap) this.resumed = true
    this.gap = false
    const sample = readSample(frame, this.plan, scale, timestamp)
    this.points.push({ ...sample, time, gap })
    if (this.points.length > 30000) this.points = this.points.filter((point, index) => index % 2 === 0)
  }

  settle(scale) {
    if (this.endedAt == null || this.verified || this.tailClosed || !this.points.length || !Number.isFinite(scale?.weight)) return
    const time = Date.parse(scale.timestamp)
    const elapsed = time - this.endedAt
    const last = this.points[this.points.length - 1]
    const prior = this.tail[this.tail.length - 1]
    if (!Number.isFinite(time) || elapsed < 0 || time <= (prior?.time ?? last.scaleTime)) return
    if (elapsed > 4000 || last.weight == null || scale.weight < last.weight - settlingLoss ||
        scale.weight > last.weight + Math.min(settlingGain, 2 + elapsed / 100)) {
      this.tailClosed = true
      return
    }
    this.tail.push({time, weight:scale.weight})
    while (this.tail[0].time < time - 900) this.tail.shift()
    if (elapsed < 1100 || this.tail.length < 3 || time - this.tail[0].time < 500) return
    const weights = this.tail.map(point => point.weight)
    if (Math.max(...weights) - Math.min(...weights) > .15) return
    const stats = this.measurements().summary(null)
    if (stats.netWeight != null && stats.first != null) this.finalMass = stats.netWeight + scale.weight - last.weight
  }

  saved(record) {
    if (this.active || !this.shotId || this.shotId !== record?.id || !this.points.length) return
    this.acceptYield(record)
    if (record.stopReason) this.reason = record.stopReason
  }

  acceptYield(record) {
    const saved = metric(record.annotations?.actualYield)
    if (!(saved > 0)) return
    const { base, lastWeight, issue } = this.measurements().read()
    if (base == null || Math.abs(base) >= .5 || issue === 'changed') {
      const couldIncludeCup = weight => {
        if (!Number.isFinite(weight)) return false
        if (base == null) return Math.abs(saved-weight) <= .05 + 1e-9
        return saved >= weight - settlingLoss && saved <= weight + settlingGain
      }
      if (couldIncludeCup(lastWeight)) return
      const samples = record.measurements ?? []
      for (let i = samples.length - 1; i >= 0; i--) {
        const weight = metric(samples[i].scale?.weight)
        if (couldIncludeCup(weight)) return
        if (weight > 0) break
      }
    }
    this.finalMass = saved
    this.verified = true
  }
}

function trackShot(points) {
  let base = null
  let previous = null
  let missing = false
  let stale = false
  let replaced = false
  let changed = false
  let first = null
  let start = null
  let count = 0
  let lastScaleTime = -Infinity
  let lastNet = null
  const stable = []
  const net = []
  let peak = null
  let peakTime = null
  let decline = null
  let main = null
  const phases = []
  let measured = 0

  function add(point) {
    if (point.pressure != null && (peak == null || point.pressure > peak)) {
      peak = point.pressure
      peakTime = point.time
      decline = null
    }
    if (peak >= 2 && point.pressure != null && point.pressure < peak - .4) decline ??= point.time
    if (point.pouring) main ??= point.time
    const weight = point.weight
    net.push(null)
    if (point.gap || weight == null) {
      missing = true
      count = 0
      stable.length = 0
      return
    }
    if (point.scaleTime != null) {
      if (point.scaleTime <= lastScaleTime) {
        if (!missing) net[net.length - 1] = net[net.length - 2] ?? null
        stale = true
        return
      }
      lastScaleTime = point.scaleTime
    }
    const dt = previous ? point.time - previous.time : 0
    const lapse = missing || stale
    const maxRate = lapse && dt > .85 ? 8 : 20
    const jump = previous && Math.abs(weight - previous.weight) > 2 + maxRate * dt
    const fell = lapse && previous && previous.weight - weight > 2
    const zero = Math.abs(weight) < .5
    const tare = zero && base != null && Math.abs(base) >= .5
    previous = point
    const resetDuringFlow = first != null && lastNet > 2 && weight - base < .3
    if (first != null && (jump || fell || resetDuringFlow || weight < base - .5)) changed = true
    if (changed) return
    if (first == null && (jump || tare || (missing && base != null && Math.abs(weight - base) > .25))) {
      replaced = Boolean(jump || tare)
      base = null
      stable.length = 0
      count = 0
    }
    missing = stale = false
    if (base == null) {
      if (zero) base = weight
      else if (replaced || (point.time <= 1 && !(point.phase > 0))) {
        stable.push(weight)
        if (stable.length > 4) stable.shift()
        if (stable.length === 4 && Math.max(...stable) - Math.min(...stable) <= .15) {
          base = stable.reduce((sum, value) => sum + value, 0) / stable.length
        }
      }
      if (base == null) return
    }
    net[net.length - 1] = lastNet = Math.max(0,weight - (Math.abs(base) < .5 ? 0 : base))
    if (first != null) return
    if (weight < base + .3) { count = 0; return }
    if (!count) start = point
    count++
    if (count >= 3 && weight >= start.weight + .1) first = start.time
  }

  function read() {
    while (net.length < points.length) add(points[net.length])
    const missingWeight = net.length > 0 && net[net.length - 1] == null
    const issue = changed ? 'changed' : missingWeight ? 'unknown' : ''
    return { first, net, issue, base, lastWeight:previous?.weight }
  }

  function summarize(mass) {
    const {issue} = read()
    const end = points[points.length - 1]
    if (!(Number.isFinite(mass) && mass > 0)) mass = null
    const duration = end?.time ?? null
    const weight = mass ?? end?.weight ?? null
    const output = first == null ? null : duration - first
    const netWeight = mass ?? net[net.length - 1] ?? null
    const average = output > 0 && netWeight != null && netWeight >= 0 ? netWeight / output : null
    return { first, net, issue: mass == null ? issue : '', peak, peakTime, main, decline, duration, weight, netWeight, output, average }
  }

  function phaseStats(index) {
    if (index !== points.length - 1) return statsAt(points,index)
    extendStats(phases,points,measured,index)
    measured = points.length
    return phases
  }
  return {points,read,summary:summarize,statsAt:phaseStats}
}

export function firstDrop(points) {
  return trackShot(points).read().first
}

export function recordedPoints(record) {
  return recordedShot(record).points
}

export function recordedShot(record) {
  const recorder = new Recorder()
  const plan = record.workflow?.profile?.steps ? { profile: record.workflow.profile } : null
  for (const item of record.measurements || []) {
    if (item.machine?.state) recorder.receive(item.machine, plan, item.scale)
  }
  recorder.acceptYield(record)
  return recorder
}

export function summary(points, mass = null) {
  return trackShot(points).summary(mass)
}
