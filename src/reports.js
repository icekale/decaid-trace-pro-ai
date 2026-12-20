import { countLabel, dateLocale, t } from './i18n.js'
import { clamp, one, planIssue, pretty, shortName } from './recipe.js'
import { drawGraph } from './graph.js'
import { analyze, detailsFor, deviation, exportCsv, metadata, readShots, sampleIndex, seriesAt, statsFor } from './analysis.js'

export function numbers(ui,panel,entries) {
  const grid = ui.append('div','',panel,'report-numbers')
  for (const [label,value] of entries) {
    const cell = ui.append('div','',grid)
    ui.append('small',label,cell)
    ui.append('strong',value,cell)
  }
}

export function ratioText(shot) {
  return shot.ratio ? '1∶'+pretty(shot.ratio) : '—'
}

export function shotPreview(ui,row,shot,colors) {
  if (!shot || !Object.keys(shot.traces).length) return
  const canvas = ui.append('canvas','',row,'shot-preview')
  canvas.width = 176
  canvas.height = 72
  canvas.setAttribute('aria-hidden','true')
  const labels = channels()
  canvas.title = Object.keys(shot.traces).map(key=>labels[key]).join(' · ')
  if (shot.stats.peak!=null) canvas.title += ' · '+t('峰压')+' '+pretty(shot.stats.peak)+' bar'
  row.insertBefore(canvas,row.querySelector('.journal-aside'))
  const pen = canvas.getContext('2d')
  if (!pen) return canvas.remove()
  row.classList.add('with-preview')
  const styles = colors ? null : getComputedStyle(canvas)
  let max = Math.max(10,shot.stats.peak)
  for (const trace of Object.values(shot.traces)) {
    for (let i=1;i<trace.length;i+=3) max = Math.max(max,trace[i])
  }
  pen.lineJoin = 'round'
  for (const [key,trace] of Object.entries(shot.traces)) {
    pen.strokeStyle = colors ? colors[key] : styles.getPropertyValue('--'+key)
    pen.lineWidth = key==='pressure' ? 4 : 3
    pen.beginPath()
    for (let i=0;i<trace.length;i+=3) {
      const x = 3+trace[i]*170
      const y = 68-64*trace[i+1]/max
      if (!i || trace[i+2]) pen.moveTo(x,y)
      else pen.lineTo(x,y)
    }
    pen.stroke()
  }
}

export function graph(canvas, shots, channel, offsets, cursor) {
  const width = canvas.width
  const height = canvas.height
  const pen = canvas.getContext('2d')
  const styles = getComputedStyle(canvas)
  const color = name=>styles.getPropertyValue('--'+name).trim()
  const left = 88
  const right = width-48
  const top = 38
  const bottom = height-62
  const shift = index=>offsets?.[index] ?? 0
  const start = Math.min(...shots.map((shot,i)=>-shift(i)))
  const end = Math.max(0,...shots.map((shot,i)=>shot.stats.duration-shift(i)))
  if (!pen) return {start,end,left,right,width}
  const x = time=>end===start ? (left+right)/2 : left+(right-left)*(time-start)/(end-start)
  let min = channel === 'temperature' ? Infinity : 0
  let max = -Infinity
  const combined = channel==='combined'
  const curves = combined ? ['pressure','inlet','outlet'] : [channel]
  for (const shot of shots) for (const point of shot.points) {
    for (const key of curves) {
      if (!Number.isFinite(point[key])) continue
      min = Math.min(min,point[key])
      max = Math.max(max,point[key])
    }
  }
  min = Number.isFinite(min) ? Math.floor(min) : 0
  max = Math.max(min+1,Math.ceil(max))
  const y = value=>bottom-(bottom-top)*(value-min)/(max-min)
  pen.fillStyle = color('paper')
  pen.fillRect(0,0,width,height)
  pen.font = '27px Inter, sans-serif'
  pen.fillStyle = color('soft')
  pen.lineWidth = 2
  for (let i=0;i<=4;i++) {
    const value = min+(max-min)*i/4
    const time = start+(end-start)*i/4
    pen.textAlign = 'right'
    pen.fillText(one(value),left-12,y(value)+9,left-17)
    pen.textAlign = 'center'
    if (end!==start || i===0) pen.fillText(one(time)+'s',x(time),bottom+42,96)
    pen.strokeStyle = color('line')
    pen.beginPath()
    pen.moveTo(left,y(value))
    pen.lineTo(right,y(value))
    pen.stroke()
  }
  if (cursor != null) {
    pen.strokeStyle = color('soft')
    pen.beginPath()
    pen.moveTo(x(cursor),top)
    pen.lineTo(x(cursor),bottom)
    pen.stroke()
  }
  function trace(shot,index,key) {
    const tint = color(combined || shots.length===1 ? key : index ? 'inlet' : 'pressure')
    pen.strokeStyle = pen.fillStyle = tint
    pen.lineWidth = 5
    pen.setLineDash(index ? [13,9] : [])
    pen.beginPath()
    let connected = false
    for (const point of shot.points) {
      const value = point[key]
      if (!Number.isFinite(value)) { connected = false; continue }
      const horizontal = x(point.time-shift(index))
      if (connected && !point.gap) pen.lineTo(horizontal,y(value))
      else pen.moveTo(horizontal,y(value))
      connected = true
    }
    pen.stroke()
    pen.setLineDash([])
    if (cursor == null) return
    const value = seriesAt(shot,cursor,shift(index))?.[key]
    if (Number.isFinite(value)) {
      pen.beginPath()
      pen.arc(x(cursor),y(value),9,0,Math.PI*2)
      pen.fill()
    }
  }
  for (const [index,shot] of shots.entries()) for (const key of curves) trace(shot,index,key)
  return {start,end,left,right,width}
}

function channels() {
  return {pressure:t('压力')+' bar',inlet:t('进水')+' mL/s',outlet:t('杯流')+' g/s',temperature:t('水温')+' °C',weight:t('液重')+' g'}
}

function measuredChannels(shot,labels) {
  return Object.keys(labels).filter(key=>shot.points.some(point=>Number.isFinite(point[key])))
}

function timeline(ui,panel,label,draw) {
  const plot = ui.append('canvas','',panel,'pair-chart')
  plot.width = 1040
  plot.height = 400
  const range = ui.append('input','',panel,'pair-range')
  range.type = 'range'
  range.step = '.01'
  range.setAttribute('aria-label',label)
  let bounds, position
  let scheduled = false
  function render(time=position) {
    bounds = draw(plot,time)
    position = clamp(time,bounds.start,bounds.end)
    ui.attribute(range,'min',bounds.start)
    ui.attribute(range,'max',bounds.end)
    if (+range.value !== position) range.value = position
    ui.attribute(range,'aria-valuetext',pretty(position)+' s')
  }
  function seek(event) {
    const area = plot.getBoundingClientRect()
    if (!area.width || !bounds.width) return
    const x = (event.clientX-area.left)*bounds.width/area.width
    const fraction = clamp((x-bounds.left)/(bounds.right-bounds.left),0,1)
    return bounds.start+(bounds.end-bounds.start)*fraction
  }
  function follow(event) {
    const time = seek(event)
    if (time == null) return
    position = time
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(()=>{
      scheduled = false
      if (plot.isConnected) render()
    })
  }
  range.oninput = ()=>render(+range.value)
  plot.onpointerdown = event=>{
    plot.setPointerCapture(event.pointerId)
    const time = seek(event)
    if (time != null) render(time)
  }
  plot.onpointermove = event=>{if (plot.hasPointerCapture(event.pointerId)) follow(event)}
  return render
}

export function shotChart(ui,panel,shot) {
  const labels = channels()
  const measured = measuredChannels(shot,labels)
  if (!measured.length) return ui.append('p',t('缺少曲线采样。'),panel)
  const enabled = new Set(measured)
  const layers = new Set()
  const plan = planIssue(shot.plan) ? null : shot.plan
  const section = ui.append('section','',panel,'shot-chart')
  const top = ui.append('div','',section,'shot-heading')
  ui.append('strong',t('实测曲线'),top)
  const stamp = ui.append('span','',top)
  const legend = ui.append('div','',section,'shot-legend')
  let target, reference, overlay
  if (shot.points.some(point=>point.target!=null)) {
    enabled.add('target')
    target = ui.button(legend,'',()=>toggle('target'),'shot-target')
  }
  const controls = ui.append('div','',section,'shot-channels')
  const fields = new Map()
  function toggle(key) {
    if (enabled.has(key)) {
      if (!measured.some(name=>name!==key && enabled.has(name))) return
      enabled.delete(key)
    } else enabled.add(key)
    refresh()
  }
  for (const [key,label] of Object.entries(labels)) {
    const button = ui.button(controls,'',()=>toggle(key))
    button.dataset.channel = key
    button.style.setProperty('--channel','var(--'+key+')')
    ui.append('small',label,button)
    const value = ui.append('strong','',button)
    fields.set(key,{button,value})
  }
  function refresh(time) {
    const compare = enabled.has('reference')
    overlay?.setAttribute('aria-pressed',compare)
    target?.setAttribute('aria-pressed',enabled.has('target'))
    layers.clear()
    if (enabled.has('target')) layers.add('target')
    for (const [key,field] of fields) {
      field.button.disabled = !measured.includes(key) && !(compare && field.inReference)
      if (!field.button.disabled && enabled.has(key)) layers.add(key)
      field.button.setAttribute('aria-pressed',layers.has(key))
      if (field.previous) field.previous.hidden = !compare
    }
    show(time)
  }
  const show = timeline(ui,section,t('拖动曲线查看本杯读数'),(plot,position)=>{
    const ghost = enabled.has('reference') ? reference : null
    const end = Math.max(shot.stats.duration,ghost?.stats.duration ?? 0)
    const time = Math.min(position,end)
    const index = sampleIndex(shot,time)
    const point = shot.points[index]
    const ghostPoint = ghost && seriesAt(ghost,time,false)
    ui.put(stamp,pretty(time)+' s')
    if (target) {
      const goal = point?.target!=null ? pretty(point.target)+(point.flow ? ' mL/s' : ' bar') : '—'
      ui.put(target,t('目标')+' '+goal)
      target.style.setProperty('--goal',point?.flow ? 'var(--inlet)' : 'var(--target)')
    }
    for (const [key,field] of fields) {
      ui.put(field.value,pretty(point?.[key]))
      if (field.previous) ui.put(field.previous,pretty(ghostPoint?.[key]))
    }
    const bounds = drawGraph(plot,{
      points:shot.points,plan,statsSummary:shot.stats,layers,extent:end,
      inspector:true,cursorTime:time,index,
      ghost:ghost?.points,ghostTemperature:true,ghostPoint,
      stroke:ui.preferences.stroke,threshold:ui.preferences.threshold
    })
    return {...bounds,start:0,end}
  })
  function addReference() {
    const selected = ui.ghost()
    if (!panel.isConnected || !selected?.points.length || selected.record.id===shot.record.id) return
    const available = measuredChannels(selected,labels)
    if (!available.length) return
    reference = selected
    enabled.add('reference')
    const name = t('参考 · ')+shortName(selected.title)+' · '+new Date(selected.record.timestamp).toLocaleString(dateLocale())
    overlay = ui.button(legend,name,()=>toggle('reference'),'shot-reference')
    for (const [key,field] of fields) {
      field.inReference = available.includes(key)
      if (!measured.includes(key) && field.inReference) enabled.add(key)
      field.previous = ui.append('span','',field.button,'reference-reading')
    }
  }
  addReference()
  refresh(shot.stats.duration)
  panel.redraw = show
  if (ui.reference() && !ui.ghost() && ui.reference()!==shot.record.id) {
    ui.loadReference().then(()=>{
      addReference()
      if (reference) refresh()
    })
  }
}

export function compareShots(ui,a,b,comparison,back,coach,backLabel=t('返回历史')) {
  const {append,button,sheet} = ui
  const panel = sheet('pair',t('两杯对比'))
  if (!panel) return
  button(panel,backLabel,back)
  const shots = [a,b]
  for (const [i,shot] of shots.entries()) {
    const name = (i ? 'B · ' : 'A · ')+shortName(shot.title)+' · '+new Date(shot.record.timestamp).toLocaleString(dateLocale())
    const line = append('div','',panel,'pair-key')
    append('strong',name,line)
    button(line,t('设为参考'),()=>{ui.setGhost(shot);ui.close()}).disabled = !shot.points.length
  }
  const labels = channels()
  const phases = coach?.phaseOffsets(shots)
  if (shots.every(shot=>shot.points.length)) {
    const controls = append('div','',panel,'filters')
    const field = append('select','',controls,'entry')
    for (const [key,name] of Object.entries(labels)) append('option',name,field).value = key
    append('option',t('压力与两路流量'),field).value = 'combined'
    field.setAttribute('aria-label',t('对比曲线'))
    let offsets = null
    const byStart = button(controls,t('起点对齐'),()=>{offsets=null;show(0)})
    const byDrop = button(controls,t('首滴对齐'),()=>{offsets=shots.map(shot=>shot.stats.first);show(0)})
    byDrop.disabled = shots.some(shot=>shot.stats.first == null)
    const byPhase = phases && button(controls,t('主段对齐'),()=>{offsets=phases;show(0)})
    const combined = append('small',t('A 实线 · B 虚线'),panel,'pair-legend')
    for (const key of ['pressure','inlet','outlet']) append('span',labels[key],combined).style.color='var(--'+key+')'
    const show = timeline(ui,panel,t('对比时刻'),(plot,time)=>{
      ui.attribute(byStart,'aria-pressed',!offsets)
      ui.attribute(byDrop,'aria-pressed',!!offsets && offsets!==phases)
      if (byPhase) ui.attribute(byPhase,'aria-pressed',offsets===phases)
      combined.hidden = field.value!=='combined'
      for (const [index,shot] of shots.entries()) {
        const point = seriesAt(shot,time,offsets?.[index] ?? 0)
        const {label,values} = cells[index]
        ui.put(label,(index ? 'B  ' : 'A  ')+one(point?.time)+' s')
        for (const [key,cell] of values) ui.put(cell,pretty(point?.[key]))
      }
      return graph(plot,shots,field.value,offsets,time)
    })
    const heading = append('div','',panel,'pair-head')
    for (const name of [t('时间 s'),...Object.values(labels)]) append('small',name,heading)
    const samples = append('div','',panel,'pair-samples')
    const cells = shots.map(()=>{
      const line = append('div','',samples)
      const label = append('strong','',line)
      const values = Object.entries(labels).map(([key,name])=>{
        const cell = append('span','',line)
        cell.title = name
        return [key,cell]
      })
      return {label,values}
    })
    field.onchange = ()=>show()
    show(0)
    panel.redraw=show
    panel.inspectPhase = (index,time)=>{
      field.value='combined'
      offsets=phases
      show(time-(offsets?.[index] ?? 0))
      controls.scrollIntoView({block:'start'})
    }
  } else append('p',t('缺少曲线采样。'),panel)
  coach?.pair(panel,shots)
  comparison(panel,a.stats,b.stats,shots)
  exportActions(ui,panel,shots)
}

function shareImage(ui,panel,shot) {
  const image = ui.append('canvas','',panel,'share-card')
  image.width = 1200
  image.height = 820
  const pen = image.getContext('2d')
  const styles = getComputedStyle(image)
  pen.fillStyle = styles.getPropertyValue('--paper')
  pen.fillRect(0,0,1200,820)
  pen.fillStyle = styles.getPropertyValue('--ink')
  pen.font = 'bold 48px Inter, sans-serif'
  pen.fillText('Trace Pro AI   /   '+shortName(shot.title),60,90,1080)
  pen.font = '32px Inter, sans-serif'
  pen.fillText([pretty(shot.dose)+' g → '+one(shot.stats.netWeight)+' g',ratioText(shot),one(shot.stats.duration)+' s',t('峰压')+' '+pretty(shot.stats.peak)+' bar'].join('    ·    '),60,171,1080)
  pen.fillText(t('压力')+'  /  bar',60,251)
  const plot = document.createElement('canvas')
  plot.width = 1110
  plot.height = 460
  panel.append(plot)
  graph(plot,[shot],'pressure',null,null)
  pen.drawImage(plot,45,280)
  plot.remove()
  pen.fillText(new Date(shot.record.timestamp).toLocaleString(dateLocale()),60,780)
  const url = image.toDataURL('image/png')
  const preview = ui.append('img','',panel,'share-card')
  preview.alt = t('萃取总结')
  preview.src = url
  image.remove()
  return url
}

export function exportActions(ui,panel,shots) {
  const buttons = ui.append('div','',panel,'filters')
  const preview = ui.append('div','',panel,'export-preview')
  async function offer(type) {
    preview.replaceChildren()
    let values = shots
    let json
    if (type!=='csv' && !shots[0].points) {
      const wait = ui.append('p',t('读取中…'),preview)
      const parts = []
      let loaded = 0
      let failed = false
      await readShots(ui.gateway,shots.map(shot=>shot.record.id),()=>wait.isConnected && !failed,(record,index)=>{
        if (!record) { failed = true; return }
        if (type==='png') values = [analyze(record)]
        else parts[index] = JSON.stringify(record)
        wait.textContent = t('读取中…')+' '+(++loaded)+' / '+shots.length
      })
      if (!wait.isConnected) return
      if (failed) throw Error(t('记录不存在'))
      wait.remove()
      if (type==='json') json = '['+parts.join(',')+']'
    }
    const filename = 'trace-pro-'+shots[0].record.id+'.'+type
    const link = ui.append('a',t('保存文件')+' · '+filename,preview)
    link.download = filename
    if (type === 'png') link.href = shareImage(ui,preview,values[0])
    else {
      const text = type==='csv' ? exportCsv(shots) : json ?? JSON.stringify(shots.map(shot=>shot.record),null,2)
      const blob = new Blob([text],{type:type==='csv'?'text/csv;charset=utf-8':'application/json'})
      const url = URL.createObjectURL(blob)
      link.href = url
      setTimeout(()=>URL.revokeObjectURL(url),120000)
      const area = ui.append('textarea','',preview,'entry')
      area.readOnly = true
      area.value = text
      area.onclick = ()=>area.select()
    }
    link.click()
  }
  for (const type of ['csv','json','png']) {
    if (type==='png' && (shots.length!==1 || !(shots[0].points?.length || shots[0].stats.duration!=null))) continue
    ui.button(buttons,t('导出')+' '+type.toUpperCase(),()=>offer(type).catch(err=>ui.error(panel,err)))
  }
}

export async function trends(ui,back,days=7) {
  const panel = ui.sheet('trends',t('萃取统计'))
  if (!panel) return
  const {append,button,gateway} = ui
  const bar = append('div','',panel,'filters')
  button(bar,t('返回历史'),back)
  for (const n of [7,30]) button(bar,countLabel(n,'天'),()=>trends(ui,back,n)).setAttribute('aria-pressed',n===days)
  const wait = append('p',t('读取中…'),panel)
  const active = ()=>panel.isConnected
  const start = new Date()
  start.setHours(0,0,0,0)
  start.setDate(start.getDate()-days+1)
  try {
    const rows = await metadata(gateway,active,{},start.getTime())
    if (!active()) return
    if (!rows.length) { wait.textContent = t('暂无记录。'); return }
    const stats = statsFor(rows)
    numbers(ui,panel,[[t('杯数'),rows.length],[t('用豆量'),pretty(stats.grams)+' g'],[t('平均评分'),pretty(stats.rating)]])
    const chart = append('div','',panel,'daily-chart')
    const counts = new Map()
    for (const row of rows) {
      const day = new Date(row.timestamp).toDateString()
      counts.set(day,(counts.get(day) || 0)+1)
    }
    const max = Math.max(...counts.values())
    for (let i=0;i<days;i++) {
      const day = new Date(start)
      day.setDate(day.getDate()+i)
      const n = counts.get(day.toDateString()) || 0
      const bar = append('div','',chart)
      bar.title = day.toLocaleDateString(dateLocale())+' · '+countLabel(n,'杯')
      const fill = append('span',n || '',bar)
      fill.style.height = 74*n/max+'%'
      append('small',days===7 || i%5===0 || i===29 ? day.getDate() : '',bar)
    }
    append('small',t('每日杯数 · 按本地日期'),panel)
    const values = []
    let loaded = 0
    await detailsFor(gateway,rows,active,(value,i)=>{
      if (value) values[i] = value
      if (++loaded % 5 === 0) wait.textContent = t('读取中…')+' '+loaded+' / '+rows.length
    })
    if (!active()) return
    const ready = values.filter(Boolean)
    wait.textContent = t('已读取曲线')+' '+ready.length+' / '+rows.length
    append('h3',t('稳定性 · 标准差'),panel)
    numbers(ui,panel,[[t('总时长'),deviation(ready.map(v=>v.stats.duration))+' s'],[t('液重'),deviation(ready.map(v=>v.stats.netWeight))+' g'],[t('峰压'),deviation(ready.map(v=>v.stats.peak))+' bar']])
    append('small',t('各项忽略缺失值。标准差越小，波动越小，少于两杯时显示 —。'),panel)
    if (ready.length) exportActions(ui,panel,ready)
  } catch (err) { ui.error(panel,err) }
}
