import { t } from './i18n.js'
import { baseline, one, pretty, segments, shortName, tenth } from './recipe.js'
import { cupLevel } from './cup.js'

const ratio = (mass,dose)=>mass > 0 && dose > 0 ? '1:'+(mass/dose).toFixed(2) : '—'

function fitTitle(node,title,seal='') {
  const characters = Array.from(title).reduce((count,char)=>count+(char.charCodeAt(0)>255 ? 1 : .6),0)
  node.style.setProperty('--letters',Math.max(3.2,characters+seal.length*.3))
  node.title = title
}

export function daybreak(get,put,attribute) {
  const screen = get('.screen')
  const root = get('#daybreak')
  const positions = new Map()
  function move(target,...selectors) {
    const parent = get(target)
    for (const selector of selectors) {
      const node = get(selector)
      const marker = document.createComment(selector)
      node.before(marker)
      positions.set(node,marker)
      parent.append(node)
    }
  }

  function arrange(page) {
    if ((screen.dataset.daybreak || '')===page) return
    for (const [node,marker] of positions) marker.replaceWith(node)
    positions.clear()
    root.hidden = !page
    get('#dayIdle').hidden = page!=='idle'
    get('#dayLive').hidden = page!=='live'
    get('#dayResult').hidden = get('#dayCoffee').hidden = page!=='done'
    get('#dayFeedback').hidden = get('#daySaved').hidden = true
    get('#dayName').hidden = get('#daySeal').hidden = true
    put(get('#dayName'),'')
    put(get('#daySeal'),'')
    put(get('#dayScaleMass'),'')
    get('#profileName').hidden = false
    get('#profiles').removeAttribute('aria-label')
    attribute(get('#tune'),'aria-label',t('打开分段调压'))
    if (!page) {
      screen.removeAttribute('data-daybreak')
      return
    }
    screen.dataset.daybreak = page
    move('#dayHead','#demoBadge')
    move('#dayNotice','.support')
    if (page==='live') {
      move('#dayClock','.status-time')
      move('#dayStages','.workflow')
      move('#dayLive','#plot','#milestones','.numbers')
      move('#daybreak','.dock')
      return
    }
    move('#dayNav','#layout','#mode','#settings','#home')
    if (page==='idle') {
      move('#dayHead','#devices')
      move('#dayTitle','#profiles')
      move('#dayBeans','#beans')
      move('#dayShelf','#library','#shortcuts','#history','#about')
      move('#dayBrew','#action')
      move('#dayTools','#tools','#tune')
    } else {
      move('#dayReview','#dayReplay','#recap','#history')
      move('#dayResult','#action')
    }
  }

  const values = [...get('#dayRecipe').querySelectorAll('b')]
  function number(node,text,limit=4) {
    put(node,text)
    node.style.fontSize = text.length > limit ? limit/text.length+'em' : ''
  }

  function showRecipe(recipe,context) {
    const name = get('#profileName').textContent
    const pair = name.match(/^(.+?)\s*·\s*([^·]{1,8})$/u)
    const title = pair ? pair[1] : name
    put(get('#dayName'),title)
    get('#dayName').hidden = false
    get('#profileName').hidden = true
    attribute(get('#profiles'),'aria-label',get('#profiles').title)
    const seal = get('#daySeal')
    seal.hidden = !pair
    put(seal,pair ? pair[2] : '')
    seal.classList.toggle('vertical',Boolean(pair && pair[2].length<=3))
    fitTitle(get('#dayTitle'),title,seal.textContent)
    const original = recipe?.profile?.title
    put(get('#dayOrigin'),original && original!==name ? original : recipe?.profile?.author || '')
    put(get('#dayState'),get('#phaseStatus').textContent)
    const grind = context.grinderSetting && t('刻度 ')+context.grinderSetting
    put(get('#dayGrind'),[context.coffeeRoaster,context.grinderModel,grind].filter(Boolean).join('   ·   '))
    const timeline = segments(recipe)
    const max = timeline[timeline.length-1]?.finish
    const unlimited = recipe?.weight===0
    const data = [one(recipe?.dose),one(recipe?.weight),pretty(baseline(recipe)),pretty(max)]
    values.forEach((node,index)=>number(node,data[index]))
    if (unlimited) put(values[1],t('不限重'))
    values[1].nextElementSibling.hidden = unlimited
    values[1].classList.toggle('unlimited',unlimited)
    const button = get('#dayRecipe')
    button.disabled = get('#recipe').disabled
    attribute(button,'aria-label',t('编辑粉量、目标液重与水温')+' · '+get('#brewText').textContent+' · '+get('#planTime').textContent)
  }

  function showLive(view) {
    const {plan,point,inspector,currentYield,points} = view
    const steps = plan?.profile.steps
    const phase = point?.phase
    const stage = steps?.[phase]
    const label = inspector ? t('回看 ')+one(point.time)+' s' : get('#phaseStatus').textContent
    const number = stage && !view.stale ? String(phase+1).padStart(2,'0')+' / '+String(steps.length).padStart(2,'0')+'　' : ''
    put(get('#dayStage'),number+label)
    put(get('#dayTimeLabel'),inspector ? t('实时计时') : t('萃取时间'))
    put(get('#dayLiveTitle'),shortName(plan?.profile.title) || t('未知配方'))
    attribute(get('#tune'),'aria-label',t('下杯调压'))
    put(get('#dayRatio'),ratio(currentYield,plan?.dose))
    const alert = !get('#stopStatus').hidden
    root.classList.toggle('alert',alert)
    put(get('#dayPercent'),alert ? '' : cupLevel(currentYield,plan?.weight).percent)
    get('#dayReplay').hidden = inspector || !points.length
    get('#dayReplay').disabled = !points.length
    get('#dayClock').classList.toggle('long',points[points.length-1]?.time>=100)
    get('.foot .weight').classList.toggle('long',currentYield>=100)
  }

  function showResult(view,gateway) {
    const {plan,statsSummary:stats,result:record} = view
    const dose = record?.dose ?? plan?.dose
    const mass = stats.netWeight
    const delta = plan?.weight > 0 && Number.isFinite(mass) ? tenth(mass-plan.weight) : null
    const title = shortName(plan?.profile.title) || t('未知配方')
    put(get('#dayResultTitle'),title)
    fitTitle(get('#dayResultTitle'),title)
    const context = gateway.displayContext(plan?.context || {})
    put(get('#dayDetails'),[context.coffeeName,dose > 0 && one(dose)+' g',plan && pretty(baseline(plan))+' °C'].filter(Boolean).join('　/　'))
    put(get('#dayMassLabel'),get('#massLabel').textContent)
    number(get('#dayMass'),one(mass))
    number(get('#dayDelta'),(delta > 0 ? '+' : '')+one(delta),5)
    number(get('#dayDuration'),one(stats.duration))
    number(get('#dayOutput'),one(stats.output))
    number(get('#dayResultRatio'),ratio(mass,dose),6)
    get('#daySaved').hidden = !record.id
    put(get('#daySaved'),record.id ? gateway.demo ? t('演示记录') : t('已保存到历史') : '')
    get('#dayFeedback').hidden = !record.id
    get('#dayReplay').hidden = false
    get('#dayReplay').disabled = !view.points.length
  }

  function render(view,gateway) {
    put(get('#dayMachine'),gateway.fresh ? gateway.info?.model || 'Decaid' : t('Decaid · 离线'))
    if (view.page==='idle') showRecipe(view.plan,gateway.displayContext(view.plan?.context || {}))
    if (view.page==='live') showLive(view)
    if (view.page==='done') showResult(view,gateway)
  }

  return {arrange,render}
}
