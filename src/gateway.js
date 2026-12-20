import { localizedError, t } from './i18n.js'
import { checkPlan, fingerprint, metric, patchOf, planIssue, planOf, setFlowLimit } from './recipe.js'

export const idleState = state => state === 'idle' || state === 'schedIdle'
export const operations = { steam: 'steamSettings', hotWater: 'hotWaterData', flush: 'rinseData' }
export const steamCeiling = info => /bengle/i.test(info?.model) ? 165 : 160
const maintenance = new Set(['cleaning','descaling','steamRinse','airPurge'])
const sockets = { water: 'machine/waterLevels', machine: 'machine/snapshot', scale: 'scale/snapshot', shot: 'machine/shotState', workflow: 'app/events', devices: 'devices' }
const unavailable = '连接已断开，请在机器上确认状态'
const changed = '配方已被更新，请还原草稿后重新调整'
const notIdle = '请等机器空闲后再操作'
const timeouts = {
  stop: '未确认停机，请立即在机身检查',
  sleeping: '休眠状态未确认，请检查机器',
  wake: '唤醒状态未确认，请检查机器'
}
const recordDelays = [480, 1250, 3000, 6000]
const settleTime = 10000
const brightnessKey = 'trace-pro-ai:pre-sleep-brightness'
const standbyBrightness = 10
const startMessages = {
  offline: '等候连接', busy: notIdle, tracking: '请开启跟踪', head: '请同步机头',
  manual: '请按机头键', profile: '检查配方', scale: '等待电子秤', upload: '配方未同步'
}

function savedBrightness() {
  for (const store of ['sessionStorage','localStorage']) {
    try {
      if (store === 'localStorage' && !window.__DECENT_HOST__) continue
      const saved = Number(window[store].getItem(brightnessKey))
      if (Number.isInteger(saved) && saved > 0 && saved <= 100) return saved
    } catch {}
  }
  return null
}

function saveBrightness(level) {
  for (const store of ['sessionStorage','localStorage']) {
    try {
      if (level == null) window[store].removeItem(brightnessKey)
      else window[store].setItem(brightnessKey,String(level))
    } catch {}
  }
}

function writeError(cause, suffix) {
  return localizedError(() => (cause.localize?.() ?? t(cause.message)) + t(suffix))
}

function unconfirmedWrite(error) {
  return Object.assign(error, { writeUnconfirmed:true })
}

const stamp = info => JSON.stringify([info?.model, info?.serialNumber, info?.GHC])

function validSerial(value) {
  if (typeof value !== 'string' || !value.trim() || /^(0+|unknown)$/i.test(value.trim())) return null
  return value
}

function hostTime(value) {
  const parts = /^(.+T\d\d:\d\d:\d\d)(?:\.(\d+))?(.*)$/.exec(value)
  return parts ? Date.parse(parts[1] + parts[3]) + Number('0.' + (parts[2] || '0')) * 1000 : NaN
}

function advances(item, at, data, replays = false) {
  if (!Number.isFinite(at)) return false
  const next = item.mark == null ? !replays : at > item.mark || at === item.mark && data !== item.data
  item.mark = at
  item.data = data
  return next
}

function reflects(value, patch) {
  if (patch && typeof patch === 'object') {
    return Boolean(value) && typeof value === 'object' && Array.isArray(value) === Array.isArray(patch) &&
      (!Array.isArray(patch) || value.length === patch.length) && Object.keys(patch).every(key => reflects(value[key], patch[key]))
  }
  if (patch == null || value == null) return patch == value
  return value === patch || typeof value !== typeof patch && value !== '' && patch !== '' && Number(value) === Number(patch)
}

export class Gateway {
  constructor(origin, notify) {
    this.origin = new URL(origin)
    this.origin.port = '8080'
    this.available = ['http:', 'https:'].includes(this.origin.protocol)
    this.notify = notify
    this.links = new Map()
    this.epoch = 0
    this.generation = 0
    this.settingsRevision = 0
    this.workflowSerial = 0
    this.workflowReady = false
    this.operation = ''
    this.pending = ''
    this.attempt = 0
    this.unconfirmedStart = false
    this.dispatch = null
    this.preflight = null
    this.online = false
    this.machineId = null
    this.machineDisconnected = false
    this.uploadFailure = null
    this.lastSerial = null
    this.stopInFlight = false
    this.stopUnconfirmed = false
    this.records = new Map()
    this.recentRecords = new Set()
    this.nextHeartbeat = 0
    this.displayTask = Promise.resolve()
    this.displayRetry = null
    this.restoreBrightness = null
    this.machineTime = null
    this.machineStamp = null
    this.scaleTime = null
    this.scaleStamp = null
    this.scaleConnected = false
    this.state = ''
    this.sequence = ''
    this.shotGap = false
    this.trackingEnded = false
    this.hostStop = null
    this.info = null
    this.hasIntegratedScale = false
    this.settings = null
    this.workflow = null
    this.plan = null
  }

  displayContext(context) {
    return context
  }

  get fresh() {
    return this.online && this.machineTime != null && performance.now() - this.machineTime < 3000
  }

  get brewing() {
    return this.state === 'espresso' || this.state === 'skipStep'
  }

  get dispensing() {
    return this.brewing || Object.prototype.hasOwnProperty.call(operations, this.state) || maintenance.has(this.state)
  }

  get canStop() {
    return this.online && (this.dispensing || this.unconfirmedStart || this.pending === 'start' || this.pending === 'stop' ||
      Object.prototype.hasOwnProperty.call(operations, this.pending) || this.preflight === this.attempt ||
      Boolean(this.dispatch) && !(this.fresh && this.state === 'sleeping'))
  }

  get unsettled() {
    return Boolean(this.dispatch) && !this.dispensing && this.pending !== 'start' && !Object.prototype.hasOwnProperty.call(operations, this.pending)
  }

  get hostStopping() {
    return this.hostStop != null && performance.now() - this.hostStop < 4000
  }

  get untracked() {
    return this.brewing && ['preinfusion', 'pouring'].includes(this.snapshot?.state.substate) && (this.sequence === 'idle' || this.trackingEnded) && !this.hostStopping
  }

  get trackingConfirmed() {
    return !this.shotGap && !this.trackingEnded && ['preheating','pouring','stopping'].includes(this.sequence)
  }

  get idle() {
    return this.fresh && this.atRest
  }

  get atRest() {
    return idleState(this.state) && !['stopping', 'pouring', 'preheating'].includes(this.sequence)
  }

  get sleeping() {
    return this.fresh && this.state === 'sleeping' && !this.canStop
  }

  get machineSerial() {
    return validSerial(this.info?.serialNumber)
  }

  get lastKnownSerial() {
    if (this.machineDisconnected) return null
    if (!this.info && this.machineId) return validSerial(this.lastSerial)
    return this.machineSerial
  }

  get profileUnsynced() {
    const device = this.uploadFailure?.device
    return Boolean(this.uploadFailure) && (device == null || device === this.machineId)
  }

  latestScale() {
    const now = performance.now()
    const age = this.machineStamp == null ? 0 : this.machineStamp + now - this.machineTime - this.scaleStamp
    return this.online && this.scaleConnected && this.scaleTime != null && now - this.scaleTime < 1800 && age <= 1500 && age >= -750 ? this.scale : null
  }

  get busy() {
    return Boolean(this.operation || this.pending || this.unconfirmedStart || this.dispatch)
  }

  get canWrite() {
    return this.idle && this.workflowReady && this.info && this.settings?.gatewayMode === 'tracking'
  }

  get startIssue() {
    return t(startMessages[this.startBlock] || '')
  }

  get startBlock() {
    if (!this.fresh || !this.info || !this.workflowReady || !this.settings) return 'offline'
    if (!this.idle) return 'busy'
    if (this.profileUnsynced) return 'upload'
    if (this.settings.gatewayMode !== 'tracking') return 'tracking'
    if (this.info.GHC == null) return 'head'
    if (this.info.GHC) return 'manual'
    if (checkPlan(this.plan)) return 'profile'
    if (this.settings.blockOnNoScale || this.plan.weight > 0 || this.plan.profile.steps.some(step => +step.weight > 0)) {
      if (!this.latestScale()) return 'scale'
    }
    return ''
  }

  async request(path, method = 'GET', body, timeout = 5000, signal = null) {
    if (!this.available || !this.online) throw localizedError(unavailable)
    const url = new URL('/api/v1/' + path, this.origin)
    const controller = new AbortController()
    const abort = ()=>controller.abort()
    if (signal?.aborted) abort()
    signal?.addEventListener('abort',abort)
    const timer = setTimeout(abort, timeout)
    try {
      const response = await fetch(url, {
        method, cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal,
        headers: body ? { 'Content-Type': 'application/json' } : {}, body: JSON.stringify(body)
      })
      const content = await response.text()
      if (!response.ok) {
        const status = response.status
        let error = localizedError('Decaid 请求失败（{status}）', {status})
        if (content.includes('block_no_scale')) error = localizedError('Decaid 要求先连接电子秤')
        else if (status === 400 && path === 'workflow') error = localizedError('配方参数未通过检查，请核对后再应用。')
        else if (status === 409) error = localizedError('其他操作已更新数据，请重新读取后核对。')
        else if (status === 503) error = localizedError('机器忙或暂时不可用，请检查连接并稍后重试。')
        throw Object.assign(error, {status})
      }
      return content ? JSON.parse(content) : null
    } catch (error) {
      if (error.name === 'AbortError') throw localizedError('等待 Decaid 超时')
      if (error instanceof TypeError) throw localizedError(unavailable)
      throw error
    } finally {
      signal?.removeEventListener('abort',abort)
      clearTimeout(timer)
    }
  }

  connect() {
    if (!this.available || this.online) return
    this.online = true
    if (this.restoreBrightness) this.setDisplayDimmed(false)
    for (const [kind, route] of Object.entries(sockets)) this.subscribe(kind, route)
    this.loadWorkflow()
    this.watch = setInterval(() => {
      if (this.machineTime != null && !this.fresh) this.forgetMachine()
      if (this.scaleTime != null && !this.latestScale()) this.clearScale()
      if (this.pending && performance.now() > this.deadline) {
        const was = this.pending
        if (was === 'stop') this.stopUnconfirmed = this.dispensing
        if (!this.fresh && this.canStop) this.unconfirmedStart = true
        this.pending = ''
        const message = timeouts[was] || '启动状态未确认，请检查机器，勿重复启动'
        this.notify('warning', t(message), () => t(message))
      }
      if (this.dispatch?.lost != null && this.fresh && !this.dispensing && performance.now() - Math.max(this.since, this.dispatch.lost) > settleTime) {
        this.dispatch = null
        this.notify('status')
      }
    }, 350)
    this.resync = setInterval(() => {
      if (!this.workflowReady) this.loadWorkflow()
      if (this.fresh && (!this.info || !this.settings || this.info.GHC == null)) this.loadInfo()
    }, 5500)
  }

  disconnect() {
    this.online = false
    this.machineDisconnected = false
    this.epoch++
    clearInterval(this.watch)
    clearInterval(this.resync)
    clearTimeout(this.displayRetry)
    this.cancelRecords()
    for (const item of this.links.values()) {
      clearTimeout(item.timer)
      item.socket?.close()
    }
    this.links.clear()
    this.workflowReady = false
    this.sequence = ''
    this.trackingEnded = false
    this.hostStop = null
    this.forgetMachine()
    this.clearScale()
  }

  forgetMachine() {
    this.lastSerial = this.info?.serialNumber || this.lastSerial
    this.machineTime = null
    this.machineStamp = null
    this.water = null
    this.generation++
    this.info = null
    this.hasIntegratedScale = false
    this.settings = null
    this.notify('gap')
  }

  clearScale() {
    this.scaleTime = null
    this.scaleStamp = null
    this.scaleConnected = false
    this.scale = null
    this.notify('scale', null)
  }

  setWorkflow(value) {
    if (!Array.isArray(value?.profile?.steps)) return
    this.workflowSerial++
    this.workflow = value
    this.workflowReady = true
    this.plan = planOf(value)
    this.notify('workflow', value)
  }

  async loadWorkflow() {
    const serial = this.workflowSerial
    const epoch = this.epoch
    try {
      const value = await this.request('workflow')
      if (epoch === this.epoch && serial === this.workflowSerial) this.setWorkflow(value)
    } catch {}
  }

  async loadInfo() {
    if (this.operation === 'settings') return
    const revision = ++this.settingsRevision
    const generation = this.generation
    try {
      const [info, settings, capabilities] = await Promise.all([this.request('machine/info'), this.request('settings'),
        this.request('machine/capabilities').catch(() => null)])
      if (generation !== this.generation || revision !== this.settingsRevision) return
      this.hasIntegratedScale = capabilities?.capabilities?.includes?.('integratedScale') ?? false
      setFlowLimit(this.hasIntegratedScale ? 20 : 12)
      this.info = info
      this.lastSerial = info?.serialNumber || null
      this.settings = settings
      this.notify('status')
    } catch {}
  }

  async loadSettings() {
    const revision = this.settingsRevision
    const generation = this.generation
    const settings = await this.request('settings')
    if (settings && typeof settings === 'object' && revision === this.settingsRevision && generation === this.generation) {
      this.settings = settings
      this.notify('status')
    }
    return settings
  }

  subscribe(kind, route, delay = 650) {
    const epoch = this.epoch
    const url = new URL('/ws/v1/' + route, this.origin)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const item = { revision: -1 }
    this.links.set(kind, item)
    const current = () => this.online && this.epoch === epoch && this.links.get(kind) === item
    const retry = () => {
      if (!current()) return
      if (kind === 'machine') this.forgetMachine()
      if (kind === 'shot') {
        this.shotGap = true
        this.notify('shotGap')
      }
      if (kind === 'scale') this.clearScale()
      if (kind === 'water') {
        this.water = null
        this.notify('water')
      }
      if (kind === 'workflow' && this.workflowReady) {
        this.workflowReady = false
        this.notify('status')
      }
      item.timer = setTimeout(() => {
        if (current()) this.subscribe(kind, route, Math.min(delay * 2, 10000))
      }, delay)
    }
    try { item.socket = new WebSocket(url.href) } catch { retry(); return }
    item.socket.onclose = retry
    item.socket.onerror = () => item.socket.close()
    item.socket.onmessage = message => {
      if (!current()) return
      let frame
      try { frame = JSON.parse(message.data) } catch { frame = null }
      if (frame && typeof frame === 'object') delay = 650
      else if (kind !== 'water') return
      if (kind === 'water') {
        if (this.machineDisconnected || item.timer != null) return
        this.water = frame
        this.notify('water')
      } else if (kind === 'workflow') {
        if (frame.event !== 'workflow.snapshot' && frame.event !== 'workflow.updated') return
        if (!frame.data || frame.data.revision <= item.revision) return
        item.revision = frame.data.revision
        this.setWorkflow(frame.data.workflow)
      } else if (kind === 'devices' && Array.isArray(frame.devices)) {
        const status = frame.connectionStatus
        if (status && typeof status === 'object') {
          const failure = status.error?.kind === 'profileUploadFailed' ? { device: status.error.deviceId ?? null } : null
          if (JSON.stringify(failure) !== JSON.stringify(this.uploadFailure)) {
            this.uploadFailure = failure
            this.notify('status')
          }
        }
        const scales = frame.devices.filter(device => device.type === 'scale' && device.state === 'connected')
        this.scaleName = scales.length === 1 ? scales[0].name : null
        const next = frame.devices.find(device => device.type === 'machine' && device.state === 'connected')?.id ?? null
        if (this.machineId && !next) {
          if (!this.machineDisconnected) {
            this.machineDisconnected = true
            this.forgetMachine()
          }
          return
        }
        this.machineDisconnected = false
        if (this.machineId && next !== this.machineId) {
          this.forgetMachine()
          this.lastSerial = null
          this.state = ''
          this.pending = ''
          this.stopUnconfirmed = false
          this.hostStop = null
          this.unconfirmedStart = false
          this.sequence = 'idle'
          this.cancelRecords()
          this.clearScale()
          this.notify('machineChanged', next)
        }
        this.machineId = next
      } else if (kind === 'machine') {
        if (this.machineDisconnected) return
        const at = hostTime(frame.timestamp)
        if (!frame.state?.state || !advances(item, at, message.data, true)) return
        this.machineStamp = at
        const first = !this.fresh
        this.snapshot = frame
        this.machineTime = performance.now()
        if (this.state !== frame.state.state || first) {
          this.since = performance.now()
          this.attempt++
        }
        const wasBrewing = this.brewing
        this.state = frame.state.state
        if (!this.dispensing) this.stopUnconfirmed = false
        if (!this.brewing) this.hostStop = null
        if (first) this.loadInfo()
        else if (this.brewing && !wasBrewing && this.pending !== 'start' && this.operation !== 'settings') this.loadSettings().catch(() => {})
        const sleeping = this.state === 'sleeping'
        if (first && !sleeping && savedBrightness()) this.setDisplayDimmed(false)
        if (this.dispensing || idleState(this.state) || sleeping) this.unconfirmedStart = false
        const stopped = this.pending === 'stop' && idleState(this.state) && !this.stopInFlight && !this.operation && !this.dispatch
        const starting = this.pending === 'start' || Object.prototype.hasOwnProperty.call(operations, this.pending)
        if (stopped || (this.pending === 'start' && this.brewing) || this.pending === this.state || (this.pending === 'wake' && !sleeping) || (starting && sleeping)) this.pending = ''
        this.notify(kind, frame)
        if (stopped) this.notify('stopped')
      } else if (kind === 'scale') {
        if (frame.status === 'disconnected') { this.clearScale(); return }
        if (frame.status === 'connected') { this.scaleConnected = true; return }
        const at = hostTime(frame.timestamp)
        if (metric(frame.weight) == null || !advances(item, at, message.data)) return
        this.scaleConnected = true
        this.scaleTime = performance.now()
        this.scaleStamp = at
        this.scale = frame
        this.notify(kind, frame)
      } else if (kind === 'shot') {
        this.shotGap = false
        this.sequence = frame.state
        this.trackingEnded = frame.decision?.kind === 'terminal'
        if (frame.decision?.kind === 'stop' || frame.decision?.kind === 'abort') this.hostStop = performance.now()
        this.notify(kind, frame)
        if (frame.state === 'finished' && frame.shotId && (!frame.event || frame.event === 'state')) this.loadRecord(epoch, frame.shotId)
      }
    }
  }

  heartbeat(trusted, visible, now = performance.now()) {
    if (!trusted || !visible || !this.online || this.demo || this.state === 'sleeping' || now < this.nextHeartbeat) return
    this.nextHeartbeat = now + 30000
    void this.request('machine/heartbeat','POST').catch(()=>{})
  }

  setDisplayDimmed(dimmed, {retryDelay = 750, previous} = {}) {
    if (this.demo) return
    clearTimeout(this.displayRetry)
    const task = this.displayTask.then(async () => {
      if (this.displayTask !== task || !this.online) return
      if (dimmed) {
        const display = await this.request('display', 'GET', undefined, 1500)
        if (this.displayTask !== task || !this.sleeping || !display?.platformSupported?.brightness) return
        const level = display.requestedBrightness ?? display.brightness
        if (level === 0 || level === standbyBrightness) {
          this.restoreBrightness = this.restoreBrightness ?? savedBrightness()
          return
        }
        if (!Number.isInteger(level) || level < standbyBrightness || level > 100) return
        this.restoreBrightness = level
        saveBrightness(level)
        await this.request('display/brightness', 'PUT', {brightness:standbyBrightness}, 1500)
      } else {
        const saved = this.restoreBrightness ? null : savedBrightness() ?? previous
        if (Number.isInteger(saved) && saved > 0 && saved <= 100) {
          const display = await this.request('display', 'GET', undefined, 1500)
          if (this.displayTask !== task) return
          const level = display?.requestedBrightness ?? display?.brightness
          if (display?.platformSupported?.brightness && (level === 0 || level === standbyBrightness)) this.restoreBrightness = saved
          else saveBrightness(null)
        }
        if (this.restoreBrightness) {
          const level = this.restoreBrightness
          const display = await this.request('display/brightness', 'PUT', {brightness:level}, 1500)
          if ((display?.requestedBrightness ?? display?.brightness) !== level) return
          this.restoreBrightness = null
          saveBrightness(null)
        }
      }
    }).catch(() => {
      if (dimmed || this.displayTask !== task || !this.online) return
      this.displayRetry = setTimeout(() => {
        if (this.displayTask === task && this.online) this.setDisplayDimmed(false, {retryDelay:Math.min(retryDelay * 2, 8000),previous})
      }, retryDelay)
    })
    this.displayTask = task
  }

  cancelRecords() {
    for (const job of this.records.values()) clearTimeout(job.timer)
    this.records.clear()
    this.recentRecords.clear()
  }

  loadRecord(epoch, shotId) {
    if (this.records.has(shotId) || this.recentRecords.has(shotId)) return
    const job = {attempt:0}
    this.records.set(shotId,job)
    const current = () => this.online && epoch === this.epoch && this.records.get(shotId) === job
    const read = async () => {
      if (!current()) return
      let record
      try { record = await this.request('shots/'+encodeURIComponent(shotId)) } catch {}
      if (!current()) return
      if (record?.id === shotId) {
        this.records.delete(shotId)
        this.recentRecords.add(shotId)
        if (this.recentRecords.size>32) this.recentRecords.delete(this.recentRecords.values().next().value)
        this.notify('saved',record)
      } else if (++job.attempt < recordDelays.length) {
        job.timer = setTimeout(read,recordDelays[job.attempt])
      } else {
        this.records.delete(shotId)
        this.notify('missingRecord',shotId)
      }
    }
    job.timer = setTimeout(read,recordDelays[0])
  }

  async profiles(all = false) {
    const records = await this.request('profiles?visibility=visible', 'GET', undefined, 9000)
    return records.filter(record => Array.isArray(record.profile?.steps) && (all || record.profile.beverage_type === 'espresso') && record.visibility !== 'deleted')
  }

  async saveSettings(before, patch) {
    if (this.busy || !this.idle) throw localizedError(notIdle)
    const generation = this.generation
    const keys = Object.keys(patch)
    if (!keys.length) return
    this.settingsRevision++
    this.operation = 'settings'
    const mark = this.machineStamp
    try {
      const [current, snapshot] = await Promise.all([this.request('settings'), this.request('machine/state')])
      if (generation !== this.generation || !this.idle || !idleState(snapshot?.state?.state) || !(hostTime(snapshot.timestamp) >= mark)) throw localizedError(notIdle)
      this.settings = current
      if (keys.some(key => current[key] !== before[key])) throw localizedError('设置已在别处更改，请重新读取后再保存。')
      this.settings = null
      try {
        await this.request('settings', 'POST', patch)
        const result = await this.request('settings')
        if (generation !== this.generation) throw localizedError(unavailable)
        this.settings = result
        if (keys.some(key => result[key] !== patch[key])) throw localizedError('回读值与选择不一致')
      } catch (error) {
        throw writeError(error, '。部分更改可能已生效，请重新读取核对。')
      }
    } finally {
      this.operation = ''
      this.notify('status')
    }
  }

  async checkIdle(key) {
    if (!this.canWrite) throw localizedError(notIdle)
    const generation = this.generation
    const identity = stamp(this.info)
    const serial = this.workflowSerial
    const mark = this.machineStamp
    const [workflow, info, settings, snapshot] = await Promise.all(['workflow', 'machine/info', 'settings', 'machine/state'].map(path => this.request(path)))
    if (generation !== this.generation || !this.idle || !this.workflowReady || !idleState(snapshot?.state?.state) || !(hostTime(snapshot.timestamp) >= mark)) throw localizedError(notIdle)
    if (identity !== stamp(info)) { this.loadInfo(); throw localizedError('机器状态已改变，请重新确认') }
    this.settings = settings
    if (!this.canWrite) throw localizedError('请先在 Decaid 开启 Tracking 模式')
    if (fingerprint(workflow) !== key || fingerprint(this.workflow) !== key) {
      if (serial === this.workflowSerial) this.setWorkflow(workflow)
      throw localizedError(changed)
    }
  }

  get checkingWake() {
    return this.operation === 'wake' && !this.pending
  }

  cancelWakeCheck() {
    if (this.checkingWake) this.attempt++
  }

  async control(kind, expected, update = null) {
    const section = operations[kind]
    if (!Object.prototype.hasOwnProperty.call(operations, kind) && !['tare','sleeping','wake'].includes(kind)) throw localizedError('未知操作')
    const ready = () => kind === 'wake' ? this.sleeping : this.idle
    if (this.busy || !ready() || !this.info) throw localizedError(notIdle)
    const generation = this.generation
    const identity = stamp(this.info)
    const attempt = this.attempt
    const mark = this.machineStamp
    const sleepOrWake = kind === 'sleeping' || kind === 'wake'
    this.operation = sleepOrWake ? kind : 'control'
    if (section && !update) this.preflight = attempt
    try {
      const paths = ['machine/state','machine/info']
      if (section) paths.push('settings','workflow')
      const [snapshot, info, settings, workflow] = await Promise.all(paths.map(path => this.request(path)))
      if (attempt !== this.attempt && section && !update && this.preflight !== attempt) throw localizedError('已取消启动')
      if (attempt !== this.attempt || generation !== this.generation || !ready() || snapshot?.state?.state !== this.state || !(hostTime(snapshot.timestamp) >= mark) ||
          stamp(info) !== identity) throw localizedError('设备已改变，请重新确认')
      if (kind === 'tare') {
        if (!this.latestScale()) throw localizedError('请连接主秤')
        await this.request('scale/tare','PUT')
        return
      }
      if (section) {
        if (settings?.gatewayMode !== 'tracking') throw localizedError('请开启跟踪模式')
        if (!this.workflowReady || !expected || [workflow, this.workflow].some(item => JSON.stringify(item?.[section]) !== JSON.stringify(expected))) {
          this.loadWorkflow()
          throw localizedError('操作参数有变化，请重新打开')
        }
        if (update) {
          await this.writeWorkflow({ [section]: update })
          const serial = this.workflowSerial
          let saved
          try {
            saved = await this.request('workflow')
          } catch {
            this.workflowReady = false
            throw localizedError('参数回读失败，请重新连接核对。')
          }
          if (generation !== this.generation || !ready()) throw localizedError('设备状态已改变，请重新核对。')
          if (serial === this.workflowSerial) this.setWorkflow(saved)
          if (Object.keys(update).some(key => saved?.[section]?.[key] !== update[key] || this.workflow[section]?.[key] !== update[key])) {
            throw localizedError('参数回读不一致，请重新核对')
          }
          return
        }
        if (info.GHC !== false) throw localizedError('请核对机头控制状态')
        if (!(expected.duration > 0 && expected.targetTemperature > 0)) throw localizedError('请先设置温度与时长')
        if (kind === 'steam' && !(expected.targetTemperature >= 135 && expected.targetTemperature <= steamCeiling(info))) {
          throw localizedError('蒸汽温度须为 135–{max} °C，低于 135 °C 即关闭蒸汽。', {max:steamCeiling(info)})
        }
      }
      this.preflight = null
      this.pending = kind
      this.deadline = performance.now() + 6000
      this.notify('status')
      if (section) await this.dispense(kind)
      else await this.request('machine/state/' + (kind === 'wake' ? 'idle' : kind), 'PUT', undefined, 4000)
    } finally {
      this.operation = ''
      this.preflight = null
      if (sleepOrWake) this.notify('status')
    }
  }

  async dispense(state) {
    const job = { lost: null }
    this.dispatch = job
    let answered = false
    try {
      await this.request('machine/state/' + state, 'PUT', undefined, 30000)
      answered = true
      if (this.dispatch === job && this.pending === 'stop') {
        this.stopUnconfirmed = this.dispensing
        this.pending = ''
        this.notify('warning', t(timeouts.stop), () => t(timeouts.stop))
      }
    } catch (error) {
      answered = error.status > 0
      throw error
    } finally {
      if (this.dispatch === job) {
        if (answered) this.dispatch = null
        else job.lost = performance.now()
      }
      this.notify('status')
    }
  }

  async loadSpecial(profile, key) {
    if (this.busy || !['pourover','manual','cleaning','calibrate'].includes(profile.beverage_type)) throw localizedError('请检查方案和设备状态')
    this.operation = 'apply'
    try {
      await this.checkIdle(key)
      await this.writeWorkflow({ profile })
    } finally { this.operation = '' }
  }

  async apply(plan, key) {
    if (this.busy) throw localizedError('操作进行中')
    const issue = planIssue(plan)
    if (issue) throw localizedError(issue)
    this.operation = 'apply'
    try {
      await this.checkIdle(key)
      const patch = patchOf(this.workflow, plan)
      if (!Object.keys(patch).length) return this.workflow
      return await this.writeWorkflow(patch)
    } finally { this.operation = '' }
  }

  async writeWorkflow(patch) {
    const generation = this.generation
    const serial = this.workflowSerial
    let result
    try {
      result = await this.request('workflow', 'PUT', patch, 45000)
    } catch (error) {
      this.loadWorkflow()
      if ([400,401,403,404,409,422].includes(error.status)) throw error
      const failure = unconfirmedWrite(writeError(error, '。写入可能不完整，请在 Decaid 核对后再萃取'))
      failure.status = error.status
      throw failure
    }
    if (!Array.isArray(result?.profile?.steps) || generation !== this.generation || !this.online || !reflects(result, patch)) {
      this.workflowReady = false
      this.loadWorkflow()
      throw unconfirmedWrite(localizedError('配方写入未确认，请在 Decaid 核对'))
    }
    if (serial === this.workflowSerial) this.setWorkflow(result)
    if (fingerprint(result) !== fingerprint(this.workflow)) throw localizedError(changed)
    return result
  }

  async start(key) {
    if (this.busy) throw localizedError('操作进行中')
    const block = this.startBlock
    if (block) throw localizedError(startMessages[block])
    const attempt = this.attempt
    this.operation = 'start'
    this.preflight = attempt
    try {
      await this.checkIdle(key)
      const refreshedBlock = this.startBlock
      if (refreshedBlock) throw localizedError(startMessages[refreshedBlock])
      if (attempt !== this.attempt) throw localizedError(this.preflight === attempt ? '机器状态已改变，请重新确认' : '已取消启动')
      this.preflight = null
      this.pending = 'start'
      this.deadline = performance.now() + 5000
      this.notify('status')
      await this.dispense('espresso')
    } catch (error) {
      if (this.pending === 'start' && error.status >= 400 && error.status < 500) this.pending = ''
      throw error
    } finally {
      this.operation = ''
      this.preflight = null
    }
  }

  async stop() {
    if (!this.canStop || this.stopInFlight || this.pending === 'stop' || this.fresh && this.state === 'sleeping') throw localizedError('请在机身检查并停止萃取')
    const preflight = this.preflight === this.attempt
    this.attempt++
    if (preflight) {
      this.preflight = null
      this.notify('status')
      return
    }
    const machineId = this.machineId
    const serial = this.info?.serialNumber || this.lastSerial
    const epoch = this.epoch
    const previous = this.pending
    const priorDeadline = this.deadline
    this.stopInFlight = true
    this.stopUnconfirmed = false
    this.pending = 'stop'
    this.deadline = performance.now() + (this.state === 'steam' || previous === 'steam' ? 8000 : 4000)
    try {
      if (!this.fresh || (!this.info && this.lastSerial)) {
        const info = await this.request('machine/info', 'GET', undefined, 1200)
        if (!serial || info?.serialNumber !== serial || machineId !== this.machineId || epoch !== this.epoch || this.pending !== 'stop' ||
            this.fresh && this.state === 'sleeping') {
          throw localizedError(unavailable)
        }
      }
      await this.request('machine/state/idle', 'PUT', undefined, 2300)
    } catch {
      if (this.pending === 'stop') {
        this.stopUnconfirmed = this.dispensing
        this.pending = this.dispensing ? '' : previous
        this.deadline = priorDeadline
      }
      throw localizedError('停机未确认，请立即核对机器状态。')
    } finally {
      this.stopInFlight = false
    }
  }
}
