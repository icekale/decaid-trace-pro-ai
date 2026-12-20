import { canvasContext } from './graph.js'
import { t } from './i18n.js'
import { clamp, one, pretty, reachedGoal, segments } from './recipe.js'

const floor = 130
const target = 32
const rim = 8
let glassBody
let innerWall
let reflection

export function cupLevel(mass, goal) {
  const measured = Number.isFinite(mass) && mass >= 0
  const fraction = measured && goal > 0 ? reachedGoal(mass, goal) ? Math.max(1, mass / goal) : mass / goal : null
  let percent = ''
  if (fraction != null) {
    const whole = Math.floor(fraction * 100 + 1e-9)
    percent = fraction > 0 && !whole ? '<1%' : whole + '%'
  }
  const fill = fraction ?? (measured ? mass / 60 : 0)
  return { surface: Math.max(rim, floor - fill * (floor - target)), percent, fraction }
}

function gradient(ctx, x1, y1, x2, y2, stops) {
  const paint = ctx.createLinearGradient(x1, y1, x2, y2)
  for (const [at, color] of stops) paint.addColorStop(at, color)
  return paint
}

function oval(ctx, x, y, rx, ry, fill, edge, width = 1) {
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  if (fill) { ctx.fillStyle = fill; ctx.fill() }
  if (edge) { ctx.lineWidth = width; ctx.strokeStyle = edge; ctx.stroke() }
}

function graduations(ctx, fraction, day, brass, scale) {
  const angle = value => Math.PI * (.75 + 1.5 * value)
  const radius = 145
  const track = day ? '#c7b59991' : '#bc99644a'
  const ink = day ? '#816c50' : '#d9c3a0'
  const gold = day ? '#c18841' : '#ffdb95'
  function arc(end, tint) {
    ctx.beginPath()
    ctx.arc(0,0,radius,angle(0),angle(end))
    ctx.strokeStyle = tint
    ctx.lineWidth = 4
    ctx.stroke()
  }
  ctx.save()
  ctx.translate(0,65)
  const metal = gradient(ctx,-radius,0,radius,0,[[0,brass],[.22,gold],[.47,brass],[.8,gold],[1,brass]])
  ctx.lineCap = 'round'
  arc(1,track)
  const progress = Math.min(1,fraction ?? 0)
  if (progress > 0) arc(progress,metal)
  const divisions = scale < .7 ? 2 : scale < 1.3 ? 5 : 10
  ctx.lineCap = 'butt'
  for (let tick=0; tick<=10*divisions; tick++) {
    const value = tick/(10*divisions)
    const major = tick%divisions === 0
    const middle = tick%divisions === divisions/2
    const x = Math.cos(angle(value)), y = Math.sin(angle(value))
    const inner = major ? 123 : middle ? 129 : 133
    ctx.beginPath()
    ctx.moveTo(x*inner,y*inner)
    ctx.lineTo(x*138,y*138)
    ctx.lineWidth = major ? 2.3 : middle ? 1.5 : .9
    const lit = fraction != null && value <= progress
    const unlit = major || middle ? ink : track
    ctx.strokeStyle = lit ? brass : unlit
    ctx.stroke()
  }
  if (progress > 0) {
    const x = Math.cos(angle(progress))*radius, y = Math.sin(angle(progress))*radius
    const edge = day ? '#fffbef' : '#2b2116'
    oval(ctx,x,y,6.6,6.6,metal,edge,2.4)
    oval(ctx,x,y,2.5,2.5,edge)
  }
  ctx.restore()
}

function glass(ctx, day) {
  const edge = day ? '#6f5f4ea3' : '#efe6d082'
  const highlight = day ? '#ffffffed' : '#ffffffa6'
  const shadow = ctx.createRadialGradient(0,0,3,0,0,105)
  shadow.addColorStop(0, day ? '#36180650' : '#000000d9')
  shadow.addColorStop(.64, day ? '#5e36141c' : '#00000066')
  shadow.addColorStop(1, '#32140000')
  ctx.save()
  ctx.translate(3,151)
  ctx.scale(1,.19)
  oval(ctx,0,0,105,105,shadow)
  ctx.restore()

  ctx.lineCap = 'round'
  const body = glassBody ??= new Path2D('M-88 0 C-85 42 -82 96 -69 132 Q-66 144 -53 147 C-26 154 26 154 53 147 Q66 144 69 132 C82 96 85 42 88 0 Z')
  ctx.fillStyle = gradient(ctx,-88,0,88,0,[
    [0,'#63574d85'],[.035,highlight],[.065,'#82756966'],[.24,'#f6e6d319'],[.5,'#f8e3c305'],
    [.79,'#ab927524'],[.88,'#70583d45'],[.955,'#fff6dc77'],[1,'#8a705570']
  ])
  ctx.fill(body)
  ctx.strokeStyle = edge
  ctx.lineWidth = 1.6
  ctx.stroke(body)
  const bevel = gradient(ctx,-88,0,88,0,[[0,highlight],[.06,edge],[.24,highlight],[.48,edge],[.78,highlight],[1,edge]])
  oval(ctx,0,0,88,13,day?'#d5c9b939':'#2a241d80',edge,1.6)
  oval(ctx,0,0,86,12,null,bevel,1.8)
  oval(ctx,0,0,83.5,10,null,highlight,.8)
  const base = gradient(ctx,-64,0,64,0,[
    [0,'#4a3325aa'],[.09,highlight],[.14,'#806957a1'],[.26,'#ffe9c673'],[.62,'#73503859'],
    [.82,'#ffebc488'],[.9,highlight],[1,'#503320c2']
  ])
  oval(ctx,0,139,65,11,base,bevel,1.5)
  oval(ctx,0,140,55,7,day?'#fff8ed99':'#21191288',edge,1.1)
  oval(ctx,0,138,51,5,null,highlight,.85)
  return body
}

function crema(ctx, surface, radius, lip, flow, time) {
  const foam = Math.min((floor-surface) * .58, 8)
  const crust = gradient(ctx,-radius,0,radius,0,[
    [0,'#6f300b'],[.16,'#d58737'],[.45,'#c16b20'],[.71,'#d98e39'],[1,'#6a2d0d']
  ])
  oval(ctx,0,surface+foam,radius-.8,lip,crust)
  const honey = gradient(ctx,0,surface-lip,0,surface+lip,[
    [0,'#f7cf87'],[.14,'#da8833'],[.54,'#b9631f'],[.85,'#eca946'],[1,'#ffe6a0']
  ])
  oval(ctx,0,surface,radius,lip,honey,'#ffda92',1)
  ctx.save()
  ctx.clip()
  const fleckScale = Math.min(1,radius/60)
  for (let i=1; i<=24; i++) {
    const angle = i*2.4
    const distance = .3 + .6*(i%7)/6
    const x = Math.cos(angle)*radius*distance
    const y = Math.sin(angle)*lip*distance
    const size = fleckScale*(3 + i%8)
    oval(ctx,x,surface+y,size,size*.21,i%3 ? '#ffcf7545' : '#6b220932')
  }
  for (let i=1; i<=64; i++) {
    const angle = i * 2.4
    const distance = .95 - .66 * ((i%13)/13)**2
    const x = Math.cos(angle) * radius * distance
    const y = Math.sin(angle) * lip * distance
    const size = fleckScale * (.36 + (i%7)*.19)
    oval(ctx,x,surface+y,size,size*.56,i%3?'#7130088c':'#ffedb699')
  }
  ctx.restore()
  if (!flow || time == null || radius < 40) return
  const strength = clamp(flow/4,0,1)
  oval(ctx,0,surface,8+strength*5,2.5,'#78300893')
  oval(ctx,0,surface,5+strength*3,1.6,'#411804bf')
  for (const offset of [0,.5]) {
    const phase = (time*1.65+offset)%1
    const wave = 8 + phase * Math.min(radius*.74,22+22*strength)
    ctx.globalAlpha = (1-phase)*.88
    oval(ctx,0,surface,wave,wave*.17,null,'#fff0b0',1.2)
  }
  ctx.globalAlpha = 1
}

function espresso(ctx, surface, flow, time) {
  const depth = floor - surface
  const radius = Math.max(5,(57 + 24 * Math.sqrt(depth / floor)) * Math.min(1,Math.sqrt(depth / 3)))
  const lip = radius * .145
  const base = new Path2D()
  base.moveTo(-radius,surface)
  base.lineTo(radius,surface)
  const foot = Math.min(53,radius)
  base.quadraticCurveTo(radius, floor-3, foot, floor)
  base.bezierCurveTo(foot*.6,floor+lip,-foot*.6,floor+lip,-foot,floor)
  base.quadraticCurveTo(-radius,floor-3,-radius,surface)
  ctx.fillStyle = gradient(ctx,0,surface,0,floor+12,[[0,'#cc7824'],[.21,'#864012'],[.42,'#502008'],[.84,'#200905'],[1,'#371304']])
  ctx.fill(base)
  ctx.fillStyle = gradient(ctx,-radius,0,radius,0,[[0,'#2c0b04c7'],[.15,'#ff953921'],[.45,'#30100d26'],[.9,'#18050094'],[1,'#dc691c44']])
  ctx.fill(base)
  crema(ctx,surface,radius,lip,flow,time)
}

function pour(ctx, surface, flow, time, top) {
  if (flow < .75 && time != null) {
    const phase = time * 1.65 % 1
    const y = top+(surface-top)*phase*phase
    const bead = gradient(ctx,-3,y,3,y,[[0,'#662808'],[.36,'#ffcb71'],[.68,'#c66b1f'],[1,'#733009']])
    oval(ctx,0,y,2+flow,3.5+flow+phase*2,bead,'#f9be67',.6)
  } else {
    const width = clamp(2 + flow * 1.5, 2, 8)
    const sway = time == null ? 0 : Math.sin(time*7) * .88
    ctx.beginPath()
    ctx.moveTo(0,top)
    ctx.bezierCurveTo(sway*2,top/2,-sway,surface-20,0,surface)
    ctx.strokeStyle = gradient(ctx,-width/2,0,width/2,0,[[0,'#662805'],[.18,'#c77729'],[.34,'#ffda81'],[.5,'#e59637'],[.82,'#a04a0d'],[1,'#612406']])
    ctx.lineWidth = width
    ctx.stroke()
  }
  ctx.save()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = gradient(ctx,0,top,0,top+18,[[0,'#000'],[1,'#0000']])
  ctx.fillRect(-14,top-2,28,20)
  ctx.restore()
}

function paint(canvas, level, goal, flow, time, expanded) {
  const {width,height} = canvas.getBoundingClientRect()
  if (!width || !height) return
  const ctx = canvasContext(canvas,width,height)
  const day = document.documentElement.dataset.base === 'day'
  const {surface,fraction} = level
  const colors = getComputedStyle(canvas)
  const accent = colors.getPropertyValue('--brass').trim() || colors.getPropertyValue('--weight').trim()
  const gauge = goal > 0 && !expanded
  const scale = gauge ? Math.min(width/322, height/278) : Math.min(width/244, height/228)
  const top = height / scale / 2 - (gauge ? 44 : 53)
  ctx.translate(width/2,top*scale)
  ctx.scale(scale,scale)
  if (gauge) graduations(ctx,fraction,day,accent,scale)
  const body = glass(ctx, day)
  ctx.save()
  ctx.clip(body)
  const inside = innerWall ??= new Path2D('M-82 -2 C-79 35 -76 119 -53 130 C-30 139 30 139 53 130 C76 119 79 35 82 -2')
  ctx.strokeStyle = day ? '#745b4542' : '#fff2cc39'
  ctx.lineWidth = 1.5
  ctx.stroke(inside)
  ctx.save()
  ctx.clip(inside)
  if (surface < floor) espresso(ctx,surface,flow,time)
  ctx.restore()
  reflection ??= new Path2D('M-78 6 Q-72 102 -58 133 L-52 135 Q-66 90 -68 9 Z M-64 10 Q-59 102 -47 132 Q-56 98 -61 10 Z M76 6 Q69 108 54 133 L57 132 Q74 102 80 5 Z')
  ctx.fillStyle = gradient(ctx,0,0,0,135,[[0,'#ffffff80'],[.39,'#fffdec27'],[.68,'#fff9ec63'],[1,'#fff8ee17']])
  ctx.fill(reflection)
  ctx.strokeStyle = '#fffff29e'
  ctx.stroke(inside)
  ctx.restore()
  if (flow) pour(ctx,surface,flow,time,-top)
  ctx.beginPath()
  ctx.ellipse(0,0,88,13,0,0,Math.PI)
  ctx.strokeStyle = day ? '#fffffff5' : '#fff5dfbf'
  ctx.lineWidth = 2.5
  ctx.stroke()
  if (!(goal > 0)) return
  ctx.lineWidth = Math.max(1.6,1/scale)
  ctx.strokeStyle = accent
  ctx.beginPath()
  ctx.moveTo(-106,target)
  ctx.lineTo(-67,target)
  ctx.stroke()
  if (surface <= target) {
    oval(ctx,-106,target,9.5,9.5,accent)
    ctx.strokeStyle = colors.getPropertyValue('--paper').trim()
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(-110,target)
    ctx.lineTo(-107,target+3)
    ctx.lineTo(-102,target-3)
    ctx.stroke()
    ctx.strokeStyle = accent
    ctx.lineWidth = Math.max(1.6,1/scale)
  } else oval(ctx,-106,target,3.6,3.6,accent)
  ctx.setLineDash([4,6])
  ctx.globalAlpha = surface <= target ? .38 : .72
  ctx.beginPath()
  ctx.moveTo(-64,target)
  ctx.lineTo(75,target)
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.setLineDash([])
}

function cupDigits(node, value, put) {
  if (node.textContent === value) return
  put(node,value)
  node.style.setProperty('--fit',value.length > 4 ? 4/value.length : '')
}

export function renderCup(view, get, put, expanded, stopped, reduceMotion) {
  const { netYield, plan, point, statsSummary } = view
  const goal = plan?.weight
  const level = cupLevel(netYield,goal)
  const cup = get('#cup')
  const preview = !view.live && !point && plan?.profile && !view.proposal
  const showGoal = Boolean(preview && goal > 0)
  const timeLabel = preview ? t('最长') : t('时间')
  const timeline = preview && segments(plan)
  const time = preview ? pretty(timeline[timeline.length-1]?.finish) : one(point?.time ?? (view.live ? 0 : null))
  let massLabel = t('液重')
  if (showGoal) massLabel = t('目标液重')
  else if (view.inspector) massLabel = t('回看液重')
  else if (point && !view.live) massLabel = get('#massLabel').textContent
  const mass = one(netYield)
  const targetText = goal > 0 ? pretty(goal) : ''
  const yieldForRatio = showGoal ? goal : netYield
  const ratio = yieldForRatio > 0 && plan?.dose > 0 ? t('粉液比 1:') + (yieldForRatio / plan.dose).toFixed(2) : ''
  put(get('#cupTimeLabel'),timeLabel)
  cupDigits(get('#cupTime'),time,put)
  put(get('#cupMassLabel'),massLabel)
  cupDigits(get('#cupMass'),mass,put)
  cupDigits(get('#cupGoal'),targetText,put)
  get('#cupMass').toggleAttribute('hidden',showGoal)
  get('#cupGoal').toggleAttribute('hidden',!showGoal)
  put(get('#cupRatio'),ratio)
  put(get('#cupPercent'),level.percent)
  cup.title = expanded ? t('缩小动态杯') : t('放大动态杯')
  const details = [cup.title, t('出液进度'), timeLabel+' '+time+' s', massLabel+' '+(showGoal ? targetText : mass)+' g']
  if (!showGoal && targetText) details.push(t('目标液重')+' '+targetText+' g')
  details.push(level.percent,ratio)
  cup.setAttribute('aria-label',details.filter(Boolean).join(' · '))
  const pouring = view.live && !view.inspector && !stopped && netYield > 0 && statsSummary.first != null
  const flow = pouring && point?.outlet > 0 ? point.outlet : 0
  paint(get('#cup canvas'),level,goal,flow,reduceMotion ? null : point?.time,expanded)
}
