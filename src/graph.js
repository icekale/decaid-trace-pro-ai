import { t } from './i18n.js'
import { clamp, one, pretty, segments, stageName, shortStage } from './recipe.js'

export function canvasContext(canvas,width,height){
 const density=Math.min(3,Math.max(1,window.devicePixelRatio||1))
 const pixels=Math.max(1,Math.round(width*density))
 const rows=Math.max(1,Math.round(height*density))
 if(canvas.width!==pixels||canvas.height!==rows){canvas.width=pixels;canvas.height=rows}
 const context=canvas.getContext('2d')
 context.setTransform(pixels/width,0,0,rows/height,0,0)
 context.clearRect(0,0,width,height)
 return context
}

function dialIntervals(maximum) {
  if (!Number.isInteger(maximum)) return 1
  if (maximum < 120 && maximum%6 === 0) return 6
  if (maximum%4 === 0) return 4
  return maximum%5 === 0 ? 5 : 2
}

export function drawDial(canvas, view, key, amount = key === 'time' ? view.statsSummary.duration : view.netYield) {
  const {width,height} = canvas.getBoundingClientRect()
  if (!width || !height) return
  const {context,color,segment,dot,label} = makePen(canvas,width,height)
  const timer = key === 'time'
  const {duration,first} = view.statsSummary
  const maximum = timer ? Math.max(60,Math.ceil((duration ?? 0)/60)*60) : view.plan?.weight
  const level = maximum > 0 && amount != null ? clamp(amount/maximum,0,1) : null
  const tint = color(timer ? 'accentBlue' : 'weight')
  const center = width/2
  const numbered = width >= 360 && maximum > 0
  const intervals = numbered ? dialIntervals(maximum) : timer ? 6 : 5
  const radius = width*(numbered ? .383 : .438)
  const angle = fraction => Math.PI*(.75+fraction*1.5)
  const position = (fraction,r) => [center+r*Math.cos(angle(fraction)),center+r*Math.sin(angle(fraction))]
  const stroke = clamp(width*.023,3.5,12)
  function arc(fraction,ink,thickness) {
    context.beginPath()
    context.arc(center,center,radius,angle(0),angle(fraction))
    context.strokeStyle = ink
    context.lineWidth = thickness
    context.stroke()
  }
  arc(1,color('track') || color('line'),stroke*.72)
  const divisions = width >= 300 ? 5 : width >= 185 ? 2 : 1
  const steps = (intervals === 5 ? 10 : 12)*divisions
  const faint = color('faint')
  for (let i=0;i<=steps;i++) {
    const major = i%divisions === 0
    const fraction = i/steps
    const lit = level > 0 && fraction <= level
    context.globalAlpha = major ? .94 : .42
    const inner = radius + width*.026
    segment(...position(fraction,inner),...position(fraction,inner+width*(major ? .027 : .013)),
      lit ? tint : faint,major ? Math.max(1.5,width*.0055) : 1)
  }
  context.globalAlpha = 1
  if (numbered) {
    for (let index=0;index<=intervals;index++) {
      const value = pretty(maximum*index/intervals)
      const [horizontal,vertical] = position(index/intervals,width*.47)
      const size = Math.min(17,width*.036,width*.14/value.length)
      label(value,clamp(horizontal,size*value.length*.33,width-size*value.length*.33),vertical,color('muted'),'center',size)
    }
  } else if (maximum > 0 && width >= 210) {
    const size = clamp(width*.037,11,18)
    label('0',width*.19,width*.755,color('muted'),'left',size)
    label(pretty(maximum),width*.81,width*.755,color('muted'),'right',size)
  }
  if (level == null) return
  if (level > 0) {
    const sweep = context.createLinearGradient(0,height,width,0)
    sweep.addColorStop(0,tint+'96')
    sweep.addColorStop(.64,tint)
    arc(level,sweep,stroke)
  }
  if (timer && first != null && duration > 0) {
    dot(...position(first/maximum,radius),color('outlet'),stroke*.8,color('paper'),1.6)
  }
  dot(...position(level,radius),tint,stroke*.88,color('paper'),stroke*.32)
}

export function drawTrend(canvas, view, key) {
  const {width,height} = canvas.getBoundingClientRect()
  if (!width || !height) return
  const {context:ctx,color,dot,segment} = makePen(canvas,width,height)
  const {points,statsSummary} = view
  if (!statsSummary.duration || points.length < 2) return
  const x = time => 6 + time / statsSummary.duration * (width - 12)
  if (key === 'time') {
    const first = statsSummary.first
    if (first == null) return
    const y = height * .55
    segment(6,y,width-6,y,color('line'),3)
    segment(x(first),y,width-6,y,color('outlet'),3)
    dot(x(first),y,color('outlet'),4,color('paper'),1.5)
    return
  }
  const sample = (point,i) => key === 'weight' ? statsSummary.net[i] : point[key]
  let high = 1
  let low = 0
  for (let index = 0; index < points.length; index++) {
    const value = sample(points[index],index)
    if (value == null) continue
    high = Math.max(high,value)
    low = Math.min(low,value)
  }
  const tint = color(key)
  if (key !== 'weight' && height >= 32) segment(6,height-6,width-6,height-6,color('faint'),1,[3,5])
  const shade = ctx.createLinearGradient(0,0,0,height)
  shade.addColorStop(0,tint + (key === 'weight' ? '24' : '1c'))
  shade.addColorStop(1,tint+'00')
  ctx.fillStyle = shade
  ctx.strokeStyle = tint
  ctx.lineWidth = Math.min(2.6,1.65+width/460) * view.stroke
  let start = null
  let end = null
  let lastY = null
  function finish() {
    ctx.stroke()
    ctx.lineTo(end,height)
    ctx.lineTo(start,height)
    ctx.fill()
    start = null
  }
  for (let index = 0; index < points.length; index++) {
    const point = points[index]
    const value = sample(point,index)
    if (start != null && (point.gap || value == null)) finish()
    if (value == null) continue
    const y = 6 + (high - value) / (high - low) * (height - 12)
    lastY = y
    end = x(point.time)
    if (start == null) {
      start = end
      ctx.beginPath()
      ctx.moveTo(start,y)
    } else ctx.lineTo(end,y)
  }
  if (start != null) {
    finish()
    const missing = key === 'weight' ? view.netYield == null : key === 'outlet' && view.missingCup
    if (!view.stale && !missing) {
      dot(end,lastY,tint,width>180 ? 4 : 3,color('paper'),1.5)
    }
  }
}

function makePen(canvas,width,height){
 const context=canvasContext(canvas,width,height)
 const palette=getComputedStyle(canvas)
 const fontFamily=palette.fontFamily || 'Inter, sans-serif'
 const colors = {}
 const color = key => colors[key] ??= palette.getPropertyValue('--'+key).trim()
 function segment(startX,startY,endX,endY,tint,thickness=1,dashes=[]){
  context.beginPath();context.moveTo(startX,startY);context.lineTo(endX,endY)
  context.strokeStyle=tint;context.lineWidth=thickness;context.setLineDash(dashes);context.stroke();context.setLineDash([])
 }
 function label(content,pointX,pointY,tint,alignment='center',size=17.3,weight=480){
  context.fillStyle=tint
  context.font=`${weight} ${size}px ${fontFamily}`
  context.textAlign=alignment;context.textBaseline='middle';context.fillText(content,pointX,pointY)
 }
 function dot(pointX,pointY,tint,radius=5,edge=color('paper'),thickness=2.4){
  context.beginPath();context.arc(pointX,pointY,radius,0,Math.PI*2);context.fillStyle=tint;context.fill()
  context.strokeStyle=edge;context.lineWidth=thickness;context.stroke()
 }
 context.lineJoin='round';context.lineCap='round'
 return {context,color,segment,label,dot,fontFamily}
}

const latest = values => values[values.length - 1]

function stageMap(plan, points, live) {
  const nominal = segments(plan)
  if (!points.length) return nominal
  const actual = []
  for (const row of points) {
    if (row.phase < 0 || !nominal[row.phase]) continue
    if (latest(actual)?.index !== row.phase) {
      if (actual.length) latest(actual).finish = row.time
      actual.push({ ...nominal[row.phase], start: row.time, finish: row.time })
    } else latest(actual).finish = row.time
  }
  const active = latest(actual)
  if (!active || !live) return actual
  const shift = active.start - nominal[active.index].start
  active.finish = Math.max(active.finish, nominal[active.index].finish + shift)
  const offset = active.finish - nominal[active.index].finish
  for (const marker of nominal.slice(active.index + 1)) {
    actual.push({ ...marker, start: marker.start + offset, finish: marker.finish + offset })
  }
  return actual
}

export function nearestNode(nodes, x, y) {
  let distance = Infinity
  let nearest = -1
  for (const [index,node] of Array.from(nodes).entries()) {
    const box = node.getBoundingClientRect()
    const delta = Math.hypot(x - box.left - box.width / 2, y - box.top - box.height / 2)
    if (delta < distance) {
      nearest = index
      distance = delta
    }
  }
  return nearest
}

export function scales(scene) {
  const { points, plan, proposal, live } = scene
  const timeline = stageMap(plan, points, live)
  const markers = segments(proposal)
  const end = Math.max(latest(scene.ghost || [])?.time || 0, latest(points)?.time || 0, latest(markers)?.finish || 0, latest(timeline)?.finish || 0)
  const tick = end > 150 ? 30 : end > 65 ? 10 : end > 20 ? 5 : end > 10 ? 2 : 1
  const extent = scene.drag?.extent || scene.extent || Math.max(5, Math.ceil((end || 35) / tick) * tick)
  let maxWeight = Math.max(40, plan?.weight || 0, proposal?.weight || 0)
  let tempLow = 90
  let tempHigh = 100
  let high = 10
  for (let index = 0; index < points.length; index++) {
    const row = points[index]
    const mass = scene.statsSummary?.net ? scene.statsSummary.net[index] : row.weight
    maxWeight = Math.max(maxWeight, mass ?? 0)
    high = Math.max(high, row.pressure ?? 0, row.inlet ?? 0, row.outlet ?? 0, row.target ?? 0)
    if (row.temperature != null && row.temperature > 0) {
      tempLow = Math.min(tempLow, row.temperature)
      tempHigh = Math.max(tempHigh, row.temperature)
    }
  }
  for (const row of scene.ghost || []) {
    maxWeight = Math.max(maxWeight, row.weight ?? 0)
    high = Math.max(high, row.pressure ?? 0, row.inlet ?? 0, row.outlet ?? 0)
    if (scene.ghostTemperature && row.temperature > 0) {
      tempLow = Math.min(tempLow, row.temperature)
      tempHigh = Math.max(tempHigh, row.temperature)
    }
  }
  for (const step of [...timeline, ...markers]) high = Math.max(high, step.from, step.to)
  const levelMax = scene.drag?.levelMax || (high > 10.05 ? 2 * Math.ceil(high / 2) : 10)
  tempLow = 5 * Math.floor(tempLow / 5)
  tempHigh = 5 * Math.ceil(tempHigh / 5)
  return { extent, tick, levelMax, tempLow, tempHigh, weightMax: 10 * Math.ceil(maxWeight / 10), timeline, markers }
}

const backgrounds = new WeakMap()
const chartSpacing = {
  classic: {stage:1.05,top:2.5,bottom:2.22,time:1.05},
  professional: {stage:.94,top:2.18,bottom:1.9,time:1.03},
  roomy: {stage:1,top:2.65,bottom:2.35,time:.94},
  compact: {stage:.62,top:2.14,bottom:1.85,time:.52}
}

export function drawGraph(canvas, scene) {
  const { width, height } = canvas.getBoundingClientRect()
  if (width <= 0 || height <= 0) return null
  const { context, color, segment, label, dot, fontFamily } = makePen(canvas, width, height)
  const { points, plan, proposal, layers, index, inspector, selected, live } = scene
  const { extent, levelMax, tempLow, tempHigh, weightMax, timeline, markers, tick } = scales(scene)
  const daybreak = scene.layout === 'daybreak'
  const classic = scene.layout === 'classic'
  const professional = scene.layout === 'pro'
  const pro = professional || daybreak
  const compact = width < 550
  const size = compact ? 12 : clamp(width / 76, 13.4, 15)
  const annotation = Math.max(11, size * .9)
  const unit = size / 15
  const inset = pro ? size * (compact ? .34 : .7) : classic ? size * .65 : 0
  const left = inset + size * (layers.has('temperature') ? 4.95 : 1.9)
  const right = width - inset - size * (layers.has('weight') ? weightMax >= 100 ? 3.1 : 2.5 : 1.55)
  if (right <= left) return null
  const spacious = (pro || classic) && height >= 170
  const spacing = classic ? chartSpacing.classic : professional ? chartSpacing.professional :
    spacious ? chartSpacing.roomy : chartSpacing.compact
  const top = size * spacing.top
  const bottom = Math.max(top + 30, height - size * spacing.bottom)
  const baseline = height - size * spacing.time
  const stageY = size * spacing.stage
  const edge = top - size * .62
  const timeAt = seconds => left + seconds / extent * (right - left)
  const levelAt = level => bottom - level / levelMax * (bottom - top)
  const massAt = mass => bottom - mass / weightMax * (bottom - top)
  const tempAt = degrees => bottom - (degrees - tempLow) / (tempHigh - tempLow) * (bottom - top)
  const muted = color('muted')
  const grid = color('line')
  const axis = color('axis')
  const stroke = scene.stroke || 1
  const draft = color('draft')
  const focus = points[index]
  const cursorTime = scene.cursorTime ?? focus?.time
  const cursor = timeAt(cursorTime ?? 0)
  const tuning = selected >= 0 && Boolean(proposal)
  const final = latest(points)
  const {channel, inspectedReading} = scene
  let cursorLabel = one(cursorTime) + ' s'
  if (inspectedReading) {
    const reading = cursorLabel + ' · ' + inspectedReading
    if (bubbleWidth(reading,annotation) <= right - left) cursorLabel = reading
  }
  const timestamp = cursorTime != null && !tuning && (inspector || (live && pro && spacious && !compact && !proposal && !scene.stale))
  const halfLabel = (pro || classic) && timestamp ? bubbleWidth(cursorLabel,annotation)/2 : size*2.15
  const capX = clamp(cursor, left + halfLabel, right - halfLabel)
  const stepSize = tick * Math.max(1, Math.ceil(extent * size * 3.5 / (tick * (right - left))))
  const stagePlan = proposal || plan
  const backgroundKey = live && !inspector && !proposal ? JSON.stringify([
    width,height,canvas.width,canvas.height,extent,tick,levelMax,tempLow,tempHigh,weightMax,muted,grid,axis,scene.layout,
    color('weight'),color('temperature'),color('inlet'),color('pressure'),left,right,focus?.phase,
    document.documentElement.lang,document.fonts?.status,stagePlan?.profile.beverage_type,timeline.map(marker=>[
      marker.index,marker.start,marker.finish,marker.mode,stagePlan.profile.steps[marker.index].name
    ])
  ]) : null
  const previous = backgrounds.get(canvas)
  if (backgroundKey && previous?.key===backgroundKey) {
    context.drawImage(previous.image,0,0,width,height)
  } else {
    if (pro) {
      for (let moment=0; moment<=extent; moment+=stepSize) {
        const x = timeAt(moment)
        segment(x,top,x,bottom,grid+(professional ? '80' : 'a6'),unit)
        segment(x,bottom,x,bottom+4*unit,muted,unit)
      }
    }
    for (const marker of proposal ? markers : timeline) {
      const first = timeAt(marker.start)
      const finish = timeAt(marker.finish)
      const room = finish - first
      if (room <= 0) continue
      const active = proposal ? selected === marker.index : focus?.phase === marker.index
      const tint = proposal ? draft : marker.mode === 'flow' ? color('inlet') : color('pressure')
      if (pro && room > 4) {
        segment(first+1.5,edge,finish-1.5,edge,active ? tint : tint+'62',unit*(active ? 3 : 2))
      }
      if (active) {
        const haze = context.createLinearGradient(0, edge, 0, bottom)
        haze.addColorStop(0, tint + '13')
        haze.addColorStop(1, tint + '00')
        context.fillStyle = haze
        context.fillRect(first, edge, room, bottom - edge)
        if (!pro) segment(first, edge, finish, edge, tint, unit * 1.92)
      }
      if (marker.start > 0) segment(first, edge + 2 * unit, first, bottom, pro ? muted+'85' : grid, unit, [2.5 * unit, 4 * unit])
      const step = stagePlan.profile.steps[marker.index]
      const title = stageName(step,stagePlan.profile.beverage_type)
      const fontSize = size * .97
      const weight = active ? 600 : 470
      context.font = weight + ' ' + fontSize + 'px ' + fontFamily
      const fits = text => context.measureText(text).width <= room - size * .3
      const caption = [title, shortStage(step.name)].find(text => text && fits(text))
      if (caption) label(caption, (first + finish) / 2, stageY, active ? tint : muted, 'center', fontSize, weight)
    }
    const fullRows = levelMax === 12 ? 6 : 5
    const rows = bottom - top < size * 5.5 ? Math.floor(fullRows / 2) : fullRows
    for (let row = 0; row <= rows; row++) {
      const fraction = row / rows
      const ordinate = levelAt(fraction * levelMax)
      const ruled = axis && row > 0
      segment(left, ordinate, right, ordinate, grid, Math.max(.8, unit * .9), ruled ? [2*unit,4*unit] : [])
      if (axis) segment(left,ordinate,left+5*unit,ordinate,axis,1.25*unit)
      label(pretty(fraction * levelMax), left - size * .52, ordinate, muted, 'right', size * .94)
      if (layers.has('weight')) label(pretty(tenthMass(fraction * weightMax)) + (row === rows ? 'g' : ''), right + size * .48, ordinate, color('weight'), 'left', annotation)
    }
    if (layers.has('temperature')) {
      const maxTicks = Math.max(1, Math.floor((bottom - top) / (annotation * 1.6)))
      const step = 5 * Math.ceil((tempHigh - tempLow) / (5 * maxTicks))
      const tint = color('temperature')
      const labelX = left - size * 2.8
      for (let degrees = tempHigh; degrees >= tempLow; degrees -= step) {
        const y = tempAt(degrees)
        label(degrees + '°', labelX, y, tint, 'right', annotation)
        segment(labelX + size * .15, y, labelX + size * .55, y, tint, 1.4 * unit)
      }
    }
    if (axis) {
      const subdivisions = timeAt(stepSize) - left >= size*5 ? 5 : 2
      for (let i=0; i*stepSize<=extent*subdivisions; i++) {
        const x = timeAt(i*stepSize/subdivisions)
        const major = i%subdivisions === 0
        segment(x,bottom,x,bottom+(major ? 5 : 2.5)*unit,axis,major ? 1.3*unit : unit)
      }
    }
    if (backgroundKey) {
      const image = previous?.image || document.createElement('canvas')
      if (image.width !== canvas.width) image.width = canvas.width
      if (image.height !== canvas.height) image.height = canvas.height
      const buffer = image.getContext('2d')
      buffer.globalCompositeOperation = 'copy'
      buffer.drawImage(canvas,0,0)
      backgrounds.set(canvas,{key:backgroundKey,image})
    } else backgrounds.delete(canvas)
  }
  for (let moment = 0; moment <= extent; moment += stepSize) {
    const tickX = timeAt(moment)
    if (timestamp && Math.abs(tickX - capX) < halfLabel + size * (pro ? 1.65 : 1.15)) continue
    label(moment + (moment + stepSize > extent ? ' s' : ''), tickX, baseline, muted, 'center', size * .93)
  }
  function bubbleWidth(text, labelSize) {
    context.font = '600 ' + labelSize + 'px ' + fontFamily
    return context.measureText(text).width + size * 1.18
  }
  function bubble(text, center, ordinate, background, ink, labelSize) {
    const width = bubbleWidth(text,labelSize)
    const position = clamp(center, left + width / 2, right - width / 2)
    context.beginPath()
    if (context.roundRect) context.roundRect(position - width / 2, ordinate - size * .76, width, size * 1.52, .46 * size)
    else context.rect(position - width / 2, ordinate - size * .76, width, size * 1.52)
    context.fillStyle = background
    context.fill()
    label(text, position, ordinate, ink, 'center', labelSize, 600)
  }
  if (cursorTime != null && !tuning) {
    if (inspectedReading) {
      const y = levelAt(focus[channel])
      segment(left,y,right,y,color(channel)+'99',unit,[4*unit,4*unit])
    }
    segment(cursor, edge + size * .3, cursor, bottom, color(inspector ? 'ink' : 'soft') + '91', (inspector ? 1.9 : 1.24) * unit, [3 * unit, 3 * unit])
    if (timestamp) bubble(cursorLabel,capX,spacing === chartSpacing.compact ? baseline-size*.27 : baseline,color('ink'),color('paper'),annotation)
  }
  context.save()
  context.beginPath()
  context.rect(left - unit * 6, top - unit * 6, right - left + unit * 12, bottom - top + unit * 12)
  context.clip()
  function trace(key, field, project, thickness, dashes = [], mode = null) {
    if (!layers.has(field)) return
    const tint = color(key)
    const value = (row, index) => field === 'weight' ? scene.statsSummary.net[index] : row[field]
    const dash = dashes.map(length=>length*unit)
    let start = null
    const shade = key === 'pressure' ? context.createLinearGradient(0, top, 0, bottom) : null
    if (shade) {
      shade.addColorStop(0, tint + (daybreak ? '8c' : axis ? '18' : '21'))
      shade.addColorStop(1, tint + '02')
    }
    function finish(last) {
      context.lineWidth = thickness * unit * stroke
      context.strokeStyle = tint
      context.setLineDash(dash)
      context.stroke()
      context.setLineDash([])
      if (shade) {
        context.lineTo(timeAt(last.time), bottom)
        context.lineTo(start, bottom)
        context.closePath()
        context.fillStyle = shade
        context.fill()
      }
      start = null
    }
    for (let position = 0; position < points.length; position++) {
      const row = points[position]
      const sample = mode === null || row.flow === mode ? value(row,position) : null
      if (start != null && (row.gap || sample == null)) finish(points[position - 1])
      if (sample == null) continue
      if (start == null) {
        context.beginPath()
        start = timeAt(row.time)
        context.moveTo(start, project(sample))
      } else context.lineTo(timeAt(row.time), project(sample))
    }
    if (start != null) finish(final)
    if (focus && (mode === null || focus.flow === mode) && value(focus,index) != null) {
      const size = field === 'target' ? 3.05 : shade ? 4.1 : 3.33
      if (pro && channel === field && !scene.stale && !tuning) {
        dot(cursor,project(focus[channel]),tint+'29',9*unit,tint+'5c',unit)
      }
      dot(cursor, project(value(focus,scene.index)), field === 'target' ? color('paper') : tint, size * unit,
          field === 'target' ? tint : color('paper'), 1.5 * unit)
    }
  }
  function planned(list, purple) {
    const cut = purple ? 0 : final?.time || 0
    for (const [position, marker] of list.entries()) {
      if (!purple && marker.finish <= cut) continue
      const prior = list[position - 1]
      const first = timeAt(Math.max(cut, marker.start))
      const finish = timeAt(marker.finish)
      const from = marker.start < cut && final?.target != null ? final.target : marker.from
      const fromY = levelAt(from)
      const toY = levelAt(marker.to)
      const hue = marker.mode === 'flow' ? color('inlet') : color('target')
      const tint = purple ? draft : hue + (final ? '87' : 'de')
      const dash = purple ? marker.mode === 'flow' ? [2.1 * unit, 4.2 * unit] : [] : [5.8 * unit, 5 * unit]
      if (prior && marker.start >= cut && prior.mode === marker.mode && Math.abs(from - prior.to) > .01) {
        segment(first, levelAt(prior.to), first, fromY, tint, unit * 1.7, dash)
      }
      if (!purple) {
        context.beginPath()
        context.moveTo(first, fromY)
        context.lineTo(finish, toY)
        context.strokeStyle = hue + '0e'
        context.lineWidth = axis || pro ? 7*unit : (bottom - top) * .062
        context.stroke()
      }
      segment(first, fromY, finish, toY, tint, (purple && marker.index === selected ? 3.2 : 2.1) * unit * stroke, dash)
      if (spacious && !purple && !proposal && !points.length && !scene.ghost) {
        const goal = (marker.from === marker.to ? '' : '→ ') + pretty(marker.to) + ' ' + marker.unit
        const span = finish - first
        const labelWidth = bubbleWidth(goal,annotation)
        if (labelWidth + size < span) {
          const y = (fromY + toY)/2
          const offset = size*1.25 + Math.abs(fromY-toY)*labelWidth/(2*span)
          const above = y-offset >= top+size
          if (above || y+offset <= bottom-size) {
            bubble(goal,(first+finish)/2,above ? y-offset : y+offset,color('quiet'),hue,annotation)
          }
        }
      }
      if (purple && !tuning) dot(finish, toY, tint, 2.45 * unit, color('paper'), unit)
      if (purple && marker.index === selected) {
        segment(finish, toY, finish, bottom, draft + '98', 1.3 * unit, [3 * unit, 4.5 * unit])
        if (pro) segment(left,toY,first,toY,draft+'91',unit,[3*unit,4.5*unit])
      }
    }
  }
  if (!tuning && layers.has('pressure') && layers.has('target') && points.length > 1) {
    const warning = color('outlet')
    const flags = point => !point.flow && Math.abs(point.difference) > scene.threshold
    for (let position = 1; position < points.length; position++) {
      const before = points[position - 1]
      const row = points[position]
      if (row.gap || !flags(row) || !flags(before)) continue
      context.beginPath()
      context.moveTo(timeAt(before.time), levelAt(before.target))
      context.lineTo(timeAt(row.time), levelAt(row.target))
      context.lineTo(timeAt(row.time), levelAt(row.pressure))
      context.lineTo(timeAt(before.time), levelAt(before.pressure))
      context.closePath()
      context.fillStyle = warning + '40'
      context.fill()
      segment(timeAt(before.time), top, timeAt(row.time), top, warning, 2 * unit)
    }
  }
  if (scene.ghost) {
    context.save()
    context.globalAlpha = .64
    for (const key of ['pressure','inlet','outlet','weight','temperature']) {
      if (!layers.has(key) || (key === 'temperature' && !scene.ghostTemperature)) continue
      context.lineWidth = unit * 1.65 * stroke
      context.setLineDash([1.5 * unit, 4 * unit])
      context.strokeStyle = color(key)
      const project = key === 'weight' ? massAt : key === 'temperature' ? tempAt : levelAt
      context.beginPath()
      let connected = false
      for (const point of scene.ghost) {
        if (point[key] == null) { connected = false; continue }
        const x = timeAt(point.time), y = project(point[key])
        if (connected && !point.gap) context.lineTo(x,y)
        else context.moveTo(x,y)
        connected = true
      }
      context.stroke()
      context.setLineDash([])
      const value = scene.ghostPoint?.[key]
      if (value != null) dot(cursor,project(value),color('paper'),3.4*unit,color(key),1.6*unit)
    }
    context.restore()
  }
  if (scene.statsSummary?.first != null && !tuning) {
    const x = timeAt(scene.statsSummary.first)
    const showLabel = bottom - top >= size * (pro ? 16 : 9)
    const lineTop = showLabel ? top + size * 1.45 : top
    segment(x,lineTop,x,bottom,color('outlet'),unit,[3*unit,4*unit])
    if (showLabel) {
      const caption = compact ? t('首滴') : t('首滴') + ' ' + one(scene.statsSummary.first) + 's'
      context.font = '480 ' + annotation + 'px ' + fontFamily
      const margin = context.measureText(caption).width / 2 + 2
      const labelX = x - 2*margin > left ? x - margin : clamp(x + margin,left + margin,right - margin)
      context.fillStyle = color(pro ? 'field' : 'paper')
      context.fillRect(labelX-margin,top+unit,2*margin,size*1.26)
      label(caption, labelX, top + size * .7, color('outlet'), 'center', annotation)
    }
  }
  context.globalAlpha = tuning ? .35 : 1
  trace('weight', 'weight', massAt, 1.94)
  trace('temperature', 'temperature', tempAt, 1.87)
  trace('inlet', 'inlet', levelAt, 2.06)
  trace('outlet', 'outlet', levelAt, 2.18)
  context.globalAlpha = tuning ? .72 : 1
  trace('pressure', 'pressure', levelAt, professional ? 3.55 : 3.18)
  trace('inlet', 'target', levelAt, 1.95, [4.6, 5.5], true)
  trace('target', 'target', levelAt, 1.95, [5.6, 4.5], false)
  if (!points.length || live) planned(timeline, false)
  context.globalAlpha = 1
  planned(markers, true)
  context.restore()
  const chosen = markers[selected]
  if (tuning && chosen && scene.drag?.kind !== 'node') {
    const degrees = levelAt(chosen.to)
    const center = timeAt(chosen.finish)
    const label = one(chosen.to) + ' ' + chosen.unit + ' · ' + pretty(+proposal.profile.steps[selected].seconds) + ' s'
    const above = degrees - top > size * 3 && markers.every(marker => Math.abs(timeAt(marker.finish) - center) > size * 6 || Math.abs(levelAt(marker.to) - degrees + size * 2.35) > size * 1.6)
    bubble(label, center, clamp(degrees + size * (above ? -2.35 : 2.35), top + size, bottom - size), draft, color('ringInk'), size * .96)
  }
  if (!points.length && !plan) label(t('等待 Decaid 数据'), (left + right) / 2, (top + bottom) / 2, muted, 'center', size * 1.14, 510)
  return { extent, width, left, right, bottom, top, levelMax, timeAt, levelAt, markers }
}

function tenthMass(value) {
  return Math.round(value * 10) / 10
}
