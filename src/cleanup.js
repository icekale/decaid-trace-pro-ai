import { historyPages } from './analysis.js'
import { countLabel, dateLocale, t } from './i18n.js'
import { shortName } from './recipe.js'

const key = 'trace-pro-ai:history-cleanup'
const day = 86400000
const periods = [7,30,90,180,365]

export function historyCleanup(ui,protectedShots,deleteShot,markedForRepeat) {
  const {gateway,sheet,button,append,close,notice,error} = ui
  const idle = ()=>gateway.idle && !gateway.busy && !gateway.canStop && !document.hidden
  let demoRule = null
  let running = false
  let nextCheck = 0

  function storedRule() {
    return gateway.demo ? demoRule : localStorage.getItem(key)
  }

  function rule() {
    try {
      const raw = storedRule()
      const value = JSON.parse(raw)
      if (periods.includes(value?.days) && Number.isSafeInteger(value.checked) && value.checked>=0 &&
          typeof value.serial==='string' && value.serial.trim()) return {...value,raw}
    } catch {}
    return null
  }

  function save(value) {
    if (gateway.demo) demoRule = JSON.stringify(value)
    else if (value) localStorage.setItem(key,JSON.stringify(value))
    else localStorage.removeItem(key)
    nextCheck = 0
  }

  function espressoTime(row,machine) {
    if (!gateway.demo && row.workflow?.machine?.serialNumber!==machine) return null
    if (row.workflow?.profile?.beverage_type!=='espresso') return null
    if (typeof row.timestamp!=='string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}T/.test(row.timestamp)) return null
    const date = row.timestamp.slice(0,10)
    const midnight = Date.parse(date)
    if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0,10)!==date) return null
    return Date.parse(row.timestamp)
  }

  async function candidates(policy,active) {
    const now = Date.now()
    const cutoff = now-policy.days*day
    const keep = protectedShots()
    const preview = policy.preview && new Map(policy.preview)
    const seen = new Set()
    let total
    let latest = 0
    const expired = []
    for await (const page of historyPages(gateway,active)) {
      total ??= page.total
      if (!Number.isSafeInteger(total) || total!==page.total) throw Error(t('记录已更新，请重新打开。'))
      for (const row of page.items) {
        const {id} = row
        if (seen.has(id)) throw Error(t('记录已更新，请重新打开。'))
        seen.add(id)
        const time = espressoTime(row,policy.serial)
        if (!(time>0 && time<=now)) continue
        latest = Math.max(latest,time)
        if (time>=cutoff || keep.has(id) || preview && preview.get(id)!==time) continue
        if (typeof id!=='string' || !id.trim() || ['.','..','latest','ids'].includes(id)) continue
        if (!markedForRepeat(row)) expired.push({id,time,timestamp:row.timestamp,title:row.workflow.profile.title})
      }
    }
    if (active() && seen.size!==total) throw Error(t('记录已更新，请重新打开。'))
    return expired.filter(row=>row.time<latest)
  }

  function warning() {
    if (gateway.demo) return t('仅删除本次演示中的记录。')
    return t('开启后首次空闲即开始清理。记录、曲线、评分和笔记将从 Decaid 永久删除，已扣库存不会退回。')+'\n'+
      t('两款皮肤共享历史。请只在一款皮肤开启自动清理，并在该皮肤重新标记另一款皮肤中想保留的杯子。')
  }

  function storageError(feedback) {
    error(feedback,Error(t('无法保存清理设置，请检查本机存储。')))
  }

  function stale(panel,refresh) {
    panel.replaceChildren()
    error(panel,Error(t('机器连接已变化，请重新预览后再授权。')))
    button(panel,t('重新读取'),refresh)
  }

  function requestConsent(policy,sameMachine,refresh) {
    const panel = sheet('cleanupConsent',t('允许 Trace Pro AI 自动清理历史记录？'))
    if (!panel) return
    const {serial,days,preview} = policy
    append('p',t('机器 {serial} · 保留 {days} 天 · 首次预计清理 {n} 杯。此后每 24 小时检查一次。',{serial,days,n:preview.length}),panel)
    append('p',warning(),panel,'warning')
    const feedback = append('div','',panel)
    const actions = append('div','',panel,'filters')
    button(actions,t('取消'),refresh)
    const allow = button(actions,t('允许自动清理'),()=>{
      if (!allow.isConnected) return
      if (!sameMachine()) return stale(panel,refresh)
      try { save(policy) }
      catch { return storageError(feedback) }
      close()
      notice(t('自动清理已开启。'))
      check()
    },'emphasis')
  }

  function setup(back,previous) {
    const panel = sheet('cleanup',t('自动清理'))
    if (!panel) return
    const saved = rule()
    const machine = gateway.machineSerial
    button(panel,t('返回历史'),back)
    const feedback = append('div','',panel)
    if (saved) {
      append('h3',t('自动清理已开启 · 保留 {days} 天 · 机器 {serial}',saved),panel)
      if (saved.checked) {
        const last = new Date(saved.checked).toLocaleString(dateLocale(),{hour12:false})
        const result = [t('上次检查 {time}',{time:last}),t('已删除 {n} 杯',{n:saved.deleted ?? 0})]
        if (saved.failed) result.push(t('{n} 杯未确认，下次检查时重试。',{n:saved.failed}))
        append('p',result.join(' · '),panel)
      }
      button(panel,t('关闭自动清理'),()=>{
        try {
          save(null)
          back()
          notice(t('自动清理已关闭。'))
        } catch { storageError(feedback) }
      })
    } else append('h3',t('自动清理已关闭。'),panel)
    if (!machine) {
      append('p',t('连接能提供序列号的咖啡机后即可设置。'),panel)
      button(panel,t('重新读取'),()=>setup(back,previous))
      return
    }
    if (saved && saved.serial!==machine) append('p',t('在这台机器上开启会替换原机器的清理设置。'),panel,'warning')
    append('p',t('本设备每 24 小时检查一次。打开 Trace Pro AI 且机器空闲时，清理机器 {serial} 的所有过期意式记录，包括筛选结果以外的记录。',{serial:machine}),panel)
    append('p',t('保留最新一杯、本机最佳杯、满意杯和参考杯。缺少机器序列号或日期的记录会跳过。'),panel)
    if (gateway.demo) append('p',t('仅删除本次演示中的记录。'),panel)
    const label = append('label','',panel,'form-row')
    append('span',t('保留期限'),label)
    const select = append('select','',label,'entry')
    select.name = 'retentionDays'
    append('option',t('选择期限查看预览'),select).value = ''
    for (const days of periods) append('option',countLabel(days,'天'),select).value = days
    const preview = append('div','',panel,'cleanup-preview')
    select.onchange = async()=>{
      feedback.replaceChildren()
      preview.replaceChildren()
      const days = Number(select.value)
      if (!periods.includes(days)) return
      const policy = {days,serial:machine,checked:0}
      const generation = gateway.generation
      const sameMachine = ()=>!document.hidden && gateway.fresh && generation===gateway.generation && gateway.machineSerial===machine
      const refresh = ()=>setup(back,policy)
      const status = append('p',t('读取中…'),preview)
      status.setAttribute('role','status')
      const current = ()=>status.isConnected && sameMachine()
      try {
        const rows = await candidates(policy,current)
        if (!status.isConnected) return
        if (!sameMachine()) return stale(preview,refresh)
        status.textContent = t('超过 {days} 天，预计清理 {n} 杯。',{days,n:rows.length})
        const list = append('ul','',preview,'delete-list')
        for (const row of rows) {
          const date = new Date(row.time).toLocaleString(dateLocale(),{hour12:false})
          append('li',date+' · '+shortName(row.title),list)
        }
        if (!gateway.demo) append('p',warning(),preview,'warning')
        const confirm = button(preview,saved ? t('确认更改') : t('确认开启'),()=>{
          if (!status.isConnected) return
          if (!sameMachine()) return stale(preview,refresh)
          requestConsent({...policy,preview:rows.map(row=>[row.id,row.time])},sameMachine,refresh)
        },'emphasis')
        confirm.disabled = saved?.days===days && saved.serial===machine
      } catch (err) {
        if (!status.isConnected) return
        if (!sameMachine()) return stale(preview,refresh)
        status.textContent = err.message
        button(preview,t('重新读取'),refresh)
      }
    }
    if (previous?.serial===machine) {
      select.value = String(previous.days)
      void select.onchange()
    }
  }

  async function clean(policy) {
    const generation = gateway.generation
    const active = ()=>idle() && !ui.get('#sheet').open && generation===gateway.generation &&
      gateway.machineSerial===policy.serial && storedRule()===policy.raw
    if (!active()) return
    const rows = await candidates(policy,active)
    let deleted = 0
    let failed = 0
    for (const row of rows) {
      if (!active()) return
      if (protectedShots().has(row.id) || markedForRepeat(row)) continue
      if (await deleteShot(row.id)) deleted++
      else failed++
    }
    if (!active()) return
    save({serial:policy.serial,days:policy.days,checked:Date.now(),deleted,failed})
    if (failed) notice(t('{n} 杯未确认，下次检查时重试。',{n:failed}))
    else if (deleted) notice(t('自动清理')+' · '+t('已删除 {n} 杯',{n:deleted}))
  }

  function check() {
    const now = Date.now()
    if (running || now<nextCheck || !idle() || ui.get('#sheet').open) return
    const machine = gateway.machineSerial
    if (!machine) return
    const policy = rule()
    nextCheck = now+60000
    if (policy?.serial!==machine) return
    nextCheck = Math.min(nextCheck,policy.checked+day)
    if (now<nextCheck) return
    void run(policy)
  }

  async function run(policy) {
    running = true
    try {
      const locks = window.navigator.locks
      if (locks) await locks.request(key,()=>clean(policy))
      else await clean(policy)
    } catch {
      nextCheck = Date.now()+60000
      notice(t('自动清理未完成，稍后重试。'))
    } finally { running = false }
  }

  return {setup,check}
}
