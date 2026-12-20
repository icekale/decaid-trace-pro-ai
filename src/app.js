import { bindPage, dateLocale, localizedError, language, operationName, resolveLanguage, setLanguage, t } from './i18n.js'
import { metrics, readPreferences, savePreferences } from './preferences.js'
import { showSettings } from './settings.js'
import { Gateway, idleState } from './gateway.js'
import { idleReadings, idleStatus, machineWarning, mixDelta, renderWater } from './machine.js'
import { studio } from './studio.js'
import { daybreak } from './daybreak.js'
import { profilePreview } from './library.js'
import { Completion, Bell, completeTrace } from './chime.js'
import { Demo } from './demo.js'
import { Recorder, reasons, sampleIndex, summary, weightNotice } from './session.js'
import { drawGraph, nearestNode } from './graph.js'
import { baseline, checkPlan, clamp, control, copy, DraftEdits, exitKey, exits, fingerprint, limitCeiling,
  maxSteps, mergePlan, one, patchOf, planOf, pretty, reachedGoal, rearrange, ruleSummary, segments, setExit, shortName, stageName, temperatureRange, tenth, units } from './recipe.js'

const get = selector => document.querySelector(selector)
const many = selector => [...document.querySelectorAll(selector)]
const instrument = get('#instrument')
const screenPanel = get('.screen')
const chart = get('#chart')
const phases = get('#phases')
const fields = get('#fields')
const handles = get('#handles')
const action = get('#action')
const workActions = get('#workActions')
const shortcuts = get('#shortcuts')
const sunrise = daybreak(get,put,attribute)

function setupEditorViewport(main) {
  const inputs = 'input[type=number],input[type=text],input[type=search],textarea'
  const dock = get('.dock')
  const minimumKeyboardInset = 80
  let restingWidth = 0
  let restingHeight = 0
  let releaseTimer = 0
  let pending = false

  function keyboardOpen() {
    const fullHeight = window.innerWidth === restingWidth ? restingHeight : restingWidth
    return fullHeight - window.innerHeight > minimumKeyboardInset
  }

  function releaseAfterKeyboardCloses() {
    clearTimeout(releaseTimer)
    releaseTimer = setTimeout(() => {
      if (window.innerWidth === restingWidth && keyboardOpen()) return
      main.style.removeProperty('max-width')
      main.classList.remove('typing')
      restingWidth = 0
    }, 300)
  }

  function reveal() {
    pending = false
    if (!restingWidth) return
    const input = document.activeElement
    if (!input?.matches(inputs)) return releaseAfterKeyboardCloses()
    if (window.innerWidth !== restingWidth) main.style.removeProperty('max-width')
    main.classList.toggle('typing', keyboardOpen())
    const target = input.closest('.slot') || input
    if (target !== input) {
      target.style.scrollMarginBottom = getComputedStyle(dock).position === 'sticky' ? dock.offsetHeight + 12 + 'px' : ''
    }
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  function scheduleReveal() {
    if (!restingWidth || pending) return
    pending = true
    requestAnimationFrame(reveal)
  }

  main.addEventListener('focusin', event => {
    if (!event.target.matches(inputs)) return
    clearTimeout(releaseTimer)
    if (!restingWidth) {
      restingWidth = window.innerWidth
      restingHeight = window.innerHeight
      main.style.maxWidth = main.getBoundingClientRect().width + 'px'
    }
    scheduleReveal()
  })
  main.addEventListener('focusout', event => {
    if (event.target.matches(inputs)) releaseAfterKeyboardCloses()
  })
  window.addEventListener('resize', scheduleReveal)
  window.visualViewport?.addEventListener('resize', scheduleReveal)
  return scheduleReveal
}

const revealEditor = setupEditorViewport(get('main'))
if (!CSS.supports('width', '1cqw') || !CSS.supports('container-type', 'inline-size')) {
  const breakpoints = instrument.dataset.breakpoints.split(' ').map(token => {
    const [bound, value] = token.split('-')
    return { token, bound, limit: Number(value) }
  })
  let lastWidth = 0
  function size() {
    const width = instrument.getBoundingClientRect().width
    if (width === lastWidth) return
    lastWidth = width
    instrument.style.setProperty('--u', width / 100 + 'px')
    const active = breakpoints.filter(({ bound, limit }) => bound === 'min' ? width >= limit : width <= limit)
    instrument.dataset.size = active.map(point => point.token).join(' ')
    revealEditor()
  }
  const standard = get('link[href="./style.css"]')
  const classic = standard.cloneNode()
  classic.href = './classic.css'
  classic.addEventListener('load', () => {
    standard.remove()
    requestDraw()
  }, {once:true})
  standard.after(classic)
  new ResizeObserver(() => requestAnimationFrame(size)).observe(instrument)
  size()
}
const sheet = get('#sheet')
const standby = get('#standby')
const standbyImage = get('#standbyImage')
const showPanel = get('#showPanel')
const body = get('#sheetBody')
const profileButton = get('#profiles')
const readings = Object.fromEntries(many('[data-read]').map(node => [node.dataset.read, node]))
const names = { schedIdle:'定时唤醒就绪', busy:'机器忙碌', calibration:'正在校准', selfTest:'正在自检', fwUpgrade:'固件升级中',
  idle: '就绪', booting: '启动中', sleeping: '休眠', heating: '加热中', preheating: '预热中',
  steamRinse:'蒸汽冲洗', airPurge:'空气排放', steam: '蒸汽', hotWater: '热水', flush: '冲洗', cleaning: '清洁', descaling: '除垢', needsWater: '请加水', error: '机器异常' }
const recorder = new Recorder()
const emptySummary = summary([])
const completion = new Completion()
const bell = new Bell()
let gateway = new Gateway(location.href, receive)
let workspace
const systemDark = matchMedia('(prefers-color-scheme: dark)')
const edition = 'unified'
const preferences = readPreferences(edition)
let tankLevelBeforeDemo
const layerButtons = many('[data-layer]')
const layerKeys = layerButtons.map(button => button.dataset.layer)
const layers = new Set(['pressure','target'])
let working = null
let edits = null
let parentProfile = null
let original = null
let selected = 0
let editing = false
let panel = 'target'
let comparing = true
let review = false
let reviewRestore = {loading:false}
let cursor = null
let drag = null
let plotted = null
let phaseKey = ''
let phasePlan = null
let formKey = ''
let focusKey = ''
let tip = ''
let warning = false
let tipTimer = 0
let redraw = 0
let readingsOnly = false
let previousIdle = null
let previousStatus = null
let overflowKey = ''
let observedIdle = false
let scaleExpected = false
let appliedUnknown = false
let onConfirm = null
let onBack = null
let panelTimer = 0
let clockTimer = 0
const resumeKey = 'trace-pro-ai:resume-machine'
const resumeWindow = 15000
const minimumBlurTime = 2000
const maximumBackgroundTime = 24 * 60 * 60 * 1000
let hiddenMachine = null
let blurredMachine = null
let resumeWake = null

const usable = plan => plan && !checkPlan(plan) ? plan : null
const draftSummary = () => working ? edits.summary(original,working) : {rows:[],stages:new Set()}
const changed = () => working && Object.keys(patchOf(original, working)).length > 0
const changeCount = rows => t('已改 {n} 项',{n:rows.length})
const changeText = row => row.to == null ? row.label : row.label+' '+row.to+' → '+row.from
const summaryText = row => (row.index == null ? '' : t('第 {n} 段',{n:row.index+1})+' · ')+changeText(row)
const conflict = () => working && fingerprint(original) !== fingerprint(gateway.workflow)
const currentStep = () => working.profile.steps[selected]
const validFields = () => !get('#fields input:invalid') && !get('#fields input[aria-invalid=true]')
const isEmbedded = () => Boolean(window.__DECENT_HOST__ && window.decentApp?.exitToDashboard)
const wakeOnTap = () => Boolean(window.__DECENT_HOST__) && !gateway.demo
const mobileHost = () => ['android','ios'].includes(window.__DECENT_HOST__?.platform) && !gateway.demo
const isEditingStage = () => editing && panel !== 'brew'
const reading = value => Number.isFinite(value) ? value.toFixed(preferences.precision) : '—'
const yieldText = weight => weight > 0 ? pretty(weight) + ' g' : t('不限重')
const brewText = plan => pretty(plan.dose) + ' g → ' + yieldText(plan.weight) + ' · ' + pretty(baseline(plan)) + ' °C'

function put(node, value) {
  if (node.textContent !== value) node.textContent = value
}

function attribute(node, name, value) {
  if (node.getAttribute(name) !== String(value)) node.setAttribute(name, value)
}

function htmlButton(button, key, html) {
  if (button.dataset.key === key) return
  button.dataset.key = key
  button.innerHTML = html
}

function theme(mode) {
  if (mode === 'auto') mode = systemDark.matches ? 'night' : 'day'
  const night = mode === 'night'
  instrument.dataset.theme = mode
  document.documentElement.dataset.base = mode
  const classic = preferences.layout === 'classic' && !editing
  const background = classic ? (night ? '#181511' : '#f3efe6') : (night ? '#101215' : '#f4f5f5')
  document.documentElement.style.setProperty('--app-bg',background)
  get('meta[name=theme-color]').content = standby.open ? '#000000' : background
  put(get('#mode i'), night ? 'light_mode' : 'dark_mode')
  get('#mode').setAttribute('aria-label', night ? t('切换亮色') : t('切换暗色'))
}

function notice(value = '', danger = false) {
  tip = value
  warning = danger
  clearTimeout(tipTimer)
  if (tip && !danger) tipTimer = setTimeout(() => { tip = ''; requestDraw() }, 5000)
  requestDraw()
}

standbyImage.onload = () => { standbyImage.hidden = false }
standbyImage.onerror = () => {
  standbyImage.hidden = true
  standbyImage.removeAttribute('src')
}

function updateStandbyClock() {
  const now = new Date()
  const locale = dateLocale()
  put(get('#standbyTime'),now.toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit'}))
  put(get('#standbyDate'),now.toLocaleDateString(locale,{weekday:'long',month:'long',day:'numeric'}))
  clockTimer = setTimeout(updateStandbyClock,60000 - now.getTime() % 60000)
}

function syncStandby() {
  const sleeping = gateway.sleeping
  if (!sleeping && panelTimer) {
    clearTimeout(panelTimer)
    panelTimer = 0
  }
  const show = sleeping && !panelTimer && !resumeWake
  if (show === standby.open) return
  document.documentElement.classList.toggle('standby',show)
  if (show) {
    drag = null
    document.activeElement?.blur()
    if (!standbyImage.src && gateway.available && !gateway.demo) {
      standbyImage.src = new URL('/api/v1/webui/skin-assets/streamline.js/src/ui/saver-1.jpg',gateway.origin).href
    }
    updateStandbyClock()
    attribute(showPanel,'aria-label',wakeOnTap() ? t('唤醒') : t('查看面板'))
    if (standby.showModal) standby.showModal()
    else standby.setAttribute('open','')
    showPanel.focus({preventScroll:true})
  } else {
    clearTimeout(clockTimer)
    if (standby.close) standby.close()
    else standby.removeAttribute('open')
  }
  theme(preferences.theme)
  if (window.__DECENT_HOST__) gateway.setDisplayDimmed(show)
}

function revealPanel() {
  clearTimeout(panelTimer)
  panelTimer = setTimeout(() => {
    panelTimer = 0
    syncStandby()
  }, 30000)
  if (standby.open) {
    syncStandby()
    draw()
  }
}

function machineBeforeSuspend() {
  const serial = gateway.lastKnownSerial
  if (!serial || gateway.canStop) return null
  if (!gateway.atRest && gateway.state !== 'sleeping') return null
  if (gateway.busy && gateway.pending !== 'sleeping' && gateway.operation !== 'sleeping' && !gateway.checkingWake) return null
  return {serial,brightness:gateway.restoreBrightness,at:Date.now()}
}

function rememberMachine(event) {
  const sessionOnly = event.type === 'pagehide' && !document.hidden && !event.persisted && !resumeWake
  hiddenMachine = resumeWake?.machine ?? blurredMachine ?? machineBeforeSuspend()
  for (const store of ['sessionStorage','localStorage']) {
    if (sessionOnly && store === 'localStorage') continue
    try {
      if (hiddenMachine) window[store].setItem(resumeKey,JSON.stringify(hiddenMachine))
      else window[store].removeItem(resumeKey)
    } catch {}
  }
}

function takeHiddenMachine() {
  let machine = hiddenMachine
  hiddenMachine = null
  for (const store of ['sessionStorage','localStorage']) {
    try {
      const saved = window[store].getItem(resumeKey)
      window[store].removeItem(resumeKey)
      if (!machine && saved && (store === 'sessionStorage' || window.history.length > 1)) machine = JSON.parse(saved)
    } catch {}
  }
  return machine
}

function prepareResumeWake(machine) {
  if (resumeWake) return
  if (machine) {
    const age = Date.now() - machine.at
    if (!machine.serial || !(age >= 0 && age < maximumBackgroundTime)) return
    if (machine.brightness && !gateway.restoreBrightness) gateway.setDisplayDimmed(false,{previous:machine.brightness})
  }
  const timer = setTimeout(() => {
    cancelResumeWake()
    syncStandby()
    requestDraw()
  },resumeWindow)
  resumeWake = {machine,timer,pendingSleep:gateway.pending === 'sleeping'}
  if (gateway.sleeping) checkResumeWake()
}

function cancelResumeWake() {
  clearTimeout(resumeWake?.timer)
  clearTimeout(resumeWake?.retry)
  resumeWake = null
}

function checkResumeWake() {
  if (!gateway.fresh) return
  const {machine,pendingSleep} = resumeWake
  if (document.visibilityState !== 'visible' || gateway.canStop) return cancelResumeWake()
  if (pendingSleep && gateway.pending === 'sleeping' && gateway.idle) return
  if (!gateway.sleeping) return cancelResumeWake()
  if (!gateway.info || gateway.operation === 'sleeping' || gateway.checkingWake) return
  if (machine && !gateway.machineSerial) {
    resumeWake.retry ??= setTimeout(() => {
      resumeWake.retry = null
      if (gateway.sleeping && gateway.info && !gateway.machineSerial) void gateway.loadInfo()
    },5000)
    return
  }
  cancelResumeWake()
  if (gateway.busy || (machine && machine.serial !== gateway.machineSerial)) return syncStandby()
  revealPanel()
  const host = gateway
  const generation = host.generation
  const attempt = host.attempt
  void host.control('wake').catch(error => {
    if (host === gateway && generation === host.generation && attempt === host.attempt && host.sleeping) notice(error.localize || error.message,true)
  })
}

showPanel.onclick = () => {
  if (!standby.open || document.visibilityState !== 'visible') return
  blurredMachine = null
  if (wakeOnTap()) prepareResumeWake(null)
  if (standby.open) revealPanel()
}
standby.addEventListener('cancel',event => {
  event.preventDefault()
  revealPanel()
})

function clearReview() {
  recorder.reset()
  review = false
  cursor = null
}

function forgetReview(id) {
  if (reviewRestore?.loading && (!reviewRestore.id || reviewRestore.id===id)) reviewRestore = null
  if (recorder.shotId===id && !recorder.active) clearReview()
}

async function restoreReview(host) {
  const pending = reviewRestore
  const serial = host.info?.serialNumber
  if (!pending || pending.loading || !preferences.review || !serial || !host.idle) return
  pending.loading = true
  const current = () => pending===reviewRestore && host.info?.serialNumber===serial && host.online &&
    !recorder.active && !recorder.upcoming && preferences.review
  try {
    const latest = await host.request('shots/latest')
    if (!current() || !latest?.id || latest.workflow?.machine?.serialNumber !== serial ||
        latest.workflow.profile?.beverage_type !== 'espresso') return
    pending.id = latest.id
    const record = await host.request('shots/'+encodeURIComponent(latest.id))
    if (!current() || record?.id !== latest.id || record.workflow?.machine?.serialNumber !== serial) return
    const plan = usable(planOf(record.workflow))
    if (!plan || !recorder.restore(record,plan)) return
    if (completeTrace(recorder)) workspace.restored(record)
    review = true
    requestDraw()
  } catch {} finally {
    if (pending===reviewRestore) reviewRestore = null
  }
}

function receive(kind, frame, localize) {
  if (kind === 'water') {
    if (!standby.open) renderWater(gateway,preferences,get,put)
    return
  }
  const priorMass = recorder.finalMass
  if (kind === 'machine') {
    const started = gateway.state === 'espresso' && (!recorder.active || recorder.superseded)
    const wasActive = recorder.active
    if (sheet.open && ['control','special','start','apply'].includes(sheet.dataset.type) && (sheet.dataset.machineState !== gateway.state || !gateway.idle && gateway.state !== 'sleeping')) closeSheet()
    if (gateway.dispensing && !gateway.brewing) cursor = null
    if (started || gateway.dispensing && sheet.open) {
      closeSheet()
      if (started) {
        reviewRestore = null
        scaleExpected = Boolean(gateway.latestScale() || gateway.settings?.blockOnNoScale || gateway.plan?.weight > 0 ||
          gateway.plan?.profile.steps.some(step=>step.weight > 0))
        workspace?.resetShot()
        if (!observedIdle) workspace?.interruptStock()
        cursor = null
        review = false
        notice()
      }
    }
    observedIdle = idleState(gateway.state)
    const scale = gateway.latestScale()
    const plan = gateway.brewing && (!recorder.active || recorder.superseded || !recorder.plan || recorder.gap) ? usable(gateway.plan) : null
    recorder.receive(frame, plan, scale)
    if (wasActive && !recorder.active) {
      if (!idleState(gateway.state)) workspace?.interruptStock()
      workspace?.ended()
      review = preferences.review && recorder.points.length > 0
      cursor = null
      if (warning && !appliedUnknown) notice()
    }
    if (gateway.brewing && scale) scaleExpected = true
    if (gateway.brewing && scaleExpected && !scale && recorder.points.length) recorder.loseScale()
  } else if (kind === 'stopped') {
    notice(() => t('已确认停机。'))
  } else if (kind === 'scale') {
    recorder.settle(frame)
    if (gateway.brewing && frame && scaleExpected && priorMass===recorder.finalMass) return
    if (gateway.brewing && frame) scaleExpected = true
    if (gateway.brewing && !frame && scaleExpected) recorder.loseScale()
  } else if (kind === 'saved') {
    recorder.saved(frame)
    void workspace?.saved(frame)
  } else if (kind === 'missingRecord') {
    workspace?.missingRecord(frame)
  } else if (kind === 'shot') {
    if (sheet.open && (gateway.canStop || ['preheating','pouring'].includes(frame.state))) body.querySelector('.workspace')?.interrupt?.()
    recorder.shotEvent(frame)
    if (frame.shotId===recorder.shotId && ['abort','terminal'].includes(frame.decision?.kind)) workspace?.interruptStock()
  } else if (kind === 'shotGap') {
    workspace?.interruptStock()
  } else if (kind === 'gap') {
    body.querySelector('.workspace')?.interrupt?.()
    if (!gateway.online || !resumeWake?.machine) cancelResumeWake()
    observedIdle = false
    workspace?.interruptStock(!gateway.online)
    if (recorder.active) recorder.gap = true
    if (['start','apply','control','special'].includes(sheet.dataset.type)) closeSheet()
  } else if (kind === 'machineChanged') {
    body.querySelector('.workspace')?.interrupt?.()
    blurredMachine = null
    cancelResumeWake()
    observedIdle = false
    clearReview()
    reviewRestore = {loading:false}
    workspace?.resetShot(true)
    if (working) notice(() => t('设备已变更，请核对配方后再应用'), true)
  } else if (kind === 'workflow') {
    workspace?.dial.status()
    if (sheet.dataset.type==='dial') body.querySelector('.workspace')?.interrupt?.()
    if (recorder.active && !recorder.plan) recorder.plan = usable(gateway.plan) ? copy(gateway.plan) : null
    if (working && conflict() && gateway.operation !== 'apply') {
      if (['apply','reset'].includes(sheet.dataset.type)) closeSheet()
      if (!changed() && validFields()) clearDraft()
      else if (validFields()) rebaseDraft(false)
    }
  } else if (kind === 'warning') notice(localize || frame, true)
  if (kind === 'machine' && !gateway.sleeping && !gateway.idle) blurredMachine = null
  if (resumeWake && (kind === 'machine' || kind === 'status')) checkResumeWake()
  if (kind === 'machine' || kind === 'gap' || kind === 'machineChanged') syncStandby()
  if (reviewRestore && preferences.review && (kind === 'status' || kind === 'machine')) void restoreReview(gateway)
  if (kind === 'machine' || kind === 'status') workspace?.checkCleanup()
  if (completion.observe(kind,frame,recorder) && !document.hidden) {
    if (preferences.chime) bell.play(preferences.chimeTone)
    workspace?.completed()
  }
  const sensor = kind === 'machine' || kind === 'scale'
  const status = sensor ? idleStatus(gateway) : null
  const replay = recorder.points.length && (review || cursor != null)
  const idle = replay ? status : idleReadings(gateway,preferences.precision,status)
  const sameState = status && status === previousStatus && priorMass === recorder.finalMass
  if (sameState && idle === previousIdle) return
  previousIdle = idle
  previousStatus = status
  requestDraw(sameState && !replay ? 'readings' : 'full')
}

function scene() {
  const live = gateway.brewing && recorder.active
  const recorded = live || (!gateway.dispensing && (review || cursor != null))
  const plan = recorded ? recorder.plan : usable(gateway.plan)
  const points = recorded ? recorder.points : []
  const index = Math.min(cursor ?? points.length - 1, points.length - 1)
  const point = points[index]
  const draft = draftSummary()
  const hasChanges = draft.rows.length > 0
  const hasConflict = conflict()
  const proposal = editing || hasChanges && comparing ? working : null
  const inspector = cursor != null && Boolean(point)
  const result = review && preferences.layout==='daybreak' ? workspace.result() : null
  let layout = preferences.layout
  let page = ''
  if (editing || inspector && layout === 'simple') layout = 'pro'
  if (layout === 'daybreak') {
    if (live) page = 'live'
    else if (gateway.canStop || gateway.dispensing || inspector || hasChanges || hasConflict) layout = 'pro'
    else if (!review) page = 'idle'
    else if (gateway.idle && result) page = 'done'
    else layout = 'pro'
  }
  const channel = point?.flow ? 'inlet' : 'pressure'
  const inspectedReading = inspector && (layout === 'pro' || page === 'live') && layers.has(channel) && Number.isFinite(point[channel])
    ? reading(point[channel]) + (point.flow ? ' mL/s' : ' bar') : ''
  const statsSummary = recorded ? recorder.summary() : emptySummary
  const offline = live && !gateway.fresh
  const scaleMissing = live && (!gateway.latestScale() || recorder.awaitingScale)
  const currentYield = offline || scaleMissing ? null : statsSummary.netWeight
  const netYield = inspector ? statsSummary.net[index] : currentYield
  return { plan, points, index, point, inspector, proposal, draft, hasChanges, hasConflict, selected: isEditingStage() ? selected : -1,
    layout, page, result, channel, inspectedReading, statsSummary, stale:offline && !inspector, missingCup:scaleMissing && !inspector,
    scaleMissing, netYield, currentYield, ghost: workspace?.ghost()?.points, stroke: preferences.stroke,
    live, layers, drag, threshold: preferences.threshold, stats: recorded ? recorder.statsAt(index) : [] }
}

function statusLabel(view) {
  if (!gateway.available) return t('未安装')
  if (!gateway.fresh) return gateway.dispensing ? t('信号中断') : t('未连接')
  if (gateway.pending === 'stop') return t('停止中')
  if (gateway.pending === 'start') return t('启动中')
  if (gateway.sleeping) return t('休眠')
  if (view.inspector) return view.live ? t('实时') : t('回看')
  if (view.live) {
    if (gateway.snapshot.state.substate === 'preparingForShot') return t('准备中')
    if (gateway.snapshot.state.substate === 'pouringDone') return t('收尾中')
    const profile = view.plan?.profile
    const title = stageName(profile?.steps[view.point?.phase],profile?.beverage_type)
    return title || t('萃取中')
  }
  if (gateway.sequence === 'stopping') return t('收尾中')
  if (review && idleState(gateway.state)) return t('已结束')
  return t(names[gateway.state]) || t('已连接')
}

function stopStatus(view, starting) {
  if (gateway.pending === 'stop') return t('已请求停机 · 等待停机确认')
  if (gateway.stopUnconfirmed) return t('停机未确认，请立即核对机器状态。')
  if (!view.live) return ''
  if (!gateway.fresh) return t('机器信号中断 · 请在机身停止')
  if (gateway.hostStopping || gateway.sequence === 'stopping' && gateway.trackingConfirmed) return t('已请求停机 · 等待停机确认')
  if (recorder.scaleLost || scaleExpected && view.scaleMissing) return t('秤数据中断 · 请手动停止')
  if (!(view.plan?.weight > 0)) return t('按重停机关闭 · 请手动停止')
  if (gateway.untracked) return t('本杯未跟踪 · 请手动停止')
  if (gateway.settings?.gatewayMode === 'full') return t('完整网关模式 · 请手动停止')
  if (gateway.settings?.gatewayMode !== 'tracking' || !gateway.trackingConfirmed) return t('跟踪未确认 · 请手动停止')
  if (view.statsSummary.issue && !starting) return t('液重异常 · 请手动停止')
  return ''
}

function showReadings(view, sensorsOnly = false) {
  const { plan, point, inspector, live, points } = view
  const previewPlan = working && !gateway.brewing && comparing ? working : plan
  const step = point ? plan?.profile.steps[point.phase] : previewPlan?.profile.steps[isEditingStage() ? selected : 0]
  const flow = step?.pump === 'flow'
  const fresh = gateway.fresh
  const preview = !points.length && !live
  const scale = gateway.latestScale()
  const snapshot = fresh ? gateway.snapshot : null
  const ended = !live && !inspector && review && point
  const latest = points[points.length - 1]
  const weight = preview ? scale?.weight : live ? view.currentYield : view.netYield
  const yieldGoal = plan?.weight
  const target = point ? point.target : step ? +step[step.pump] : null
  const pressure = point ? point.pressure : snapshot?.pressure
  const inlet = point ? point.inlet : snapshot?.flow
  const temperature = point ? point.temperature : snapshot?.mixTemperature
  const targetTemp = point ? point.targetTemp : snapshot?.targetMixTemperature
  const mixTarget = !view.stale && Number.isFinite(targetTemp) && targetTemp > 0
  const tempDelta = view.stale ? null : mixDelta(temperature,targetTemp)
  detail('#mixTarget',mixTarget ? t('混水目标')+' '+one(targetTemp)+'°' : '')
  detail('#tempDelta',tempDelta == null ? '' : 'Δ '+(tempDelta>0?'+':'')+one(tempDelta))
  detail('#recipeTemp',step ? t('配方设温')+' '+pretty(+step.temperature)+'°' : '')
  const outlet = point ? point.outlet : scale?.weightFlow
  const delta = point?.difference
  const {stale, missingCup} = view
  const display = {
    time: point ? one(live ? latest.time : point.time) : live || fresh ? '0.0' : '—', pressure: stale ? '—' : reading(pressure),
    target: stale ? '—' : reading(target), difference: stale ? '—' : (delta > 0 ? '+' : '') + reading(delta),
    inlet: stale ? '—' : reading(inlet), outlet: stale || missingCup ? '—' : reading(outlet), temperature: stale ? '—' : one(temperature),
    weight: one(weight)
  }
  for (const [name,node] of Object.entries(readings)) put(node, display[name])
  if (screenPanel.dataset.daybreak==='idle') put(get('#dayScaleMass'),Number.isFinite(weight) ? display.weight+' g' : '')
  if (sensorsOnly) {
    if (screenPanel.dataset.layout === 'simple') workspace.showLargeReadings()
    return
  }
  const draft = editing || view.hasChanges ? working : null
  const nextDraft = live && draft
  screenPanel.classList.toggle('next-draft',Boolean(nextDraft))
  const recipe = draft || gateway.plan
  attribute(screenPanel,'data-status',!fresh ? 'offline' : gateway.sleeping ? 'sleeping' : inspector ? 'inspect' : live ? 'pour' : review ? 'stopped' : 'ready')
  screenPanel.style.setProperty('--tint', flow ? 'var(--inlet)' : 'var(--pressure)')
  put(get('#phaseStatus'), statusLabel(view))
  put(get('#profileName'), recipe ? shortName(recipe.profile.title) || t('未知配方') : 'Trace Pro AI')
  attribute(profileButton,'title',(recipe?.profile.title || 'Decaid') + t(' · 打开曲线库'))
  profileButton.toggleAttribute('disabled',!gateway.workflowReady || gateway.busy || gateway.dispensing)
  get('#library').toggleAttribute('disabled',profileButton.disabled)
  get('#settings').toggleAttribute('disabled',gateway.busy || gateway.dispensing)
  const chip = get('#recipe')
  put(get('#brewText'), recipe ? brewText(recipe) : t('未读取'))
  put(get('#planLabel'), nextDraft ? t('下杯草稿') : draft ? t('草稿') : review && !live ? t('下杯') : t('配方'))
  attribute(chip,'aria-label', nextDraft ? t('下杯草稿') + ' · ' + brewText(draft) : t('编辑粉量、目标液重与水温'))
  attribute(chip,'aria-expanded', editing && panel === 'brew')
  chip.classList.toggle('has-draft', Boolean(draft))
  chip.toggleAttribute('disabled',!usable(working || gateway.plan) || gateway.operation === 'apply')
  const unit = flow ? 'mL/s' : 'bar'
  put(get('#targetName'), flow ? t('目标流量') : t('目标压力'))
  put(get('#differenceName'), flow ? t('流量偏差') : t('压力偏差'))
  put(get('#targetUnit'), unit)
  put(get('#differenceUnit'), unit)
  attribute(get('.numbers'),'data-control',step?.pump || '')
  const limit = +step?.limiter?.value
  detail('#controlLimit',limit > 0 ? '≤ '+pretty(limit)+(flow ? ' bar' : ' mL/s') : '')
  const threshold = flow ? .5 : preferences.threshold
  const measured = !stale && Number.isFinite(delta)
  const capped = measured && flow && delta < -threshold && limit > 0 && Number.isFinite(pressure) && pressure >= limit
  const flag = measured && !capped && Math.abs(delta) > threshold
  const state = capped ? t('压力上限') : flag ? t('注意') : t('正常')
  detail('#deviationState',measured ? state : '')
  get('.deviation').classList.toggle('flag',flag)
  attribute(get('.deviation'),'title',capped ? state+' · '+pretty(limit)+' bar' : t('注意')+' · |Δ| > '+pretty(threshold)+' '+unit)
  for (const button of layerButtons) attribute(button,'aria-pressed', layers.has(button.dataset.layer))
  let massLabel = preview ? t('秤重') : t('液重')
  if (live && inspector) massLabel = t('实时液重')
  else if (inspector) massLabel = t('回看液重')
  if (nextDraft) massLabel = t('本杯萃取中')
  if (ended) massLabel = recorder.verified ? t('登记液重') : recorder.finalMass != null ? t('稳定液重') : t('末帧液重')
  put(get('#massLabel'), massLabel)
  const goalLabel = nextDraft ? t('本杯目标 ') : t('目标 ')
  put(get('#yield'), yieldGoal > 0 ? goalLabel + pretty(yieldGoal) + ' g' : t('按重停机关闭'))
  const canWeigh = !preview && Number.isFinite(weight)
  const starting = live && (!latest || latest.time <= 1 && !recorder.partial) && !recorder.scaleLost && view.statsSummary.issue !== 'changed'
  const alert = stopStatus(view,starting)
  const replaying = live && inspector
  get('.shot-state').toggleAttribute('hidden',!alert && !replaying)
  get('.shot-state').classList.toggle('return-only',replaying && !alert)
  get('#returnLive').toggleAttribute('hidden',!replaying)
  get('#stopStatus').toggleAttribute('hidden',!alert)
  put(get('#stopStatus'),alert)
  get('.summary .scale').toggleAttribute('hidden',Boolean(alert))
  const progress = !alert && canWeigh && yieldGoal > 0 ? clamp(weight / yieldGoal, 0, 1) : 0
  get('#weightBar').style.transform = 'scaleX(' + progress + ')'
  get('.summary .scale').style.setProperty('--yield',progress * 100 + '%')
  let status = t('秤无数据')
  if (canWeigh) status = t('仅显示液重')
  else if (live && !fresh) status = t('信号中断')
  else if (live && !view.scaleMissing) status = starting ? t('等待出液') : t('液重待确认')
  else if (!live && point?.weight != null) status = t('液重待确认')
  if (canWeigh && yieldGoal > 0) {
    const diff = yieldGoal - tenth(weight)
    const amount = Math.abs(diff) < .05 ? '<0.1' : one(Math.abs(diff))
    const reached = reachedGoal(weight, yieldGoal)
    status = (reached ? t('超出 ') : t('还差 ')) + amount + ' g'
    if (reached && tenth(diff) === 0) status = t('达到目标液重')
  }
  if (preview && scale) status = plan?.dose > 0 ? t('粉量') + ' ' + pretty(plan.dose) + ' g' : ''
  if (ended && canWeigh && plan?.dose > 0 && preferences.layout !== 'classic') {
    status = t('粉液比 1:') + (weight / plan.dose).toFixed(2)
  }
  put(get('#remaining'), status)
  attribute(chart,'aria-valuenow', point?.time ?? 0)
  attribute(chart,'aria-valuemax', points[points.length - 1]?.time ?? 0)
  const inletReading = flow && view.inspectedReading ? ' · ' + t('进水') + ' ' + view.inspectedReading : ''
  attribute(chart,'aria-valuetext', preview ? t('配方预览') : one(point?.time ?? 0) + t(' 秒，压力 ') + display.pressure + ' bar' + inletReading)
  attribute(chart,'aria-disabled', !points.length)
}

function detail(selector,text) {
  const node = get(selector)
  node.toggleAttribute('hidden',!text)
  put(node,text)
}

function showAction(view) {
  const stop = gateway.canStop
  const startHold = Boolean(editing || view.hasChanges || appliedUnknown)
  const issue = gateway.startIssue
  const waiting = gateway.pending === 'stop'
  let title = review ? t('再来一杯') : t('开始萃取')
  if (!gateway.fresh) title = t('等待连接')
  else if (gateway.sleeping) title = t('机器已休眠')
  else if (gateway.operation === 'apply') title = t('应用中')
  else if (gateway.pending === 'start' || gateway.operation === 'start') title = t('启动中')
  else if (appliedUnknown) title = t('请先核对')
  else if (startHold) title = view.hasChanges ? t('草稿待应用') : t('编辑中')
  else if (issue) title = gateway.startBlock === 'busy' ? t('等待空闲') : issue
  if (stop) {
    const operation = gateway.dispensing ? t(names[gateway.state]) || t('萃取') : ''
    title = waiting ? t('停止中') : t('停止{operation}', {operation:operationName(operation)}).trim()
  }
  action.toggleAttribute('disabled',stop ? waiting || gateway.stopInFlight : Boolean(issue || gateway.busy || startHold))
  if (action.classList.contains('stop') !== stop) revealEditor()
  action.classList.toggle('stop', stop)
  const glyph = stop ? '<span class="square"></span>' : action.disabled ? '' : review ? '<i>replay</i>' : '<i>play_arrow</i>'
  htmlButton(action, title + glyph, glyph + '<span>' + title + '</span>')
  attribute(action,'aria-label', title)
  get('#home').toggleAttribute('hidden',!isEmbedded())
  get('.top').classList.toggle('embedded', isEmbedded())
  get('#home').toggleAttribute('disabled',gateway.dispensing || gateway.busy)
  get('#about').toggleAttribute('disabled',gateway.dispensing || gateway.busy)
  get('#tune').toggleAttribute('disabled',get('#recipe').disabled)
}

function showOverflow(node) {
  const across = node.scrollWidth - node.clientWidth
  const down = node.scrollHeight - node.clientHeight
  const vertical = across <= 1 && down > 1
  const offset = vertical ? node.scrollTop : node.scrollLeft
  const limit = vertical ? down : across
  node.classList.toggle('fade-start', offset > 1)
  node.classList.toggle('fade-end', limit - offset > 1)
  node.classList.toggle('vertical-scroll', vertical)
  if (node === phases) {
    const hint = get('#phaseHint')
    hint.hidden = limit <= 1
    hint.parentElement.classList.toggle('overflowing',!hint.hidden)
    put(hint, t(vertical ? '上下滑动查看 {n} 段' : '左右滑动查看 {n} 段', {n:phases.childElementCount}))
  }
}

function phaseDetails(button, step, index, beverageType, modified) {
  const label = pretty(+step[step.pump]) + ' ' + units[step.pump]
  const title = stageName(step,beverageType) || t('阶段 ') + (index + 1)
  const value = (step.transition === 'smooth' ? '→ ' : '') + pretty(+step[step.pump])
  put(button.querySelector('.stage-name'), title)
  button.classList.toggle('modified',modified)
  attribute(button,'aria-label', t('第 {n} 段 {name}，{mode}，{value}，最长 {time} 秒', {
    n:index+1, name:title, mode:t(control[step.pump]), value:label, time:pretty(+step.seconds)
  }) + (modified ? ' · '+t('已改') : ''))
  attribute(button,'data-control',step.pump)
  attribute(button,'title',title + ' · ' + ruleSummary(step) + ' · ' + pretty(+step.temperature) + ' °C')
  if (editing) return put(button.querySelector('.edit-value'), label)
  put(button.querySelector('.stage-kind span'), t(control[step.pump]))
  put(button.querySelector('.value b'), value)
  put(button.querySelector('.value small'), units[step.pump])
  put(button.querySelector('.limit'), pretty(+step.seconds) + ' s')
}

function showPhases(view) {
  const proposal = view.page === 'live' ? null : view.proposal
  const plan = proposal || view.plan
  const steps = (proposal ? usable(plan) : plan)?.profile.steps || []
  const hash = JSON.stringify([editing,view.page,steps.map(step => step.name)])
  const refresh = plan !== phasePlan || hash !== phaseKey || Boolean(proposal)
  phasePlan = plan
  if (hash !== phaseKey) {
    phases.classList.toggle('crowded', steps.length > 4)
    phases.classList.toggle('long', steps.length > 5)
    phases.innerHTML = steps.map((step, index) => '<button class="phase" data-phase="' + index + '">' +
      '<span class="phase-line"><strong><span class="ordinal">' + String(index + 1).padStart(2, '0') + '</span><span class="stage-name"></span></strong><span class="stage-kind"><span></span><i>chevron_right</i></span><span class="edit-value"></span></span>' +
      '<span class="phase-info"><span class="value"><b></b><small></small></span><span class="estimate"><span class="elapsed"></span><span class="limit"></span></span></span>' +
      '<span class="phase-foot"><span class="err-dot"></span><span class="phase-error"></span></span></button>').join('')
    phaseKey = hash
    focusKey = ''
  }
  phases.toggleAttribute('hidden',!steps.length)
  get('#empty').toggleAttribute('hidden',Boolean(steps.length))
  if (!steps.length) {
    put(get('#empty span'), gateway.workflow ? checkPlan(gateway.plan) || t('暂无阶段记录') : t('等待读取 Decaid 当前配方'))
    get('#reconnect').hidden = !gateway.available || gateway.brewing
  }
  const isDraft = Boolean(proposal)
  const active = editing ? isEditingStage() ? selected : -1 : isDraft ? -1 : view.point?.phase ?? -1
  const recordMismatch = !isDraft && review && view.plan && JSON.stringify(view.plan.profile) !== JSON.stringify(gateway.plan?.profile)
  for (const [index, step] of steps.entries()) {
    const button = phases.children[index]
    if (refresh) phaseDetails(button,step,index,plan.profile.beverage_type,isDraft && view.draft.stages.has(index))
    if (view.page==='live' && refresh) button.style.setProperty('--duration',Math.max(1,+step.seconds))
    attribute(button,'aria-pressed', index === active)
    button.toggleAttribute('disabled',gateway.operation === 'apply' || Boolean(recordMismatch))
    button.classList.toggle('current', !editing && active === index)
    button.classList.toggle('completed',!editing && !isDraft && index < active && Boolean(view.stats[index]))
    if (editing) continue
    const stats = !isDraft && view.stats[index]
    const avg = stats?.average
    const elapsed = stats ? stats.finish - stats.start : 0
    put(button.querySelector('.elapsed'), stats && (view.layout === 'pro' || view.page === 'live') ? one(elapsed) + ' / ' : '')
    button.style.setProperty('--progress', clamp(elapsed / Math.max(.1, +step.seconds), 0, 1) * 100 + '%')
    const dot = button.querySelector('.err-dot')
    if (refresh || avg != null || !dot.hidden) {
      put(button.querySelector('.phase-error'), avg == null ? ruleSummary(step) : t('平均偏差 ') + reading(avg) + ' ' + units[step.pump])
    }
    dot.toggleAttribute('hidden',avg == null)
    button.querySelector('.phase-foot').classList.toggle('bad', avg > preferences.threshold && step.pump === 'pressure')
  }
  const highlight = active + '/' + editing
  if (highlight !== focusKey && phases.children[active]) {
    const element = phases.children[active]
    const frame = phases.getBoundingClientRect()
    const card = element.getBoundingClientRect()
    if (card.left < frame.left || card.right > frame.right) phases.scrollLeft += card.left - frame.left - (frame.width - card.width) / 2
    if (card.top < frame.top || card.bottom > frame.bottom) phases.scrollTop += card.top - frame.top
    focusKey = highlight
  }
  put(get('#stepsTitle'), editing ? panel === 'brew' ? t('整杯草稿') : t('第 {n} 段', {n:selected+1}) : review && !isDraft ? t('本杯分段') : t('分段调压'))
  const compare = get('#compare')
  const {rows,stages} = view.draft
  const count = get('#draftCount')
  count.toggleAttribute('hidden',!view.hasChanges && !view.hasConflict)
  count.toggleAttribute('disabled',gateway.canStop || gateway.brewing || gateway.operation==='apply')
  put(count,view.hasConflict ? t('解决冲突') : changeCount(rows))
  compare.toggleAttribute('hidden',editing || !view.hasChanges)
  put(compare, comparing ? t('隐藏草稿') : t('对照草稿'))
  attribute(compare,'aria-pressed', comparing)
  const history = get('#history')
  history.toggleAttribute('hidden',view.live || !view.inspector && (!recorder.points.length || editing))
  const header = get('.stage-times')
  header.classList.toggle('compact-live',view.live && !editing && !view.ghost && !view.hasChanges && !view.hasConflict)
  header.classList.toggle('has-actions',!count.hidden || !history.hidden)
  header.classList.toggle('with-draft',!count.hidden)
  put(history, view.inspector ? t('退出回看') : review ? t('查看下杯') : t('上杯曲线'))
  const help = { brew: t('首段水温 · 其余段同步偏移'), target: t('拖动节点，调整目标与时长'), more: t('满足任一条件即退出'), fine: t('阶段液重独立于整杯目标') }
  let line = view.live ? t('实线为实测，虚线为目标') : review ? t('滑动曲线回看') : t('点选阶段调整 · 虚线为计划')
  if (editing) line = help[panel]
  if (workspace.ghost() && !editing) line = t('同色点线为参考杯')
  if (recordMismatch) line = t('本杯记录只读')
  if (view.hasChanges && !editing) line = ''
  const changes = rows.filter(row=>panel==='brew' ? row.index==null : row.index===selected)
  if (editing && panel==='brew' && !changes.length && rows.length) changes.push(rows[0])
  if (editing && panel!=='brew' && stages.has(selected) && !changes.length) {
    changes.push(...rows.filter(row=>['order','profile','temperature'].includes(row.key)))
  }
  if (editing && changes.length) line = changes.map(panel==='brew' ? summaryText : changeText).join(' · ')
  get('#contextLine').classList.toggle('changes',editing && changes.length>0)
  attribute(get('#contextLine'),'title',line)
  put(get('#contextLine'), line)
  const timeline = segments(steps.length ? plan : null)
  const duration = timeline[timeline.length - 1]?.finish
  put(get('#planTime'), duration == null ? '' : !isDraft && review ? t('实测 ') + one(view.points[view.points.length - 1]?.time) + ' s' : t('最长 ') + pretty(duration) + ' s')
}

function resetEditor() {
  formKey = ''
  fields.replaceChildren()
  drag = null
}

function rebaseDraft(keepLocal) {
  if (!working || !usable(gateway.plan)) return
  const merged = mergePlan(original,working,gateway.workflow,keepLocal)
  if (!merged || checkPlan(merged)) return
  if (JSON.stringify(merged.profile)===JSON.stringify(gateway.plan.profile)) parentProfile = gateway.workflow.profileHash
  edits.rebase(planOf(original), merged, gateway.plan)
  working = merged
  original = copy(gateway.workflow)
  selected = Math.min(selected,working.profile.steps.length-1)
  resetEditor()
}

function clearDraft() {
  editing = false
  original = null
  working = null
  edits = null
  parentProfile = null
  comparing = true
  selected = 0
  resetEditor()
}

function openEditor(index, next = 'target') {
  if (gateway.operation === 'apply' || !usable(working || gateway.plan)) return
  if (editing && !validFields()) { get('#fields input[aria-invalid=true]')?.focus(); return }
  if (!working) {
    working = copy(gateway.plan)
    parentProfile = gateway.workflow?.profileHash
    original = copy(gateway.workflow)
  }
  if (!edits) edits = new DraftEdits(working)
  editing = true
  selected = clamp(index ?? 0, 0, working.profile.steps.length - 1)
  panel = next
  comparing = true
  cursor = null
  resetEditor()
  notice()
  draw()
}

function collapse() {
  if (gateway.operation === 'apply' || !validFields() || checkPlan(working)) return
  editing = false
  if (!changed()) clearDraft()
  resetEditor()
  notice(changed() ? t('草稿尚未应用。点「调压」继续编辑或还原。') : '')
  draw()
}

const degrees = ['temperature', 'stageTemp']

function fieldSpec(key) {
  const step = currentStep()
  const temp = baseline(working)
  const [minimum, maximum] = temperatureRange(working)
  const lower = step.pump === 'flow'
  const options = {
    dose: [t('粉量'), 'g', 0, 100, .1, working.dose],
    weight: [t('目标液重'), 'g', 0, 500, .5, working.weight],
    temperature: [t('水温'), '°C', minimum, maximum, .5, temp],
    goal: [t('目标'), units[step.pump], 0, 12, .1, +step[step.pump]],
    duration: [t('最长'), 's', 0, 127, +step.seconds >= 13 ? 1 : .1, +step.seconds],
    threshold: [t('阈值'), units[step.exit?.type], 0, 12, .1, +step.exit?.value],
    limit: [lower ? t('压力上限') : t('进水上限'), lower ? 'bar' : 'mL/s', .1, limitCeiling(step), .1, +step.limiter?.value],
    stageTemp: [t('段温'), '°C', 0, 100, .5, +step.temperature],
    stageWeight: [t('段液重'), 'g', 0, 500, .5, +(step.weight ?? 0)],
    volume: [t('段水量'), 'mL', 0, 1023, 1, +step.volume]
  }
  const [name, unit, min, max, increment, value] = options[key]
  const precision = key === 'volume' ? 1 : degrees.includes(key) ? .5 : .01
  return { name, unit, min, max, increment, value, precision }
}

function fitStep(input) {
  const { value, precision } = fieldSpec(input.dataset.field)
  attribute(input,'step',degrees.includes(input.dataset.field) && input.valueAsNumber === +pretty(value) ? 'any' : precision)
}

function setField(key, input) {
  const { min, max } = fieldSpec(key)
  if (!Number.isFinite(input)) return
  const value = clamp(Math.round(input * 100) / 100, min, max)
  const step = currentStep()
  switch (key) {
    case 'dose': working.dose = value; return
    case 'weight': working.weight = value; return
    case 'temperature': edits.changeTemperature(working, value); return
    case 'goal': step[step.pump] = value; break
    case 'duration': step.seconds = value >= 12.75 ? Math.round(value) : tenth(value); break
    case 'threshold': step.exit.value = value; break
    case 'limit': step.limiter.value = value; break
    case 'stageTemp': step.temperature = value; break
    case 'stageWeight': step.weight = value; break
    case 'volume': step.volume = value; break
  }
  edits.matchSource(step, key)
}

function stepper(key) {
  const { name, unit, min, max, value, increment, precision } = fieldSpec(key)
  const disabled = key === 'temperature' && value == null ? 'disabled' : ''
  const button = direction => `<button data-trim="${key}" data-direction="${direction}" ${disabled} aria-label="${direction > 0 ? t('增加') : t('减少')}${name} ${increment} ${unit}">${direction > 0 ? '+' : '−'}</button>`
  return `<div class="slot"><label for="value-${key}">${name}</label><div class="stepper">${button(-1)}<input id="value-${key}" data-field="${key}" type="number" inputmode="decimal" step="${precision}" required min="${min}" max="${max}" value="${pretty(value ?? 0)}" ${disabled} aria-label="${name} ${unit}" title="${min}–${max} ${unit}"><small>${unit}</small>${button(1)}</div></div>`
}

function pair(key, options, current) {
  return `<div class="mode-pair">${options.map(([value, label]) => `<button data-${key}="${value}" aria-pressed="${value === current}">${label}</button>`).join('')}</div>`
}

function conditions(step) {
  const items = Object.entries(exits).map(([type, label]) => `<option value="${type}" ${type === exitKey(step) ? 'selected' : ''}>${t(label)}</option>`).join('')
  const limit = +step.limiter?.value > 0
  const size = working.profile.steps.length
  const actions = [
    ['left', t('前移'), 'M14 5l-7 7 7 7', selected === 0],
    ['right', t('后移'), 'M9 5l7 7-7 7', selected === size - 1],
    ['copy', t('复制阶段'), 'M8 8h12v13H8z M4 16V3h12', size >= maxSteps],
    ['remove', t('删除阶段'), 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7', size <= 1]
  ]
  const controls = actions.map(([key, label, path, disabled]) => `<button data-op="${key}" ${disabled ? 'disabled' : ''} title="${label}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`).join('')
  return `<select id="exit" aria-label="${t('退出条件')}">${items}</select>${step.exit ? stepper('threshold') : ''}<div class="tags"><button id="limiter" aria-pressed="${limit}">${limit ? '−' : '+'} ${step.pump === 'flow' ? t('压力上限') : t('进水上限')}</button>${limit ? stepper('limit') : ''}</div><div class="operations">${controls}</div>`
}

function renderForm({hasChanges,hasConflict,draft} = scene()) {
  const step = currentStep()
  const key = [selected, panel, step.pump, step.transition, exitKey(step), +step.limiter?.value > 0, working.profile.steps.length].join('/')
  const options = get('#options')
  attribute(get('#editor'),'data-panel',panel)
  attribute(fields,'data-group',panel)
  options.toggleAttribute('hidden',panel === 'brew')
  const next = {target:t('条件'), more:t('段温 / 重量'), fine:t('目标')}[panel]
  htmlButton(options, language + panel, next + ' <i>chevron_right</i>')
  if (key !== formKey) {
    if (panel === 'brew') fields.innerHTML = stepper('dose') + stepper('weight') + stepper('temperature') + '<div class="dose-ratio">' + t('粉液比') + ' <b></b></div>'
    else if (panel === 'target') fields.innerHTML = pair('mode', [['pressure',t('控压')], ['flow',t('控流')]], step.pump) + stepper('goal') + stepper('duration') + pair('transition', [['fast',t('快速')], ['smooth',t('平滑')]], step.transition)
    else if (panel === 'fine') fields.innerHTML = stepper('stageTemp') + stepper('stageWeight') + stepper('volume')
    else fields.innerHTML = conditions(step)
    formKey = key
  }
  for (const input of fields.querySelectorAll('input')) {
    const { value, min, max } = fieldSpec(input.dataset.field)
    const text = pretty(value ?? 0)
    if (input.value !== text && document.activeElement !== input && input.getAttribute('aria-invalid') !== 'true') input.value = text
    fitStep(input)
    const valid = input.validity.valid
    attribute(input,'aria-invalid', !valid)
    const box = input.closest('.stepper')
    box.classList.toggle('invalid', !valid)
    box.firstElementChild.toggleAttribute('disabled',input.disabled || valid && (value ?? 0) <= min)
    box.lastElementChild.toggleAttribute('disabled',input.disabled || valid && value >= max)
  }
  const valid = validFields()
  const applying = gateway.operation === 'apply'
  get('#save').disabled = appliedUnknown || !valid || !hasChanges || !gateway.canWrite || gateway.busy || hasConflict || Boolean(checkPlan(working))
  get('#cancel').toggleAttribute('disabled',!valid || applying || Boolean(checkPlan(working)))
  get('#restore').toggleAttribute('disabled',applying || gateway.canStop || gateway.brewing)
  put(get('#restore'), hasConflict ? t('解决冲突') : t('还原')+(hasChanges ? ' · '+draft.rows.length : ''))
  attribute(get('#restore'),'title',hasConflict ? t('解决冲突') : t('还原参数或全部调整'))
  options.toggleAttribute('disabled',!valid || applying)
  if ('inert' in fields) fields.toggleAttribute('inert',applying)
  else if (applying) {
    fields.setAttribute('data-locked','')
    for (const field of fields.querySelectorAll('input,select,button')) field.disabled = true
  } else if (fields.hasAttribute('data-locked')) {
    fields.removeAttribute('data-locked')
    formKey = ''
    return renderForm({hasChanges,hasConflict,draft})
  }
  put(get('#save'), applying ? t('应用中') : hasConflict ? t('已冲突') : t('应用配方'))
  if (panel === 'brew') put(get('.dose-ratio b'), valid && working.dose > 0 && working.weight > 0 ? '1:' + (working.weight / working.dose).toFixed(2) : '—')
}

function inputNumber(input, commit) {
  if (gateway.operation === 'apply') return
  const key = input.dataset.field
  fitStep(input)
  input.setAttribute('aria-invalid', !input.validity.valid)
  if (input.validity.valid) {
    setField(key, input.valueAsNumber)
    if (commit) input.value = pretty(fieldSpec(key).value)
    if (tip) notice()
  }
  draw()
}

fields.oninput = event => {
  if (event.target.matches('input')) inputNumber(event.target, false)
}
fields.onchange = event => {
  if (gateway.operation === 'apply') return
  if (event.target.matches('input')) inputNumber(event.target, true)
  else if (event.target.id === 'exit') {
    setExit(currentStep(), event.target.value)
    edits.matchSource(currentStep(), 'threshold')
    draw()
  }
}
fields.onclick = event => {
  const button = event.target.closest('button')
  if (!button || button.disabled || gateway.operation === 'apply') return
  const { trim, direction, mode, transition, op } = button.dataset
  const step = currentStep()
  notice()
  if (trim) {
    const { value, increment, precision } = fieldSpec(trim)
    const amount = trim === 'duration' && value === 13 && direction === '-1' ? .3 : increment
    const next = (value ?? 0) + amount * Number(direction)
    setField(trim, degrees.includes(trim) ? Math[direction > 0 ? 'floor' : 'ceil'](next / precision) * precision : next)
    const input = get('[data-field="' + trim + '"]')
    input.setAttribute('aria-invalid', 'false')
    input.value = pretty(fieldSpec(trim).value)
  } else if (!validFields()) return
  else if (mode && mode !== step.pump) {
    if (!edits.switchMode(step, mode)) notice(() => t('请先在「条件」中移除自定上限，再切换控压或控流。'), true)
    else notice(t('已切换单位，请检查新的目标值与退出条件。'))
  } else if (transition) step.transition = transition
  else if (button.id === 'limiter') {
    const active = +step.limiter?.value > 0
    step.limiter = active ? null : { value: step.pump === 'flow' ? 4 : 8, range: 1 }
    edits.matchSource(step, 'limit')
  } else if (op) {
    selected = rearrange(working, selected, op)
    if (op === 'copy') edits.capture(currentStep(), step)
    resetEditor()
  }
  draw()
}

function dragReading(value, original, unit) {
  const diff = Math.round((value - original) * 100) / 100
  const delta = diff ? ' (' + (diff > 0 ? '+' : '−') + pretty(Math.abs(diff)) + ' ' + unit + ')' : ''
  return pretty(value) + ' ' + unit + delta
}

function drawNodes() {
  const bubble = get('#nodeTip')
  bubble.toggleAttribute('hidden',true)
  handles.classList.toggle('moving', drag?.kind === 'node')
  if (!isEditingStage() || !plotted?.markers.length || gateway.operation === 'apply') {
    if (handles.childElementCount) handles.replaceChildren()
    return
  }
  if (handles.childElementCount !== plotted.markers.length) {
    handles.innerHTML = plotted.markers.map(marker => `<button data-node="${marker.index}" class="node"></button>`).join('')
  }
  for (const marker of plotted.markers) {
    const button = handles.children[marker.index]
    const step = working.profile.steps[marker.index]
    const title = stageName(step,working.profile.beverage_type) || t(control[step.pump])
    button.style.left = plotted.timeAt(marker.finish) + 'px'
    button.style.top = plotted.levelAt(marker.to) + 'px'
    attribute(button,'aria-pressed', marker.index === selected)
    if (marker.index === selected && drag?.kind === 'node') {
      put(bubble.querySelector('.stage-name'),title)
      put(bubble.querySelector('.goal-reading'),dragReading(marker.to,drag.goal,marker.unit))
      put(bubble.querySelector('.duration-reading'),dragReading(+step.seconds,drag.duration,'s'))
      bubble.hidden = false
      const half = bubble.offsetWidth / 2
      const y = plotted.levelAt(marker.to)
      bubble.style.left = clamp(plotted.timeAt(marker.finish),half,handles.clientWidth-half) + 'px'
      bubble.style.top = clamp(y < bubble.offsetHeight + 20 ? y + 20 : y - bubble.offsetHeight - 20,0,handles.clientHeight-bubble.offsetHeight) + 'px'
    }
    attribute(button,'aria-label', title + t('：') + pretty(marker.to) + ' ' + marker.unit + t('，') + pretty(+step.seconds) + t(' 秒；方向键调整'))
  }
}

function inspect(position) {
  const last = recorder.points.length - 1
  if (last < 0 || !review && !gateway.brewing) return
  const next = position >= last ? null : clamp(position, 0, last)
  if (cursor === next) return
  cursor = next
  if (drag?.kind === 'time') requestDraw()
  else draw()
}
function inspectEvent(time) {
  const position = sampleIndex(recorder.points,time)
  if (recorder.points[position]?.time !== time || editing || !review && !gateway.brewing) return
  cursor = cursor === position ? null : position
  draw()
}
function inspectTime(event) {
  const bounds = chart.getBoundingClientRect()
  const time = (event.clientX - bounds.left - plotted.left) / (plotted.right - plotted.left) * plotted.extent
  const rows = recorder.points
  const index = sampleIndex(rows,time)
  if (!index || index === rows.length) return inspect(index)
  inspect(time - rows[index - 1].time < rows[index].time - time ? index - 1 : index)
}
chart.onpointerdown = event => {
  if (event.button !== 0 || drag || !plotted || !recorder.points.length || !review && !gateway.brewing) return
  drag = { kind: 'time', pointer: event.pointerId, extent: plotted.extent }
  if (event.isTrusted) chart.setPointerCapture(event.pointerId)
  inspectTime(event)
}
chart.onpointermove = event => {
  if (drag?.kind === 'time' && event.pointerId === drag.pointer) inspectTime(event)
}
chart.onkeydown = event => {
  const last = recorder.points.length - 1
  const mark = cursor ?? last
  const times = { ArrowLeft:mark - 1, ArrowRight:mark + 1, ArrowDown:mark - 10, ArrowUp:mark + 10, Home:0, End:last, Escape:last }
  if (times[event.key] != null) { event.preventDefault(); inspect(times[event.key]) }
}
handles.onpointerdown = event => {
  const button = event.target.closest('[data-node]')
  if (!button || drag || event.button !== 0 || !validFields() || gateway.operation === 'apply') return
  event.preventDefault()
  selected = nearestNode(handles.children,event.clientX,event.clientY)
  get('#fields input:focus')?.blur()
  panel = 'target'
  const step = currentStep()
  drag = { pointer: event.pointerId, kind: 'node', startX: event.clientX, startY: event.clientY,
    goal: +step[step.pump], duration: +step.seconds, extent: plotted.extent, levelMax: plotted.levelMax,
    width: plotted.right - plotted.left, height: plotted.bottom - plotted.top }
  if (event.isTrusted) handles.setPointerCapture(event.pointerId)
  draw()
}
handles.onpointermove = event => {
  if (drag?.kind !== 'node' || drag.pointer !== event.pointerId) return
  const horizontal = event.clientX - drag.startX
  const vertical = drag.startY - event.clientY
  setField('goal', Math.abs(vertical) > 2 ? tenth(drag.goal + vertical / drag.height * drag.levelMax) : drag.goal)
  setField('duration', Math.abs(horizontal) > 2 ? Math.max(.1, drag.duration + horizontal / drag.width * drag.extent) : drag.duration)
  requestDraw()
}
handles.onkeydown = event => {
  const node = event.target.closest('[data-node]')
  if (!node || !validFields()) return
  const moves = { ArrowLeft:['duration', -1], ArrowRight:['duration', 1], ArrowDown:['goal', -1], ArrowUp:['goal', 1] }
  if (!moves[event.key]) return
  event.preventDefault()
  selected = Number(node.dataset.node)
  panel = 'target'
  const [key, sign] = moves[event.key]
  const field = fieldSpec(key)
  setField(key, field.value + sign * field.increment)
  draw()
}
for (const surface of [chart, handles]) {
  for (const type of ['pointerup','pointercancel','lostpointercapture']) surface.addEventListener(type, event => {
    if (event.pointerId === drag?.pointer) { drag = null; draw() }
  })
}

function showHelp(view) {
  const invalid = get('#fields input[aria-invalid=true]')
  const machineAlert = machineWarning(gateway)
  let note = ''
  let warn = warning
  if (!gateway.available) note = t('请在 Decaid 安装 ZIP，或点「离线演示」体验。')
  else if (machineAlert) { note = machineAlert; warn = true }
  else if (warning && tip && (gateway.canStop || gateway.sleeping)) note = typeof tip === 'function' ? tip() : tip
  else if (view.live && (recorder.scaleLost || scaleExpected && !gateway.latestScale())) { note = t('秤数据中断，请勿依赖按重停机。请观察液重，必要时手动停止。'); warn = true }
  else if (view.live && gateway.settings?.gatewayMode === 'full') { note = t('完整网关模式：请手动停止，不要依赖按重停机。'); warn = true }
  else if (view.live && !gateway.settings) { note = t('未读到网关模式：必要时请手动停止，不要依赖按重停机。'); warn = true }
  else if (view.live && view.points.length && !gateway.trackingConfirmed && !gateway.hostStopping) { note = t('未确认 Decaid 跟踪本杯：必要时请手动停止，不要依赖按重停机。'); warn = true }
  else if (gateway.profileUnsynced) { note = t('配方尚未写入咖啡机，Decaid 正在重试。机器可能仍在使用旧配方。'); warn = true }
  else if (appliedUnknown) {
    note = warning && tip ? (typeof tip === 'function' ? tip() : tip) : t('写入结果未确认。请检查机器和配方，再重新读取。')
    warn = true
  }
  else if (gateway.sleeping && (resumeWake || gateway.checkingWake || gateway.pending === 'wake')) note = t('正在唤醒咖啡机…')
  else if (gateway.sleeping && !editing) note = t('机器已休眠，点「唤醒」恢复。')
  else if (view.statsSummary.issue==='unknown' && !scaleExpected && !recorder.scaleLost && view.points.length) note = t('无秤模式，请手动监看。')
  else if (view.statsSummary.issue && (view.points.length > 4 || !view.live)) { note = weightNotice(view.statsSummary.issue); warn = true }
  else if (gateway.dispensing && !gateway.brewing) note = t('请关注机器实际状态，点停止可提前结束。')
  else if (view.hasConflict && gateway.operation !== 'apply') { note = t('配方已在别处修改。点「解决冲突」选择保留草稿或使用新配方。'); warn = true }
  else if (editing && invalid) { note = t('请输入 {min}–{max}，步长为 {step}。', invalid); warn = true }
  else if (editing && checkPlan(working)) { note = checkPlan(working); warn = true }
  else if (!gateway.fresh) note = t('等待机器数据。请在 Decaid 连接设备，或点「说明」重连。')
  else if (gateway.operation === 'apply') note = t('正在写入 Decaid，请不要启动萃取。')
  else if (!view.live && gateway.settings && gateway.settings.gatewayMode !== 'tracking') {
    note = t('请在「设置 → 萃取与秤」中将网关模式设为「跟踪」并保存。')
    warn = true
  } else if (tip) note = typeof tip === 'function' ? tip() : tip
  else if (view.inspector) note = t('回看 ') + one(view.point.time) + ' s · ' + (view.live ? t('仍在萃取，停止键始终有效。') : t('点「退出回看」回到末帧。'))
  else if (editing) {
    const step = currentStep()
    if (view.live) note = t('下杯草稿不影响正在萃取的本杯。机器空闲后才能应用。')
    else if (panel === 'brew') note = t('水温以首个冲煮段为准，保留各段温差。液重设为 0 会关闭按重停机。')
    else if (panel === 'more') note = step.pump === 'pressure' && !(+step.limiter?.value > 0) ? t('未自定进水上限，Decaid 默认 8 mL/s。点「段温 / 重量」设阶段液重。') : t('压力或流量阈值、阶段液重、最长时长可同时设置。')
    else if (panel === 'fine') note = t('段液重是跳到下一段的阈值。整杯按重停机由配方中的目标液重单独控制。段液重和段水量可分别设为 0 关闭。')
    else note = t('带节点的曲线为下杯草稿。上下拖动调目标，左右改时长。实际阶段可能提前结束。')
  } else if (view.hasChanges) note = t('当前有未应用的草稿。点「调压」继续。')
  else if (review && !view.live && preferences.layout === 'simple') {
    note = recorder.partial ? t('仅记录接入后的片段。') : (t(reasons[recorder.reason]) || t('本杯结束'))
  } else if (view.page==='done' && !recorder.verified) {
    note = t(reasons[recorder.reason]) || ''
  } else if (review && !view.live) {
    const record = recorder.verified ? t('末帧 {last} g，登记 {saved} g。', {last:one(view.statsSummary.net[view.index]), saved:one(recorder.finalMass)}) : t('拖动图表检查实测与目标的偏差。')
    note = (t(reasons[recorder.reason]) || t('本杯结束')) + ' · ' + (recorder.partial ? t('仅记录接入后的片段。') : record)
  }
  else if (view.live) {
    if (!view.point?.flow && Math.abs(view.point?.difference) > preferences.threshold) note = t('压力偏差超过 ') + preferences.threshold + t(' bar。')
    else if (preferences.layout !== 'simple') note = view.point?.flow ? t('控流阶段 · 虚线为进水目标。') : t('浅色虚线为后续计划。')
  } else if (gateway.info?.GHC == null) note = t('未读到机头控制状态，请在「设备连接」中重新连接。')
  else if (!usable(gateway.plan)) note = t('点「曲线库」选择可用的意式配方。')
  else if (gateway.info?.GHC) note = t('使用机头按键启动，萃取时显示实时曲线与停止键。')
  else if (gateway.startBlock === 'scale') note = t('请在 Decaid 连接电子秤。按重停机需要持续的秤数据。')
  else if (!(gateway.plan?.weight > 0)) note = t('按重停机未开启。请检查配方并手动监看。')
  else if (preferences.layout === 'simple' || view.page === 'idle') note = ''
  else note = t('虚线按各段最长时长预览。点「曲线库」切换，点数字调整粉量、液重和水温。')
  const link = gateway.fresh ? (gateway.info?.model || 'Decaid') + ' · ' + (gateway.latestScale() ? t('秤在线') : t('秤离线')) : t('Decaid · 离线')
  put(get('#linkState'), link)
  get('.support').classList.toggle('warn', warn)
  put(get('#hint'), note)
  attribute(get('#hint'),'title',note)
  get('#verify').toggleAttribute('hidden',!appliedUnknown || gateway.canStop)
  get('#verify').toggleAttribute('disabled',gateway.busy)
}

function draw() {
  if (standby.open) return
  if (gateway.canStop && sheet.open && ['layouts','settings','dial'].includes(sheet.dataset.type)) closeSheet()
  const view = scene()
  sunrise.arrange(view.page)
  if (screenPanel.classList.contains('editing') !== editing) {
    screenPanel.classList.toggle('editing',editing)
    theme(preferences.theme)
  }
  const zoom = get('#enlarge')
  zoom.toggleAttribute('hidden',!isEditingStage())
  if (zoom.hidden) screenPanel.classList.remove('enlarged')
  const enlarged = screenPanel.classList.contains('enlarged')
  attribute(zoom,'aria-expanded',enlarged)
  put(zoom, enlarged ? t('缩小') : t('放大'))
  get('#editor').toggleAttribute('hidden',!editing)
  get('.editor-controls').toggleAttribute('hidden',!editing)
  if (editing) renderForm(view)
  showReadings(view)
  showAction(view)
  showPhases(view)
  showHelp(view)
  workspace.render(view,editing)
  if (view.page) sunrise.render(view,gateway)
  const layout = [phaseKey,editing,preferences.layout,view.live,view.inspector,gateway.state,language,screenPanel.classList.contains('cup-expanded')].join('|')
  if (!view.live || layout!==overflowKey) {
    overflowKey = layout
    showOverflow(phases)
    showOverflow(workActions)
    showOverflow(shortcuts)
  }
  plotted = view.page === 'idle' || view.page === 'done' ? null : drawGraph(chart, view)
  if (!plotted && drag?.kind === 'time') drag = null
  drawNodes()
}

function requestDraw(mode) {
  if (standby.open) return
  if (redraw) {
    if (mode !== 'readings') readingsOnly = false
    return
  }
  readingsOnly = mode === 'readings'
  redraw = requestAnimationFrame(() => {
    redraw = 0
    if (readingsOnly && previousStatus && !review && cursor == null && idleStatus(gateway) === previousStatus) {
      showReadings({plan:usable(gateway.plan),points:[]},true)
    } else draw()
  })
}

function clearSheet() {
  body.querySelector('.workspace')?.dispose?.()
  body.replaceChildren()
}

function closeSheet() {
  if (gateway.canStop) body.querySelector('.workspace')?.remember?.()
  if (sheet.open && sheet.close) sheet.close()
  else sheet.removeAttribute('open')
  clearSheet()
  sheet.dataset.type = ''
  onConfirm = null
  onBack = null
}

function openSheet(type, title, label = '', callback = null, back = null) {
  if (gateway.canStop || standby.open) return false
  sheet.dataset.type = type
  sheet.dataset.machineState = gateway.state
  clearSheet()
  put(get('#sheetTitle'), title)
  put(get('#decline'), back ? t('返回列表') : t('取消'))
  put(get('#confirm'), label)
  get('.sheet-foot').hidden = !label && !back
  get('#confirm').hidden = !label
  get('#confirm').disabled = false
  onConfirm = callback
  onBack = back
  if (!sheet.open) {
    if (sheet.showModal) sheet.showModal()
    else sheet.setAttribute('open', '')
  }
  get('#sheetTitle').focus({ preventScroll: true })
  body.scrollTop = 0
  return true
}

function append(tag, text, container = body, className = '') {
  const element = document.createElement(tag)
  element.textContent = text
  if (className) element.className = className
  container.append(element)
  return element
}

function overview(plan) {
  append('h3', shortName(plan.profile.title) + ' · ' + brewText(plan))
  if (!(plan.weight > 0)) append('p', t('未设置按重停机，请留意出液并手动停止。'), body, 'warning')
  if (!gateway.latestScale()) append('p', t('未收到电子秤数据，不要依赖按重停机。'), body, 'warning')
  const context = gateway.displayContext(plan.context || {})
  const coffee = [context.coffeeName,context.grinderModel,context.grinderSetting].filter(Boolean)
  if (coffee.length) append('p',coffee.join(' · '))
  const volume = gateway.workflow?.context?.targetWaterVolume ?? plan.profile.target_volume
  if (volume > 0) append('p', t('无可用秤时的水量目标为 ') + pretty(+volume) + t(' mL，不等于杯中液重。'))
  const mark = +plan.profile.target_volume_count_start
  for (const [index, step] of plan.profile.steps.entries()) {
    const row = append('div', '', body, 'step-overview')
    append('strong', (index + 1) + '  ' + (stageName(step,plan.profile.beverage_type) || t(control[step.pump])), row)
    const upper = +step.limiter?.value > 0 ? t(' · 限 ') + pretty(+step.limiter.value) + (step.pump === 'flow' ? ' bar' : ' mL/s') : ''
    append('span', (step.transition === 'smooth' ? '→ ' : '') + pretty(+step[step.pump]) + ' ' + units[step.pump] + ' · ' + pretty(+step.seconds) + ' s · ' + pretty(+step.temperature) + ' °C · ' + ruleSummary(step) + upper, row)
  }
  if (volume > 0) append('p', mark < plan.profile.steps.length ? t('从第 {n} 段计水。', {n:mark+1}) : t('当前配方没有计水段。'))
}

function confirmApply() {
  if (get('#save').disabled || !working || !gateway.idle) return
  const pendingPlan = copy(working)
  const key = fingerprint(original)
  if (!openSheet('apply', t('应用到当前工作流？'), t('确认应用'), async () => {
    if (gateway.busy || !gateway.idle) return
    notice()
    try {
      await gateway.apply(pendingPlan, key)
      appliedUnknown = false
      clearDraft()
      cursor = null
      notice(t('配方已应用。没有启动萃取。'))
    } catch (error) {
      if (error.writeUnconfirmed) appliedUnknown = true
      notice(error.localize || error.message, true)
    } finally { draw() }
  })) return
  showSummary(draftSummary().rows)
  append('p', t('确认后把下列设定交给 Decaid，不会自动开始萃取，也不改写配方库中的原件。'))
  overview(pendingPlan)
}

function showSummary(rows,heading = changeCount(rows)) {
  const summary = append('div','',body,'draft-summary')
  append('strong',heading,summary)
  for (const row of rows) append('div',summaryText(row),summary)
}

function confirmRevertAll() {
  if (!openSheet('reset', t('还原全部调整？'), t('全部还原'), () => {
    clearDraft()
    notice(t('已恢复当前工作流。'))
  })) return
  showSummary(draftSummary().rows)
  append('p', t('将丢弃未应用的草稿，不会向机器发送指令。'))
}

function showDraftEdits(fromCount) {
  const {rows} = edits.summary(original,working,{restoring:true})
  const changes = rows.filter(row=>row.revert)
  if (!changes.length && !fromCount) return confirmRevertAll()
  if (!openSheet('reset', t('还原参数'), t('全部还原'), confirmRevertAll)) return
  const structural = rows.filter(row=>!row.revert)
  if (structural.length) showSummary(structural,t('随全部还原撤销'))
  const list = append('div', '', body, 'draft-changes')
  let group
  let heading
  for (const change of changes) {
    const {index = null, label, from, to} = change
    if (group !== index) {
      group = index
      heading = t('整杯草稿')
      if (index != null) {
        const stage = stageName(working.profile.steps[index],working.profile.beverage_type)
        heading = [t('第 {n} 段', {n:index+1}), stage].filter(Boolean).join(' · ')
      }
      append('h3', heading, list)
    }
    const row = append('button', '', list, 'draft-change')
    row.dataset.revert = change.key
    row.setAttribute('aria-label', heading + ' · ' + t('将{label}从 {from} 还原为 {to}', {label,from,to}))
    const detail = append('span', '', row)
    append('strong', label, detail)
    append('span', from + ' → ' + to, detail)
    append('b', t('还原'), row)
    row.onclick = () => {
      if (!row.isConnected || gateway.canStop || gateway.operation === 'apply') return
      closeSheet()
      change.revert()
      if (!editing && !changed()) clearDraft()
      if (index == null || index === selected) get('#value-' + change.key)?.removeAttribute('aria-invalid')
      notice(t('已将{label}还原为 {value}', {label,value:to}))
      draw()
    }
  }
}

function confirmStart() {
  if (action.disabled || gateway.brewing || !gateway.idle || !gateway.plan || changed() || editing || appliedUnknown) return
  const key = fingerprint(gateway.workflow)
  if (!openSheet('start', t('开始萃取？'), t('确认启动'), async () => {
    if (!gateway.idle || gateway.busy || editing || changed()) return
    notice()
    try { await gateway.start(key) }
    catch (error) { notice(() => (error.localize?.() ?? error.message) + t('。请核对机器状态。'), true) }
    finally { draw() }
  })) return
  append('p', t('请确认机器已就绪、手柄已锁紧、秤和杯子已放好。确认后机器将出水。'))
  overview(gateway.plan)
}

function selectProfile(profile, historical = null, accepted, parent = null, back = null) {
  const key = fingerprint(gateway.workflow)
  if (!gateway.workflowReady) { notice(() => t('请先连接 Decaid 读取当前工作流。'), true); return }
  const next = historical ? copy(historical) : planOf({ profile, context:gateway.workflow?.context })
  const inherited = []
  if (historical && next.dose == null && gateway.plan.dose != null) {
    next.dose = gateway.plan.dose
    inherited.push(t('粉量') + ' ' + pretty(next.dose) + ' g')
  }
  if (historical && next.weight == null && gateway.plan.weight != null) {
    next.weight = gateway.plan.weight
    inherited.push(t('目标液重') + ' ' + yieldText(next.weight))
  }
  if (!historical && working && !conflict()) next.context = copy(working.context)
  if (checkPlan(next)) {
    if (back && openSheet('choose',shortName(profile.title),'',null,back)) append('p',checkPlan(next),body,'warning')
    else { closeSheet(); notice(() => checkPlan(next), true) }
    return
  }
  const replacing = changed()
  if (!openSheet('choose', t('载入下一杯草稿？'), replacing ? t('替换当前草稿') : t('载入草稿'), () => {
    if (key !== fingerprint(gateway.workflow)) { notice(() => t('当前工作流有变，请重新选择。'), true); return }
    if (gateway.dispensing || !gateway.workflowReady) return
    accepted?.()
    clearDraft()
    original = copy(gateway.workflow)
    working = next
    parentProfile = parent
    openEditor(0, 'brew')
  },back)) return
  if (replacing) append('p', t('将替换当前未应用草稿。'), body, 'warning replace-warning')
  profilePreview(body,profile,gateway.plan?.profile,append)
  append('p',historical ? t('复用历史配方、粉量、目标液重、豆批次和研磨信息。') : t('沿用当前工作流的粉量和目标液重。确认应用后才会写入。'))
  if (inherited.length) append('p', t('沿用当前工作流：') + inherited.join(' · '), body, 'warning')
  if (profile.notes) append('p',profile.notes)
  overview(next)
}

function openProfiles() {
  if (!profileButton.disabled) workspace.curves.open()
}

function reconnect() {
  if ((gateway.brewing && gateway.fresh) || gateway.busy || !gateway.available) return
  closeSheet()
  gateway.disconnect()
  gateway.connect()
  notice(t('正在重新读取设备和配方。'))
}
function openInfo() {
  if (!openSheet('info', t('Trace Pro AI · 调豆助手'))) return
  append('h3', get('#linkState').textContent + ' · ' + statusLabel(scene()))
  append('p', gateway.plan?.profile.title || t('请在 Decaid 内安装并连接机器。'))
  append('p', get('#hint').textContent)
  append('p', t('实线为实测。蓝色虚线代表控流目标，白色或深灰虚线代表控压目标。采样中断处留空。橙色阴影表示压力偏差超过 ') + preferences.threshold + t(' bar。'))
  append('p', t('进水为 mL/s、杯流为 g/s，水温来自机器混水温度，液重来自主秤。点对应读数可开关曲线，结束后拖动图表回看。'))
  append('p', t('点「曲线库」选配方，点粉量条调整整杯，点阶段卡片修改下一杯。预览按各段最长时长绘制，实际切换由机器和 Decaid 决定。记录与未应用草稿仅在本页保留。'))
  append('p', t('在「设置 → 萃取与秤」将网关模式设为「跟踪」并保存后方可应用和启动。按重停机由 Decaid 或机器负责。秤断线或完整网关模式下请手动监看。带机头按键的机器从机头启动。'))
  append('p',t('首页长按常用曲线换绑，拖动排序。点「历史」选择一杯并叠加同色点线作为参考。温度轴按本杯数据标定。计时从预浸或出液采样开始，首滴时间按秤重连续上升估算，出液时长从首滴算起。'))
  if (gateway.available) {
    const retry = append('button', appliedUnknown ? t('已核对机器，重新读取') : t('重新连接'))
    retry.id = 'retry'
    retry.onclick = verifyWorkflow
  }
  const license = append('a', t('字体许可'), append('p', ''))
  license.href = './FONT-LICENSES.txt'
  license.target = '_blank'
  license.rel = 'noopener'
}

function dismissSheet() {
  const panel = body.querySelector('.workspace')
  if (!panel?.remember?.()) return closeSheet()
  if (panel.writing || get('#discardForm')) return
  const confirm = append('div','',panel,'filters')
  confirm.id = 'discardForm'
  append('span',t('放弃未保存的更改？'),confirm)
  append('button',t('继续编辑'),confirm).onclick = ()=>confirm.remove()
  append('button',t('放弃更改'),confirm).onclick = ()=>{if (panel.writing) return confirm.remove(); panel.discard(); closeSheet()}
  confirm.scrollIntoView({block:'nearest'})
}
get('#close').onclick = dismissSheet
get('#decline').onclick = () => onBack ? onBack() : dismissSheet()
sheet.addEventListener('cancel', event => { event.preventDefault(); get('#decline').click() })
get('#confirm').onclick = () => {
  const callback = onConfirm
  closeSheet()
  Promise.resolve(callback?.()).catch(error => {
    if (error.writeUnconfirmed) appliedUnknown = true
    notice(error.localize || error.message, true)
  }).finally(requestDraw)
  draw()
}
async function verifyWorkflow() {
  if (!appliedUnknown) return reconnect()
  if (gateway.busy || gateway.canStop) return
  closeSheet()
  const host = gateway
  const generation = host.generation
  const revision = host.workflowSerial
  host.operation = 'verify'
  draw()
  try {
    const result = await host.request('workflow')
    if (host !== gateway || host.generation !== generation || !host.idle || !Array.isArray(result?.profile?.steps) ||
        (host.workflowSerial !== revision && fingerprint(result) !== fingerprint(host.workflow))) {
      throw localizedError('机器状态已改变，请重新确认')
    }
    host.setWorkflow(result)
    appliedUnknown = false
    notice(t('已重新读取，请核对当前配方。'))
  } catch (error) {
    notice(error.localize || error.message,true)
  } finally {
    host.operation = ''
    draw()
  }
}
get('#verify').onclick = verifyWorkflow
get('#enlarge').onclick = () => {
  screenPanel.classList.toggle('enlarged')
  draw()
  get('#plot').scrollIntoView({block:'nearest'})
}
get('#about').onclick = openInfo
get('#home').onclick = () => {
  if ((gateway.brewing && gateway.fresh) || !isEmbedded()) return
  const exit = () => window.decentApp.exitToDashboard()
  if (changed()) {
    if (openSheet('leave', t('返回 Decaid？'), t('放弃并返回'), exit)) append('p', t('未应用的草稿会丢失，机器上的配方不会改变。'))
  } else exit()
}
get('#reconnect').onclick = reconnect
function updatePreferences(patch) {
  if ('layout' in patch && (gateway.canStop || gateway.dispensing)) return false
  Object.assign(preferences, patch)
  if ('review' in patch && !recorder.active) {
    cursor = null
    review = preferences.review && recorder.points.length > 0
    if (reviewRestore) void restoreReview(gateway)
  }
  if (patch.layout === 'simple' || patch.layout === 'daybreak') cursor = null
  if (patch.chime) void bell.prepare(true)
  if (Object.prototype.hasOwnProperty.call(patch, 'language') && resolveLanguage(preferences.language, navigator.language) !== language) {
    applyLanguage()
    if (sheet.open && sheet.dataset.type === 'settings') openSettings()
  }
  applyAppearance()
  draw()
  return savePreferences(edition, gateway.demo ? {...preferences, fullLevel:tankLevelBeforeDemo} : preferences)
}

function openSettings() {
  if (!openSheet('settings', t('设置'))) return
  showSettings({
    body, append, gateway, edition, preferences, update: updatePreferences, reconnect, bell,
    exit: isEmbedded() ? get('#home').onclick : null, info: openInfo, library: openProfiles,
    demo: toggleDemo, bookmarks: workspace.bookmarks, manage: workspace.curves.manage, canEdit: !get('#recipe').disabled,
    edit: target => {
      closeSheet()
      openEditor(selected, target)
    }
  })
}
get('#settings').onclick = openSettings
get('#library').onclick = profileButton.onclick = openProfiles
get('#mode').onclick = () => updatePreferences({ theme: instrument.dataset.theme === 'night' ? 'day' : 'night' })
for (const button of layerButtons) button.onclick = () => {
  const layer = button.dataset.layer
  updatePreferences({ [layer]: !preferences[layer] })
}
get('#tune').onclick = () => openEditor(working ? selected : scene().point?.phase ?? 0)
get('#dayReplay').onclick = () => {
  if (!recorder.points.length || cursor != null) return
  inspectEvent(recorder.summary().first ?? recorder.points[0].time)
  chart.focus({preventScroll:true})
}
get('#dayRecipe').onclick = () => get('#recipe').click()
get('#recipe').onclick = () => openEditor(selected, editing && panel === 'brew' ? 'target' : 'brew')
phases.onclick = event => {
  const button = event.target.closest('[data-phase]')
  if (button && !button.disabled) openEditor(Number(button.dataset.phase))
}
get('#options').onclick = () => openEditor(selected, { target:'more', more:'fine', fine:'target' }[panel])
get('#cancel').onclick = collapse
get('#draftCount').onclick = get('#restore').onclick = event => {
  if (gateway.canStop || gateway.brewing || gateway.operation === 'apply') return
  if (conflict()) {
    if (!openSheet('reset',t('解决冲突'),t('使用新配方'),()=>{clearDraft();draw()})) return
    append('p',t('使用新配方会丢弃草稿。保留草稿会将本地调整带到新工作流，应用前请重新核对。'))
    overview(working)
    const keep = append('button',t('保留草稿'),append('div','',body,'workspace'))
    keep.id = 'keepDraft'
    keep.disabled = !validFields() || !usable(gateway.plan)
    keep.onclick = ()=>{closeSheet();rebaseDraft(true);draw()}
    return
  }
  if (changed()) return showDraftEdits(event.currentTarget===get('#draftCount'))
  clearDraft()
  notice()
  draw()
}
get('#save').onclick = confirmApply
get('#compare').onclick = () => { comparing = !comparing; draw() }
get('#returnLive').onclick = () => inspect(recorder.points.length - 1)
get('#history').onclick = () => {
  if (cursor != null) cursor = null
  else review = !review
  notice()
  draw()
}
action.onclick = async () => {
  if (!gateway.canStop) { confirmStart(); return }
  if (gateway.pending === 'stop' || gateway.stopInFlight) return
  try {
    cursor = null
    const request = gateway.stop()
    draw()
    await request
  } catch (error) { notice(error.localize || error.message, true) }
  finally { draw() }
}

window.addEventListener('keydown', event => {
  if (standby.open || sheet.open || event.defaultPrevented) return
  if (event.key === 'Escape' && screenPanel.classList.contains('cup-expanded')) get('#cup').click()
  else if (event.key === 'Escape' && screenPanel.classList.contains('chart-focus')) get('#chartFocus').click()
  else if (event.key === 'Escape' && cursor != null) { cursor = null; draw() }
  else if (event.key === 'Escape' && editing) collapse()
  if (event.key === 'Enter' && event.target.matches('[data-field]') && validFields()) event.target.blur()
})
for (const event of ['pointerdown','pointerup','keydown','click']) {
  document.addEventListener(event, input => {
    if (input.isTrusted && preferences.chime && bell.context?.state !== 'running') void bell.unlock()
    if (standby.open) return
    if (event==='pointerdown' || event==='keydown') {
      if (panelTimer) revealPanel()
      gateway.heartbeat(input.isTrusted,!document.hidden)
    }
  }, {capture:true, passive:true})
}
function resume(event) {
  if (document.visibilityState === 'hidden') return
  void bell.prepare(preferences.chime)
  if (!gateway.online) {
    gateway.connect()
    const machine = mobileHost() && takeHiddenMachine()
    if (machine) prepareResumeWake(machine)
  } else if (mobileHost() && event && event.type !== 'online') {
    const restored = event.type === 'resume' || event.persisted || event.type === 'visibilitychange'
    const machine = blurredMachine ?? (restored && !gateway.checkingWake ? machineBeforeSuspend() : null)
    blurredMachine = null
    if (machine && !gateway.canStop && (restored || Date.now() - machine.at >= minimumBlurTime)) prepareResumeWake(machine)
  }
  void workspace.loadReference()
  requestDraw()
}
function suspend(event) {
  body.querySelector('.workspace')?.interrupt?.()
  if (gateway.online && mobileHost()) rememberMachine(event)
  blurredMachine = null
  completion.reset()
  if (['control','special','start','apply','reset','choose'].includes(sheet.dataset.type)) closeSheet()
  drag = null
  if (gateway.online) gateway.disconnect()
  if (gateway.demo) syncStandby()
}
document.addEventListener('visibilitychange', event => {
  if (document.visibilityState === 'hidden') suspend(event)
  else resume(event)
})
document.addEventListener('freeze',suspend)
document.addEventListener('resume',resume)
window.addEventListener('blur',() => {
  if (!mobileHost() || !gateway.online || document.hidden) return
  blurredMachine = resumeWake?.machine ?? machineBeforeSuspend()
  cancelResumeWake()
  gateway.cancelWakeCheck()
})
window.addEventListener('focus',event => { if (blurredMachine) resume(event) })
window.addEventListener('pagehide',suspend)
window.addEventListener('pageshow', resume)
window.addEventListener('online', resume)
function applyAppearance() {
  theme(preferences.theme)
  for (const key of layerKeys) {
    if (preferences[key]) layers.add(key)
    else layers.delete(key)
  }
  for (const key of ['pressure','target','inlet','outlet','temperature','weight','draft']) {
    screenPanel.style.setProperty('--'+key,preferences.colors[key] || '')
  }
  body.querySelector('.workspace')?.redraw?.()
  const count = preferences.order.length-preferences.hidden.length
  const numbers = get('.numbers')
  numbers.classList.toggle('standard',count === metrics.length && metrics.every((key,index)=>preferences.order[index]===key))
  numbers.style.setProperty('--metrics',count)
  numbers.style.setProperty('--compact',Math.min(count,3))
  numbers.classList.toggle('single-row',count<=3)
  preferences.order.forEach((key,index)=>{
    const node = get('.numbers .'+key)
    node.style.order = index
    node.hidden = preferences.hidden.includes(key)
  })
}

function connectWorkspace() {
  const draftContext = () => gateway.displayContext(working?.context || gateway.plan?.context || {})
  workspace = studio({
    gateway, get, put, attribute, openSheet, close:closeSheet, append, preferences, update:updatePreferences, recorder, forgetReview,
    draw, inspectEvent, notice, selectProfile, draftContext, confirmStart, canStart:()=>!action.disabled && !gateway.canStop, draftPlan:()=>working || gateway.plan, parentProfile:()=>working ? parentProfile : gateway.workflow?.profileHash, changed, demo:toggleDemo,
    setContext: patch => {
      if (!usable(working || gateway.plan) || conflict() || (editing && !validFields())) throw Error(t('请先核对当前意式配方和草稿。'))
      closeSheet()
      openEditor(selected,'brew')
      Object.assign(working.context,patch)
      notice(t('已带入草稿，确认应用后同步豆子和研磨信息。'))
      draw()
    }
  })
}

function toggleDemo() {
  const leaving = gateway.demo
  if (gateway.busy || gateway.dispensing) return
  if (!leaving && gateway.fresh) {
    if (openSheet('demo',t('设备已连接'))) append('p',t('请先在 Decaid 断开咖啡机，再进入离线演示。'))
    return
  }
  if (openSheet('demo', leaving ? t('退出演示并重新连接？') : t('进入离线演示？'), leaving ? t('退出演示') : t('进入演示'),()=>{
    if (gateway.busy || gateway.dispensing || (!leaving && gateway.fresh)) return
    completion.reset()
    observedIdle = false
    cancelResumeWake()
    gateway.notify = () => {}
    gateway.disconnect()
    if (leaving) preferences.fullLevel = tankLevelBeforeDemo
    else {
      tankLevelBeforeDemo = preferences.fullLevel
      preferences.fullLevel = 0
    }
    sunrise.arrange('')
    gateway = leaving ? new Gateway(location.href,receive) : new Demo(receive)
    clearReview()
    reviewRestore = leaving ? {loading:false} : null
    workspace?.resetShot(true)
    drag = null
    clearDraft()
    connectWorkspace()
    notice()
    gateway.connect()
    void workspace.loadReference()
  })) append('p',t('切换会清空本页草稿和单杯回看。演示使用独立模拟数据，退出时清空。'))
}

systemDark.addEventListener('change',()=>{ if (preferences.theme === 'auto') { applyAppearance(); draw() } })
const translatePage = bindPage(document)
function applyLanguage() {
  setLanguage(preferences.language, navigator.language)
  translatePage()
  if (editing) {
    const invalid = [...fields.querySelectorAll('input[aria-invalid=true]')]
    formKey = ''
    renderForm()
    for (const old of invalid) {
      const input = get('#' + old.id)
      input.value = old.value
      input.setAttribute('aria-invalid', 'true')
    }
  }
  phaseKey = ''
  if (!warning && tip) notice()
  workspace?.translate()
}
applyLanguage()
applyAppearance()
connectWorkspace()
const observer = new ResizeObserver(() => {
  overflowKey = focusKey = ''
  requestDraw()
})
observer.observe(chart)
observer.observe(get('#cup canvas'))
observer.observe(get('#plot'))
new ResizeObserver(()=>body.querySelector('.workspace')?.redraw?.()).observe(body)
for (const node of [phases, workActions, shortcuts]) {
  observer.observe(node)
  node.addEventListener('scroll', () => showOverflow(node), { passive: true })
}
document.fonts?.ready.then(requestDraw)
draw()
resume()
