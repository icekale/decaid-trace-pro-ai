import { t } from './i18n.js'

const numeric = value => value!=null && value!=='' && Number.isFinite(+value) ? +value : null
const rounded = value => Number.isFinite(value) ? Math.round(value*1000)/1000 : null
const close = (value,goal) => numeric(value)!=null && Math.abs(value-goal)<.001
const pressure = (step,goal) => step?.pump==='pressure' && close(step.pressure,goal)
const flow = (step,goal) => step?.pump==='flow' && close(step.flow,goal)
const limited = (step,cap) => close(step?.limiter?.value,cap)
const over = (step,value) => step?.exit?.type==='pressure' && step.exit.condition==='over' && close(step.exit.value,value)

function profileFamily(steps) {
  if (steps.some(step=>!step || !['pressure','flow'].includes(step.pump))) return null
  if (steps.length===7) {
    const [fill,soak,compress,drip,rise,skip,finish] = steps
    if (flow(fill,8) && close(fill.seconds,5) && !fill.exit && flow(soak,8) && close(soak.seconds,12) && over(soak,3) &&
        pressure(compress,3) && close(compress.seconds,12) && compress.exit?.type==='flow' && compress.exit.condition==='under' &&
        close(compress.exit.value,3) && pressure(drip,.1) && close(drip.seconds,6) && !drip.exit && pressure(rise,11) &&
        close(rise.seconds,6) && over(rise,7.7) && limited(rise,3.5) && rise.transition==='smooth' &&
        flow(skip,1.5) && close(skip.seconds,0) && (!skip.exit || over(skip,0)) && limited(skip,8.6) &&
        flow(finish,3.5) && finish.transition==='smooth' && close(finish.seconds,60) &&
        !finish.exit && limited(finish,8.6)) return 'adaptive'
    return null
  }
  const start = steps.findIndex(step=>step?.pump==='pressure')
  if (![1,2].includes(start) || !steps.slice(0,start).every(step=>over(step,4) && step.transition==='fast')) return null
  const [fill,soak]=steps
  const split=start===2 && flow(fill,8) && close(fill.seconds,2) && flow(soak,8)
  const classicPrefix=split && close(soak.seconds,6) || start===1 && close(fill.seconds,8) && (flow(fill,4.5) || flow(fill,8))
  const declinePrefix=split && close(soak.seconds,18)
  const legacyGentle=start===1 && close(fill.seconds,20) && (flow(fill,4) || flow(fill,8))
  const [rise,hold,end] = steps.slice(start)
  if (!hold || steps.length>start+3 || rise.transition!=='fast' || hold.transition!=='fast' ||
      !close(rise.seconds,3) || rise.exit || hold.exit || end?.exit) return null
  const plateau=(goal,seconds,limit)=>pressure(rise,goal) && pressure(hold,goal) && close(hold.seconds,seconds) && limited(hold,limit)
  if (classicPrefix && !end && (plateau(9,32,4.5) || start===1 && plateau(9,55,4.5))) return 'classic'
  if (end?.transition!=='smooth' || !close(end.seconds,30)) return null
  if ((declinePrefix || legacyGentle) && plateau(6,13,4) && pressure(end,4) && limited(end,4)) return 'gentle'
  if (declinePrefix && plateau(8.4,7,3.5) && pressure(end,6) && limited(end,3.5)) return 'overall'
  return null
}

function stageRuns(points) {
  const runs = []
  for (let i=0;i<points.length;i++) {
    const point = points[i]
    let run = runs[runs.length-1]
    if (run?.phase!==point.phase) {
      if (point.phase<0 || run && point.phase<=run.phase) return []
      run = {phase:point.phase,start:i,pressure:0,flow:0}
      runs.push(run)
    }
    run.end = i
    if (point.targetPressure>0 && !(point.targetFlow>0)) run.pressure++
    if (point.targetFlow>0 && !(point.targetPressure>0)) run.flow++
  }
  return runs
}

function confirmed(run,pump) {
  const other = pump==='pressure' ? 'flow' : 'pressure'
  return run[pump]>=2 && run[pump]>=(run.end-run.start+1)*.6 && run[other]<=1
}

function importedPhases(family,steps,runs,points) {
  if (!runs.every((run,index)=>run.phase===index) || points.some(p=>p.gap)) return null
  const seconds=run=>points[run.end].time-points[run.start].time
  const reaches=(run,goal)=>points.slice(run.start,run.end+1).some(p=>p.targetPressure>0 && Math.abs(p.targetPressure-goal)<.4)
  if (family==='adaptive') {
    if (![5,6].includes(runs.length)) return null
    const [drip,rise,finish]=runs.slice(-3)
    if (seconds(finish)<1 || seconds(rise)>+steps[4].seconds+.8 || !reaches(drip,.1)) return null
    return runs.length===5 ? [0,2,3,4,6] : [0,1,2,3,4,6]
  }
  if (family==='classic' && steps.length===3 && runs.length===2) {
    const [rise,hold]=runs
    if (seconds(rise)>+steps[1].seconds+.8 || seconds(rise)<2 || !reaches(hold,9) || !reaches(rise,9)) return null
    if (points.slice(0,rise.end).some(p=>p.targetPressure>0 && p.targetPressure<5)) return [1,2]
    return null
  }
  if (runs.length<3 || steps[1].pump!=='flow' || seconds(runs[1])>+steps[2].seconds+.8 || !reaches(runs[2],steps[3].pressure)) return null
  return [0,2,3,4]
}

export function alignProfile(points,profile) {
  const steps = profile.steps
  const family = profileFamily(steps)
  if (!family || !points.length) return {family}
  const runs = stageRuns(points)
  if (!runs.length || runs.some(run=>!steps[run.phase])) return {family,conflict:true}
  const conflicts = runs.some(run=>confirmed(run,steps[run.phase].pump==='flow' ? 'pressure' : 'flow') ||
    close(steps[run.phase].seconds,0) && points[run.end].time-points[run.start].time>1)
  if (!conflicts) return {family}
  const collapsed=importedPhases(family,steps,runs,points)
  if (!collapsed || !runs.every(run=>{
    const step=steps[collapsed[run.phase]]
    return step && confirmed(run,step.pump)
  })) return {family,conflict:true}
  for (const run of runs) {
    for (let i=run.start;i<=run.end;i++) {
      const point = points[i]
      point.phase = collapsed[run.phase]
      point.flow = steps[point.phase].pump==='flow'
      const target = point.flow ? point.targetFlow : point.targetPressure
      const value = point.flow ? point.inlet : point.pressure
      point.target = target>=0 ? target : null
      point.difference = value==null || point.target==null ? null : rounded(value-point.target)
    }
  }
  return {family,inferred:true}
}

function mean(samples,key,minimum=-Infinity) {
  let count = 0
  let sum = 0
  for (const point of samples) {
    if (!Number.isFinite(point[key]) || point[key]<minimum) continue
    count++
    sum += point[key]
  }
  return count>=2 && count>=samples.length*.7 ? rounded(sum/count) : null
}

function windowFacts(points,run,step,from,to,scaleIssue) {
  const rows = points.slice(run.start,run.end+1).filter(point=>point.time>=from-.0001 && point.time<=to+.0001)
  const first = rows[0], last = rows[rows.length-1]
  if (rows.length<3 || first.time-from>.55 || to-last.time>.55 || rows.some(point=>point.gap)) return null
  const sensor = ['coffee','water'].includes(step.sensor) ? step.sensor : null
  const scale = []
  let stamp = -Infinity
  for (const point of rows) {
    if (point.scaleTime!=null && point.scaleTime>stamp && point.weight!=null) {
      stamp = point.scaleTime
      scale.push(point)
    }
  }
  const validScale = !scaleIssue && scale.length>=3 && scale[0].time-first.time<=.55 && last.time-scale[scale.length-1].time<=.55 &&
    !scale.some((point,i)=>i && point.time-scale[i-1].time>.85)
  const pressure = mean(rows,'pressure')
  const inlet = mean(rows,'inlet')
  const limit = numeric(step.limiter?.value)
  const capped = step.pump==='flow' ? pressure : inlet
  return {
    phase:run.phase,from:first.time,to:last.time,count:rows.length,pressure,inlet,
    outlet:validScale ? mean(scale,'outlet') : null,scaleCount:validScale?scale.length:0,
    pump:step.pump==='flow'?'flow':'pressure',target:mean(rows,'target'),limit,
    nearLimit:limit>0 && capped!=null && Math.abs(capped-limit)<=.2,
    sensor,setting:numeric(step.temperature),
    temperature:sensor && mean(rows,sensor==='coffee'?'groupTemperature':'temperature',1),
    targetTemp:sensor && mean(rows,sensor==='coffee'?'targetGroupTemperature':'targetTemp',1)
  }
}

const failedStops = ['error','disconnected','tareUnconfirmed','noScale']
const stops = ['targetWeight','targetVolume','apiStop','appStop','machineEnded','stoppingBackstop',...failedStops]
export function espressoProfile(profile) {
  return !profile?.beverage_type || profile.beverage_type==='espresso'
}

export function brewFacts(shot) {
  const {record,stats,points,plan,alignment} = shot
  const stop = stops.includes(record.stopReason) ? record.stopReason : null
  const espresso = espressoProfile(plan.profile)
  const family = espresso ? alignment?.family ?? null : null
  const incomplete = !!shot.partial || points.some(p=>p.gap)
  const lastNet = stats.net?.[stats.net.length-1]
  const yieldMismatch = lastNet!=null && stats.netWeight>0 && Math.abs(stats.netWeight-lastNet)>Math.max(5,stats.netWeight*.2)
  const scaleIssue = !!shot.scaleIssue || yieldMismatch
  const first = !incomplete && !scaleIssue ? stats.first : null
  const facts = {
    family,stop,scaleIssue:!!scaleIssue,inferred:!!alignment?.inferred,conflict:!!alignment?.conflict,incomplete,
    usable:espresso && !incomplete && !failedStops.includes(stop) && points.some(p=>p.pouring) && stats.duration>0,
    duration:stats.duration,first,output:first!=null ? stats.output : null,
    dose:shot.dose,measuredDose:record.annotations?.actualDoseWeight>0,weight:stats.netWeight,
    phaseStart:null,decline:null,transition:null,windows:[]
  }
  if (facts.conflict || !espresso || !points.length || incomplete) return facts
  const runs = stageRuns(points)
  const steps = plan.profile.steps
  const adaptive = family==='adaptive'
  const declining = family==='gentle' || family==='overall'
  const index = family ? steps.length-(declining?2:1) : steps.findIndex(s=>s?.pump==='pressure' && !s.exit && s.transition==='fast' && +s.seconds>4)
  const run = runs.find(row=>row.phase===index)
  if (!run || !confirmed(run,steps[index].pump) || points[run.start].gap) return facts
  const start = points[run.start]
  const end = points[run.end]
  if (family && !adaptive) {
    const hold=steps[index]
    const targets=points.slice(run.start,run.end+1)
    if (!targets.some(p=>p.targetPressure>0 && (Math.abs(p.targetPressure-hold.pressure)<.45 ||
        p.inlet!=null && Math.abs(p.inlet-hold.limiter.value)<.2))) {
      facts.conflict=true
      return facts
    }
  }
  facts.phaseStart = start.time
  const add = (range,from,to)=>{
    const result = windowFacts(points,range,steps[range.phase],from,to,scaleIssue)
    if (result) facts.windows.push(result)
  }
  if (adaptive) {
    const rise = runs.find(row=>row.phase===4)
    if (rise && confirmed(rise,'pressure') && !points.slice(rise.end,run.start+1).some(p=>p.gap)) {
      const before = points[rise.end]
      facts.transition = {time:before.time,inlet:before.inlet,pressure:before.pressure,target:start.target}
    }
    add(run,start.time+2,start.time+5)
  } else {
    add(run,start.time+1,start.time+4)
    if (end.time-start.time>=7) add(run,end.time-3,end.time)
    const drop = declining && runs.find(row=>row.phase===index+1)
    if (drop && confirmed(drop,'pressure') && !points[drop.start].gap) {
      const entry = points[drop.start], last = points[drop.end]
      facts.decline = {start:entry.time,seconds:rounded(last.time-entry.time),pressure:last.pressure,target:last.target}
      add(drop,entry.time+1,entry.time+4)
    }
  }
  return facts
}

export function roastLevel(value) {
  const raw = String(value || '').toLowerCase().replace(/[\s_-]/g,'').replace('淺','浅')
  if (/^(light(?:roast)?|浅度?(?:烘焙?)?)$/.test(raw)) return 'light'
  if (/^((?:mediumlight|lightmedium)(?:roast)?|中浅度?(?:烘焙?)?)$/.test(raw)) return 'medium-light'
  if (/^(medium(?:roast)?|中度?(?:烘焙?)?)$/.test(raw)) return 'medium'
  if (/^((?:mediumdark|darkmedium)(?:roast)?|中深度?(?:烘焙?)?)$/.test(raw)) return 'medium-dark'
  if (/^(dark(?:roast)?|深度?(?:烘焙?)?)$/.test(raw)) return 'dark'
  return ''
}

export function recipeKey({plan,record}) {
  const {steps}=plan.profile
  if (!steps.length || steps.some(step=>!['flow','pressure'].includes(step?.pump) || numeric(step[step.pump])==null)) return ''
  return JSON.stringify([
    plan.profile.beverage_type,numeric(plan.profile.target_volume_count_start),numeric(plan.profile.target_volume),
    plan.dose,plan.weight,numeric(record.workflow?.context?.targetWaterVolume),
    steps.map(step=>[step.pump,numeric(step[step.pump]),step.transition,step.sensor,
      numeric(step.temperature),numeric(step.seconds),numeric(step.volume),numeric(step.weight),step.exit?.type,
      step.exit?.condition,numeric(step.exit?.value),numeric(step.limiter?.value),numeric(step.limiter?.range)])
  ])
}

export function compareContext(a,b,left={},right={}) {
  const first = a.plan.context, second = b.plan.context
  const sameBatch = first.beanBatchId || second.beanBatchId ? !!first.beanBatchId && first.beanBatchId===second.beanBatchId : !!left.bag && left.bag===right.bag
  const recipe=recipeKey(a)
  const sameRecipe = !!recipe && recipe===recipeKey(b)
  const sameMill = left.millKey || right.millKey ? !!left.millKey && left.millKey===right.millKey :
    left.mill || right.mill ? !!left.mill && left.mill===right.mill :
    !!first.grinderId && first.grinderId===second.grinderId && !!first.grinderBurrs && first.grinderBurrs===second.grinderBurrs
  return {sameBatch,sameRecipe,sameMill}
}

export function grindChange(a,b,left,right) {
  const match = compareContext(a,b,left,right)
  if ((left.drinker || 'self')!==(right.drinker || 'self')) return null
  if (!match.sameBatch || !match.sameRecipe || !match.sameMill || left.direction!==right.direction) return null
  const hand=left.millKind==='hand' && right.millKind==='hand'
  if (!hand && (!left.rpm || left.rpm!==right.rpm)) return null
  if (!['smaller','larger'].includes(left.direction) || ![left.grind,right.grind].every(value=>/^\d+(?:[.,]\d+)?$/.test(value))) return null
  const delta = Number(right.grind.replace(',','.'))-Number(left.grind.replace(',','.'))
  if (!Number.isFinite(delta) || !delta) return null
  return (delta<0)===(left.direction==='smaller') ? 'finer' : 'coarser'
}

export function confirmedFeedback(observation) {
  const {grind,rpm,taste,speed,roast,direction}=observation
  const result={}
  if (typeof grind==='string' && /^\d{1,6}([.,]\d{1,4})?$/.test(grind)) result.grind=grind
  if (/^\d{1,5}$/.test(rpm) && +rpm>0) result.rpm=+rpm
  if (['ok','adjust','repeat'].includes(taste)) result.taste=taste
  if (['fast','slow','right'].includes(speed)) result.speed=speed
  if (['light','medium-light','medium','medium-dark','dark'].includes(roast)) result.roast=roast
  if (['smaller','larger'].includes(direction)) result.finerDirection=direction
  return result
}

const fields = ['grind','rpm','bag','mill','direction','roast','speed','taste','excluded','text','drinker','millKey','millKind','plannedGrind','plannedRpm','next','result']
export function observation(data) {
  const result = {}
  for (const key of fields) {
    const value = data?.[key]
    if (typeof value==='string' && value.trim()) result[key]=value.trim()
  }
  return result
}

export function tastingLog(host,storage) {
  const memory = new Map()
  const key = id=>'trace-pro-ai:shot-note:'+id
  const disk = ()=>storage || window.localStorage
  function read(record) {
    const cached = memory.get(record.id)
    let row = cached
    if (!host.demo && !cached) {
      try { row = JSON.parse(disk().getItem(key(record.id)) || 'null') } catch {}
    }
    return row?.timestamp===record.timestamp ? observation(row?.values) : {}
  }
  function save(record,values,previous) {
    if (JSON.stringify(read(record))!==JSON.stringify(observation(previous))) throw Error(t('记录已更新，请重新打开。'))
    const row = {timestamp:record.timestamp,values:observation(values)}
    if (!host.demo) {
      try {
        if (Object.keys(row.values).length) disk().setItem(key(record.id),JSON.stringify(row))
        else disk().removeItem(key(record.id))
        memory.delete(record.id)
        return true
      } catch {}
    }
    memory.set(record.id,row)
    return false
  }
  function remove(id) {
    memory.delete(id)
    if (!host.demo) {
      try { disk().removeItem(key(id)) } catch {}
    }
  }
  return {read,save,remove}
}
