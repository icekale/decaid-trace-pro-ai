import { analyze } from './analysis.js'
import { brewFacts, espressoProfile, grindChange, recipeKey } from './espresso.js'
import { planOf } from './recipe.js'
import { t } from './i18n.js'

const storageKey='trace-pro-ai:dial:v1'
const identifier=()=>globalThis.crypto?.randomUUID?.() || Date.now()+'-'+Math.random().toString(36).slice(2)
const validNumber=value=>/^[0-9]{1,6}(?:[.,][0-9]{1,4})?$/.test(value)
const numeric=value=>Number(String(value).replace(',','.'))
const mismatch=()=>Error(t('记录已更新，请重新打开。'))
const empty=()=>({selected:'self',people:[{id:'self'},{id:'guest'}],mills:[]})

export function nextSetting(mill,move) {
  const {direction,step,setting}=mill
  if (!['smaller','larger'].includes(direction) || !validNumber(step) || !validNumber(setting) || !numeric(step)) return null
  const precision=Math.max(...[setting,step].map(value=>String(value).split(/[.,]/)[1]?.length || 0))
  const sign=(move==='finer')===(direction==='smaller')?-1:1
  const value=(numeric(setting)+sign*numeric(step)).toFixed(precision)
  if (!validNumber(value)) return null
  return String(setting).includes(',') ? value.replace('.',',') : value
}

export function dialMemory(host,storage) {
  const disk=()=>storage || window.localStorage
  let local=!!host.demo
  let raw=null
  let data=empty()
  try {
    if (!local) raw=disk().getItem(storageKey) ?? null
    if (raw) {
      const saved=JSON.parse(raw)
      if (!Array.isArray(saved?.mills) || !saved.people?.some(person=>person.id===saved.selected) ||
          !saved.people.some(person=>person.id==='self') || saved.mills.some(mill=>!mill?.key || !mill.name)) throw mismatch()
      data=saved
    }
  } catch { local=true }
  function change(update) {
    const draft=JSON.parse(JSON.stringify(data))
    const person=draft.people.find(item=>item.id===draft.selected)
    const result=update(draft,person)
    if (!local) {
      const encoded=JSON.stringify(draft)
      let other
      try { other=disk().getItem(storageKey) ?? null } catch { local=true }
      if (!local && other!==raw) throw mismatch()
      if (!local) {
        try { disk().setItem(storageKey,encoded); raw=encoded } catch { local=true }
      }
    }
    data=draft
    return result
  }
  function current() {
    const person=data.people.find(item=>item.id===data.selected)
    const mill=data.mills.find(item=>item.id===person.millId)
    return {person,mill,people:data.people,mills:data.mills,temporary:local}
  }
  function addPerson(name) {
    const label=name.trim()
    return change(draft=>{
      if (!label || draft.people.some(item=>item.name===label)) throw Error(t('请核对名称。'))
      const person={id:identifier(),name:label}
      draft.people.push(person)
      draft.selected=person.id
      return person
    })
  }
  function selectPerson(id) {
    change(draft=>{
      if (!draft.people.some(item=>item.id===id)) throw mismatch()
      draft.selected=id
    })
  }
  function selectMill(id) {
    change((draft,person)=>{
      if (id && !draft.mills.some(mill=>mill.id===id)) throw mismatch()
      person.millId=id
    })
  }
  function saveMill(input) {
    const mill={id:input.id || identifier()}
    for (const key of ['name','burr','zero','step','setting','rpm','direction','kind']) mill[key]=String(input[key] ?? '').trim()
    if (mill.kind==='hand') mill.rpm=''
    if (!mill.name) throw Error(t('请填写磨豆机型号。'))
    if (!['hand','fixed','variable'].includes(mill.kind) || !['smaller','larger',''].includes(mill.direction) ||
        mill.step && (!validNumber(mill.step) || numeric(mill.step)<=0) || mill.rpm && !validRpm(mill.rpm)) {
      throw Error(t('请手动核对本杯读数。'))
    }
    return change((draft,person)=>{
      const index=draft.mills.findIndex(item=>item.id===mill.id)
      const previous=draft.mills[index]
      if (input.id && (!previous || input.key!==previous.key)) throw mismatch()
      const same=previous && ['name','burr','zero','direction','kind'].every(key=>previous[key]===mill[key])
      mill.key=same ? previous.key : identifier()
      if (previous) draft.mills[index]=mill
      else draft.mills.push(mill)
      person.millId=mill.id
      return mill
    })
  }
  function plan(workflow,setting,rpm) {
    return change((draft,person)=>{
      const mill=draft.mills.find(item=>item.id===person.millId)
      if (!mill) throw mismatch()
      const key=planKey(workflow,person,mill)
      if (!key || rpm && !validRpm(rpm)) throw Error(t('请手动核对本杯读数。'))
      const next={key,setting:setting.trim(),rpm:mill.kind==='hand'?'':rpm.trim()}
      person.plans=[next,...(person.plans || []).filter(entry=>entry.key!==key)].slice(0,60)
    })
  }
  function preferences({bag,goal,cadence}) {
    change((draft,person)=>Object.assign(person,{bag:bag.trim(),goal:goal.trim(),cadence}))
  }
  return {current,selectMill,saveMill,addPerson,selectPerson,preferences,plan}
}

export const validRpm=value=>/^\d{1,5}$/.test(value) && +value>0
export const personOf=note=>note.drinker || 'self'
export const millLabel=mill=>[mill.name,mill.burr,mill.zero && t('校零')+' '+mill.zero].filter(Boolean).join(' · ')

export function planKey(workflow,person,mill) {
  if (!espressoProfile(workflow?.profile)) return ''
  const recipe=recipeKey({record:{workflow},plan:planOf(workflow)})
  const batch=workflow?.context?.beanBatchId
  return recipe && JSON.stringify([recipe,mill.key,batch || null,batch ? '' : person.bag || ''])
}

export function plannedMill(workflow,{person,mill}) {
  if (!mill || !person.plans?.length) return mill
  const key=planKey(workflow,person,mill)
  const plan=person.plans.find(item=>item.key===key)
  return plan ? {...mill,setting:plan.setting,rpm:mill.kind==='variable'?plan.rpm:mill.rpm} : mill
}

export function millIdentity(mill) {
  return {mill:millLabel(mill),millKey:mill.key,millKind:mill.kind,direction:mill.direction}
}

export function snapshot({person,mill}) {
  const base={drinker:person.id,bag:person.bag || ''}
  if (!mill) return base
  return {...base,...millIdentity(mill),plannedGrind:mill.setting,plannedRpm:mill.rpm}
}

export function matchKey(record,note) {
  if (personOf(note)==='guest') return ''
  const plan=planOf(record.workflow)
  const {beanBatchId,grinderId,grinderBurrs}=plan.context
  const batch=beanBatchId ? ['id',beanBatchId] : note.bag && ['bag',note.bag]
  const mill=note.millKey ? ['id',note.millKey] : note.mill ? ['label',note.mill] : grinderId && grinderBurrs && ['workflow',grinderId,grinderBurrs]
  const recipe=recipeKey({record,plan})
  return batch && mill && recipe ? JSON.stringify([personOf(note),batch,mill,recipe,record.workflow?.machine?.serialNumber || '']) : ''
}

export function sameSetup(a,left,b,right) {
  const key=matchKey(a,left)
  return !!key && key===matchKey(b,right)
}

export function eligible(facts,note) {
  if (!facts.usable || facts.conflict || facts.scaleIssue || note.excluded || facts.first==null || !(facts.output>0)) return false
  if (['apiStop','appStop','stoppingBackstop'].includes(facts.stop)) return false
  return !facts.family || facts.phaseStart!=null && facts.windows.some(window=>window.outlet!=null)
}

export function alignedWindows(first,second) {
  const a=first.windows[0],b=second.windows[0]
  return !!a && !!b && a.phase===b.phase && a.pump===b.pump && first.phaseStart!=null && second.phaseStart!=null &&
    Math.abs(a.from-first.phaseStart-(b.from-second.phaseStart))<.55 && Math.abs(a.to-first.phaseStart-(b.to-second.phaseStart))<.55
}

export function recommendation(current,reference) {
  const {note,facts}=current
  if (!eligible(facts,note)) return {action:'check'}
  if (personOf(note)==='guest') return {action:'guest'}
  if (note.taste==='repeat') return {action:'repeat'}
  if (!reference || current.record.id===reference.record.id || !(Date.parse(reference.record.timestamp)<Date.parse(current.record.timestamp)) ||
      !sameSetup(current.record,note,reference.record,reference.note)) return {action:'observe'}
  const prior=reference.facts, target=reference.note
  const grind=grindChange(reference.shot,current.shot,target,note)
  if (!grind || !eligible(prior,target) || target.taste!=='repeat' || note.taste!=='adjust' ||
      prior.stop!=='targetWeight' || facts.stop!==prior.stop || !(facts.dose>0) || prior.dose!==facts.dose ||
      prior.measuredDose!==facts.measuredDose || target.roast!==note.roast || !alignedWindows(prior,facts)) return {action:'observe'}
  const [a,b]=[prior.windows[0],facts.windows[0]]
  if ([a,b].some(w=>w.pump!=='pressure' || w.nearLimit || w.inlet==null || w.outlet==null || w.target==null ||
      w.pressure==null || Math.abs(w.pressure-w.target)>.35) || a.target!==b.target ||
      a.temperature!=null && b.temperature!=null && Math.abs(a.temperature-b.temperature)>1) return {action:'observe'}
  const fast=grind==='coarser' && note.speed==='fast' && facts.duration<prior.duration && b.inlet>a.inlet && b.outlet>a.outlet
  const slow=grind==='finer' && note.speed==='slow' && facts.duration>prior.duration && b.inlet<a.inlet && b.outlet<a.outlet
  if (!fast && !slow) return {action:'observe'}
  return {action:fast?'finer':'coarser',setting:target.grind}
}

export function matchesWorkflow(record,note,workflow,state) {
  if (state.person.id==='guest' || personOf(note)!==state.person.id) return false
  if (note.millKey && note.millKey!==state.mill?.key) return false
  if (state.mill && !note.millKey) return false
  const ctx=workflow?.context || {}
  const row=record.workflow?.context || {}
  if ((ctx.beanBatchId || '')!==(row.beanBatchId || '')) return false
  if (!ctx.beanBatchId && (state.person.bag || '')!==(note.bag || '')) return false
  if (!state.mill && ['grinderId','grinderBurrs'].some(key=>(ctx[key] || '')!==(row[key] || ''))) return false
  const recipe=recipeKey({record:{workflow},plan:planOf(workflow)})
  return !!recipe && recipe===recipeKey({record,plan:planOf(record.workflow)})
}

export async function dialHistory(host,log,state,{workflow,id,signal,limit=100,latest=false,listOnly=false,recorder}) {
  const active=()=>!signal.aborted
  if (!active()) return null
  const rows=[]
  const seen=new Set()
  const shots=new Map()
  let current=null,reference=null,previous=null,total=0,offset=0,error=null
  function item(record) {
    return {record,note:log.read(record),time:Date.parse(record.timestamp)}
  }
  async function load(row) {
    if (shots.has(row.record.id)) return shots.get(row.record.id)
    const record=await host.request('shots/'+encodeURIComponent(row.record.id),'GET',undefined,8000,signal)
    if (!active()) return null
    if (!record || record.id!==row.record.id || row.record.timestamp && row.record.timestamp!==record.timestamp) throw mismatch()
    if (!espressoProfile(record.workflow?.profile)) throw Error(t('仅支持意式萃取配方'))
    const live=recorder?.shotId===record.id && recorder.points.length && !record.measurements?.length
    const shot=analyze(record,live ? recorder : null)
    const result={...item(record),shot,facts:brewFacts(shot)}
    shots.set(record.id,result)
    return result
  }
  if (id) current=await load({record:{id}})
  const person=current ? personOf(current.note) : state.person.id
  if (!active()) return null
  do {
    const query=new URLSearchParams({limit:Math.min(limit-offset,100),offset})
    const batch=!listOnly && (current?.record.workflow || workflow)?.context?.beanBatchId
    if (batch) query.set('beanBatchId',batch)
    let page
    try {
      page=await host.request('shots?'+query,'GET',undefined,10000,signal)
      if (!Array.isArray(page?.items)) throw Error(t('记录不存在'))
    } catch (cause) {
      if (!active()) return null
      if (!current) throw cause
      error=cause
      break
    }
    if (!active()) return null
    for (const record of page.items) {
      if (!record?.id || !espressoProfile(record.workflow?.profile) || seen.has(record.id) || !Number.isFinite(Date.parse(record.timestamp))) continue
      seen.add(record.id)
      const row=item(record)
      if (personOf(row.note)===person) rows.push(row)
    }
    total=page.total
    offset+=page.items.length
    if (!page.items.length) break
  } while (offset<total && offset<limit)
  rows.sort((a,b)=>b.time-a.time)
  if (listOnly) return {rows,more:offset<total,checked:offset}
  async function pick(candidates,accept) {
    for (const row of candidates) {
      if (!active() || shots.size>=12 && !shots.has(row.record.id)) break
      if (row.note.excluded) continue
      try {
        const loaded=await load(row)
        if (loaded && eligible(loaded.facts,loaded.note) && accept(loaded)) return loaded
      } catch (cause) {
        error=cause
        break
      }
    }
    return null
  }
  if (!id) {
    const machine=row=>!host.machineSerial || !row.record.workflow?.machine?.serialNumber || row.record.workflow.machine.serialNumber===host.machineSerial
    const matches=row=>machine(row) && matchesWorkflow(row.record,row.note,workflow,state)
    const newest=latest && rows.find(machine)
    if (newest) {
      current=await load(newest)
      if (!active()) return null
      if (personOf(current.note)!==person || !machine(current)) throw mismatch()
    } else if (!latest) current=await pick(rows.filter(matches),matches)
  }
  if (current && eligible(current.facts,current.note)) {
    const key=matchKey(current.record,current.note)
    if (key) {
      const matches=row=>row.time<current.time && row.record.id!==current.record.id && matchKey(row.record,row.note)===key
      const candidates=rows.filter(matches)
      previous=await pick(candidates,matches)
      const favorite=row=>matches(row) && row.note.taste==='repeat'
      const testing=state.people.find(item=>item.id===person)?.cadence==='testing'
      reference=testing ? previous : await pick(candidates.filter(favorite),favorite) || previous
    }
  }
  if (!active()) return null
  for (const row of rows) {
    const loaded=shots.get(row.record.id)
    if (loaded) row.excluded=!eligible(loaded.facts,loaded.note)
  }
  return {current,reference,previous,rows,more:offset<total,checked:offset,error}
}
