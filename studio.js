import { language, t } from './i18n.js'
import { layouts, saveBookmarks, loadBookmarks, restoreBookmarks } from './preferences.js'
import { layoutChoices } from './settings.js'
import { completeTrace } from './chime.js'
import { library } from './library.js'
import { journal } from './journal.js'
import { machinePanel, renderMachine } from './machine.js'
import { analyze } from './analysis.js'
import { brewFacts } from './espresso.js'
import { deduct, shotDose, stockSkipReason } from './inventory.js'
import { clamp, one, reachedGoal, shortName, stageName } from './recipe.js'
import { renderCup } from './cup.js'
import { drawDial, drawTrend } from './graph.js'

function shotEvents(stats) {
  const events = [[stats.first,t('首滴≈'),'first'], [stats.main,t('主萃'),'main'], [stats.peakTime,t('峰压'),'peakTime'], [stats.decline,t('降压'),'decline']]
  return events.filter(([time]) => time > 0).sort(([a],[b]) => a - b)
}

export function milestones(stats, ending, times = shotEvents(stats)) {
  const durations = []
  if (ending && stats.duration > 0) durations.push([stats.duration,t('总时长')])
  if (stats.output != null) durations.push([stats.output,t('出液时长')])
  const format = list => list.map(([time,label]) => label + ' ' + one(time) + 's').join(' · ')
  return [format(times), format(durations)]
}

export function studio(options) {
  const { get, put, attribute, gateway, openSheet, append, preferences, update, recorder, close, demo, draw } = options
  const slots = get('#slots')
  let ghost = null
  const current = () => recorder.summary()
  function sheet(type,title,label,confirm,back) {
    if (!openSheet(type,title,label,confirm,back)) return null
    return append('section','',get('#sheetBody'),'workspace')
  }
  function button(parent,label,click,style='') {
    const node = append('button',label,parent,style)
    node.type = 'button'
    node.onclick = event=>node.closest('.workspace')?.writing || click(event)
    return node
  }
  const drafts = new Map()
  function protectForm(panel,key,inputs,version) {
    const fields = inputs.map(input=>({input,initial:input.value}))
    const previous = drafts.get(key)
    if (previous) {
      fields.forEach(({input},i)=>{
        if (previous.edits[i]!==undefined) input.value = previous.edits[i]
      })
      const conflict = previous.version!==version
      append('p',conflict ? t('底稿已更新，请核对恢复的内容。') : t('已恢复本页未保存的编辑。'),panel,conflict?'warning':'')
    }
    const remember = ()=>{
      const edits = fields.map(({input,initial})=>input.value!==initial ? input.value : undefined)
      if (edits.some(value=>value!==undefined)) drafts.set(key,{edits,version})
      else drafts.delete(key)
      return drafts.has(key)
    }
    let revision = 0
    panel.remember = remember
    panel.revision = ()=>revision
    panel.draft = ()=>JSON.stringify(drafts.get(key))
    panel.saved = draft=>{if (panel.draft()===draft) drafts.delete(key)}
    panel.lock = locked=>{for (const input of inputs) input[input.tagName==='SELECT' ? 'disabled' : 'readOnly'] = locked}
    panel.discard = ()=>{revision++;drafts.delete(key)}
    panel.savedLocally = nextVersion=>{
      version = nextVersion
      for (const field of fields) field.initial=field.input.value
      drafts.delete(key)
    }
    panel.addEventListener('input',remember)
    panel.addEventListener('change',remember)
  }
  function field(panel,label,value,type='text',min,max,step) {
    const row = append('label','',panel,'form-row')
    append('span',label,row)
    const input = append(type==='textarea'?'textarea':'input','',row,'entry')
    if (type !== 'textarea') input.type = type
    input.value = value ?? ''
    if (type==='number') Object.assign(input,{min,max,step})
    return input
  }
  function error(panel,err) {
    if (!panel.isConnected) return
    const issue = panel.querySelector('.warning') || append('p','',panel,'warning')
    issue.setAttribute('role','alert')
    issue.textContent = err.message
    issue.scrollIntoView({block:'nearest'})
  }
  function submit(panel,label,save) {
    const node = button(panel,label,async()=>{
      node.disabled = true
      const revision = panel.revision?.()
      const current = ()=>panel.revision?.()===revision
      const draft = panel.draft?.()
      try {
        const saving = save(()=>current() && (panel.writing = true))
        panel.lock?.(true)
        await saving
        if (current()) panel.saved?.(draft)
      }
      catch (err) { error(panel,err) }
      finally { panel.writing = false; panel.lock?.(false); node.disabled = false; draw() }
    },'emphasis')
    return node
  }
  const referenceKey = 'trace-pro-ai:reference'
  let reference = ''
  let loading = null
  try { if (!gateway.demo) reference = localStorage.getItem(referenceKey) || '' } catch {}
  function setGhost(value) {
    ghost = value
    reference = value?.record.id || ''
    try { if (!gateway.demo) localStorage.setItem(referenceKey,reference) }
    catch { options.notice(t('参考曲线仅在本次打开期间有效。')) }
    draw()
  }
  async function loadReference() {
    if (!reference || ghost || gateway.demo || !gateway.online) return
    if (loading?.key !== reference) loading = {key:reference,request:readReference(reference)}
    return loading.request
  }
  async function readReference(key) {
    try {
      const record = await gateway.request('shots/'+encodeURIComponent(key))
      if (key!==reference || !gateway.online || record?.id!==key) return
      ghost = analyze(record)
      draw()
    } catch (err) {
      if (key===reference && err.status===404) setGhost(null)
    } finally { if (loading?.key===key) loading = null }
  }
  const editedShots = ()=>[...drafts.keys()].filter(key=>/^(shot|observation|dial):/.test(key)).map(key=>key.slice(key.indexOf(':')+1))
  const ui = {...options,slots,button,sheet,field,protectForm,error,submit,current,ghost:()=>ghost,setGhost,loadReference,reference:()=>reference,forgetShot,editedShots}
  const curves = library(ui)
  const book = journal(ui)
  const pending = new Map()
  const issues = new Map()
  let finished = ''
  let savedId = ''
  let savedDose = null
  let restoredId = ''
  let interrupted = false
  let serviceCycle = false
  let earlyRecord = null
  let stockMessage = null
  let preparation = null
  const recapId = ()=>finished && finished===savedId ? finished : ''
  function result() {
    if (!recorder.shotId || (finished || restoredId)!==recorder.shotId) return null
    return {id:recapId() || restoredId,dose:savedDose}
  }
  function restored(record) {
    if (preferences.autoReview) book.dial.latest(record,brewFacts(analyze(record,recorder)))
    restoredId = record.id
    savedDose = shotDose(record)
  }
  function forgetShot(id) {
    drafts.delete('shot:'+id)
    drafts.delete('observation:'+id)
    drafts.delete('dial:'+id)
    clearTimeout(pending.get(id)?.expiry)
    pending.delete(id)
    issues.delete(id)
    if (savedId===id) {
      savedId = ''
      stockMessage = null
    }
    if (finished===id) finished = ''
    if (restoredId===id) restoredId = ''
    options.forgetReview(id)
    if (reference===id) setGhost(null)
    else draw()
  }
  function resetShot(changedMachine=false) {
    book.resetReview()
    preparation = changedMachine ? null : book.dial.capture()
    if (changedMachine) {
      for (const shot of pending.values()) clearTimeout(shot.expiry)
      pending.clear()
      issues.clear()
    }
    serviceCycle = ['cleaning','calibrate'].includes(gateway.workflow?.profile?.beverage_type)
    finished = savedId = restoredId = ''
    savedDose = null
    stockMessage = earlyRecord = null
    interrupted = false
  }
  function interruptStock(disconnected=false) {
    interrupted = true
    if (disconnected) {
      for (const id of pending.keys()) missingRecord(id)
    }
    const current = pending.get(recorder.shotId)
    if (current) current.interrupted = true
    if (!serviceCycle && preferences.autoStock && !gateway.demo && recorder.points.length && !savedId && recorder.shotId &&
        (recorder.active || recorder.endedAt != null)) {
      issues.set(recorder.shotId,()=>t('记录中断，请核对批次余量。'))
    }
  }
  function missingRecord(id) {
    const shot = pending.get(id)
    if (shot?.autoStock && preferences.autoStock) issues.set(id,()=>t('未读取到保存记录，请核对批次余量。'))
    clearTimeout(shot?.expiry)
    pending.delete(id)
  }
  function ended() {
    const id = recorder.shotId
    if (serviceCycle || !id || !recorder.points.length) return
    const autoStock = preferences.autoStock && !gateway.demo
    const partial = recorder.partial || recorder.points.some(point=>point.gap)
    const pouring = recorder.points.some(point=>point.pouring)
    const expiry = setTimeout(()=>{missingRecord(id);draw()},45000)
    pending.set(id,{autoStock,preparation,partial,points:[{pouring}],interrupted,expiry})
    if (earlyRecord) {
      recorder.saved(earlyRecord)
      void saved(earlyRecord)
      earlyRecord = null
    }
  }
  function completed() {
    finished = recorder.shotId
    if (recapId()) book.autoReview()
  }
  async function saved(record) {
    const id = record?.id
    if (!id) return
    if (recorder.active && id===recorder.shotId) { earlyRecord = record; return }
    const shot = pending.get(id)
    if (!shot) return
    clearTimeout(shot.expiry)
    pending.delete(id)
    book.dial.bind(record,shot.preparation)
    if (id===recorder.shotId) {
      savedId = id
      savedDose = shotDose(record)
      if (recapId() && !completeTrace(recorder)) finished = ''
      book.savedRecord(record,!!recapId())
    }
    if (!shot.autoStock || !preferences.autoStock) return
    const workflow = record.workflow
    if (workflow?.profile?.beverage_type !== 'espresso') return
    if (!workflow.context?.beanBatchId) {
      if (savedId===id) stockMessage = ()=>t('未关联批次')
      return
    }
    const {measurements,...metadata} = record
    const reason = ()=>stockSkipReason(metadata,shot,shot.interrupted)
    if (reason()) { issues.set(id,reason); return }
    const machine = gateway.machineId
    try {
      const result = await deduct(gateway,record,true)
      if (machine!==gateway.machineId) return
      if (result==='disabled' || result==='remote') {
        const message = result==='disabled' ? ()=>t('自动扣库存已关闭，请核对余量。') : ()=>t('库存由另一台设备或另一款皮肤管理。')
        if (savedId===id) stockMessage = message
        else issues.set(id,message)
        update({autoStock:false})
        return
      }
      if (savedId!==id) return
      if (result==='dye') stockMessage = ()=>t('由 DYE2 管理')
      else stockMessage = ()=>result ? t('已扣库存') : t('此杯已扣库存')
    } catch (err) {
      if (gateway.machineId!==machine) return
      issues.set(id,err.localize || (()=>err.message))
      if (err.storageUnavailable) update({autoStock:false})
    } finally { draw() }
  }
  get('#recap').onclick = ()=>{
    if (!issues.size) {
      if (recapId()) return book.shot(recapId(),true,stockMessage?.())
      const panel = sheet('stock',t('本杯库存'))
      if (!panel) return
      append('p',stockMessage?.(),panel)
      button(panel,t('我的咖啡豆'),book.beans)
      if (savedId) button(panel,t('萃取详情'),()=>book.shot(savedId))
      return
    }
    const panel = sheet('stock',t('核对库存'))
    if (!panel) return
    if (recapId()) button(panel,t('萃取总结'),()=>book.shot(recapId(),true,stockMessage?.()))
    button(panel,t('我的咖啡豆'),book.beans)
    for (const [id,message] of issues) {
      append('p',message(),panel)
      button(panel,t('萃取详情')+' · '+id,()=>book.shot(id))
      button(panel,t('已核对'),()=>{issues.delete(id);close();draw()})
    }
  }
  get('#beans').onclick = book.beans
  for (const [index,choice] of [...get('#dayFeedback').querySelectorAll('button')].entries()) {
    choice.onclick = ()=>{
      const record = result()
      if (!record?.id || gateway.busy || gateway.canStop || !gateway.idle || get('.screen').dataset.daybreak!=='done') return
      if (index===2) get('#history').click()
      else void book.shot(record.id,true,stockMessage?.(),index)
    }
  }
  get('#shots').onclick = ()=>book.history()
  get('#ghost').onclick = ()=>{
    const panel = sheet('comparison',t('参考 · ')+shortName(ghost.title))
    if (!panel) return
    append('p',t('同色点线对应历史记录的压力、进水、杯流和液重。'),panel)
    book.comparison(panel,ghost.stats,current())
    button(panel,t('移除参考曲线'),()=>{ui.setGhost(null);close()})
  }
  get('#layout').onclick = ()=>{
    if (gateway.busy || gateway.dispensing || !openSheet('layouts',t('首页布局'))) return
    layoutChoices(get('#sheetBody'),options,saved=>{
      close()
      if (!saved) options.notice(t('浏览器存储不可用，更改仅在本次打开期间有效。'),true)
    })
  }
  get('#demo').onclick = demo
  for (const node of get('#tools').children) node.onclick = ()=>machinePanel(ui,node.dataset.command)
  const cup = get('#cup')
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const spacious = matchMedia('(min-width: 900px) and (min-height: 551px)')
  const landscape = matchMedia('(min-width: 600px) and (min-height: 456px) and (orientation: landscape)')
  const proHeader = matchMedia('(min-width: 760px) and (min-height: 456px)')
  const wideHeader = matchMedia('(min-width: 1100px)')
  const dialLandscape = matchMedia('(min-width: 600px) and (orientation: landscape)')
  for (const query of [spacious,landscape,proHeader,wideHeader,dialLandscape]) query.addEventListener('change',()=>draw())
  const shortcuts = get('#shortcuts')
  const workbar = get('#workbar')
  const devices = get('#devices')
  const statusTime = get('.status-time')
  const milestonesRow = get('#milestones')
  const chartFocus = get('#chartFocus')
  const top = get('.top')
  const stageHeader = get('.stage-times')
  const workflow = get('.workflow')
  const support = get('.support')
  const tune = get('#tune')
  const shotState = get('.shot-state')
  let chartOverride = null
  chartFocus.onclick = () => {
    chartOverride = chartFocus.getAttribute('aria-expanded') !== 'true'
    draw()
  }

  function arrangeHeader(view,editing,focused) {
    const professional = view.layout === 'pro'
    const replay = professional && !view.live && view.points.length > 0 && !editing && landscape.matches
    const shareReplay = replay && !focused && (!spacious.matches || shortcuts.classList.contains('unbound'))
    const headerRow = shareReplay ? shortcuts : workflow
    if (stageHeader.parentNode !== headerRow) headerRow.prepend(stageHeader)
    stageHeader.classList.toggle('replay',replay)
    shortcuts.classList.toggle('replay-bar',shareReplay)
    if (view.page) {
      shortcuts.toggleAttribute('hidden',view.page!=='idle')
      return
    }
    const liveHeader = view.live && !editing && !focused
    const showClock = liveHeader && proHeader.matches && professional
    const shareWorkbar = liveHeader && landscape.matches && view.layout === 'classic' && (Boolean(ghost) || gateway.demo)
    const telemetry = showClock || shareWorkbar
    const compactPro = professional && landscape.matches && !wideHeader.matches
    const minimal = view.layout === 'simple'
    const landscapeDials = minimal && dialLandscape.matches
    const shareFooter = landscapeDials && view.points.length > 0 && !view.hasChanges && !view.hasConflict && shotState.hidden
    const shareSupport = landscapeDials && !spacious.matches && view.live || compactPro && (view.live || replay)
    const deviceRow = shareSupport ? support : spacious.matches && !compactPro ? top : workbar
    if (devices.parentNode !== deviceRow) {
      if (deviceRow === top) chartFocus.before(devices)
      else deviceRow.append(devices)
    }
    if (showClock && shortcuts.parentNode !== top) (deviceRow === top ? devices : chartFocus).before(shortcuts)
    if (!showClock && shortcuts.parentNode === top) top.after(shortcuts)
    if (showClock && statusTime.parentNode !== shortcuts) shortcuts.prepend(statusTime)
    if (!showClock && statusTime.parentNode === shortcuts) get('#recipe').after(statusTime)
    let eventAnchor = workflow
    if (telemetry) eventAnchor = workbar
    else if (replay) eventAnchor = get('#draftCount')
    else if (shareFooter) eventAnchor = tune
    if (milestonesRow.parentNode !== eventAnchor.parentNode) eventAnchor.before(milestonesRow)
    shortcuts.classList.toggle('telemetry',telemetry)
    const stageEditor = editing && view.selected >= 0
    const hideBusy = gateway.dispensing && !telemetry && (!gateway.demo || professional)
    shortcuts.toggleAttribute('hidden',minimal && view.live || !ghost && (stageEditor || hideBusy))
  }
  let expanded = false
  cup.onclick = () => {
    expanded = !expanded
    draw()
  }
  const events = get('#events')
  events.replaceChildren()
  function renderEvents(view, ending, hidden) {
    const times = shotEvents(view.statsSummary)
    const [description,durations] = milestones(view.statsSummary,ending && view.layout !== 'simple',times)
    milestonesRow.toggleAttribute('hidden',hidden || (!description && !durations))
    const duration = get('#durations')
    put(duration,durations)
    const output = view.statsSummary.output
    const flowTime = language==='zh' ? '出液' : t('出液计时')
    attribute(duration,'data-compact',output == null ? '' : flowTime+' '+one(output)+'s')
    const compact = {first:t('滴≈'),main:t('主段'),peakTime:t('峰'),decline:t('降压段')}
    for (const [index,[time,label,key]] of times.entries()) {
      let node = events.children[index]
      if (!node) {
        node = button(events,'',()=>options.inspectEvent(Number(node.dataset.time)))
        append('small','',node)
        append('b','',node)
      }
      attribute(node,'data-event',key)
      attribute(node,'data-time',time)
      const selected = view.inspector && view.point.time === time
      attribute(node,'title',selected ? t('退出回看') : t('回看{event}',{event:label}))
      attribute(node,'aria-label',label+' '+one(time)+'s')
      attribute(node.firstElementChild,'data-compact',language==='zh' ? label : compact[key])
      attribute(node,'aria-pressed',selected)
      put(node.firstElementChild,label)
      put(node.lastElementChild,one(time)+'s')
    }
    while (events.children.length > times.length) events.lastElementChild.remove()
  }
  const big = get('#bigReadings')
  big.replaceChildren()
  function metric(key,unit,dial) {
    const row = append('div','',big,dial ? 'dial' : 'signal')
    row.dataset.metric = key
    const label = append('small','',row)
    const digits = append('span','',row,'digits')
    const value = append('strong','—',digits)
    append('span',unit,digits,'unit')
    const detail = append('span','',row,'detail')
    const trend = append('canvas','',row,'trend')
    trend.setAttribute('aria-hidden','true')
    const scale = dial ? append('canvas','',row,'graduations') : null
    scale?.setAttribute('aria-hidden','true')
    return {key,row,label,value,detail,trend,scale,reading:get('[data-read='+key+']')}
  }
  const meters = [
    metric('time','s',true),metric('weight','g',true),
    metric('pressure','bar',false),metric('outlet','g/s',false)
  ]
  const [timer,yieldMeter] = meters
  yieldMeter.row.setAttribute('role','group')
  const remaining = get('#remaining')

  function sizeMeters() {
    const {width,height} = big.getBoundingClientRect()
    const wide = width >= 400 && (height < 235 || window.innerHeight < 456 && width > height*2.35)
    const tall = width >= 320 && width < 560 && height >= width && window.innerHeight >= width*1.9
    const stacked = !wide && !tall && (width < 560 || height > width*.86)
    let diameter = Math.min(width*.49,stacked ? height*.61 : Math.min(height*.77,(height-82)*1.07))
    if (wide) diameter = Math.min(width*.335,height*1.05)
    if (tall) diameter = Math.min(width*.65,height*.49)
    big.classList.toggle('wide',wide)
    big.classList.toggle('tall',tall)
    big.classList.toggle('stacked',stacked)
    big.classList.toggle('compact',diameter < 200)
    big.classList.toggle('numbered',diameter >= 360)
    big.style.setProperty('--dial',Math.floor(Math.min(diameter,620))+'px')
  }

  function showLargeReadings() {
    for (const {value,reading} of meters) {
      const text = reading.textContent
      put(value,text)
      value.style.fontSize = text.length > 4 ? 4/text.length+'em' : ''
    }
  }

  let previousSample = null
  let dialFrame = 0

  function renderDials(view, reached) {
    const sample = view.live && !view.stale && !reducedMotion.matches ? view.point : null
    const prior = previousSample
    const time = view.statsSummary.duration
    const weight = view.netYield
    previousSample = sample ? {point:sample,weight} : null
    const consecutive = sample && prior && !sample.gap && prior.point === view.points[view.index-1] &&
      Number.isFinite(prior.weight) === Number.isFinite(weight)
    const duration = consecutive ? Math.min(90,(time-prior.point.time)*1000) : 0
    const rising = consecutive && weight > prior.weight && !reached
    const start = performance.now()
    function paint(now) {
      const fraction = duration > 0 && !reducedMotion.matches ? clamp((now-start)/duration,0,1) : 1
      const elapsed = fraction < 1 ? prior.point.time+(time-prior.point.time)*fraction : time
      const mass = rising && fraction < 1 ? prior.weight+(weight-prior.weight)*fraction : weight
      drawDial(timer.scale,view,'time',elapsed)
      drawDial(yieldMeter.scale,view,'weight',mass)
      dialFrame = fraction < 1 ? requestAnimationFrame(paint) : 0
    }
    paint(start)
  }

  function renderMeters(view) {
    const {first,peak,average} = view.statsSummary
    const preview = !view.live && !view.points.length && view.plan && !view.proposal
    const labels = [t('时间'),view.live ? t('液重') : get('#massLabel').textContent,t('压力'),t('杯流')]
    const drop = first == null ? '' : t('首滴≈')+' '+one(first)+' s'
    const goal = view.plan?.weight
    const measured = Number.isFinite(view.netYield)
    const reached = measured && reachedGoal(view.netYield,goal)
    const showStatus = measured && (goal > 0 || (!view.live && view.plan?.dose > 0))
    remaining.toggleAttribute('hidden',showStatus && !(view.live && view.hasChanges))
    const weightDetail = showStatus ? remaining.textContent : ''
    const details = [
      preview ? get('#planTime').textContent : drop,
      preview && goal > 0 ? get('#yield').textContent : weightDetail,
      peak == null ? '' : t('峰压')+' '+peak.toFixed(preferences.precision)+' bar',
      view.netYield == null || average == null ? '' : t('平均')+' '+average.toFixed(preferences.precision)+' g/s'
    ]
    sizeMeters()
    big.classList.toggle('has-shot',view.points.length > 1)
    timer.row.classList.toggle('has-drop',first != null)
    yieldMeter.row.classList.toggle('reached',reached)
    if (reached && !view.live) attribute(yieldMeter.row,'aria-label',t('达到目标液重'))
    else yieldMeter.row.removeAttribute('aria-label')
    showLargeReadings()
    for (const [i,meter] of meters.entries()) {
      put(meter.label,labels[i])
      put(meter.detail,details[i])
    }
    if (view.points.length > 1) {
      for (const meter of meters) drawTrend(meter.trend,view,meter.key)
    }
    renderDials(view,reached)
  }


  function render(view,editing) {
    const busy = gateway.dispensing || gateway.busy
    const screen = get('.screen')
    const aux = gateway.dispensing && !gateway.brewing
    const {layout} = view
    attribute(screen,'data-layout',layout)
    chartFocus.toggleAttribute('hidden',layout !== 'pro' || editing || aux)
    if (chartFocus.hidden || !view.live && chartOverride === false) chartOverride = null
    const autoFocus = preferences.focus && view.live && !editing
    const focused = chartOverride ?? autoFocus
    const chartExpanded = layout === 'pro' && focused
    screen.classList.toggle('chart-focus',chartExpanded)
    attribute(chartFocus,'aria-expanded',chartExpanded)
    const chartLabel = (chartExpanded ? t('缩小') : t('放大')) + ' · ' + t('图表曲线')
    attribute(chartFocus,'aria-label',chartLabel)
    attribute(chartFocus,'title',chartLabel)
    if (layout !== 'classic' || aux) expanded = false
    screen.classList.toggle('cup-expanded',expanded)
    attribute(cup,'aria-pressed',expanded)
    screen.classList.toggle('focused',autoFocus && focused)
    screen.classList.toggle('brewing',view.live)
    screen.classList.toggle('inspecting',view.inspector)
    const recap = get('#recap')
    recap.toggleAttribute('hidden',(!recapId() && !stockMessage && !issues.size) || editing || busy || gateway.canStop)
    if (recapId()) {
      const mass = view.points.length ? view.statsSummary.netWeight : current().netWeight
      put(recap,t('萃取总结')+' · '+(issues.size ? t('核对库存') : one(mass)+' g'))
    } else if (issues.size || stockMessage) put(recap,issues.size ? t('核对库存') : stockMessage())
    screen.classList.toggle('aux',aux)
    screen.classList.toggle('demoing',!!gateway.demo)
    get('#demoBadge').toggleAttribute('hidden',!gateway.demo)
    slots.toggleAttribute('hidden',editing || busy)
    get('.dock').classList.toggle('dispensing', gateway.canStop)
    get('#tools').toggleAttribute('hidden',editing || gateway.canStop)
    arrangeHeader(view,editing,focused)
    shortcuts.classList.toggle('solo',slots.hidden)
    get('#demo').toggleAttribute('hidden',!gateway.demo && gateway.fresh)
    put(get('#demo'),gateway.demo ? t('演示 · 退出') : t('离线演示'))
    get('#demo').toggleAttribute('disabled',busy)
    get('#dialIn').toggleAttribute('hidden',gateway.canStop || gateway.dispensing || editing)
    get('#dialIn').toggleAttribute('disabled',busy)
    get('#layout').toggleAttribute('hidden',gateway.canStop || gateway.dispensing)
    get('#layout').toggleAttribute('disabled',editing || busy || gateway.canStop)
    get('#ghost').toggleAttribute('hidden',!ghost)
    get('#ghost').toggleAttribute('disabled',busy)
    get('#beans').toggleAttribute('disabled',busy)
    get('#shots').toggleAttribute('disabled',busy)
    put(get('#layout'),t(layouts[preferences.layout]))
    attribute(get('#layout'),'aria-label',t('首页布局')+' · '+t(layouts[preferences.layout]))
    const coffee = options.draftContext().coffeeName
    get('#beans').classList.toggle('selected-bean', Boolean(coffee))
    put(get('#beans'), coffee || t('咖啡豆'))
    attribute(get('#beans'),'aria-label', coffee ? t('咖啡豆 · ') + coffee : t('咖啡豆'))
    renderMachine(gateway,preferences,get,put)
    renderEvents(view,view.points.length && !view.live,editing || aux)
    if (layout==='classic' && !aux) {
      const steps = view.plan?.profile?.steps
      const phase = view.point?.phase
      const hasStage = !view.stale && Boolean(steps?.[phase])
      screen.classList.toggle('cup-stage',hasStage)
      get('.cup-header').hidden = !hasStage
      const phaseLabel = view.live && !view.inspector ? get('#phaseStatus').textContent : stageName(steps?.[phase],view.plan?.profile?.beverage_type)
      put(get('#cupPhase'),hasStage ? phaseLabel : '')
      put(get('#cupStage'),hasStage ? String(phase+1).padStart(2,'0')+' / '+String(steps.length).padStart(2,'0') : '')
      const stopped = recorder.endedAt != null || gateway.sequence === 'stopping' || gateway.sequence === 'finished'
      renderCup(view,get,put,expanded,stopped,reducedMotion.matches)
    }
    if (dialFrame) {
      cancelAnimationFrame(dialFrame)
      dialFrame = 0
    }
    if (layout === 'simple' && !aux) renderMeters(view)
    else {
      previousSample = null
      remaining.removeAttribute('hidden')
    }
  }
  function translate() {
    curves.renderSlots()
    book.dial.status()
  }
  function bookmarks(restore) {
    const title = restore ? t('从 Decaid 恢复') : t('备份到 Decaid')
    const panel = sheet('bookmarks',title)
    if (!panel) return
    append('p',restore ? t('恢复会替换收藏和标记。新版备份也会恢复界面设置和参考曲线，自动扣库存需在本机重新开启。') : t('将界面设置、参考曲线、常用位、收藏、最近使用和最佳标记备份到 Decaid，覆盖上次备份。'),panel)
    submit(panel,title,async()=>{
      if (restore) {
        const data = await loadBookmarks(gateway)
        if (!panel.isConnected) return
        restoreBookmarks(data)
        curves.restore(data.library)
        book.restore(data.best)
        if (data.preferences) {
          ghost = null
          reference = data.reference || ''
          update(data.preferences)
          void loadReference()
        }
      } else {
        const data = {library:curves.snapshot(), best:book.snapshot(),preferences:{...preferences},reference:reference || null}
        if (!await saveBookmarks(gateway,data)) {
          if (!panel.isConnected) return
          const confirm = sheet('bookmarks',t('本机收藏为空'),t('确认覆盖备份'),async()=>{
            await saveBookmarks(gateway,data,true)
            options.notice(t('已备份到 Decaid。'))
          })
          if (confirm) append('p',t('本机没有常用曲线、收藏或最佳标记。继续会覆盖 Decaid 上的备份。换设备后，请取消并选择「从 Decaid 恢复」。'),confirm)
          return
        }
      }
      if (panel.isConnected) {
        close()
        options.notice(restore ? t('已恢复收藏和标记。') : t('已备份到 Decaid。'))
      }
    })
  }
  return {dial:book.dial,curves,render,showLargeReadings,translate,bookmarks,loadReference,resetShot,interruptStock,missingRecord,ended,completed,restored,result,saved,ghost:()=>ghost,checkCleanup:book.checkCleanup}
}
