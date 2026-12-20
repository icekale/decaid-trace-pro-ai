import { operationName, t } from './i18n.js'
import { operations, steamCeiling } from './gateway.js'
import { copy, one, pretty, tenth } from './recipe.js'

const titles = { cleaning:'清洁', descaling:'除垢', steamRinse:'蒸汽冲洗', airPurge:'空气排放', steam:'蒸汽', hotWater:'热水', flush:'冲洗', sleeping:'休眠', wake:'唤醒', tare:'秤归零' }

export function idleStatus(gateway) {
  if (!gateway.idle || gateway.busy) return null
  const scale = gateway.latestScale()
  return [gateway.state,gateway.workflowReady,Boolean(scale),scale?.battery,gateway.scaleName].join('|')
}

export function mixDelta(actual,target) {
  return Number.isFinite(actual) && Number.isFinite(target) && target > 0 ? tenth(actual-target) : null
}

export function idleReadings(gateway, precision, status = idleStatus(gateway)) {
  if (!status) return null
  const scale = gateway.latestScale()
  const frame = gateway.snapshot
  const reading = value => Number.isFinite(value) ? value.toFixed(precision) : '—'
  return [status,reading(frame?.pressure),reading(frame?.flow),one(frame?.mixTemperature),one(frame?.targetMixTemperature),
    mixDelta(frame?.mixTemperature,frame?.targetMixTemperature),one(scale?.weight),reading(scale?.weightFlow)].join('|')
}

export function machineWarning(gateway) {
  if (!gateway.canStop) return ''
  if (gateway.machineDisconnected) return t('咖啡机已断开，请立即检查机身并手动停止，勿依赖按重停机。')
  if (!gateway.fresh) return t('机器数据中断，可尝试停止。请立即核对机器状态。')
  if (gateway.unsettled) return t('启动请求可能仍会执行，请检查机器。')
  if (gateway.pending !== 'stop') return gateway.untracked ? t('Decaid 未跟踪本杯，不会自动停机。请手动停止。') : ''
  if (gateway.state === 'steam' && ['puffing','pausedSteam'].includes(gateway.snapshot?.state.substate)) {
    return t('蒸汽正在收尾，等待机器确认停机。')
  }
  return t('正在请求停机，请核对机器状态。')
}

export function machinePanel(ui,kind) {
  const {gateway,append,button,sheet,field,submit,notice,close} = ui
  if (kind === 'sleeping' && gateway.state === 'sleeping') kind = 'wake'
  const name = t(titles[kind])
  const section = operations[kind]
  if (!section) {
    const send = async()=>{
      await gateway.control(kind)
      notice(t('已发送{op}请求。',{op:name}))
    }
    const direct = kind === 'tare' || (kind === 'sleeping' && ui.preferences.confirmSleep === false) ||
      (kind === 'wake' && ui.preferences.confirmWake === false)
    if (direct) {
      void send().catch(error=>notice(error.localize || error.message,true))
      ui.draw()
      return
    }
    const panel = sheet('control',t('确认{op}？',{op:name}),t('确认{op}',{op:name}),send)
    if (panel) append('p',t('请确认咖啡机状态。'),panel)
    return
  }
  const panel = sheet('control',t('{op}设置',{op:name}))
  if (!panel) return
  if (!gateway.workflowReady || !gateway.workflow[section]) return append('p',t('请等待读取机器参数。'),panel)
  const before = copy(gateway.workflow[section])
  const steam = kind === 'steam'
  const ceiling = steamCeiling(gateway.info)
  const disabled = steam && !(before.targetTemperature >= 135 && before.targetTemperature <= ceiling)
  const fields = {
    targetTemperature: field(panel,steam ? t('蒸汽温度 °C') : t('目标温度 °C'),before.targetTemperature,'number',steam ? 135 : 1,steam ? ceiling : 100,1),
    duration: field(panel,t('最长时长 · 秒'),before.duration,'number',1,255,1)
  }
  if (kind === 'hotWater') fields.volume = field(panel,t('目标水量 · mL'),before.volume,'number',1,255,1)
  if (kind === 'flush') button(panel,t('设为 3 秒'),()=>{fields.duration.value = 3; refresh()})
  const message = append('p','',panel)
  const save = submit(panel,t('保存参数'),async()=>{
    const patch = {}
    for (const [key,input] of Object.entries(fields)) {
      if (!input.value || !input.checkValidity()) throw Error(t('请输入 {min} 至 {max} 之间的整数。',input))
      if (+input.value !== before[key]) patch[key] = +input.value
    }
    if (!Object.keys(patch).length) return
    await gateway.control(kind,before,patch)
    if (panel.isConnected) {
      close()
      notice(t('{op}参数已保存并回读。请再次打开面板启动。',{op:operationName(name)}))
    }
  })
  const start = button(panel,t('启动{op}',{op:operationName(name)}),()=>{
    const confirm = sheet('control',t('确认启动{op}？',{op:name}),t('确认启动'),()=>gateway.control(kind,before))
    if (confirm) append('p',name+' · '+before.targetTemperature+t(' °C · 最长 ')+before.duration+t(' 秒')+(before.volume ? ' · '+before.volume+' mL' : '')+t('。请确认出水口下的容器已就位。'),confirm)
  },'emphasis')
  function refresh() {
    const dirty = Object.entries(fields).some(([key,input])=>+input.value !== before[key])
    save.disabled = !dirty
    start.disabled = dirty || disabled || gateway.info?.GHC !== false || !(before.targetTemperature > 0 && before.duration > 0)
    if (gateway.settings?.gatewayMode !== 'tracking') {
      save.disabled = start.disabled = true
      message.textContent = t('请在设置 → 萃取与秤中选择跟踪模式。')
    } else if (dirty) message.textContent = t('先保存参数，再单独启动。更改会同步到 Decaid。')
    else if (disabled) message.textContent = t('蒸汽温度须为 135–{max} °C，低于 135 °C 即关闭蒸汽。', {max:ceiling})
    else if (gateway.info?.GHC == null) message.textContent = t('未读到机头状态，请重新连接。')
    else if (gateway.info.GHC) message.textContent = t('请按机头的「')+name+t('」键启动。')
    else if (start.disabled) message.textContent = t('请先设置有效温度和时长。')
    else message.textContent = t('当前流量 ')+pretty(before.flow)+t(' mL/s · 启动前请核对参数。')
  }
  for (const input of Object.values(fields)) input.oninput = refresh
  refresh()
}

export function renderMachine(gateway,preferences,get,put) {
  const aux = operations[gateway.state]
  const process = get('#process')
  process.toggleAttribute('hidden',!gateway.dispensing || gateway.brewing)
  if (!process.hidden) {
    const config = gateway.workflow?.[aux]
    const time = (performance.now() - gateway.since) / 1000
    const temperature = gateway.state === 'steam' ? gateway.snapshot?.steamTemperature : gateway.snapshot?.mixTemperature
    const reading = gateway.state === 'hotWater' ? t('目标 {value} °C',{value:one(gateway.snapshot?.targetMixTemperature ?? config?.targetTemperature)}) : one(temperature)+' °C'
    put(process.querySelector('h2'),t(titles[gateway.state])+' · '+(gateway.fresh ? reading : t('信号中断')))
    put(process.querySelector('strong'), gateway.fresh ? one(time)+' s' : '—')
    const left = config?.duration ? t('预计剩余 ')+one(Math.max(0,config.duration-time))+' s' : ''
    const goal = config?.volume ? t(' · 目标 ')+config.volume+t(' mL · 秤重 ')+one(gateway.latestScale()?.weight)+' g' : ''
    put(process.querySelector('span'),gateway.fresh ? left+goal : t('请在机身核对状态'))
  }
  for (const node of get('#tools').children) {
    const kind = node.dataset.command
    const sleeping = kind === 'sleeping' && gateway.state === 'sleeping'
    if (kind === 'sleeping') put(node,sleeping ? t('唤醒') : t('休眠'))
    node.toggleAttribute('disabled',gateway.busy || !gateway.fresh || !gateway.info || !(sleeping || gateway.idle) || (kind === 'tare' && !gateway.latestScale()))
  }
  const scale = gateway.latestScale()
  const battery = scale?.battery == null ? '' : scale.battery + '%'
  const scaleLabel = scale ? (gateway.scaleName || t('秤在线')) : t('秤离线')
  renderWater(gateway,preferences,get,put)
  get('#scaleStatus').hidden = !gateway.fresh
  put(get('#scaleName'), gateway.fresh ? scaleLabel : '')
  put(get('#battery'), gateway.fresh ? battery : '')
}

const de1TankMl = [
  0,16,43,70,97,124,151,179,206,233,
  261,288,316,343,371,398,426,453,481,509,
  537,564,592,620,648,676,704,732,760,788,
  816,844,872,900,929,957,985,1013,1042,1070,
  1104,1138,1172,1207,1242,1277,1312,1347,1382,1417,
  1453,1488,1523,1559,1594,1630,1665,1701,1736,1772,
  1808,1843,1879,1915,1951,1986,2022,2058
]
const uptakeOffsetMm = 5
const stockVolume = level => de1TankMl[Math.min(Math.trunc(level + uptakeOffsetMm),de1TankMl.length - 1)]
const de1Models = new Set(['DE1','DE1PLUS','DE1+','DE1PRO','DE1XL','DE1CAFE','DE1XXL','DE1XXXL'])

export function tankReading(gateway) {
  if (!gateway.fresh) return {}
  const {currentLevel:level,refillLevel} = gateway.water ?? {}
  if (!Number.isFinite(level) || level < 0 || level >= 256) return {}
  if (level === 0 && refillLevel === 0) return {}
  const refill = Number.isFinite(refillLevel) && level <= refillLevel
  const model = gateway.info?.model
  const name = typeof model === 'string' ? model.trim().toUpperCase().replace(/^DE1 /,'DE1') : ''
  const stockTank = gateway.demo || (!gateway.hasIntegratedScale && de1Models.has(name))
  if (!stockTank) return {level,refill}
  const ml = stockVolume(level)
  return {level,refill,volume:'≈'+ml+' mL'}
}

export function tankFill(reading,fullLevel) {
  if (reading.level == null) return null
  if (fullLevel > 0) return Math.min(1,reading.level/fullLevel)
  return reading.volume ? stockVolume(reading.level)/de1TankMl[de1TankMl.length-1] : null
}

export function renderWater(gateway,preferences,get,put) {
  const [height,volume] = waterLevel(gateway,preferences).split('\n')
  put(get('#waterHeight'),height)
  put(get('#waterVolume'),volume ? '\n'+volume : '')
}

export function waterLevel(gateway,preferences) {
  if (!gateway.fresh) return t('等待连接')
  const {level,refill,volume} = tankReading(gateway)
  if (level == null) return t('水位 ')+'—'
  const full = preferences.fullLevel
  const height = full ? Math.min(100,Math.round(level/full*100))+'%' : pretty(level)+' mm'
  return (refill ? t('请加水 ') : t('水位 ')) + height + (volume ? '\n'+volume : '')
}
