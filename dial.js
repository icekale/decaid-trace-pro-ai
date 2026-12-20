import { t } from './i18n.js'
import { pretty, shortName } from './recipe.js'
import { alignedWindows, dialMemory, dialHistory, eligible, matchesWorkflow, millIdentity, millLabel, nextSetting, personOf, planKey, plannedMill, recommendation, snapshot, validRpm } from './memory.js'
import { espressoProfile } from './espresso.js'
import { graph } from './reports.js'
import { spokenFields } from './dictation.js'

const join=parts=>parts.filter(Boolean).join(' · ')
const seconds=value=>value==null?'—':pretty(value)+' s'
const personName=person=>person.name || (person.id==='guest'?t('客人'):t('我自己'))
const speeds=()=>({fast:t('偏快'),right:t('刚好'),slow:t('偏慢')})
const tastes=()=>({repeat:t('满意，想复现'),ok:t('还行'),adjust:t('还想调')})
const results=()=>({better:t('更喜欢'),same:t('差不多'),worse:t('更差')})
const exclusions=()=>({failed:t('操作中断'),scale:t('秤重异常'),test:t('测试萃取')})
const direction=()=>({smaller:t('数字变小'),larger:t('数字变大')})
const kinds=()=>({variable:t('可调速电磨'),fixed:t('定速电磨'),hand:t('手摇磨')})
const grindText=value=>value && t('刻度 ')+value
const rpmText=value=>value && value+' rpm'
const tabLabels=()=>({prepare:t('调豆准备'),review:t('本杯复盘'),memory:t('个人记忆'),grinders:t('磨豆机')})

export function dialWorkspace(ui,log,date,openShot,compare,{guide,traceDelta,roastLabels,dashboard,dialChat}) {
  const {gateway,append,button,field}=ui
  const memory=dialMemory(gateway)
  const launcher=ui.get?.('#dialIn')
  let last
  function status() {
    if (!launcher) return
    const state=memory.current()
    const mill=plannedMill(gateway.workflow,state)
    const note=last && log.read(last.record)
    const focused=note && matchesWorkflow(last.record,note,gateway.workflow,state)
    const feedback=focused && join([tastes()[note.taste],speeds()[note.speed]])
    const detail=focused && (note.excluded || last.facts && !eligible(last.facts,note) ? t('待核对') : feedback || seconds(last.facts?.duration))
    const value=state.person.id!=='self' ? personName(state.person) : ''
    const name=join([t('AI 调豆'),value,detail || grindText(mill?.setting)])
    ui.put(launcher,name)
    launcher.title=join([name,mill && millLabel(mill),focused && note.next])
  }
  function latest(record,facts) {
    if (!espressoProfile(record?.workflow?.profile)) record=null
    const {measurements,...metadata}=record || {}
    last=record ? {record:metadata,facts} : null
    status()
  }
  function capture() {
    const state=memory.current()
    return snapshot({...state,mill:plannedMill(gateway.workflow,state)})
  }
  function bind(record,plan) {
    if (!plan || !espressoProfile(record.workflow?.profile) || Object.keys(log.read(record)).length) return
    if (plan.drinker==='self' && !plan.millKey && !plan.bag) return
    const values={...plan}
    if (record.workflow?.context?.beanBatchId) delete values.bag
    try {
      if (!log.save(record,values,{}) && !gateway.demo) ui.notice(t('仅本次打开有效。'),true)
    } catch (error) { ui.notice(error.message,true) }
  }
  function show(tab='prepare',id='',limit=100) {
    if (ui.recorder.active || gateway.canStop) return
    const panel=ui.sheet('dial','Trace Pro AI')
    if (!panel) return
    panel.classList.add('dial-workspace')
    const state=memory.current()
    const {person,mills,people}=state
    const workflow=gateway.workflow
    const mill=plannedMill(workflow,state)
    if (tab==='review' && !id && last && personOf(log.read(last.record))===person.id) id=last.record.id
    const controller=new AbortController()
    const {signal}=controller
    const current=()=>panel.isConnected && !signal.aborted && !gateway.canStop && !ui.recorder.active && !document.hidden
    const open=(key,shotId='')=>show(key,shotId,limit)
    const nav=append('div','',panel,'dial-nav')
    const tabs=append('div','',nav,'filters')
    for (const [key,label] of Object.entries(tabLabels())) {
      const control=action(tabs,key,label,()=>open(key))
      control.setAttribute('aria-pressed',tab===key)
    }
    const analytics=action(tabs,'analysis',t('分析中心'),()=>{
      const ids=index.rows.slice(0,100).map(row=>row.record.id)
      dashboard(ids,()=>open(tab,id),false,null,t('AI 调豆'))
    })
    let index
    analytics.disabled=true
    const user=select(nav,'person',t('饮用者'),people.map(item=>[item.id,personName(item)]),person.id)
    user.onchange=()=>commit(()=>memory.selectPerson(user.value),'prepare')
    const context=append('div','',panel,'dial-context')
    const ctx=workflow?.context || {}
    append('strong',shortName(workflow?.profile?.title || '') || t('请先读取当前配方。'),context)
    append('span',join([ctx.coffeeName || (!ctx.beanBatchId && person.bag),ctx.targetDoseWeight && ctx.targetDoseWeight+' g',
      person.goal,state.temporary && t('仅本次打开有效。')]),context)
    const area=append('div','',panel,'dial-layout')
    const left=append('section','',area,'dial-card')
    const right=append('section','',area,'dial-card dial-evidence')
    const message=append('p','',panel,'dial-message')
    message.setAttribute('role','status')
    panel.dispose=()=>controller.abort()
    panel.interrupt=()=>{
      if (signal.aborted) return
      panel.remember?.()
      controller.abort()
      analytics.disabled=true
      user.disabled=true
      message.textContent=''
      area.replaceChildren()
      action(area,'reload',t('重新读取'),()=>open(tab,id))
    }
    function mark(node,key) {
      node.dataset.dial=key
      return node
    }
    function action(parent,key,label,run,style='') {
      return mark(button(parent,label,run,style),key)
    }
    function input(parent,key,label,value,mode='text') {
      const node=mark(field(parent,label,value,mode==='textarea'?'textarea':'text'),key)
      node.maxLength=mode==='textarea'?2000:80
      if (mode==='decimal' || mode==='numeric') node.inputMode=mode
      return node
    }
    function select(parent,key,label,values,value) {
      const row=append('label','',parent,'form-row')
      append('span',label,row)
      const node=mark(append('select','',row,'entry'),key)
      for (const [id,name] of values) append('option',name,node).value=id
      node.value=value || ''
      return node
    }
    function commit(save,next,savedForm) {
      if (!current()) return
      try {
        save()
        savedForm?.discard()
        status()
        show(next,'',limit)
      } catch (error) { ui.error(panel,error) }
    }
    function choices(parent,label,items,selected) {
      append('small',label,parent)
      const group=append('div','',parent,'filters dial-choices')
      group.setAttribute('role','group')
      group.setAttribute('aria-label',label)
      const valueField=append('input','',group)
      valueField.type='hidden'
      const nodes=[]
      const refresh=value=>{
        valueField.value=value || ''
        for (const node of nodes) node.setAttribute('aria-pressed',node.dataset.dial===value)
      }
      for (const [key,name] of Object.entries(items)) {
        nodes.push(action(group,key,name,()=>{
          refresh(valueField.value===key?'':key)
          valueField.dispatchEvent(new window.Event('input',{bubbles:true}))
        }))
      }
      refresh(selected)
      return {input:valueField,set:refresh}
    }
    function selectGrinder(parent) {
      const selector=select(parent,'mill',t('磨豆机'),[['',t('沿用当前磨豆机')],...mills.map(m=>[m.id,millLabel(m)])],mill?.id)
      selector.onchange=()=>commit(()=>memory.selectMill(selector.value),tab)
    }
    function grinders() {
      analytics.hidden=true
      append('h3',t('磨豆机档案'),left)
      for (const item of mills) {
        const choose=action(left,'pickMill',millLabel(item),()=>commit(()=>memory.selectMill(item.id),'grinders'),'dial-list-row')
        choose.setAttribute('aria-pressed',mill?.id===item.id)
        append('small',join([kinds()[item.kind],grindText(item.setting),rpmText(item.rpm)]),choose)
      }
      if (mills.length) action(left,'addMill',t('＋ 新增磨豆机'),()=>open('grinders','new'))
      function editMill(item) {
        append('h3',item?millLabel(item):t('＋ 新增磨豆机'),right)
        const fields=append('div','',right,'brew-fields')
        const name=input(fields,'name',t('磨豆机'),item?.name || ctx.grinderModel)
        const burr=input(fields,'burr',t('刀盘'),item?.burr || (!item && ctx.grinderBurrs) || '')
        const zero=input(fields,'zero',t('校零'),item?.zero ?? '1')
        const kind=select(fields,'kind',t('类型'),Object.entries(kinds()),item?.kind || 'variable')
        const setting=input(fields,'setting',t('研磨刻度'),item?.setting)
        const step=input(fields,'step',t('微调步长'),item?.step,'decimal')
        const finer=select(fields,'direction',t('调细方向'),[['','—'],...Object.entries(direction())],item?.direction)
        const rpm=input(fields,'rpm',t('转速')+' · rpm',item?.rpm,'numeric')
        const draftKey=item ? 'dial-mill:'+item.id : 'dial-new-mill:'+person.id
        ui.protectForm(panel,draftKey,[name,burr,zero,kind,setting,step,finer,rpm],JSON.stringify(item || [ctx.grinderModel,ctx.grinderBurrs]))
        kind.onchange=()=>{rpm.parentElement.hidden=kind.value==='hand'}
        kind.onchange()
        action(right,'saveMill',t('保存档案'),()=>commit(()=>memory.saveMill({...item,name:name.value,burr:burr.value,
          zero:zero.value,kind:kind.value,setting:setting.value,step:step.value,rpm:rpm.value,direction:finer.value}),'prepare',panel),'emphasis')
      }
      left.hidden=!mills.length
      editMill(id==='new'?null:state.mill)
    }
    function prepare() {
      selectGrinder(left)
      if (!mill) {
        append('p',t('请先选择磨豆机并核对刻度。'),left)
        action(left,'setup',t('＋ 新增磨豆机'),()=>open('grinders'),'emphasis')
        return
      }
      const key=planKey(workflow,person,mill)
      if (!key) {
        append('p',espressoProfile(workflow?.profile)?t('请先读取当前配方。'):t('仅支持意式萃取配方'),left)
        return
      }
      const dial=append('div','',left,'dial-setting')
      const adjust=(key,label)=>action(dial,key,label,()=>{
        const next=nextSetting({...mill,setting:setting.value},key)
        if (next!=null) setting.value=next
        update()
        panel.remember()
      })
      const finer=adjust('finer',t('调细'))
      const setting=input(dial,'setting',t('研磨刻度'),mill.setting)
      const coarser=adjust('coarser',t('调粗'))
      const update=()=>{
        for (const button of [finer,coarser]) button.disabled=nextSetting({...mill,setting:setting.value},button.dataset.dial)==null
      }
      setting.oninput=update
      append('small',join([kinds()[mill.kind],direction()[mill.direction],mill.step && t('微调步长')+' '+mill.step]),left)
      const rpm=input(left,'rpm',t('转速')+' · rpm',mill.rpm,'numeric')
      rpm.parentElement.hidden=mill.kind==='hand'
      rpm.readOnly=mill.kind!=='variable'
      ui.protectForm(panel,'dial-plan:'+person.id+':'+key,[setting,rpm],JSON.stringify([mill.setting,mill.rpm]))
      update()
      action(left,'savePlan',t('保存下杯计划'),()=>commit(()=>memory.plan(workflow,setting.value,rpm.value),'prepare',panel),'emphasis')
      append('small',t('磨完后在本杯复盘确认实际读数。'),left)
    }
    function profile() {
      const goal=input(left,'goal',t('口味目标'),person.goal)
      const cadence=select(left,'cadence',t('使用节奏'),[['daily',t('每天一杯')],['testing',t('连续调豆')]],person.cadence || 'daily')
      const bag=input(left,'bag',t('豆袋名'),person.bag)
      bag.parentElement.hidden=!!ctx.beanBatchId
      const version=JSON.stringify([person.bag,person.goal,person.cadence])
      ui.protectForm(left,'dial-person:'+person.id,[goal,cadence,bag],version)
      action(left,'savePerson',t('保存档案'),()=>commit(()=>memory.preferences({bag:bag.value,goal:goal.value,cadence:cadence.value}),'prepare',left),'emphasis')
      const name=input(left,'newName',t('新饮用者'),'')
      const add=name.parentElement
      ui.protectForm(add,'dial-new-person:'+person.id,[name])
      panel.remember=()=>{
        const adding=add.remember()
        return left.remember() || adding
      }
      panel.discard=()=>{left.discard();add.discard()}
      action(left,'addPerson',t('添加饮用者'),()=>commit(()=>memory.addPerson(name.value),'memory',add))
    }
    function list(container,history) {
      append('h3',t('萃取历史')+' · '+personName(person),container)
      if (!history.rows.length) append('p',t('暂无记录。'),container)
      for (const row of history.rows.slice(0,limit)) {
        const {record,note}=row
        const button=action(container,'record',join([date(record.timestamp),shortName(record.workflow?.profile?.title || '')]),()=>open('review',record.id),'dial-list-row')
        append('small',join([exclusions()[note.excluded] || (row.excluded && t('待核对')),note.mill,grindText(note.grind),rpmText(note.rpm),
          tastes()[note.taste],speeds()[note.speed],results()[note.result],note.next]),button)
      }
      if (history.more) action(container,'more',t('下一页'),()=>show(tab,id,limit+100))
      append('small',t('已读取 {n} 条',{n:history.checked}),container)
    }
    function evidence(history) {
      const {current,reference,previous}=history
      const {shot,note,facts,record}=current
      if (tab==='review') {
        const drinker=people.find(item=>item.id===personOf(note))
        user.parentElement.hidden=true
        context.replaceChildren()
        append('strong',shortName(shot.title),context)
        append('span',join([shot.plan.context.coffeeName || note.bag,drinker && personName(drinker),drinker?.goal]),context)
      }
      append('small',join([date(record.timestamp),shortName(shot.title),note.mill,roastLabels()[note.roast]]),right)
      append('strong',join([t('总时长')+' '+seconds(facts.duration),grindText(note.grind),rpmText(note.rpm)]),right,'dial-total')
      append('small',join([t('首滴≈')+seconds(facts.first),t('出液时长')+' '+seconds(facts.output),tastes()[note.taste],speeds()[note.speed],results()[note.result]]),right)
      const advice=recommendation(current,reference)
      const lead=append('div','',right,'dial-advice')
      if (advice.action==='check') append('strong',exclusions()[note.excluded] || t('待核对'),lead)
      else if (advice.action==='guest') append('strong',t('为常客添加饮用者，可单独对照口味。'),lead)
      else if (advice.setting) append('strong',t('试回满意杯的刻度 {value}',{value:advice.setting}),lead)
      else if (advice.action==='repeat' && note.grind) append('strong',t('按喜欢的这杯复做，先保持刻度和转速。'),lead)
      else append('strong',note.grind ? t('先用刻度 {value} 复做，观察能否重复。',{value:note.grind}) : t('请手动核对本杯读数。'),lead)
      append('p',guide(facts,note),lead)
      if (facts.inferred) append('small',t('旧记录按运行目标推断分段。'),lead)
      if (facts.transition) append('small',t('加压末进水 {inlet} → 控流起点目标 {target} mL/s',{
        inlet:pretty(facts.transition.inlet),target:pretty(facts.transition.target)
      }),lead)
      if (facts.decline) append('small',join([t('降压')+' '+seconds(facts.decline.seconds),
        t('压力')+' '+pretty(facts.decline.pressure)+' bar']),lead)
      if (note.next && advice.action!=='check') append('p',t('下杯计划')+' · '+note.next,lead)
      if (note.text) append('p',note.text,right,'dial-note')
      if (previous?.note.next && previous.record.id!==record.id) append('small',t('上次计划')+' · '+previous.note.next,right)
      if (shot.points.length) {
        const canvas=append('canvas','',right,'pair-chart')
        canvas.width=1040
        canvas.height=380
        canvas.setAttribute('role','img')
        canvas.setAttribute('aria-label',t('压力与两路流量'))
        graph(canvas,reference?[shot,reference.shot]:[shot],'combined',null,null)
        const legend=append('div','',right,'dial-legend')
        for (const [key,label] of [['pressure',t('压力')+' bar'],['inlet',t('进水')+' mL/s'],['outlet',t('杯流')+' g/s']]) {
          append('span',label,legend).style.color='var(--'+key+')'
        }
      }
      const measured=facts.windows[0]
      if (measured) {
        const sensor=measured.sensor==='coffee'?t('冲煮头实测'):t('混水实测')
        append('small',join([seconds(measured.from)+' – '+seconds(measured.to),t('压力')+' '+pretty(measured.pressure)+' bar',
          t('进水')+' '+pretty(measured.inlet)+' mL/s',t('杯流')+' '+pretty(measured.outlet)+' g/s',
          measured.temperature!=null && sensor+' '+pretty(measured.temperature)+' °C',measured.nearLimit && t('接近上限')]),right)
      }
      if (reference) {
        const box=append('div','',right,'dial-delta')
        append('small',join([t('虚线'),reference.note.taste==='repeat'?t('满意，想复现'):t('上一杯'),date(reference.record.timestamp),
          grindText(reference.note.grind),seconds(reference.facts.duration)]),box)
        const firstDiff=facts.first-reference.facts.first
        const flowDiff=facts.output-reference.facts.output
        if (Math.abs(flowDiff)>Math.abs(firstDiff) && Math.abs(flowDiff)>.5) {
          append('p',flowDiff<0?t('时间主要短在首滴后。'):t('时间主要长在首滴后。'),box)
        }
        const delta=key=>{
          const difference=facts[key]-reference.facts[key]
          return (difference>0?'+':'')+seconds(difference)
        }
        append('strong',join([t('本杯 − 虚线'),t('总时长')+' '+delta('duration'),t('首滴')+' '+delta('first'),
          t('出液时长')+' '+delta('output')]),box)
        if (alignedWindows(reference.facts,facts)) {
          append('small',join([t('主段对齐'),traceDelta(reference.facts.windows[0],measured)]),box)
        }
      }
      const actions=append('div','',right,'filters')
      if (tab!=='review') action(actions,'reviewShot',t('本杯复盘'),()=>open('review',record.id),'emphasis')
      action(actions,'detail',t('萃取详情'),()=>openShot(record.id,false,'',null,()=>open(tab,id),t('AI 调豆')))
      const conversation=append('section','',right)
      action(actions,'ask',t('对话助手'),dialChat(panel,conversation,history))
      if (reference) action(actions,'pair',t('两杯对比'),()=>compare(reference.shot,shot,()=>open(tab,id),t('AI 调豆')))
      const target=left.querySelector('[data-dial=setting]')
      if (advice.setting && target && mill && mill.key===note.millKey) {
        action(actions,'useSuggestion',t('带入下一杯草稿'),()=>{
          target.value=advice.setting
          target.dispatchEvent(new window.Event('input',{bubbles:true}))
          target.focus()
        })
      }
    }
    function feedback(history) {
      const {record,note}=history.current
      left.classList.add('dial-review')
      left.dataset.shot=record.id
      const audience=select(left,'drinker',t('这杯给谁喝？'),people.map(item=>[item.id,personName(item)]),personOf(note))
      const source=note.millKey ? mills.find(item=>item.key===note.millKey) : undefined
      const options=mills.map(item=>[item.key,millLabel(item)])
      if (!source) options.unshift(['',note.mill || '—'])
      const selected=select(left,'usedMill',t('磨豆机'),options,source?.key)
      const pair=append('div','',left,'dial-inputs')
      const actual=input(pair,'actual',t('研磨刻度'),note.grind)
      const rpm=input(pair,'actualRpm',t('转速')+' · rpm',note.rpm,'numeric')
      const use=action(left,'usePlan','',()=>{
        if (!current() || use.hidden) return
        actual.value=note.plannedGrind || ''
        rpm.value=note.plannedRpm || ''
        edited(actual)
        edited(rpm)
        panel.remember()
      })
      function update() {
        const item=mills.find(m=>m.key===selected.value)
        const same=note.millKey && (!selected.value || selected.value===note.millKey)
        use.hidden=!same || !note.plannedGrind && !note.plannedRpm
        use.textContent=use.hidden?'':join([t('已用'),note.mill,grindText(note.plannedGrind),rpmText(note.plannedRpm)])
        rpm.parentElement.hidden=(item?.kind || note.millKind)==='hand'
      }
      const bag=input(left,'usedBag',t('豆袋名'),note.bag)
      bag.parentElement.hidden=!!record.workflow?.context?.beanBatchId
      const roast=select(left,'roast',t('烘焙程度'),[['','—'],...Object.entries(roastLabels())],note.roast)
      const taste=choices(left,t('口感反馈'),tastes(),note.taste)
      const speed=choices(left,t('流速感受'),speeds(),note.speed)
      const result=history.previous && choices(left,t('与上一杯相比'),results(),note.result)
      const text=input(left,'note',t('用输入法麦克风听写或打字'),note.text,'textarea')
      const tools=append('div','',left,'filters')
      const next=input(left,'next',t('下杯计划'),note.next)
      const excluded=select(left,'excluded',t('排除原因'),[['','—'],...Object.entries(exclusions())],note.excluded)
      const fields={grind:actual,rpm,roast,taste:taste.input,speed:speed.input}
      const inputs=[audience,selected,bag,...Object.values(fields),text,next,excluded]
      if (result) inputs.push(result.input)
      ui.protectForm(panel,'dial:'+record.id,inputs,JSON.stringify([record.timestamp,record.updatedAt,note,history.previous?.record.id]))
      function refresh() {
        taste.set(taste.input.value)
        speed.set(speed.input.value)
        result?.set(result.input.value)
        update()
      }
      refresh()
      const extracted=new Set()
      const protectedFields=new Set(Object.values(fields).filter(input=>input.value))
      function edited(input) {
        apply.hidden=true
        extracted.delete(input)
        if (input.value) protectedFields.add(input)
        else protectedFields.delete(input)
      }
      for (const input of Object.values(fields)) {
        input.addEventListener('input',()=>edited(input))
        input.addEventListener('change',()=>edited(input))
      }
      selected.onchange=()=>{
        actual.value=rpm.value=''
        edited(actual)
        edited(rpm)
        update()
      }
      audience.onchange=bag.oninput=()=>{apply.hidden=true;update()}
      action(tools,'parse',t('提取信息'),()=>{
        const parsed=spokenFields(text.value)
        const labels={grind:grindText,rpm:rpmText,taste:value=>tastes()[value],speed:value=>speeds()[value],roast:value=>roastLabels()[value]}
        const candidates=Object.keys(fields).filter(key=>parsed[key] && !protectedFields.has(fields[key]) && (key!=='rpm' || !rpm.parentElement.hidden))
        apply.hidden=!candidates.length
        message.textContent=candidates.length?'':t('请手动核对本杯读数。')
        apply.textContent=join([t('确认'),...candidates.map(key=>labels[key](parsed[key]))])
        apply.onclick=()=>{
          if (!current() || apply.hidden) return
          for (const key of candidates) {
            fields[key].value=parsed[key]
            extracted.add(fields[key])
          }
          refresh()
          panel.remember()
          apply.hidden=true
        }
      })
      const apply=action(tools,'apply','',()=>{})
      apply.hidden=true
      text.oninput=()=>{
        apply.hidden=true
        for (const input of extracted) input.value=''
        extracted.clear()
        refresh()
      }
      action(left,'saveFeedback',t('保存本机补记'),()=>{
        if (!current()) return
        if (rpm.value && !rpm.parentElement.hidden && !validRpm(rpm.value)) return ui.error(panel,Error(t('请手动核对本杯读数。')))
        if (!audience.value || source && !selected.value) return ui.error(panel,Error(t('记录已更新，请重新打开。')))
        const changed=selected.value && selected.value!==note.millKey
        const values={...note,drinker:audience.value,grind:actual.value,rpm:rpm.parentElement.hidden?'':rpm.value,
          roast:roast.value,taste:taste.input.value,speed:speed.input.value,text:text.value,next:next.value,
          bag:bag.value,excluded:excluded.value,result:result?.input.value || ''}
        if (changed) {
          Object.assign(values,millIdentity(mills.find(item=>item.key===selected.value)))
          delete values.plannedGrind
          delete values.plannedRpm
        }
        if (values.drinker!==personOf(note) || changed || values.bag!==(note.bag || '') || values.excluded) values.result=''
        try {
          const stored=log.save(record,values,note)
          panel.discard()
          status()
          ui.notice(stored?t('已保存到本机。'):t('仅本次打开有效。'))
          show('prepare')
        } catch (error) { ui.error(panel,error) }
      },'emphasis')
    }
    if (tab==='grinders') return grinders()
    if (tab==='prepare') prepare()
    if (tab==='memory') profile()
    message.textContent=t('读取中…')
    dialHistory(gateway,log,state,{workflow,id,limit,signal,latest:tab==='review',listOnly:tab==='memory',recorder:ui.recorder}).then(history=>{
      if (!current() || !history) return
      index=history
      analytics.disabled=!index.rows.length
      message.textContent=history.error?.message || ''
      if (tab==='memory') return list(right,history)
      if (history.current) {
        if (tab==='review') user.value=personOf(history.current.note)
        evidence(history)
        if (tab==='review') feedback(history)
        if (history.more) action(right,'more',t('下一页'),()=>show(tab,tab==='review'?history.current.record.id:'',limit+100))
      } else {
        if (tab==='review') left.hidden=true
        append('p',person.id==='guest'?t('为常客添加饮用者，可单独对照口味。'):t('暂无同条件记录，请选一杯核对。'),right)
        list(right,history)
      }
    }).catch(error=>{
      if (!current()) return
      message.textContent=error.message
      action(right,'reload',t('重新读取'),()=>open(tab,id))
    })
  }
  if (launcher) launcher.onclick=()=>show()
  status()
  return {show,latest,status,bind,capture,forget:id=>{if (last?.record.id===id) latest(null)}}
}
