import { analyze, readShots } from './analysis.js'
import { countLabel, t } from './i18n.js'
import { pretty, shortName } from './recipe.js'
import { reasons } from './session.js'
import { brewFacts, compareContext, confirmedFeedback, espressoProfile, grindChange, recipeKey, roastLevel, tastingLog } from './espresso.js'
import { dialWorkspace } from './dial.js'
import { alignedWindows, eligible, personOf, recommendation } from './memory.js'
import { spokenFields } from './dictation.js'

const join = parts=>parts.filter(Boolean).join(' · ')
const seconds = value=>Number.isFinite(value) ? pretty(value)+' s' : '—'
const roastLabels = ()=>({light:t('浅烘焙'),'medium-light':t('中浅烘焙'),medium:t('中度烘焙'),'medium-dark':t('中深烘焙'),dark:t('深烘焙')})
const tasteLabels = ()=>({repeat:t('满意，想复现'),adjust:t('还想调'),ok:t('还行')})
const speedLabels = ()=>({fast:t('偏快'),right:t('刚好'),slow:t('偏慢')})

function guide(facts,observation) {
  if (observation.excluded || !facts.usable) return t('已排除。保留原始记录，跳过调磨建议。')
  if (['apiStop','appStop','stoppingBackstop'].includes(facts.stop)) return t('先核对停机时机，再判断时间差。')
  if (facts.scaleIssue) return t('秤重异常')+' · '+t('待核对')
  if (facts.conflict) return t('段号和目标不一致，请核对原始曲线。')
  if (facts.family && facts.phaseStart==null) return t('主段证据不足，先对照时间和原始曲线。')
  if (facts.family==='adaptive') return t('先看加压末尾的进水，再看控流起点和压力响应。杯流由秤测量。')
  if (facts.family==='classic') return t('对照 9 bar 保压段的进水和杯流，再看压力能否跟上目标。')
  if (facts.family==='gentle') return t('先看 6 bar 保压时杯流是否已加快，再看降压走了多久。')
  if (facts.family==='overall') return t('先看 8.4 bar 保压。6 bar 是完整降压段的终点。')
  return t('此曲线使用通用读图。对照同一阶段的压力、进水和杯流。')
}

function nextStep(facts,observation) {
  if (!eligible(facts,observation) || personOf(observation)==='guest') return ''
  if (observation.taste==='repeat') return t('按喜欢的这杯复做，先保持刻度和转速。')
  return t('找同一包豆的满意杯对照。先核对粉量、刻度和转速。')
}

function settingLine(context,observation) {
  const grind = observation.grind || context.grinderSetting
  const rpm = observation.rpm || context.grinderRpm
  return join([observation.mill || context.grinderModel,grind!=null && grind!=='' && t('刻度 ')+grind,
    rpm && rpm+' rpm',((grind && !observation.grind) || (rpm && !observation.rpm)) && t('工作流读数待核对')])
}

function timing(facts) {
  return join([t('总时长')+' '+seconds(facts.duration),t('首滴≈')+seconds(facts.first),
    t('出液时长')+' '+seconds(facts.output),facts.stop ? t(reasons[facts.stop]) : t('停机原因未知')])
}

function reading(facts,observation) {
  const timingLine=timing(facts)
  const instruction=guide(facts,observation)
  const measured=facts.windows[0]
  if (!measured || !facts.usable || observation.excluded) return timingLine+'\n'+instruction
  const window=join([seconds(measured.from)+' – '+seconds(measured.to),t('压力')+' '+pretty(measured.pressure)+' bar',
    t('进水')+' '+pretty(measured.inlet)+' mL/s',t('杯流')+' '+pretty(measured.outlet)+' g/s'])
  return [timingLine,instruction,window,nextStep(facts,observation)].filter(Boolean).join('\n')
}

function chatContext(facts,observations,match) {
  const excluded=facts.some((f,i)=>!f.usable || f.scaleIssue || f.conflict || observations[i].excluded)
  const shots=excluded ? [] : facts.map((f,i)=>({...f,feedback:confirmedFeedback(observations[i])}))
  if (shots.length===2) shots[1].comparedWithA=match
  const answer=facts.map((f,i)=>reading(f,observations[i])).join('\n\n')
  return {shots,answer}
}

function displayWindow(ui,container,window,inspect) {
  const {append,button}=ui
  const cell=append('div','',container,'brew-window')
  const start=seconds(window.from)+' – '+seconds(window.to)
  const head=button(cell,start,()=>inspect(window.from))
  head.disabled=!inspect
  const readings=append('div','',cell,'brew-values')
  for (const [key,label,unit] of [['pressure',t('压力'),'bar'],['inlet',t('进水'),'mL/s'],['outlet',t('杯流'),'g/s']]) {
    const item=append('span','',readings)
    append('small',label+' '+unit,item)
    append('strong',pretty(window[key]),item).style.color='var(--'+key+')'
  }
  const flow=window.pump==='flow'
  const sensor=window.sensor==='coffee'?t('冲煮头实测'):t('混水实测')
  append('small',join([t('第 {n} 段',{n:window.phase+1}),t('平均'),window.count+' / '+window.scaleCount+' '+t('机器 / 秤采样'),
    (flow?t('目标流量'):t('目标压力'))+' '+pretty(window.target)+(flow?' mL/s':' bar'),
    window.limit>0 && (flow?t('压力上限'):t('进水上限'))+' '+pretty(window.limit)+(flow?' bar':' mL/s'),
    window.nearLimit && t('接近上限')]),cell)
  append('small',join([window.sensor && sensor+' '+pretty(window.temperature)+' °C',window.sensor && t('目标')+' '+pretty(window.targetTemp)+' °C',
    t('配方设温')+' '+pretty(window.setting)+' °C']),cell)
}

function reviewCard(ui,container,shot,facts,observation,inspect,roast) {
  const {append,button}=ui
  const heading = join([shortName(shot.title),observation.bag,roastLabels()[roastLevel(observation.roast || roast)] || roast,
    tasteLabels()[observation.taste],speedLabels()[observation.speed]])
  if (heading) append('h3',heading,container)
  append('strong',timing(facts),container)
  append('small',settingLine(shot.plan.context,observation),container)
  if (facts.dose) append('small',(facts.measuredDose?t('实称粉量'):t('配方粉量'))+' '+pretty(facts.dose)+' g',container)
  append('p',guide(facts,observation),container)
  if (facts.inferred) append('small',t('旧记录按运行目标推断分段。'),container)
  if (facts.incomplete) append('small',t('仅记录接入后的片段。'),container)
  const actions=append('div','',container,'filters')
  if (inspect) {
    const markers = [[facts.first,t('首滴')],[facts.phaseStart,facts.family==='adaptive'?t('控流段'):t('控压段')],[facts.decline?.start,t('降压')]]
    for (const [time,label] of markers) if (time!=null) button(actions,label+' · '+seconds(time),()=>inspect(time))
  }
  if (facts.transition) {
    const {inlet,target}=facts.transition
    append('p',t('加压末进水 {inlet} → 控流起点目标 {target} mL/s',{inlet:pretty(inlet),target:pretty(target)}),container)
    append('small',t('控流段')+' '+seconds(facts.duration-facts.phaseStart),container)
  }
  if (facts.family==='gentle' || facts.family==='overall') {
    const drop=facts.decline
    append('p',drop ? join([t('降压')+' '+seconds(drop.seconds),t('目标压力')+' '+pretty(drop.target)+' bar',t('压力')+' '+pretty(drop.pressure)+' bar']) : t('未确认进入降压段。'),container)
  }
  const windows=append('div','',container,'brew-windows')
  for (const window of facts.windows) displayWindow(ui,windows,window,inspect)
  const [first,last]=facts.windows
  if (last && first.phase===last.phase) {
    append('p',join([t('段内变化'),traceDelta(first,last)]),container)
  }
  if (!facts.windows.length && facts.phaseStart!=null) append('small',t('连续采样不足。'),container)
  const next=nextStep(facts,observation)
  if (next) append('p',next,container,'brew-next')
}

function selectField(ui,parent,label,choices) {
  const row=ui.append('label','',parent,'form-row')
  ui.append('span',label,row)
  const field=ui.append('select','',row,'entry')
  ui.append('option','—',field).value=''
  for (const [key,text] of Object.entries(choices)) ui.append('option',text,field).value=key
  return field
}

function observationForm(ui,panel,container,shot,log,onSave) {
  const {append,button,field}=ui
  const {record,plan}=shot
  let previous=log.read(record)
  const form=append('section','',container,'brew-editor')
  append('h3',t('本机补记'),form)
  const context=settingLine(plan.context,{})
  if (context) append('small',context,form)
  const text=field(form,t('用输入法麦克风听写或打字'),previous.text,'textarea')
  text.classList.add('voice-note')
  text.maxLength=2000
  const inputs={text}
  const tools=append('div','',form,'filters')
  const fields=append('div','',form,'brew-fields')
  const message=append('p','',form)
  message.setAttribute('role','status')
  for (const [key,label] of [['grind',t('研磨刻度')],['rpm',t('转速')+' · rpm'],['mill',t('磨豆机、刀盘与校零版本')],['bag',t('豆袋名')]]) {
    const input=field(fields,label,previous[key])
    if (key==='bag' && plan.context.beanBatchId) input.parentElement.hidden=true
    input.maxLength=key==='rpm'?5:80
    if (key==='rpm') input.inputMode='numeric'
    inputs[key]=input
  }
  const selects=[['direction',t('调细方向'),{smaller:t('数字变小'),larger:t('数字变大')}],['roast',t('烘焙程度'),roastLabels()],
    ['speed',t('流速感受'),speedLabels()],['taste',t('口感反馈'),tasteLabels()],['excluded',t('排除原因'),{failed:t('操作中断'),scale:t('秤重异常'),test:t('测试萃取')}]]
  for (const [key,label,choices] of selects) {
    const input=selectField(ui,fields,label,choices)
    input.value=previous[key] || ''
    inputs[key]=input
  }
  if (previous.millKey) {
    inputs.mill.readOnly=true
    inputs.direction.disabled=true
    if (previous.millKind==='hand') inputs.rpm.parentElement.hidden=true
  }
  for (const [key,input] of Object.entries(inputs)) input.dataset.observation=key
  ui.protectForm(form,'observation:'+record.id,Object.values(inputs),JSON.stringify([record.updatedAt,previous]))
  const manual=new Set(Object.keys(inputs).filter(key=>inputs[key].value))
  const remember=panel.remember
  const discard=panel.discard
  panel.remember=()=>{
    const edited=form.remember()
    return remember() || edited
  }
  panel.discard=()=>{form.discard();discard()}
  let before,extractedText=null,priorExtraction
  const capture=()=>Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value]))
  function apply(values) {
    for (const [key,value] of Object.entries(values)) if (inputs[key]) inputs[key].value=value
    form.remember()
  }
  button(tools,t('提取信息'),()=>{
    if (!form.isConnected) return
    const values=spokenFields(text.value)
    if (previous.millKind==='hand') delete values.rpm
    for (const [key,input] of Object.entries(inputs)) {
      if (manual.has(key)) delete values[key]
      else if (input.value && key!=='text') values[key] ??= ''
    }
    if (!Object.keys(values).length && !priorExtraction) {
      message.textContent=t('请手动核对本杯读数。')
      return
    }
    before=priorExtraction || capture()
    priorExtraction=null
    extractedText=text.value
    apply(values)
    undo.hidden=false
    message.textContent=t('核对提取的内容，再保存本机补记。')
  })
  const undo=button(tools,t('撤销提取'),()=>{
    apply(before)
    extractedText=text.value
    undo.hidden=true
    message.textContent=''
  })
  undo.hidden=true
  function edited(event) {
    const key=event.target.dataset.observation
    if (!key) return
    if (key==='text' && extractedText!=null && text.value!==extractedText) {
      priorExtraction=capture()
      for (const name of Object.keys(inputs)) {
        if (name!=='text' && !manual.has(name)) inputs[name].value=''
      }
      extractedText=null
      form.remember()
      message.textContent=''
    }
    if (priorExtraction) priorExtraction[key]=event.target.value
    if (event.target.value) manual.add(key)
    else manual.delete(key)
    undo.hidden=true
  }
  form.addEventListener('input',edited)
  form.addEventListener('change',edited)
  button(form,t('保存本机补记'),()=>{
    if (inputs.rpm.value && (!/^\d{1,5}$/.test(inputs.rpm.value) || +inputs.rpm.value===0)) {
      message.textContent=t('请手动核对本杯读数。')
      inputs.rpm.focus()
      return
    }
    try {
      const persisted=log.save(record,{...previous,...capture()},previous)
      previous=log.read(record)
      extractedText=priorExtraction=null
      for (const key of Object.keys(previous)) manual.add(key)
      form.savedLocally(JSON.stringify([record.updatedAt,previous]))
      undo.hidden=true
      message.textContent=persisted?t('已保存到本机。'):t('仅本次打开有效。')
      onSave()
    } catch (error) { message.textContent=error.message }
  },'emphasis')
  return text
}

function isFavorite(earlier,current) {
  return current.drinker!=='guest' && earlier.drinker===current.drinker && earlier.equipment===current.equipment && earlier.machine===current.machine &&
    earlier.included && current.included && !earlier.facts.conflict && !current.facts.conflict &&
    earlier.timestamp<current.timestamp && earlier.observation.taste==='repeat' &&
    !!earlier.batch && earlier.batch===current.batch && !!earlier.recipe && earlier.recipe===current.recipe
}

function chartRows(ui,panel,state,back,openShot,compare,summaryFor) {
  const {append,button}=ui
  const {rows,picked}=state
  const filters=append('div','',panel,'brew-fields')
  const profiles=new Map()
  const roasts=new Map(Object.entries(roastLabels()))
  const batches=new Map()
  for (const row of rows) {
    if (row.profile) profiles.set(row.profile,row.title)
    if (row.roast && !roasts.has(row.roast)) roasts.set(row.roast,row.roast)
    if (row.batch) batches.set(row.batch,row.name)
  }
  const counts=new Map()
  for (const title of profiles.values()) counts.set(title,(counts.get(title) || 0)+1)
  for (const [key,title] of profiles) {
    if (counts.get(title)>1 && title!==key) profiles.set(key,title+' · '+key)
  }
  const profile=selectField(ui,filters,t('曲线名称'),Object.fromEntries(profiles))
  const roast=selectField(ui,filters,t('烘焙程度'),Object.fromEntries(roasts))
  const batch=selectField(ui,filters,t('豆批次'),Object.fromEntries(batches))
  if (profiles.has(state.profile)) profile.value=state.profile
  if (roasts.has(state.roast)) roast.value=state.roast
  if (batches.has(state.batch)) batch.value=state.batch
  const summary=append('p','',panel)
  const actions=append('div','',panel,'filters')
  let pending,favorite,latest
  const pair=button(actions,t('两杯对比'),()=>compareRows([...picked]))
  const favoritePair=button(actions,t('对比同批满意杯'),()=>compareRows([favorite,latest],true))
  async function compareRows(entries,automatic=false) {
    if (pending || !entries[0] || !entries[1] || !panel.isConnected || ui.gateway.canStop || document.hidden) return
    pending=new AbortController()
    const {signal}=pending
    pair.disabled=favoritePair.disabled=true
    const shots=[]
    const active=()=>panel.isConnected && !signal.aborted && !ui.gateway.canStop && !document.hidden
    try {
      await readShots(ui.gateway,entries.map(row=>row.id),active,(record,i)=>{
        if (record) shots[i]=analyze(record)
      },signal)
      if (!active()) return
      const fresh=shots.map(summaryFor)
      const changed=entries.some((row,i)=>!fresh[i]?.included || fresh[i].timestamp!==row.timestamp ||
        fresh[i].batch!==row.batch || fresh[i].recipe!==row.recipe || fresh[i].drinker!==row.drinker || fresh[i].equipment!==row.equipment)
      if (changed || automatic && !isFavorite(fresh[0],fresh[1])) throw Error(t('记录已更新，请重新打开。'))
      for (const [i,row] of entries.entries()) Object.assign(row,fresh[i])
      compare(shots[0],shots[1],()=>back())
    } catch (error) { if (active()) ui.error(panel,error) }
    finally { if (active()) refresh() }
  }
  const chart=append('div','',panel,'brew-history')
  const pages=append('div','',panel,'filters')
  const picks=new Map()
  function refresh() {
    pending?.abort()
    pending=null
    for (const [row,node] of picks) {
      const index=[...picked].indexOf(row)
      node.textContent=index<0?t('选择对比'):index===0?'A':'B'
      node.setAttribute('aria-pressed',index>=0)
    }
    pair.disabled=picked.size!==2
    favoritePair.hidden=!favorite
    favoritePair.disabled=!favorite
  }
  panel.dispose=()=>pending?.abort()
  panel.interrupt=refresh
  function render(offset=0) {
    chart.replaceChildren()
    pages.replaceChildren()
    picks.clear()
    const filtered=rows.filter(row=>(!profile.value || profile.value===row.profile) &&
      (!roast.value || roast.value===row.roast) && (!batch.value || batch.value===row.batch))
    const valid=filtered.filter(row=>row.included)
    for (const row of picked) if (!valid.includes(row)) picked.delete(row)
    const average=valid.length ? valid.reduce((sum,row)=>sum+row.facts.duration,0)/valid.length : null
    const maximum=valid.reduce((max,row)=>Math.max(max,row.facts.duration),1)
    summary.textContent=join([countLabel(valid.length,'杯')+' / '+countLabel(filtered.length,'杯'),t('平均')+' '+seconds(average),t('首滴')+' → '+t('出液时长')])
    latest=valid[valid.length-1]
    favorite=null
    for (let i=valid.length-2;i>=0;i--) {
      if (!isFavorite(valid[i],latest)) continue
      favorite=valid[i]
      break
    }
    const size=40
    offset=Math.min(offset,Math.max(0,Math.floor((filtered.length-1)/size)*size))
    Object.assign(state,{profile:profile.value,roast:roast.value,batch:batch.value,offset})
    for (const row of filtered.slice(offset,offset+size)) {
      const {id,facts,observation}=row
      const line=append('div','',chart,'brew-row')
      const view=button(line,'',()=>openShot(id,false,'',null,back),'brew-open')
      append('strong',join([seconds(facts.duration),profiles.get(row.profile) || row.title,!row.included && t('已排除')]),view)
      append('small',join([row.date,row.name,roasts.get(row.roast),row.setting,tasteLabels()[observation.taste],speedLabels()[observation.speed]]),view)
      if (row.included) {
        const bar=append('span','',view,'brew-bar')
        bar.style.width=facts.duration/maximum*100+'%'
        if (facts.first!=null) {
          const soak=append('span','',bar)
          soak.style.width=facts.first/facts.duration*100+'%'
          bar.classList.add('with-scale')
        }
        append('small',join([t('首滴≈')+seconds(facts.first),t('出液时长')+' '+seconds(facts.output)]),view)
      }
      const select=button(line,'',()=>{
        if (!picked.delete(row)) {
          if (picked.size===2) picked.delete(picked.values().next().value)
          picked.add(row)
        }
        refresh()
      })
      select.disabled=!row.included
      picks.set(row,select)
    }
    if (filtered.length>size) {
      button(pages,t('上一页'),()=>render(offset-size)).disabled=offset===0
      append('span',(offset+1)+'–'+Math.min(offset+size,filtered.length)+' / '+filtered.length,pages)
      button(pages,t('下一页'),()=>render(offset+size)).disabled=offset+size>=filtered.length
    }
    refresh()
    if (filtered.length>size) actions.scrollIntoView({block:'start'})
  }
  filters.addEventListener('change',()=>{picked.clear();render()})
  render(state.offset)
}

function traceDelta(a,b) {
  const change=(key,unit,label)=>{
    if (a[key]==null || b[key]==null) return ''
    const delta=b[key]-a[key]
    return label+' '+(delta>0?'+' : '')+pretty(delta)+' '+unit
  }
  return join([change('pressure','bar',t('压力')),change('inlet','mL/s',t('进水')),change('outlet','g/s',t('杯流')),
    a.sensor===b.sensor && change('temperature','°C',a.sensor==='coffee'?t('冲煮头实测'):t('混水实测'))])
}

function panelAssistant(ui,panel) {
  let instance,opening=0
  function stop() {
    opening++
    instance?.close()
  }
  const {dispose,interrupt}=panel
  panel.dispose=()=>{
    stop()
    dispose?.()
  }
  panel.interrupt=()=>{
    interrupt?.()
    opening++
    instance?.interrupt()
  }
  async function chat(container,context) {
    const request=++opening
    try {
      const {assistant}=await import('./assistant.js')
      if (request!==opening || !panel.isConnected || document.hidden || ui.gateway.canStop) return
      instance ??= assistant(ui)
      instance.chat(container,context)
    } catch (error) { ui.error(panel,error) }
  }
  function refresh(context) {
    opening++
    instance?.refresh(context)
  }
  return {chat,refresh}
}

export function shotCoach(ui,date,openShot,compare) {
  const {append,button,gateway,recorder,preferences}=ui
  const log=tastingLog(gateway)
  const dial=dialWorkspace(ui,log,date,openShot,compare,{guide,traceDelta,roastLabels,dashboard,dialChat})
  function dialChat(panel,container,{current,reference}) {
    const assistant=panelAssistant(ui,panel)
    const rows=reference ? [reference,current] : [current]
    return ()=>{
      const notes=rows.map(row=>log.read(row.record))
      const match=reference && compareContext(reference.shot,current.shot,...notes)
      assistant.chat(container,chatContext(rows.map(row=>row.facts),notes,match))
    }
  }
  const cache=new WeakMap()
  let saved,ready
  function resetReview() {
    saved=ready=null
    dial.latest(null)
  }
  function autoReview() {
    if (!preferences.autoReview || !saved || ready || recorder.active || recorder.shotId!==saved.id || document.hidden) return
    const record=saved
    queueMicrotask(()=>{
      if (record!==saved || ready || recorder.active || gateway.canStop || document.hidden) return
      ready=brewFacts(analyze(record,recorder))
      dial.latest(record,ready)
    })
  }
  function savedRecord(record,complete) {
    if (!preferences.autoReview || recorder.shotId!==record.id) return
    const {measurements,...metadata}=record
    saved=metadata
    if (!complete) dial.latest(metadata,null)
    if (complete) autoReview()
  }
  function factsFor(shot) {
    if (!cache.has(shot)) cache.set(shot,brewFacts(shot))
    return cache.get(shot)
  }
  function attach(panel,actions,shot,batch,recap) {
    if (!espressoProfile(shot.plan.profile)) return
    const assistant=panelAssistant(ui,panel)
    const {record}=shot
    const controls=append('div','',panel,'filters brew-tools')
    const review=append('section','',panel,'brew-review')
    const editor=append('div','',panel)
    const conversation=append('section','',panel)
    actions.before(controls,review,editor,conversation)
    editor.hidden=review.hidden=true
    const current=recap && ready && saved.id===record.id && saved.updatedAt===record.updatedAt &&
      ready.duration===shot.stats.duration && ready.weight===shot.stats.netWeight
    if (current) cache.set(shot,ready)
    function inspect(time) {
      panel.redraw?.(time)
      panel.querySelector('.shot-chart')?.scrollIntoView({block:'start'})
    }
    const context=()=>chatContext([factsFor(shot)],[log.read(record)])
    function display() {
      review.hidden=false
      review.replaceChildren()
      reviewCard(ui,review,shot,factsFor(shot),log.read(record),inspect,batch?.roastLevel)
      button(review,t('对话助手'),()=>assistant.chat(conversation,context()))
    }
    button(controls,t('AI 咖啡师'),()=>{
      display()
      review.scrollIntoView({block:'nearest'})
    })
    button(controls,t('本杯复盘'),()=>dial.show('review',record.id))
    let note
    button(controls,t('补记'),()=>{
      editor.hidden=false
      note ??= observationForm(ui,panel,editor,shot,log,()=>{
        dial.status()
        assistant.refresh(context())
        if (!review.hidden) display()
      })
      note.focus()
      note.scrollIntoView({block:'center'})
    })
    if (recap && preferences.autoReview) display()
  }

  function phaseOffsets(shots) {
    const [a,b]=shots.map(factsFor)
    if (!a.family || a.family!==b.family || a.phaseStart==null || b.phaseStart==null) return null
    return [a.phaseStart,b.phaseStart]
  }

  function pair(panel,shots) {
    const assistant=panelAssistant(ui,panel)
    const facts=shots.map(factsFor)
    const observations=shots.map(shot=>log.read(shot.record))
    const [a,b]=shots
    const [left,right]=observations
    const comparison=append('section','',panel,'brew-review')
    const usable=facts.every((f,i)=>eligible(f,observations[i]))
    const match=compareContext(a,b,left,right)
    const grind=usable && grindChange(a,b,left,right)
    append('h3',join([match.sameBatch?t('同一批豆'):t('批次不同或待核对'),match.sameRecipe?t('相同分段'):t('配方版本不同或待核对'),
      grind && (grind==='finer'?t('调细'):t('调粗'))]),comparison)
    if (usable) {
      const delta=(key,label)=>{
        if (facts.some(f=>f[key]==null)) return ''
        const difference=facts[1][key]-facts[0][key]
        return label+' '+(difference>0?'+':'')+seconds(difference)
      }
      append('strong',join(['B − A',delta('duration',t('总时长')),delta('first',t('首滴')),delta('output',t('出液时长'))]),comparison)
      const [from,to]=facts.map(f=>f.windows[0])
      if (match.sameRecipe && alignedWindows(...facts)) {
        append('p',join([t('主段对齐')+' · B − A',traceDelta(from,to)]),comparison)
        const [prior,current]=shots.map((shot,i)=>({shot,record:shot.record,facts:facts[i],note:observations[i]}))
        const trial=recommendation(current,prior)
        if (trial.setting && Date.parse(a.record.timestamp)<Date.parse(b.record.timestamp)) {
          const tip=trial.action==='finer'?t('若同批同配方反复偏快且想改善口感，试着只调细一小格。'):t('若同批同配方反复偏慢且想改善口感，试着只调粗一小格。')
          append('p',tip,comparison,'brew-next')
        }
      }
    }
    for (const [i,shot] of shots.entries()) {
      const card=append('details','',comparison)
      append('summary',join([i?'B':'A',seconds(facts[i].duration),settingLine(shot.plan.context,observations[i])]),card)
      const inspect=panel.inspectPhase && (time=>panel.inspectPhase(i,time))
      reviewCard(ui,card,shot,facts[i],observations[i],inspect)
      const notes=shot.record.annotations?.espressoNotes ?? shot.record.shotNotes
      if (notes) append('p',notes,card)
      if (observations[i].text) append('p',observations[i].text,card)
    }
    button(comparison,t('对话助手'),()=>assistant.chat(conversation,chatContext(facts,observations,match)))
    const conversation=append('section','',panel)
  }

  function summaryFor(shot) {
    const {record,plan}=shot
    const facts=factsFor(shot)
    const observation=log.read(record)
    const {beanBatchId:batchId,coffeeName}=plan.context
    const batch=batchId ? 'id:'+batchId : observation.bag ? 'bag:'+observation.bag : ''
    return {id:record.id,profile:shot.title,title:shortName(shot.title),timestamp:Date.parse(record.timestamp),date:date(record.timestamp),
      facts,batchId,batch,coffee:batchId ? coffeeName : observation.bag,setting:settingLine(plan.context,observation),
      drinker:personOf(observation),machine:record.workflow?.machine?.serialNumber,
      equipment:observation.millKey || observation.mill || JSON.stringify([plan.context.grinderId,plan.context.grinderBurrs]),
      observation:confirmedFeedback(observation),included:eligible(facts,observation),recipe:recipeKey(shot)}
  }

  async function dashboard(ids,back,selected=false,state,backLabel) {
    const panel=ui.sheet('brewHistory',t('分析中心'))
    if (!panel) return
    button(panel,backLabel || (selected?t('返回选择'):t('返回历史')),back)
    const wait=append('p','',panel)
    const scope=selected?t('已选 {n} 杯',{n:ids.length}):t('本页 {n} 杯',{n:ids.length})
    wait.textContent=scope
    if (!state) {
      const controller=new AbortController()
      const {signal}=controller
      const active=()=>!signal.aborted && panel.isConnected && !gateway.canStop && !document.hidden
      panel.dispose=()=>controller.abort()
      panel.interrupt=()=>{
        if (signal.aborted) return
        controller.abort()
        wait.replaceChildren()
        button(wait,t('重新读取'),()=>dashboard(ids,back,selected,null,backLabel))
      }
      state={rows:[],batches:new Map(),picked:new Set()}
      let loaded=0
      try {
        await readShots(gateway,ids,active,record=>{
          wait.textContent=join([scope,t('读取中…')+' '+(++loaded)+' / '+ids.length])
          if (record) state.rows.push(summaryFor(analyze(record)))
        },signal)
        if (!active()) return
        if (state.rows.some(row=>row.batchId)) {
          const list=await gateway.request('bean-batches','GET',undefined,5000,signal).catch(()=>[])
          if (!active()) return
          if (Array.isArray(list)) for (const batch of list) state.batches.set(batch.id,batch)
        }
      } catch (error) {
        if (active()) ui.error(panel,error)
        return
      }
      wait.textContent=scope
    }
    const {rows,batches}=state
    for (const row of rows) {
      const info=batches.get(row.batchId)
      row.roast=row.observation.roast || roastLevel(info?.roastLevel) || String(info?.roastLevel || '').trim()
      row.name=row.batchId ? join([row.coffee,info?.roastDate?.slice(0,10),String(row.batchId).slice(-6)]) : row.coffee
    }
    if (rows.length<ids.length) append('p',t('部分记录读取失败，请返回选择后重试。'),panel)
    rows.sort((a,b)=>a.timestamp-b.timestamp)
    function resume(shot,batch) {
      if (shot) {
        const row=rows.find(item=>item.id===shot.record.id)
        if (row) Object.assign(row,summaryFor(shot))
        if (batch?.id) batches.set(batch.id,batch)
      }
      dashboard(ids,back,selected,state,backLabel)
    }
    chartRows(ui,panel,state,resume,openShot,compare,summaryFor)
  }
  function remove(id) {
    log.remove(id)
    dial.forget(id)
    if (saved?.id===id) resetReview()
  }
  const markedForRepeat=record=>log.read(record).taste==='repeat'
  return {dial,attach,pair,phaseOffsets,dashboard,resetReview,autoReview,savedRecord,remove,markedForRepeat}
}
