import { countLabel, language, t, translateLabel, translateStage } from './i18n.js'
import { titles } from './catalog.js'

const contextKeys = ['beanBatchId', 'coffeeName', 'coffeeRoaster', 'grinderId', 'grinderModel', 'grinderSetting', 'grinderBurrs', 'grinderRpm']
const contextGroups = [contextKeys.slice(0,3),contextKeys.slice(3)]

export const copy = data => JSON.parse(JSON.stringify(data))
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
export const tenth = value => Math.round(value * 10) / 10
export const one = value => Number.isFinite(value) ? tenth(value).toFixed(1) : '—'
export const pretty = value => Number.isFinite(value) ? String(Math.round(value * 100) / 100) : '—'
export const reachedGoal = (mass, goal) => goal > 0 && mass / goal * 100 + 1e-9 >= 100
export const units = { flow: 'mL/s', pressure: 'bar' }
export const control = { flow: '控流', pressure: '控压' }
export const exits = { time: '仅时间', 'pressure-over': '压力 >', 'pressure-under': '压力 <', 'flow-over': '进水 >', 'flow-under': '进水 <' }
export const maxSteps = 20
export const exitKey = step => step.exit ? step.exit.type + '-' + step.exit.condition : 'time'
export const metric = value => typeof value === 'number' && Number.isFinite(value) ? value : null
const numeric = value => value == null || value === '' ? null : metric(Number(value))
const within = (value, min, max) => numeric(value) !== null && +value >= min && +value <= max
let flowLimit = 12
export const setFlowLimit = value => { flowLimit = value }
export const limitCeiling = step => step.pump === 'pressure' ? flowLimit : 12
const modes = ['pressure', 'flow']
const equal = (first, second) => JSON.stringify(first) === JSON.stringify(second)

export function planOf(workflow) {
  const profile = copy(workflow?.profile || {})
  if (!Array.isArray(profile.steps)) profile.steps = []
  const context = Object.fromEntries(contextKeys.map(key => [key, workflow?.context?.[key] ?? null]))
  return { profile, context, dose: numeric(workflow?.context?.targetDoseWeight), weight: numeric(workflow?.context?.targetYield) }
}

export function fingerprint(workflow) {
  return JSON.stringify([workflow?.id, planOf(workflow), workflow?.context?.targetWaterVolume])
}

export function mergePlan(original, draft, workflow, keepLocal = false) {
  const base = planOf(original)
  const next = planOf(workflow)
  if (!keepLocal && (original.id !== workflow.id || !equal(base.profile,next.profile) ||
      original.context?.targetWaterVolume !== workflow.context?.targetWaterVolume)) return null
  for (const key of ['profile','dose','weight']) {
    if (equal(base[key],draft[key])) continue
    if (!keepLocal && !equal(base[key],next[key]) && !equal(draft[key],next[key])) return null
    next[key] = draft[key]
  }
  for (const keys of contextGroups) {
    const changed = keys.some(key=>draft.context[key] !== base.context[key])
    if (!changed) continue
    const remoteChanged = keys.some(key=>next.context[key] !== base.context[key])
    if (!keepLocal && remoteChanged && keys.some(key=>draft.context[key] !== next.context[key])) return null
    for (const key of keys) next.context[key] = draft.context[key]
  }
  return next
}

export function patchOf(workflow, plan) {
  return planPatch(planOf(workflow),plan)
}

function planPatch(before,plan) {
  const patch = {}
  const context = {}
  for (const key of contextKeys) {
    if (plan.context && plan.context[key] !== before.context[key]) context[key] = plan.context[key]
  }
  if (!equal(plan.profile, before.profile)) patch.profile = copy(plan.profile)
  if (plan.dose != null && plan.dose !== before.dose) context.targetDoseWeight = plan.dose
  if (plan.weight != null && plan.weight !== before.weight) context.targetYield = plan.weight
  if (Object.keys(context).length) patch.context = context
  return patch
}

export function checkPlan(plan) {
  const issue = planIssue(plan)
  return issue ? issue() : ''
}

function stageIssue(index, message) {
  return () => t('第 {n} 段：', {n:index+1}) + t(message)
}

export function planIssue(plan) {
  const profile = plan?.profile
  if (!profile?.title?.trim?.() || !profile.steps?.length) return () => t('请先在 Decaid 选择配方')
  if (profile.beverage_type !== 'espresso') return () => t('仅支持意式萃取配方')
  if (profile.steps.length > maxSteps) return () => t('超过 20 段，当前配方仅供查看')
  if (!within(profile.tank_temperature, 0, 100) || !Number.isInteger(numeric(profile.target_volume_count_start)) ||
      !within(profile.target_volume_count_start, 0, profile.steps.length)) return () => t('请检查水箱温度与计水起始段')
  if (plan.dose != null && !within(plan.dose, 0, 100)) return () => t('请检查粉量')
  if (plan.weight != null && !within(plan.weight, 0, 500)) return () => t('请检查目标液重')
  for (const [index, step] of profile.steps.entries()) {
    if (!step || typeof step.name !== 'string' || !modes.includes(step.pump) || !['fast', 'smooth'].includes(step.transition) ||
        !['coffee', 'water'].includes(step.sensor)) return stageIssue(index, '无法识别控制方式')
    if (!within(step[step.pump], 0, 12)) return stageIssue(index, '目标超出范围')
    if (!within(step.temperature, 0, 100) || !within(step.seconds, 0, 127)) return stageIssue(index, '温度或时长无效')
    if (!within(step.volume, 0, 1023) || step.weight != null && !within(step.weight, 0, 500)) return stageIssue(index, '体积或阶段液重无效')
    if (step.exit && (!modes.includes(step.exit.type) || !['over', 'under'].includes(step.exit.condition) ||
        !within(step.exit.value, 0, 12))) return stageIssue(index, '退出条件无效')
    if (step.limiter && (!within(step.limiter.value, 0, limitCeiling(step)) || !within(step.limiter.range, 0, 15.9))) return stageIssue(index, '上限无效')
  }
  if (!profile.steps.some(step => +step.seconds > 0)) return () => t('至少一段需要有效时长')
  return null
}

export function baseline(plan) {
  return numeric(plan?.profile.steps.find(step => +step.temperature >= 50)?.temperature)
}

export function temperatureRange(plan) {
  const degrees = plan.profile.steps.map(step => +step.temperature).filter(value => value >= 50)
  const anchor = baseline(plan)
  const half = (value, round) => Math[round](Math.round(value * 100) / 50) / 2
  return degrees.length ? [Math.min(anchor, Math.max(50, half(50 + anchor - Math.min(...degrees), 'ceil'))), Math.max(anchor, Math.min(100, half(100 + anchor - Math.max(...degrees), 'floor')))] : [50, 100]
}

export function changeTemp(plan, value) {
  const current = baseline(plan)
  if (current == null || current === value) return
  for (const step of plan.profile.steps) {
    if (+step.temperature >= 50) step.temperature = tenth(+step.temperature + value - current)
  }
}

function restoreProperty(target, source, key) {
  if (!Object.prototype.hasOwnProperty.call(source, key)) {
    delete target[key]
    return
  }
  const value = source[key]
  target[key] = value && typeof value === 'object' ? copy(value) : value
}

function restoreControl(step, source) {
  for (const key of ['pump', 'flow', 'pressure', 'limiter']) restoreProperty(step, source, key)
  const ordered = {...source, ...step}
  for (const key of Object.keys(step)) delete step[key]
  Object.defineProperties(step, Object.getOwnPropertyDescriptors(ordered))
}

const withUnit = (value, unit) => value == null ? t('未设置') : pretty(+value) + ' ' + unit
const limitUnit = step => step.pump === 'flow' ? 'bar' : 'mL/s'
const limitText = step => +step.limiter?.value > 0 ? withUnit(step.limiter.value, limitUnit(step)) : t('关闭')

function controlText(step) {
  const target = t(control[step.pump]) + ' ' + withUnit(step[step.pump], units[step.pump])
  return +step.limiter?.value > 0 ? target + t(' · 限 ') + limitText(step) : target
}

function exitText(step) {
  const label = t(exits[exitKey(step)])
  return step.exit ? label + ' ' + withUnit(step.exit.value, units[step.exit.type]) : label
}

export class DraftEdits {
  constructor(plan) {
    this.dose = plan.dose
    this.weight = plan.weight
    this.captureProfile(plan.profile)
  }

  captureProfile(profile) {
    this.stages = new WeakMap()
    this.initial = [...profile.steps]
    for (const step of this.initial) this.capture(step)
    this.loaded = copy(profile)
  }

  capture(step, copiedFrom = null) {
    const source = copy(step)
    const shift = this.stages.get(copiedFrom)?.shift
    if (shift && shift.after === step.temperature) {
      source.temperature = shift.before
      this.stages.set(step, {source, shift:{...shift}})
    } else this.stages.set(step, {source, shift:null})
  }

  rebase(previous, merged, remote) {
    for (const key of ['dose','weight']) {
      if (previous[key] !== remote[key]) this[key] = remote[key]
    }
    if (merged.profile.steps.some(step=>!this.stages.has(step))) this.captureProfile(merged.profile)
  }

  matchSource(step, key) {
    const {source} = this.stages.get(step)
    if (key === 'threshold') {
      if (exitKey(step) === exitKey(source) && (!step.exit || +step.exit.value === +source.exit.value)) {
        restoreProperty(step, source, 'exit')
      }
      return
    }
    if (key === 'limit') {
      if (step.pump === source.pump && +(step.limiter?.value ?? 0) === +(source.limiter?.value ?? 0)) {
        restoreProperty(step, source, 'limiter')
      }
      return
    }
    if (key === 'goal' && step.pump !== source.pump) return
    const property = {duration:'seconds', volume:'volume', stageWeight:'weight', stageTemp:'temperature', goal:step.pump}[key]
    if (+(step[property] ?? 0) === +(source[property] ?? 0)) restoreProperty(step, source, property)
  }

  switchMode(step, mode) {
    if (!changePump(step, mode)) return false
    const {source} = this.stages.get(step)
    if (mode === source.pump) {
      const target = step[mode]
      restoreControl(step, source)
      if (target !== +source[mode]) step[mode] = target
      if (+source.limiter?.value > 0) step.limiter = null
    }
    return true
  }

  changeTemperature(plan, value) {
    const steps = plan.profile.steps
    const temperatures = steps.map(step => step.temperature)
    changeTemp(plan, value)
    for (const [index, step] of steps.entries()) {
      const previous = temperatures[index]
      if (previous === step.temperature) continue
      const state = this.stages.get(step)
      const before = state.shift?.after === previous ? state.shift.before : previous
      this.matchSource(step, 'stageTemp')
      if (+before === +step.temperature) {
        step.temperature = before
        state.shift = null
      } else state.shift = {before, after:step.temperature}
    }
  }

  summary(workflow, plan, {restoring = false} = {}) {
    const base = planOf(workflow)
    const patch = planPatch(base,plan)
    const rows = []
    const stages = new Set()
    const context = patch.context || {}
    rows.push(...this.brewChanges(plan,base))
    for (const [i,keys] of contextGroups.entries()) {
      const changed = keys.filter(key=>key in context)
      if (!changed.length) continue
      const display = item=>changed.map(key=>item.context[key] ?? t('未设置')).join(' · ')
      rows.push({key:i ? 'grinder' : 'beans',label:i ? t('研磨信息') : t('豆批次'),from:display(plan),to:display(base),
        revert:()=>{ for (const key of keys) plan.context[key]=base.context[key] }})
    }
    if (patch.profile) rows.push(...this.profileChanges(base.profile,plan,stages,restoring))
    return {rows,stages}
  }

  profileChanges(base, plan, stages, restoring) {
    const {profile} = plan
    const steps = profile.steps
    const rows = []
    const replaced = !equal(this.loaded,base)
    const describe = item=>shortName(item.title)+' · '+countLabel(item.steps.length,'段')
    const compareStages = replaced && describe(this.loaded)===describe(base)
    const original = this.initial.filter(step=>steps.includes(step))
    const existing = steps.filter(step=>this.initial.includes(step))
    const number = step=>this.initial.indexOf(step)+1
    const name = (step,i)=>(i+1)+' · '+stageName(step,profile.beverage_type)
    for (const [i,step] of this.initial.entries()) {
      if (!steps.includes(step)) rows.push({key:'removed',label:t('删除阶段'),from:'—',to:name(step,i)})
    }
    for (const [index,step] of steps.entries()) {
      const added = !this.initial.includes(step)
      if (added) rows.push({key:'added',label:t('新增分段'),from:name(step,index),to:'—',index})
      const loaded = this.stages.get(step).source
      const source = compareStages ? base.steps[this.initial.indexOf(step)] : replaced ? base.steps[index] : loaded
      if (added || !equal(step,source) || existing.indexOf(step)!==original.indexOf(step)) stages.add(index)
      if (compareStages && !added) {
        const changes = this.stepChanges(restoring ? loaded : step,source,index)
        for (const row of changes) if (row.from!==row.to) rows.push({...row,revert:undefined})
      }
    }
    if (existing.some((step,i)=>step!==original[i])) {
      const order = list=>list.map(number).join('·')
      rows.push({key:'order',label:t('分段顺序'),from:order(existing),to:order(original)})
    }
    if (!compareStages || restoring) rows.push(...this.stageChanges(plan))
    if (replaced && !compareStages) {
      rows.unshift({key:'profile',label:t('更换曲线'),from:describe(this.loaded),to:describe(base)})
    } else if (!rows.length) {
      const changed = [...stages].map(index=>index+1).join(t('、'))
      const detail = changed ? ' · '+t('第 {n} 段',{n:changed}) : ''
      rows.push({key:'profile',label:t('配方变更')+detail})
    }
    return rows
  }

  brewChanges(plan,base) {
    const rows = []
    for (const [key, label] of [['dose', t('粉量')], ['weight', t('目标液重')]]) {
      if (plan[key] == null || plan[key] === base[key]) continue
      rows.push({key,label,from:withUnit(plan[key],'g'),to:withUnit(base[key],'g'),index:null,revert:()=>{plan[key]=base[key]}})
    }
    return rows
  }

  changes(plan) {
    return [...this.brewChanges(plan,this),...this.stageChanges(plan)]
  }

  stageChanges(plan) {
    const rows = []
    const steps = plan.profile.steps
    const shifted = steps.filter(step => this.stages.get(step).shift?.after === step.temperature)
    if (shifted.length) {
      const shifts = shifted.map(step => this.stages.get(step).shift)
      const same = shifts.every(item => +item.after === +shifts[0].after && +item.before === +shifts[0].before)
      const numbers = shifted.map(step => steps.indexOf(step) + 1).join(t('、'))
      const label = same && shifted.length === steps.length ? t('水温') : t('水温 · 第 {stages} 段', {stages:numbers})
      const values = key => same ? withUnit(shifts[0][key], '°C') : shifts.map(item => pretty(+item[key])).join(' / ') + ' °C'
      rows.push({key:'temperature', label, from:values('after'), to:values('before'), index:null, revert:() => {
        for (const step of shifted) step.temperature = this.stages.get(step).shift.before
        for (const step of steps) {
          this.stages.get(step).shift = null
          this.matchSource(step, 'stageTemp')
        }
      }})
    }
    for (const [index, step] of steps.entries()) {
      const {source, shift} = this.stages.get(step)
      const temperature = shift && shifted.length ? shift.after : source.temperature
      rows.push(...this.stepChanges(step,source,index,temperature))
    }
    return rows
  }

  stepChanges(step, source, index, temperature = source.temperature) {
    const rows = []
    const field = (key, label, property, format, base = source) => {
      if (equal(step[property], base[property])) return
      rows.push({key, label, from:format(step), to:format(base), index, revert:() => restoreProperty(step, base, property)})
    }
    if (step.pump !== source.pump) {
      rows.push({key:'mode', label:t('控制方式与目标'), from:controlText(step), to:controlText(source), index, revert:() => restoreControl(step, source)})
    } else {
      field('goal', t('目标'), step.pump, item => withUnit(item[item.pump], units[item.pump]))
      field('limit', step.pump === 'flow' ? t('压力上限') : t('进水上限'), 'limiter', limitText)
    }
    field('duration', t('最长时长'), 'seconds', item => withUnit(item.seconds, 's'))
    field('transition', t('过渡方式'), 'transition', item => item.transition === 'smooth' ? t('平滑') : t('快速'))
    field('threshold', t('退出条件'), 'exit', exitText)
    field('stageTemp', t('段温'), 'temperature', item => withUnit(item.temperature, '°C'), {temperature})
    field('stageWeight', t('段液重'), 'weight', item => withUnit(item.weight ?? 0, 'g'))
    field('volume', t('段水量'), 'volume', item => withUnit(item.volume, 'mL'))
    return rows
  }
}

export function changePump(step, mode) {
  if (!modes.includes(mode) || +step.limiter?.value > 0 || step.pump === mode) return false
  const target = +step[step.pump]
  delete step[step.pump]
  step.pump = mode
  step[mode] = target
  step.limiter = null
  return true
}

export function setExit(step, key) {
  if (key === exitKey(step) || !Object.prototype.hasOwnProperty.call(exits, key)) return
  const [type, condition] = key.split('-')
  if (key === 'time') step.exit = null
  else step.exit = { type, condition, value: step.exit?.type === type ? +step.exit.value : type === 'flow' ? 2 : 4 }
}

export function rearrange(plan, index, operation) {
  const profile = plan.profile
  const parts = profile.steps
  const boundary = +profile.target_volume_count_start
  if (operation === 'copy' && parts.length < maxSteps) {
    const added = copy(parts[index])
    added.name = added.name + ' · 2'
    parts.splice(index + 1, 0, added)
    if (index < boundary) profile.target_volume_count_start = boundary + 1
    return index + 1
  }
  if (operation === 'remove' && parts.length > 1) {
    parts.splice(index, 1)
    if (index < boundary) profile.target_volume_count_start = boundary - 1
    return Math.min(index, parts.length - 1)
  }
  const next = index + (operation === 'left' ? -1 : operation === 'right' ? 1 : 0)
  if (next < 0 || next >= parts.length || next === index) return index
  const [moved] = parts.splice(index, 1)
  parts.splice(next, 0, moved)
  return next
}

export function segments(plan) {
  let start = 0
  const known = { flow: 0, pressure: 0 }
  return (plan?.profile.steps || []).map((step, index) => {
    const mode = step.pump
    const goal = +step[mode]
    const from = step.transition === 'fast' ? goal : known[mode]
    const finish = tenth(start + +step.seconds)
    const segment = { index, start, finish, from, to: goal, mode, unit: units[mode] }
    known[mode] = goal
    if (step.exit && step.exit.type !== mode) known[step.exit.type] = +step.exit.value
    start = finish
    return segment
  })
}

const profileTitles = { ...titles, 'Daybreak · Lever':'晨光 · 杠杆', 'Light · Low pressure':'轻盈 · 低压', 'Gentle lungo':'柔和长萃' }

export function shortName(value, locale = language) {
  const title = String(value || '').trim()
  if (locale === 'en' || !Object.prototype.hasOwnProperty.call(profileTitles, title)) return title
  return translateLabel(profileTitles[title],locale)
}

const stageNames = new Map([
  ['preinfusion temp boost','预浸提温'], ['preinfusion','预浸'], ['pre-infusion','预浸'], ['pi','预浸'],
  ['preinfusion dripping','预浸滴落'], ['preinfusion fill','预浸注水'], ['preinfusion fill end','预浸注水结束'],
  ['preinfusion boost','预浸增强'], ['preinfusion start','开始预浸'], ['preinfusion to 0.5 bar','预浸至 0.5 bar'],
  ['fast pre','快速预浸'], ['fast pre start','快速预浸开始'], ['long pre brew','长预浸'], ['ramp down pre','预浸渐降'],
  ['forced rise without limit','升压'], ['rise and hold','升压保持'], ['decline','降压'], ['hold','保持'],
  ['soak','浸泡'], ['fill','注水'], ['rise','升压'], ['free flow','自由流动'], ['bloom','闷蒸'],
  ['compressing','压实'], ['drain','排水'], ['drawdown','滤出'], ['dripping','滴落'], ['extraction','萃取'],
  ['extraction start','开始萃取'], ['fill (fast)','快速注水'], ['fill and stir','注水搅拌'], ['fill start','开始注水'],
  ['fill to rinse','注水冲洗'], ['filling','注水'], ['final flush','最后冲洗'], ['flow extraction','控流萃取'],
  ['flow limit','限流'], ['flow start','开始供水'], ['flush','冲洗'], ['flush cooler','冲洗降温'],
  ['flush to rinse','冲洗'], ['full flush','充分冲洗'], ['infuse','浸润'], ['infusing','浸润'],
  ['initial fill','初始注水'], ['initial prefill','初始预注水'], ['long flush','长冲洗'], ['low resistance','低阻力'],
  ['main water','主注水'], ['p decline','降压'], ['p fast decline','快速降压'], ['p slow decline','缓慢降压'],
  ['pause','暂停'], ['pause at hr','高阻暂停'], ['percolation (flat)','恒定渗滤'], ['pouring','出液'],
  ['pre fill','预注水'], ['prefill','预注水'], ['pressure decline','降压'], ['pressure hold','保压'],
  ['pressure up','升压'], ['pressure release','泄压'], ['pressure rise','升压'], ['pressurize','加压'],
  ['prewet','预湿'], ['release pressure','泄压'], ['reset temperature','温度复位'], ['short flush','短冲洗'],
  ['soak (zero flow)','停水浸泡'], ['wet','润湿'], ['[ spin at end]*','结束时旋转*'], ['bloom*','闷蒸*'],
  ['dynamic bloom','动态闷蒸'], ['fast pressure','快速加压'], ['fast rise','快速升压'], ['final slow rise','末段缓升'],
  ['flat flow','恒流'], ['flow','控流'], ['hold at no flow','停水保持'], ['last resort','备用阶段'],
  ['high pressure ramp','高压爬升'], ['percolation','渗滤'], ['pressure limit','限压'], ['puck wetting','润湿粉饼'],
  ['pulse','脉冲'], ['pulse*','脉冲*'], ['ramp','渐升'], ['ramp-down','渐降'], ['saturation','饱和'],
  ['rise to 0.5 bar and hold','升至 0.5 bar 并保持'], ['temp comp','温度补偿'], ['2nd fill','第二次注水'],
  ['0.1 ml/s bloom','闷蒸 0.1 mL/s']
])

export function stageName(step, beverageType) {
  const name = String(typeof step === 'string' ? step : step?.name || '').trim()
  if (language === 'en') return name
  const key = name.toLowerCase()
  const numbered = key.match(/^(.+?) #?(\d+[ab]?)$/)
  const base = numbered ? numbered[1] : key
  if (stageNames.has(base)) {
    const label = base === 'decline' && step.pump === 'flow' ? '流量渐降' : stageNames.get(base)
    return translateStage(label,beverageType) + (numbered ? ' ' + numbered[2] : '')
  }
  return name.replace(/^scan ([\d.]+) ml\.s$/i, t('扫描') + ' $1 mL/s')
    .replace(/^(\d+) bar hold$/i, t('保压') + ' $1 bar')
    .replace(/^hold at ([\d.]+) ml\/s$/i, t('恒流') + ' $1 mL/s')
    .replace(/^(\d+) mlps$/i, '$1 mL/s')
    .replace(/^(\d+)c$/i, '$1 °C')
}

const compactStages = {
  'preinfusion temp boost': '提温', preinfusion: '预浸', 'forced rise without limit': '升',
  'rise and hold': '保持', 'pressure hold': '保持', decline: '降', 'pressure rise': '升'
}

export function shortStage(value) {
  const key = String(value || '').trim().toLowerCase()
  if (language === 'ja' && key === 'preinfusion') return 'PI'
  return Object.prototype.hasOwnProperty.call(compactStages, key) ? t(compactStages[key]) : ''
}

export function ruleSummary(step) {
  const rules = []
  if (step.exit) rules.push(t(exits[exitKey(step)]) + ' ' + pretty(+step.exit.value) + ' ' + units[step.exit.type])
  if (+step.weight > 0) rules.push(t('液重 ≥ ') + pretty(+step.weight) + ' g')
  if (+step.volume > 0) rules.push(pretty(+step.volume) + ' mL')
  return rules.join(' / ') || (step.transition === 'smooth' ? t('平滑过渡') : t('快速过渡'))
}
