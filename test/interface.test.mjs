import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { JSDOM } from 'jsdom'
import { Demo } from '../src/demo.js'
import { Gateway } from '../src/gateway.js'

const tick = () => new Promise(resolve=>setImmediate(resolve))
const html = await readFile(new URL('../src/index.html',import.meta.url),'utf8')

async function page(t, {
  scale=true, dye=false, batch=true, language='zh', containerQueries=true, history, review=true,
  storage={}, session={}, endpoints={}, serialNumber='A', GHC=true, capabilities=[],
  platform, initialState='idle', resumedView=false, reducedMotion=true, mockClock=false, preferences={}, matches=()=>true
}={}) {
  const {window} = new JSDOM(html,{url:'http://localhost:3000/',pretendToBeVisual:true})
  if (platform) window.__DECENT_HOST__={platform}
  if (resumedView) window.history.pushState(null,'','/?_=2')
  const sockets = new Map()
  const writes = []
  const sounds = []
  const {document} = window
  for (const key of ['window','document','localStorage','location','NodeFilter','getComputedStyle']) globalThis[key]=window[key]
  Object.assign(globalThis,{
    CSS:{supports:()=>containerQueries},matchMedia:query=>({matches:query.includes('reduced-motion')?reducedMotion:matches(query),addEventListener(){}}),ResizeObserver:class {observe(){}},
    requestAnimationFrame:fn=>setImmediate(()=>{if(window.document) fn()}),
    AudioContext:class {
      state='running'
      sampleRate=16000
      createBuffer(channels,count){return {getChannelData:()=>new Float32Array(count)}}
      createBufferSource(){return {connect(){},stop(){},start(){sounds.push(this.buffer)}}}
    },
    WebSocket:class {
      constructor(url){sockets.set(new URL(url).pathname.slice(7),this)}
      close(){}
    }
  })
  window.HTMLElement.prototype.scrollIntoView=()=>{}
  const canvas=window.HTMLCanvasElement.prototype
  canvas.getBoundingClientRect=function(){
    if (this.closest('.shot-chart')) return {left:10,width:640,height:300}
    if (this.closest('#bigReadings')) return {left:0,width:340,height:296}
    return window.HTMLElement.prototype.getBoundingClientRect.call(this)
  }
  canvas.setPointerCapture=function(){}
  window.HTMLCanvasElement.prototype.getContext=function(){
    const plot=this
    plot.strokes=[]
    plot.labels=[]
    plot.arcs=[]
    let lines=0, dashes=[]
    return {
      beginPath(){lines=0},moveTo(){},lineTo(){lines++;plot.lines=(plot.lines||0)+1},
      stroke(){if(lines>1) plot.strokes.push({lines,dashes,color:this.strokeStyle})},setLineDash(value){dashes=value},
      fillText(text){plot.labels.push(text)},measureText(text){return {width:text.length*7}},
      createLinearGradient(){return {addColorStop(){}}},fill(){},fillRect(){},drawImage(){},
      arc(x,y,r,start,end){plot.arcs.push({x,y,start,end})},
      setTransform(){},clearRect(){},save(){},restore(){},rect(){},clip(){},closePath(){}
    }
  }
  for (const [key,value] of Object.entries(storage)) localStorage.setItem(key,value)
  for (const [key,value] of Object.entries(session)) window.sessionStorage.setItem(key,value)
  localStorage.setItem('trace-pro-ai:preferences:unified',JSON.stringify({language,autoStock:true,chime:true,review,...preferences}))
  const workflow = new Demo(()=>{}).workflow
  if (!batch) workflow.context.beanBatchId=null
  if (!scale) workflow.context.targetYield=0
  const stock = {id:'batch',beanId:'bean',weightRemaining:168}
  const api = {workflow,settings:{gatewayMode:'tracking'},'machine/info':{serialNumber,GHC},
    'bean-batches/batch':stock,plugins:dye?[{id:'dye2.reaplugin',loaded:true}]:[],'machine/capabilities':{capabilities},...endpoints}
  globalThis.fetch = async(url,options)=>{
    const path = url.pathname.slice(8)
    if (history && path.startsWith('shots')) {
      if (options.method!=='GET') writes.push(path)
      return history(path+url.search,options.method)
    }
    if (options.method!=='GET') {
      writes.push(path)
      const data=JSON.parse(options.body || '{}')
      if (options.method==='DELETE') delete api[path]
      else if (options.method==='POST') api[path]=data
      else Object.assign(api[path],data)
    }
    if (path==='machine/state' && api[path] && api[path].timestamp===undefined) return Response.json({...api[path],timestamp:snapshotTime})
    return Response.json(api[path] ?? null)
  }
  const get = selector=>document.querySelector(selector)
  let snapshotTime
  const emit = (channel,frame)=>{
    if (channel==='machine/snapshot') snapshotTime=frame.timestamp
    sockets.get(channel).onmessage({data:JSON.stringify(frame)})
  }
  let time = 1710000000000
  function machine(state,weight=0,substate='idle',weightFlow=0) {
    const timestamp=new Date(time+=100).toISOString()
    if (scale && weight != null) emit('scale/snapshot',{timestamp,weight,weightFlow})
    emit('machine/snapshot',{timestamp,state:{state,substate},profileFrame:0,pressure:1,flow:1,mixTemperature:92})
  }
  function brew(id,idle='idle') {
    const shot = state=>emit('machine/shotState',{state,shotId:id,event:'state'})
    machine(idle)
    shot('preheating')
    machine('espresso',0,'preparingForShot')
    for (let i=0;i<30;i++) machine('espresso',Math.max(i-10,0)*.3,'pouring')
    machine(idle,5.7)
    shot('finished')
    shot('finished')
    api['shots/latest']=api['shots/'+id]={id,workflow,timestamp:new Date(time).toISOString(),annotations:{actualDoseWeight:17.5,actualYield:scale?5.7:null}}
  }
  async function visibility(value) {
    Object.defineProperty(document,'visibilityState',{configurable:true,value})
    Object.defineProperty(document,'hidden',{configurable:true,value:value==='hidden'})
    document.dispatchEvent(new window.Event('visibilitychange'))
    await tick()
  }
  t.after(async()=>{window.dispatchEvent(new window.Event('pagehide'));await tick();window.close()})
  if (mockClock) t.mock.timers.enable({apis:['Date','setTimeout','setInterval'],now:Date.now()})
  else t.mock.timers.enable({apis:['setTimeout']})
  await import('../src/app.js?case='+encodeURIComponent(t.name))
  emit('devices',{devices:[{type:'machine',id:'A',state:'connected'}]})
  machine(initialState)
  machine(initialState)
  await tick()
  async function advance(ms=500) {t.mock.timers.tick(ms);await tick();await tick()}
  return {get,emit,brew,stock,writes,api,machine,visibility,advance,sockets,sounds,rings:()=>sounds.length}
}

function chooseLayout(get,name) {
  get('#layout').click()
  get('#sheet [data-choice='+name+']').click()
}

test('the layout name opens direct choices and Display shows the same four selected previews',async t=>{
  const {get,writes}=await page(t)
  const stored=()=>JSON.parse(localStorage.getItem('trace-pro-ai:preferences:unified'))
  function checkCards(name) {
    const cards=[...document.querySelectorAll('#sheet button[data-choice]')]
    assert.deepEqual(cards.map(card=>card.dataset.choice),['pro','classic','simple','daybreak'])
    for (const card of cards) {
      assert.equal(card.getAttribute('aria-pressed'),String(card.dataset.choice===name))
      assert.ok(card.querySelector('img').src.endsWith('preview-'+card.dataset.choice+'.webp'))
    }
  }
  assert.equal(get('#layout').textContent,'专业')
  get('#layout').click()
  assert.equal(get('.screen').dataset.layout,'pro')
  assert.equal(get('#sheet').open,true)
  checkCards('pro')
  get('[data-choice=daybreak]').click()
  assert.equal(get('#sheet').open,false)
  assert.equal(get('#layout').textContent,'破晓')
  assert.equal(get('#layout').getAttribute('aria-label'),'首页布局 · 破晓')
  assert.equal(stored().layout,'daybreak')
  assert.equal(stored().theme,'auto')
  get('#settings').click()
  checkCards('daybreak')
  get('[data-choice=classic]').click()
  checkCards('classic')
  assert.equal(stored().layout,'classic')
  get('[data-choice=daybreak]').click()
  get('.settings-content .settings-group:last-child button').click()
  sheetButton('确认恢复').click()
  assert.equal(stored().layout,'pro')
  checkCards('pro')
  assert.deepEqual(writes,[])
})

for (const entry of ['layout','settings']) test(entry+' closes on brewing and stale choices cannot displace Stop',async t=>{
  const {get,machine,writes}=await page(t,{preferences:{layout:'daybreak'}})
  get('#'+entry).click()
  const previous=get('[data-choice=classic]')
  assert.ok(previous)
  machine('espresso',0,'preparingForShot')
  previous.click()
  await tick()
  assert.equal(get('#sheet').open,false)
  assert.ok(get('#layout').hidden && get('#layout').disabled)
  get('#layout').click()
  get('#settings').click()
  assert.equal(get('#sheet').open,false)
  assert.equal(get('.screen').dataset.layout,'daybreak')
  assert.ok(get('#action.stop:enabled'))
  assert.deepEqual(writes,[])
})

function sheetButton(label) {
  const node=[...document.querySelectorAll('#sheetBody button')].find(button=>button.textContent.trim()===label)
  assert.ok(node,'Missing button '+label)
  return node
}

test('library defers offscreen previews, reuses rows and releases pending previews on close',async t=>{
  const {get,api,advance}=await page(t)
  const sample=new Demo(()=>{}).library[0]
  api.profiles=Array.from({length:16},(_,i)=>({...sample,id:'item-'+i}))
  const observed=new Set()
  let intersect
  window.IntersectionObserver=class {
    constructor(callback){intersect=callback}
    observe(canvas){observed.add(canvas)}
    unobserve(canvas){observed.delete(canvas)}
    disconnect(){observed.clear()}
  }
  const painted=[]
  window.HTMLCanvasElement.prototype.getContext=function(){
    painted.push(this)
    return {fillRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){}}
  }
  get('#library').click()
  await advance()
  const row=get('.profile-row')
  const target=get('.profile-row:last-child canvas')
  assert.ok(painted.includes(row.querySelector('canvas')))
  assert.ok(observed.has(target))
  assert.ok(!painted.includes(target))
  intersect([{target,isIntersecting:true}])
  const draws=painted.length
  assert.ok(painted.includes(target))
  row.querySelector('.favorite').click()
  get('[data-category=favorites]').click()
  assert.equal(document.querySelectorAll('.profile-row').length,1)
  assert.equal(get('.profile-row'),row)
  get('[data-category=all]').click()
  assert.equal(observed.size,16-draws)
  assert.equal(painted.length,draws)
  get('#close').click()
  assert.equal(observed.size,0)
})

test('profile preview compares both plans and returns to the same filtered and scrolled list',async t=>{
  const {get,api,advance,writes}=await page(t)
  api.profiles=new Demo(()=>{}).library
  api.profiles[1].isDefault=false
  get('#recipe').click()
  editNumber(get,'weight',42)
  get('#library').click()
  await advance()
  get('[data-category=custom]').click()
  get('[data-category=pressure]').click()
  get('#search').value='Light'
  get('#search').dispatchEvent(new window.Event('input'))
  await advance()
  assert.equal(document.querySelectorAll('.profile-row').length,1)
  assert.match(get('.library-status').textContent,/自定义.*控压/)
  get('#sheetBody').scrollTop=164
  get('.profile-types').scrollLeft=115
  get('.profile-row button').click()
  assert.equal(get('#sheetBody').scrollTop,0)
  assert.match(get('#sheetBody').firstElementChild.textContent,/将替换当前未应用草稿/)
  assert.equal(get('#confirm').textContent,'替换当前草稿')
  const chart=get('.profile-preview canvas')
  assert.ok(chart.width>440)
  assert.ok(chart.strokes.some(stroke=>stroke.dashes.length))
  assert.ok(chart.strokes.some(stroke=>!stroke.dashes.length))
  assert.equal(get('#decline').textContent,'返回列表')
  get('#decline').click()
  await tick()
  assert.equal(get('#search').value,'Light')
  assert.equal(get('#sheetBody').scrollTop,164)
  assert.equal(get('.profile-types').scrollLeft,115)
  for (const id of ['custom','pressure']) assert.equal(get('[data-category='+id+']').getAttribute('aria-pressed'),'true')
  assert.equal(get('#value-weight').value,'42')
  get('.profile-row button').click()
  get('#confirm').click()
  assert.equal(get('#save').disabled,false)
  assert.equal(get('#draftCount').textContent,'已改 1 项')
  get('#save').click()
  assert.equal(get('#decline').textContent,'取消')
  assert.match(get('#sheetBody').firstElementChild.textContent,/晨光.*轻盈/)
  assert.deepEqual(writes,[])
})

for (const duringPreview of [true,false]) test('profile usage survives a response '+(duringPreview?'during preview':'after returning to the list'),async t=>{
  const pending=Promise.withResolvers()
  let requests=0
  const {get,api,advance}=await page(t,{history:async path=>{
    if (path!=='shots?limit=100&offset=0') return Response.json(null)
    requests++
    await pending.promise
    return Response.json({items:[{id:'shot',workflow:{profileHash:'demo0'},annotations:{enjoyment:8}}],total:1})
  }})
  api.profiles=new Demo(()=>{}).library
  get('#library').click()
  await advance()
  assert.equal(requests,1)
  get('.profile-row button').click()
  if (duringPreview) {
    pending.resolve()
    await advance()
  }
  get('#decline').click()
  if (!duringPreview) pending.resolve()
  await advance()
  assert.match(get('[data-profile-id=demo0]').textContent,/1 杯.*上次评分 8/)
  if (!duringPreview) assert.equal(requests,1)
})

test('Japanese pour-over preview shows bloom and the correct units for both pumps',async t=>{
  const {get,api,advance,writes}=await page(t,{language:'ja'})
  const item=new Demo(()=>{}).library[0]
  const [fill,hold]=item.profile.steps
  Object.assign(item.profile,{title:'Filter3',beverage_type:'pourover',steps:[
    {...fill,name:'Bloom',pump:'flow',flow:2.5},
    {...hold,name:'Hold',pump:'pressure',pressure:1}
  ]})
  api.profiles=[item]
  get('#library').click()
  await advance()
  get('[data-category=pourover]').click()
  get('.profile-row button').click()
  assert.equal(get('#sheet').dataset.type,'special')
  assert.match(get('#sheetBody').textContent,/蒸らし · [^·]+ 2[.]5 mL\/s/)
  assert.match(get('#sheetBody').textContent,/ 1 bar/)
  assert.ok(get('.profile-preview canvas'))
  get('#decline').click()
  await tick()
  assert.equal(get('[data-category=pourover]').getAttribute('aria-pressed'),'true')
  assert.deepEqual(writes,[])
})

test('pinned profiles fetch only their current version and still offer rebinding when archived',async t=>{
  const {get,api,advance,writes}=await page(t)
  const pin={...new Demo(()=>{}).library[0],id:'profile:pin',visibility:'visible'}
  let lists=0
  Object.defineProperty(api,'profiles',{get(){lists++;return [pin]}})
  api['profiles/profile%3Apin']=pin
  const first=()=>get('#slots button')
  first().click()
  await advance()
  get('.profile-row button').click()
  pin.profile.title='Updated pin'
  first().click()
  await advance()
  assert.equal(get('#sheet').dataset.type,'choose')
  assert.match(get('#sheetBody').textContent,/Updated pin/)
  get('#close').click()
  pin.visibility='hidden'
  first().click()
  await advance()
  assert.ok(sheetButton('重新绑定'))
  assert.equal(lists,1)
  assert.deepEqual(writes,[])
})

test('idle readings update both displays without repainting static charts or hiding scale and state changes',async t=>{
  const {get,machine,emit,brew,advance}=await page(t)
  chooseLayout(get,'simple')
  machine('idle',1)
  await advance()
  const chart=get('#chart')
  let layouts=0
  chart.getBoundingClientRect=()=>{layouts++;return {width:0,height:0}}
  machine('idle',82.1)
  await advance()
  assert.equal(get('[data-read=weight]').textContent,'82.1')
  assert.equal(get('#bigReadings div:nth-child(2) strong').textContent,'82.1')
  assert.equal(layouts,0)
  emit('machine/waterLevels',{currentLevel:4,refillLevel:6})
  await advance()
  assert.match(get('#waterLevel').textContent,/请加水/)
  assert.equal(layouts,0)
  brew('speed')
  await advance()
  machine('idle',100)
  await advance()
  layouts=0
  machine('idle',120)
  await advance()
  assert.equal(layouts,0)
  assert.equal(get('[data-read=weight]').textContent,'5.7')
  emit('scale/snapshot',{status:'disconnected'})
  await advance()
  assert.equal(get('#scaleName').textContent,'秤离线')
  machine('idle',120)
  machine('espresso',0,'preparingForShot')
  await advance()
  assert.equal(get('#phaseStatus').textContent,'准备中')
  assert.equal(get('#action').disabled,false)
  assert.ok(get('#action').classList.contains('stop'))
})

test('deferred history filters load choices once and keep the selected batch across reloads',async t=>{
  const {history,host}=sampleHistory()
  const {get,api,advance}=await page(t,{history})
  const reads=[]
  for(const key of ['beans','bean-batches','grinders']) {
    Object.defineProperty(api,key,{get(){reads.push(key);return host.data[key]}})
  }
  get('#shots').click()
  await advance()
  assert.deepEqual(reads,[])
  sheetButton('筛选').click()
  await advance()
  sheetButton('筛选').click()
  sheetButton('筛选').click()
  await advance()
  assert.deepEqual(reads,['beans','bean-batches','grinders'])
  const batch=()=>get('[aria-label="烘焙批次"]')
  batch().value='batch'
  sheetButton('应用筛选').click()
  await advance()
  assert.equal(batch().value,'batch')
  assert.ok(get('.journal-row'))
})

test('the last shot returns after rinsing, steam, hot water and editing until a new extraction starts',async t=>{
  const {brew,machine,get,api,advance}=await page(t)
  brew('one')
  await advance()
  const chart=get('#chart')
  for (const state of ['flush','steam','hotWater','airPurge','steamRinse']) {
    machine(state)
    await tick()
    assert.equal(get('#process').hidden,false)
    assert.equal(get('#action').disabled,false)
    machine('idle',0)
    await tick()
    assert.equal(chart.getAttribute('aria-valuemax'),'2.9',state)
    assert.equal(get('[data-read=weight]').textContent,'5.7')
  }
  api['machine/state']={state:{state:'idle'}}
  get('#recipe').click()
  editNumber(get,'weight',40)
  get('#save').click()
  get('#confirm').click()
  await advance()
  assert.equal(api.workflow.context.targetYield,40)
  assert.equal(chart.getAttribute('aria-valuemax'),'2.9')
  assert.match(get('#yield').textContent,/36 g/)
  get('#history').click()
  assert.match(get('#yield').textContent,/40 g/)
  machine('flush')
  machine('idle')
  await tick()
  assert.equal(chart.getAttribute('aria-valuemax'),'0')
  get('#history').click()
  machine('espresso',0,'preparingForShot')
  await tick()
  assert.equal(chart.getAttribute('aria-valuemax'),'0')
  assert.equal(get('#recap').hidden,true)
  machine('espresso',0,'preinfusion')
  machine('espresso',0,'preinfusion')
  await tick()
  assert.equal(chart.getAttribute('aria-valuemax'),'0.1')
})

test('switching auto replay on and off immediately changes the idle shot view',async t=>{
  const {brew,get,advance}=await page(t,{review:false})
  brew('one')
  await advance()
  assert.equal(get('#history').textContent,'上杯曲线')
  get('#settings').click()
  get('input[name=review]').click()
  assert.equal(get('#chart').getAttribute('aria-valuemax'),'2.9')
  get('input[name=review]').click()
  assert.equal(get('#chart').getAttribute('aria-valuemax'),'0')
})

function sampleHistory() {
  const host=new Demo(()=>{})
  host.online=true
  host.shots[0].workflow.machine={serialNumber:'A'}
  const history=async(path,method)=>{
    if (path==='shots/latest') return Response.json(host.shots[0] || null)
    return Response.json(await host.request(path,method))
  }
  return {host,history}
}

test('the barista reviews only the matching saved shot and can be opened manually',async t=>{
  const {get,brew,advance,writes}=await page(t,{preferences:{autoStock:false}})
  brew('fresh')
  await advance()
  get('#recap').click()
  await advance()
  assert.match(get('.brew-review').textContent,/2\.9 s/)
  assert.equal(get('.brew-review').hidden,false)
  get('#close').click()
  get('#shots').click()
  assert.deepEqual(writes,[])
})

test('keyboard dictation edits a local observation and preserves unsaved shot notes and raw dial text',async t=>{
  const {history}=sampleHistory()
  const {get,advance,writes}=await page(t,{history,platform:'android'})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  typeNotes(get,'cocoa')
  sheetButton('补记').click()
  await advance()
  const text=get('.voice-note')
  assert.ok(text)
  assert.match(get('#sheetBody').textContent,/输入法/)
  edit(text,'这杯刻度四点三零，八百转，流速偏快，味道还行。下杯想试四点二。')
  sheetButton('提取信息').click()
  const grind=get('[data-observation=grind]')
  assert.equal(grind.value,'4.30')
  assert.equal(get('[data-observation=taste]').value,'ok')
  sheetButton('撤销提取').click()
  assert.equal(grind.value,'')
  sheetButton('提取信息').click()
  edit(get('[data-observation=rpm]'),'850')
  sheetButton('保存本机补记').click()
  await advance()
  assert.equal(get('.shot-notes textarea').value,'cocoa')
  sheetButton('AI 咖啡师').click()
  await advance()
  assert.match(get('.brew-review').textContent,/4\.30/)
  assert.match(get('.brew-review').textContent,/850/)
  assert.deepEqual(writes,[])
})

test('local extraction keeps manually corrected fields on reparse and across interrupted drafts',async t=>{
  const {history}=sampleHistory()
  const {get,advance,machine,writes}=await page(t,{history})
  async function editor() {
    get('#shots').click()
    await advance()
    get('.journal-row').click()
    await advance()
    sheetButton('补记').click()
    await advance()
  }
  await editor()
  edit(get('.voice-note'),'刻度五点三，九百转')
  sheetButton('提取信息').click()
  edit(get('[data-observation=rpm]'),'825')
  edit(get('.voice-note'),'这杯刻度五点零，八百转')
  sheetButton('提取信息').click()
  assert.equal(get('[data-observation=grind]').value,'5.0')
  assert.equal(get('[data-observation=rpm]').value,'825')
  machine('espresso',0,'preparingForShot')
  machine('idle')
  await advance()
  await editor()
  assert.equal(get('[data-observation=rpm]').value,'825')
  assert.equal(get('.voice-note').value,'这杯刻度五点零，八百转')
  assert.deepEqual(writes,[])
})

test('dictation prefills only current readings and removes stale guesses when the note is reinterpreted',async t=>{
  const {history}=sampleHistory()
  const {get,advance,writes}=await page(t,{history})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  sheetButton('补记').click()
  const extract=phrase=>{
    edit(get('.voice-note'),phrase)
    sheetButton('提取信息').click()
    return ['grind','rpm','roast'].map(key=>get('[data-observation='+key+']').value)
  }
  for (const phrase of ['建議刻度調到四點一','準備把刻度調到四點一','這杯刻度調到四點一會怎樣','这杯浅中烘焙']) {
    assert.deepEqual(extract(phrase),['','',''],phrase)
  }
  assert.deepEqual(extract('刻度12，转速800'),['12','800',''])
  assert.deepEqual(extract('刻度12，转速800，然后900转'),['12','',''])
  assert.deepEqual(extract('刻度12，最后用的是11，转速900'),['','900',''])
  assert.deepEqual(extract('下一次刻度调到四点一，转速八百'),['','',''])
  assert.deepEqual(extract('这杯刻度4.2，转速900，压力峰值8.6，水温93度'),['4.2','900',''])
  assert.deepEqual(extract('刻度12，觉得要调细一点，后来用了11'),['','',''])
  assert.deepEqual(extract('一开始刻度12，后来调到11，转速800'),['11','800',''])
  assert.deepEqual(extract('刻度12，不对是11，转速800，后来提高了'),['','',''])
  assert.deepEqual(extract('刻度12，等一下，刻度11，转速800，味道还行'),['','800',''])
  assert.deepEqual(extract('刻度12，上一杯太快，后来用了11'),['','',''])
  assert.deepEqual(extract('刻度12，八百转，压力太低所以磨细了一点'),['','800',''])
  assert.deepEqual(extract('刻度12，转速800，转速不太确定'),['12','',''])
  assert.deepEqual(extract('刻度12转速800然后调到11'),['','',''])
  assert.deepEqual(extract('刻度12，八百转，刻度调了一下才25秒'),['','800',''])
  assert.deepEqual(extract('刻度12，调整之后28秒出36克'),['','',''])
  assert.deepEqual(extract('刻度12，转速800，水温后来调到93度'),['12','800',''])
  assert.deepEqual(extract('刻度12，转速800不太确定，九百转'),['12','',''])
  assert.deepEqual(extract('刻度12不太确定，刻度11'),['','',''])
  assert.deepEqual(extract('今天刻度肯定是12，转速固定在800转'),['12','800',''])
  assert.deepEqual(extract('刻度12，转速800，后来提速了才25秒'),['12','',''])
  assert.deepEqual(extract('刻度12，转速800，峰值太高就降速了'),['12','',''])
  assert.deepEqual(extract('刻度12，调整之后，28秒'),['','',''])
  assert.deepEqual(extract('刻度12，转速800，调完之后流速正常了'),['','',''])
  assert.deepEqual(extract('刻度12，转速800，水温调高之后，28秒'),['12','800',''])
  assert.deepEqual(extract('转速800，刻度12，下次试11，记错了，试的是11'),['','800',''])
  assert.deepEqual(extract('刻度12，转速800，下次试11，不对，试10'),['12','800',''])
  assert.deepEqual(extract('刻度12，转速800，压力上不去所以磨细了一点'),['','800',''])
  assert.deepEqual(extract('刻度12，转速800，流速不稳就提速了'),['12','',''])
  assert.deepEqual(extract('刻度12，转速800，压力不够所以没磨细'),['12','800',''])
  assert.deepEqual(extract('这杯刻度12，然后调到11，转速900，深烘焙'),['11','900','dark'])
  edit(get('[data-observation=rpm]'),'810')
  assert.deepEqual(extract('这杯刻度一样，转速800，浅中烘焙'),['','810',''])
  sheetButton('撤销提取').click()
  assert.equal(get('[data-observation=grind]').value,'11')
  assert.equal(get('[data-observation=rpm]').value,'810')
  assert.deepEqual(extract('刻度四點三零'),['4.30','810',''])
  sheetButton('保存本机补记').click()
  assert.deepEqual(extract('建議刻度調到四點一'),['4.30','810',''])
  assert.deepEqual(writes,[])
})

test('manual review and keyboard dictation use plain text and keep drafts when the app is hidden',async t=>{
  const {get,brew,advance,visibility,writes}=await page(t,{platform:'android',preferences:{autoStock:false,autoReview:false}})
  brew('note')
  await advance()
  get('#recap').click()
  await advance()
  assert.equal(get('.brew-review').hidden,true)
  sheetButton('AI 咖啡师').click()
  sheetButton('对话助手').click()
  await advance()
  sheetButton('怎样读这杯？').click()
  assert.match(get('.local-answer').textContent,/2\.9 s/)
  choose(get('[data-chat=provider]'),'deepseek')
  edit(get('[data-chat=token]'),'talk-only')
  edit(get('.chat-question'),'original')
  assert.equal(get('input[type=file]'),null)
  assert.doesNotMatch(get('.workspace').textContent,/转写录音|选择音频/)
  await visibility('hidden')
  await visibility('visible')
  assert.equal(get('[data-chat=token]').value,'')
  assert.equal(get('.chat-question').value,'original')
  assert.deepEqual(writes,[])
})

for (const language of ['zh','en']) test('8.4 to 6 bar reviews keep the library title and a renamed copy separate in '+language,async t=>{
  const {history,host}=sampleHistory()
  const title='Best overall pressure profile'
  const custom='E61 8.4 → 6'
  for (const [i,row] of host.shots.entries()) {
    const fill=seconds=>({pump:'flow',flow:8,transition:'fast',seconds,exit:{type:'pressure',condition:'over',value:4}})
    const hold={pump:'pressure',pressure:8.4,transition:'fast',seconds:7,limiter:{value:3.5,range:1}}
    row.workflow.profile.title=i?custom:title
    row.workflow.profile.steps=[fill(2),fill(18),{pump:'pressure',pressure:8.4,seconds:3,transition:'fast'},hold,
      {...hold,transition:'smooth',pressure:6,seconds:30}]
    for (const [n,{machine}] of row.measurements.entries()) {
      machine.profileFrame=n<20?0:n<40?1:n<70?2:n<140?3:4
      machine.targetFlow=n<40?8:0
      machine.targetPressure=n<40?0:n<140?8.4:7.8
      machine.pressure=n<140?machine.targetPressure:7.7
    }
  }
  const {get,advance}=await page(t,{history,language})
  const label=language==='en'?title:'综合压力方案'
  get('#shots').click()
  await advance()
  sheetButton(language==='en'?'Analysis center':'分析中心').click()
  await advance()
  const filter=get('.brew-fields select')
  assert.deepEqual([...filter.options].map(node=>node.textContent).sort(),['—',label,custom].sort())
  for (const [key,name] of [[title,label],[custom,custom]]) {
    choose(get('.brew-fields select'),key)
    assert.equal(document.querySelectorAll('.brew-open').length,1)
    get('.brew-open').click()
    await advance()
    sheetButton(language==='en'?'AI barista':'AI 咖啡师').click()
    assert.equal(get('.brew-review h3').textContent,name)
    assert.match(get('.brew-review').textContent,/8\.4 bar.*6 bar/)
    assert.match(get('.brew-review').textContent,/7\.8 bar.*7\.7 bar/)
    sheetButton(language==='en'?'Analysis center':'分析中心').click()
    await advance()
  }
})

test('profile filters disambiguate a translated library title from an identical custom title',async t=>{
  const {history,host}=sampleHistory()
  host.shots[0].workflow.profile.title='综合压力方案'
  host.shots[1].workflow.profile.title='Best overall pressure profile'
  const {get,advance}=await page(t,{history})
  get('#shots').click()
  await advance()
  sheetButton('分析中心').click()
  await advance()
  const filter=get('.brew-fields select')
  const labels=[...filter.options].map(option=>option.textContent)
  assert.equal(new Set(labels).size,3)
  assert.ok(labels.some(label=>label.includes('Best overall pressure profile')))
  const titles=[...document.querySelectorAll('.brew-open strong')].map(item=>item.textContent)
  assert.equal(titles.filter(title=>title.includes('Best overall pressure profile')).length,1)
  choose(filter,'综合压力方案')
  assert.equal(document.querySelectorAll('.brew-row').length,1)
  assert.match(get('.brew-row').textContent,/26 s/)
  choose(filter,'Best overall pressure profile')
  assert.match(get('.brew-row').textContent,/28 s/)
})

test('batch roast filters support five levels and custom labels stay local until a standard roast is confirmed',async t=>{
  const {history,host}=sampleHistory()
  host.shots[1].workflow.context.beanBatchId='custom'
  const batch={id:'batch',roastLevel:'light'}
  const custom={id:'custom',roastLevel:'private specialty'}
  const endpoints={'bean-batches':[batch,custom],'bean-batches/batch':batch,'bean-batches/custom':custom}
  const {get,advance,writes}=await page(t,{history,endpoints})
  get('#shots').click()
  await advance()
  sheetButton('分析中心').click()
  await advance()
  const filter=document.querySelectorAll('.brew-fields select')[1]
  const standard=['—','浅烘焙','中浅烘焙','中度烘焙','中深烘焙','深烘焙']
  assert.deepEqual([...filter.options].map(node=>node.textContent),[...standard,custom.roastLevel])
  choose(filter,'light')
  assert.equal(document.querySelectorAll('.brew-row').length,1)
  assert.match(get('.brew-row').textContent,/浅烘焙/)
  choose(filter,filter.options[6].value)
  assert.equal(document.querySelectorAll('.brew-row').length,1)
  assert.match(get('.brew-row').textContent,/private specialty/)
  get('.brew-open').click()
  await advance()
  sheetButton('AI 咖啡师').click()
  assert.match(get('.brew-review h3').textContent,/private specialty/)
  sheetButton('对话助手').click()
  await advance()
  edit(get('.chat-question'),'What do you see?')
  const preview=()=>{
    choose(get('[data-chat=scope]'),'single')
    sheetButton('预览请求').click()
    return get('.api-preview').textContent
  }
  assert.doesNotMatch(preview(),/private specialty/)
  sheetButton('补记').click()
  const roast=get('[data-observation=roast]')
  assert.deepEqual([...roast.options].map(node=>node.textContent),standard)
  choose(roast,'dark')
  sheetButton('保存本机补记').click()
  assert.match(get('.brew-review h3').textContent,/深烘焙/)
  assert.match(preview(),/dark/)
  sheetButton('分析中心').click()
  await advance()
  choose(document.querySelectorAll('.brew-fields select')[1],'dark')
  assert.equal(document.querySelectorAll('.brew-row').length,1)
  assert.match(get('.brew-row').textContent,/深烘焙/)
  assert.deepEqual(writes,[])
})

test('a flow profile outside the four recipes gives general guidance, even with no pressure hold',async t=>{
  const {history,host}=sampleHistory()
  const profile=host.shots[0].workflow.profile
  profile.title='D-Flow'
  profile.steps=profile.steps.map(step=>({...step,pump:'flow',flow:2}))
  const {get,advance}=await page(t,{history})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  sheetButton('AI 咖啡师').click()
  assert.match(get('.brew-review').textContent,/通用读图/)
  assert.doesNotMatch(get('.brew-review').textContent,/主段证据不足/)
})

test('selected dashboard orders just the chosen shots, excludes mistakes and reopens the selection',async t=>{
  const {history,host}=sampleHistory()
  host.shots.push({...host.shots[1],id:'not-chosen'})
  const {get,advance,writes}=await page(t,{history})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  sheetButton('补记').click()
  await advance()
  choose(get('[data-observation=excluded]'),'failed')
  sheetButton('保存本机补记').click()
  await advance()
  sheetButton('返回历史').click()
  await advance()
  sheetButton('管理').click()
  await advance()
  const rows=document.querySelectorAll('.journal-row')
  rows[0].click()
  rows[1].click()
  sheetButton('分析所选').click()
  await advance()
  const cards=[...document.querySelectorAll('.brew-row')]
  assert.equal(cards.length,2)
  assert.match(cards[0].textContent,/28 s/)
  assert.match(cards[1].textContent,/已排除/)
  assert.equal(cards[1].querySelector('[aria-pressed]').disabled,true)
  sheetButton('返回选择').click()
  await advance()
  assert.equal(document.querySelectorAll('.journal-row[aria-pressed=true]').length,2)
  assert.deepEqual(writes,[])
})

test('previous favorite search is restricted to the same bag and recipe within the selected shots',async t=>{
  const {history,host}=sampleHistory()
  const latest=host.shots[0]
  const different=host.shots[1]
  latest.timestamp='2025-01-04T00:00:00Z'
  different.timestamp='2025-01-03T00:00:00Z'
  const earlier=structuredClone(latest)
  earlier.id='earlier'
  earlier.timestamp='2025-01-02T00:00:00Z'
  const otherBag=structuredClone(earlier)
  otherBag.id='not-same-bag'
  otherBag.timestamp='2025-01-03T00:00:00Z'
  host.shots.push(otherBag,earlier)
  for (const shot of host.shots) shot.workflow.context.beanBatchId=null
  const storage={}
  for (const shot of host.shots) {
    const values={bag:shot===otherBag?'May':'April',taste:shot===latest?'adjust':'repeat',grind:shot===earlier?'5.20':'5.3'}
    storage['trace-pro-ai:shot-note:'+shot.id]=JSON.stringify({timestamp:shot.timestamp,values})
  }
  const {get,advance,writes}=await page(t,{history,storage})
  get('#shots').click()
  await advance()
  sheetButton('管理').click()
  await advance()
  sheetButton('全选本页').click()
  sheetButton('分析所选').click()
  await advance()
  const favorite=sheetButton('对比同批满意杯')
  assert.equal(favorite.hidden,false)
  const original=localStorage.getItem('trace-pro-ai:shot-note:earlier')
  const stale=JSON.parse(original)
  stale.values.excluded='failed'
  localStorage.setItem('trace-pro-ai:shot-note:earlier',JSON.stringify(stale))
  favorite.click()
  assert.equal(favorite.disabled,true)
  await advance()
  assert.equal(get('#sheet').dataset.type,'brewHistory')
  assert.match(get('.workspace .warning').textContent,/已更新/)
  localStorage.setItem('trace-pro-ai:shot-note:earlier',original)
  favorite.click()
  await advance()
  const descriptions=[...document.querySelectorAll('.brew-review summary')].map(node=>node.textContent)
  assert.equal(descriptions.length,2)
  assert.match(descriptions[0],/5\.20/)
  assert.match(descriptions[1],/5\.3/)
  const pair=[...document.querySelectorAll('.pair-key strong')].map(node=>node.textContent)
  assert.match(pair[0],/2025\/1\/2/)
  assert.match(pair[1],/2025\/1\/4/)
  sheetButton('分析中心').click()
  await advance()
  assert.equal(get('#sheet').dataset.type,'brewHistory')
  get('.brew-open').click()
  await advance()
  sheetButton('分析中心').click()
  await advance()
  assert.equal(get('#sheet').dataset.type,'brewHistory')
  assert.deepEqual(writes,[])
})

test('changing a local observation invalidates the preview while preserving the question',async t=>{
  const {history}=sampleHistory()
  const {get,advance,writes}=await page(t,{history})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  sheetButton('AI 咖啡师').click()
  sheetButton('对话助手').click()
  await advance()
  edit(get('.chat-question'),'What would you check?')
  choose(get('[data-chat=scope]'),'single')
  sheetButton('预览请求').click()
  const input=()=>JSON.parse(get('.api-preview').textContent.split('\n').slice(1).join('\n')).input
  assert.ok(JSON.parse(input()).shots[0].duration>0)
  sheetButton('补记').click()
  choose(get('[data-observation=excluded]'),'failed')
  sheetButton('保存本机补记').click()
  await advance()
  assert.equal(get('.chat-question').value,'What would you check?')
  assert.equal(get('.api-preview').hidden,true)
  assert.equal(get('[data-chat=scope]').options.length,1)
  sheetButton('预览请求').click()
  assert.equal(input(),'What would you check?')
  assert.deepEqual(writes,[])
})

test('a small grind trial requires matching equipment, confirmed taste and matching curve evidence',async t=>{
  const {history,host}=sampleHistory()
  const [current,reference]=host.shots
  reference.workflow=structuredClone(current.workflow)
  const storage={}
  for (const shot of host.shots) {
    shot.stopReason='targetWeight'
    const values={mill:'one',direction:'smaller',rpm:'810',grind:shot===reference?'3.10':'3.20',
      taste:shot===reference?'repeat':'adjust',speed:shot===reference?'right':'fast'}
    storage['trace-pro-ai:shot-note:'+shot.id]=JSON.stringify({timestamp:shot.timestamp,values})
    for (const {machine,scale} of shot.measurements) {
      if (machine.profileFrame===1) {
        machine.pressure=machine.targetPressure=9
        machine.flow=shot===reference?1.8:2.2
        scale.weightFlow=shot===reference?1.3:1.8
      }
    }
  }
  const {get,advance,writes}=await page(t,{history,storage})
  get('#dialIn').click()
  await advance()
  assert.match(get('.dial-advice').textContent,/3.10/)
  assert.equal(get('[data-dial=useSuggestion]'),null)
  get('#close').click()
  get('#shots').click()
  await advance()
  sheetButton('分析中心').click()
  await advance()
  sheetButton('对比同批满意杯').click()
  await advance()
  assert.match(get('.brew-review').textContent,/只调细一小格/)
  sheetButton('分析中心').click()
  await advance()
  const key='trace-pro-ai:shot-note:'+current.id
  const note=JSON.parse(localStorage.getItem(key))
  note.values.rpm='820'
  localStorage.setItem(key,JSON.stringify(note))
  sheetButton('对比同批满意杯').click()
  await advance()
  assert.doesNotMatch(get('.brew-review').textContent,/只调细一小格/)
  assert.deepEqual(writes,[])
})

test('paired review can show pressure and both flows and allows a scoped question',async t=>{
  const {history}=sampleHistory()
  const {get,advance}=await page(t,{history})
  get('#shots').click()
  await advance()
  sheetButton('分析中心').click()
  await advance()
  for (const node of document.querySelectorAll('.brew-row [aria-pressed]')) node.click()
  sheetButton('两杯对比').click()
  await advance()
  choose(get('.workspace select'),'combined')
  assert.ok(get('.pair-chart').strokes.filter(s=>s.lines>100).length>=6)
  sheetButton('对话助手').click()
  await advance()
  assert.equal(get('[data-chat=scope]').value,'question')
  choose(get('[data-chat=scope]'),'pair')
  assert.equal(get('[data-chat=scope]').value,'pair')
})

test('a matching classic comparison puts the cursor on both pressure holds and previews only approved metrics',async t=>{
  const {history,host}=sampleHistory()
  for (const [i,row] of host.shots.entries()) {
    const step=(pump,value,seconds)=>({name:'',pump,[pump]:value,transition:'fast',sensor:'coffee',temperature:94,seconds,weight:0,volume:0})
    const soak=seconds=>({...step('flow',8,seconds),exit:{type:'pressure',condition:'over',value:4}})
    row.workflow.profile.steps=[soak(2),soak(6),step('pressure',9,3),{...step('pressure',9,32),limiter:{value:4.5,range:1}}]
    row.workflow.profile.title='Classic Italian espresso'
    for (const [n,{machine}] of row.measurements.entries()) {
      machine.profileFrame=n<20?0:n<40+i*10?1:n<70+i*10?2:3
      machine.targetFlow=machine.profileFrame<2?8:0
      machine.targetPressure=machine.profileFrame<2?0:9
      machine.groupTemperature=93.8
    }
  }
  const observation=JSON.stringify({timestamp:host.shots[0].timestamp,values:{grind:'7.80',rpm:'750',text:'private',mill:'private',speed:'fast'}})
  const {get,advance}=await page(t,{history,storage:{'trace-pro-ai:shot-note:example':observation}})
  get('#shots').click()
  await advance()
  sheetButton('分析中心').click()
  await advance()
  for (const node of document.querySelectorAll('.brew-row [aria-pressed]')) node.click()
  sheetButton('两杯对比').click()
  await advance()
  sheetButton('主段对齐').click()
  assert.equal(get('.pair-range').min,'-8')
  assert.deepEqual([...document.querySelectorAll('.pair-samples strong')].map(node=>node.textContent),['A  8.0 s','B  7.0 s'])
  get('.workspace .brew-window button').click()
  assert.equal(get('.pair-range').value,'1')
  assert.equal(get('.workspace select').value,'combined')
  sheetButton('对话助手').click()
  await advance()
  edit(get('.chat-question'),'differences?')
  choose(get('[data-chat=scope]'),'pair')
  sheetButton('预览请求').click()
  const preview=get('.api-preview').textContent
  assert.match(preview,/7\.80/)
  assert.match(preview,/sameBatch/)
  assert.doesNotMatch(preview,/private|example|grinderId|espressoNotes/)
})

test('changing a comparison while it loads never opens a stale pair or crosses a page interruption',async t=>{
  const {history}=sampleHistory()
  const {get,advance,visibility}=await page(t,{history})
  get('#shots').click()
  await advance()
  sheetButton('分析中心').click()
  await advance()
  const select=()=>[...document.querySelectorAll('.brew-row [aria-pressed]')]
  for (const node of select()) node.click()
  const hold=holdRequest('shots/previous','GET')
  sheetButton('两杯对比').click()
  await advance()
  select()[1].click()
  hold.release()
  await advance()
  assert.equal(get('#sheet').dataset.type,'brewHistory')
  assert.equal(sheetButton('两杯对比').disabled,true)
  select()[1].click()
  const hidden=holdRequest('shots/example','GET')
  sheetButton('两杯对比').click()
  await advance()
  await visibility('hidden')
  hidden.release()
  await advance()
  assert.equal(get('#sheet').dataset.type,'brewHistory')
  await visibility('visible')
  await advance()
  assert.equal(sheetButton('两杯对比').disabled,false)
  sheetButton('两杯对比').click()
  await advance()
  assert.equal(get('#sheet').dataset.type,'pair')
})

test('dashboard reads the exact cross-page selection with bounded rendering and cancels on close',async t=>{
  const {history,host}=sampleHistory()
  const sample=host.shots[0]
  for (let i=2;i<53;i++) host.shots.push({...sample,id:String(i),timestamp:new Date(Date.parse(sample.timestamp)-86400000*i).toISOString()})
  const reads=[]
  const {get,advance}=await page(t,{history:(path,method)=>{
    reads.push(path)
    return history(path,method)
  }})
  get('#shots').click()
  await advance()
  sheetButton('管理').click()
  await advance()
  for (let i=0;i<3;i++) {
    if (i) {sheetButton('下一页').click();await advance()}
    sheetButton('全选本页').click()
  }
  sheetButton('分析所选').click()
  await advance()
  assert.match(get('#sheetBody').textContent,/53 杯 \/ 53 杯/)
  assert.equal(document.querySelectorAll('.brew-row').length,40)
  choose(document.querySelectorAll('.brew-fields select')[2],'id:batch')
  get('.brew-row [aria-pressed]').click()
  sheetButton('下一页').click()
  assert.equal(document.querySelectorAll('.brew-row').length,13)
  get('.brew-row [aria-pressed]').click()
  assert.equal(sheetButton('两杯对比').disabled,false)
  reads.length=0
  sheetButton('两杯对比').click()
  await advance()
  assert.equal(get('#sheet').dataset.type,'pair')
  assert.equal(reads.length,2)
  sheetButton('分析中心').click()
  await advance()
  assert.equal(document.querySelectorAll('.brew-row').length,13)
  assert.equal(document.querySelectorAll('.brew-fields select')[2].value,'id:batch')
  assert.equal(sheetButton('两杯对比').disabled,false)
  assert.equal(get('.brew-row [aria-pressed=true]').textContent,'B')
  assert.equal(reads.length,2)
  get('.brew-open').click()
  await advance()
  sheetButton('补记').click()
  choose(get('[data-observation=excluded]'),'failed')
  sheetButton('保存本机补记').click()
  sheetButton('分析中心').click()
  await advance()
  assert.equal(document.querySelectorAll('.brew-row').length,13)
  assert.equal(get('.brew-row [aria-pressed]').disabled,true)
  assert.equal(sheetButton('两杯对比').disabled,true)
  assert.match(get('#sheetBody').textContent,/52 杯 \/ 53 杯/)
  assert.equal(reads.length,3)
  sheetButton('返回选择').click()
  await advance()
  const original=globalThis.fetch
  const signals=[]
  globalThis.fetch=(url,options)=>{
    if (!url?.searchParams?.has('ids')) return original(url,options)
    signals.push(options.signal)
    return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('closed'))))
  }
  sheetButton('分析所选').click()
  await advance()
  assert.equal(signals.length,2)
  get('#close').click()
  assert.ok(signals.every(signal=>signal.aborted))
  await advance()
  assert.equal(signals.length,2)
})

test('changing a route or a shot state before the first snapshot cancels the external request',async t=>{
  const {history}=sampleHistory()
  const {get,advance,emit}=await page(t,{history})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  sheetButton('AI 咖啡师').click()
  sheetButton('对话助手').click()
  await advance()
  const send=t.mock.method(globalThis,'fetch',()=>new Promise(()=>{}))
  choose(get('[data-chat=provider]'),'relay')
  edit(get('[data-chat=base]'),'https://relay.example/v1')
  edit(get('[data-chat=model]'),'model')
  edit(get('[data-chat=token]'),'temporary')
  sheetButton('测试问答').click()
  assert.doesNotMatch(send.mock.calls[0].arguments[1].body,/duration|shot|espressoNotes/)
  choose(get('[data-chat=protocol]'),'messages')
  assert.equal(send.mock.calls[0].arguments[1].signal.aborted,true)
  assert.equal(get('[data-chat=token]').value,'')
  edit(get('[data-chat=token]'),'another')
  sheetButton('测试问答').click()
  emit('machine/shotState',{state:'preheating',shotId:'new',event:'state'})
  assert.equal(send.mock.calls[1].arguments[1].signal.aborted,true)
  assert.equal(get('[data-chat=token]').value,'')
})

test('preview stays local, route changes clear tokens, stale or external replies cannot act on a shot',async t=>{
  const {history,host}=sampleHistory()
  host.shots[0].annotations.espressoNotes='do not upload personal note'
  const {get,advance,writes,machine}=await page(t,{history})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  sheetButton('AI 咖啡师').click()
  await advance()
  sheetButton('对话助手').click()
  await advance()
  const provider=get('[data-chat=provider]')
  const originalFetch=globalThis.fetch
  const external=[]
  globalThis.fetch=async(url,options)=>{
    if (typeof url!=='string'||!url.startsWith('https://')) return originalFetch(url,options)
    return new Promise(resolve=>external.push({url,options,resolve}))
  }
  choose(provider,'openai')
  edit(get('[data-chat=token]'),'temporary-token')
  choose(provider,'deepseek')
  assert.equal(get('[data-chat=token]').value,'')
  edit(get('[data-chat=token]'),'temporary-token')
  edit(get('.chat-question'),'Why?')
  choose(get('[data-chat=scope]'),'single')
  sheetButton('预览请求').click()
  assert.equal(external.length,0)
  const preview=get('.api-preview').textContent
  assert.match(preview,/duration/)
  assert.doesNotMatch(preview,/temporary-token|do not upload personal note/)
  edit(get('.chat-question'),'Why now?')
  assert.ok(!get('.api-preview')||get('.api-preview').hidden)
  sheetButton('预览请求').click()
  const send=sheetButton('确认发送')
  send.click()
  send.click()
  assert.equal(external.length,1)
  assert.equal(external[0].url,'https://api.deepseek.com/chat/completions')
  assert.ok(!JSON.stringify(localStorage).includes('temporary-token'))
  external[0].resolve(Response.json({choices:[{message:{content:'<a href="/start">start</a>'}}]}))
  await advance()
  assert.equal(get('.api-reply a'),null)
  assert.match(get('.api-reply').textContent,/<a /)
  sheetButton('预览请求').click()
  sheetButton('确认发送').click()
  machine('espresso',0,'preparingForShot')
  assert.equal(external[1].options.signal.aborted,true)
  external[1].resolve(Response.json({choices:[{message:{content:'late'}}]}))
  await advance()
  assert.equal(get('#sheet').open,false)
  assert.ok(get('#action.stop:enabled'))
  assert.deepEqual(writes,[])
})

test('history previews three channels and opens all five traces with independent targets and readings',async t=>{
  const {history}=sampleHistory()
  const {get,writes,advance}=await page(t,{history})
  get('#shots').click()
  await advance()
  assert.equal(get('.journal-row canvas').strokes.length,3)
  const rows=document.querySelectorAll('.journal-row')
  rows[1].click()
  await advance()
  const plot=get('.shot-chart canvas')
  assert.ok(plot.lines>200)
  const range=get('.shot-chart input[type=range]')
  assert.equal(range.max,'28')
  const active=()=>[...document.querySelectorAll('.shot-chart [data-channel][aria-pressed=true]')].map(node=>node.dataset.channel)
  assert.deepEqual(active(),['pressure','inlet','outlet','temperature','weight'])
  assert.equal(plot.strokes.filter(s=>!s.dashes.length && s.lines>200).length,5)
  assert.ok(plot.labels.includes('预浸'))
  assert.ok(plot.labels.includes('首滴 5.3s'))
  assert.equal(get('.shot-reference'),null)
  const target=get('.shot-target')
  assert.equal(target.textContent,'目标 3.5 bar')
  assert.ok(plot.strokes.some(s=>s.dashes.length))
  target.click()
  assert.equal(plot.strokes.some(s=>s.dashes.length),false)
  target.click()
  range.value='2'
  range.dispatchEvent(new window.Event('input'))
  assert.equal(target.textContent,'目标 4 mL/s')
  range.value='28'
  range.dispatchEvent(new window.Event('input',{bubbles:true}))
  const weight=get('.shot-chart [data-channel=weight]')
  assert.match(weight.textContent,/32/)
  const lines=plot.lines
  weight.click()
  assert.deepEqual(active(),['pressure','inlet','outlet','temperature'])
  assert.equal(plot.strokes.filter(s=>!s.dashes.length && s.lines>200).length,4)
  weight.click()
  assert.equal(weight.getAttribute('aria-pressed'),'true')
  assert.ok(plot.lines>lines)
  assert.equal(range.value,'28')
  assert.equal(get('#chart').getAttribute('aria-valuemax'),'26')
  sheetButton('选为 A 对比').click()
  await advance()
  get('.journal-row').click()
  await advance()
  assert.equal(document.querySelectorAll('.pair-samples > div').length,2)
  sheetButton('首滴对齐').click()
  assert.ok(+get('.pair-range').min<0)
  assert.deepEqual(writes,[])
})

test('history scrubbing paints once per frame and comparison reuses its reading rows',async t=>{
  const {history}=sampleHistory()
  const {get,writes,advance}=await page(t,{history})
  get('#shots').click()
  await advance()
  document.querySelectorAll('.journal-row')[1].click()
  await advance()
  const plot=get('.shot-chart canvas')
  const range=get('.shot-chart input[type=range]')
  plot.hasPointerCapture=()=>true
  const before=plot.lines
  for (const clientX of [100,200,300,340]) plot.onpointermove({clientX,pointerId:1})
  assert.equal(plot.lines,before)
  await advance()
  assert.ok(plot.lines>before)
  const scrubbed=range.value
  assert.ok(+scrubbed>0 && +scrubbed<28)
  plot.onpointerdown({clientX:340,pointerId:1})
  assert.equal(range.value,scrubbed)
  sheetButton('选为 A 对比').click()
  await advance()
  get('.journal-row').click()
  await advance()
  assert.equal(document.querySelectorAll('.pair-samples > div').length,2)
  const readings=get('.pair-samples > div')
  sheetButton('首滴对齐').click()
  assert.equal(get('.pair-samples > div'),readings)
  assert.ok(+get('.pair-range').min<0)
  assert.deepEqual(writes,[])
})

test('the reference entry keeps the chart dotted in each channel color with a custom draft',async t=>{
  const {history}=sampleHistory()
  const {get,advance}=await page(t,{history,storage:{'trace-pro-ai:reference':'previous'}})
  const chart=get('#chart')
  chart.getBoundingClientRect=()=>({left:0,width:1200,height:380})
  const channels={pressure:'#03be6d',inlet:'#0075c9',outlet:'#ae5e00',weight:'#b5a4ff'}
  for (const [key,color] of Object.entries(channels)) chart.style.setProperty('--'+key,color)
  chart.style.setProperty('--draft','#abcdef')
  await advance()
  get('#tune').click()
  assert.equal(get('#workbar #ghost').hidden,false)
  const dotted=chart.strokes.filter(line=>line.dashes.length && line.dashes[0]<line.dashes[1] && line.lines>250)
  assert.deepEqual(dotted.map(line=>line.color),Object.values(channels))
})

test('a pinned shot overlays five dotted traces, extends time and can be hidden locally',async t=>{
  const {history,host}=sampleHistory()
  for (const frame of host.shots[1].measurements) frame.machine.mixTemperature=107
  const {get,advance,writes}=await page(t,{history,storage:{'trace-pro-ai:reference':'previous'}})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  const plot=get('.shot-chart canvas')
  const range=get('.shot-chart input')
  const reference=get('.shot-reference')
  const dotted=()=>plot.strokes.filter(s=>s.dashes.length && s.dashes[0]<s.dashes[1] && s.lines>250)
  assert.equal(dotted().length,5)
  assert.ok(plot.labels.includes('110°'))
  assert.match(reference.textContent,/轻盈/)
  assert.equal(range.max,'28')
  assert.equal(range.value,'26')
  const measured=get('[data-channel=weight] strong')
  const previous=get('[data-channel=weight] .reference-reading')
  assert.equal(measured.textContent,'36')
  assert.equal(previous.textContent,'29.22')
  get('[data-channel=weight]').click()
  assert.equal(dotted().length,4)
  get('[data-channel=weight]').click()
  plot.onpointerdown({clientX:646,pointerId:1})
  assert.equal(range.value,'28')
  assert.equal(measured.textContent,'—')
  assert.equal(previous.textContent,'32')
  reference.click()
  assert.equal(range.max,'26')
  assert.equal(range.value,'26')
  assert.equal(measured.textContent,'36')
  assert.equal(previous.hidden,true)
  assert.equal(dotted().length,0)
  assert.equal(localStorage.getItem('trace-pro-ai:reference'),'previous')
  reference.click()
  assert.equal(dotted().length,5)
  assert.equal(previous.hidden,false)
  sheetButton('返回历史').click()
  await advance()
  document.querySelectorAll('.journal-row')[1].click()
  await advance()
  assert.equal(get('.shot-reference'),null)
  assert.equal(get('.reference-reading'),null)
  assert.deepEqual(writes,[])
})

test('a slow reference joins an open shot without resetting the cursor, switches or notes',async t=>{
  const {history,host}=sampleHistory()
  host.shots[1].measurements.splice(40,20)
  let finish,loads=0
  const pending=new Promise(resolve=>{finish=resolve})
  const {get,advance}=await page(t,{storage:{'trace-pro-ai:reference':'previous'},history:async(path,method)=>{
    if (path==='shots/previous' && ++loads===1) await pending
    return history(path,method)
  }})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  const range=get('.shot-chart input')
  range.value='5'
  range.dispatchEvent(new window.Event('input'))
  get('[data-channel=inlet]').click()
  get('textarea').value='留住笔记'
  finish()
  await advance()
  assert.equal(get('.shot-reference').getAttribute('aria-pressed'),'true')
  assert.equal(get('[data-channel=pressure] .reference-reading').textContent,'—')
  assert.equal(get('[data-channel=inlet]').getAttribute('aria-pressed'),'false')
  assert.equal(get('textarea').value,'留住笔记')
  assert.equal(range.value,'5')
  assert.equal(loads,2)
})

test('without scale samples only available channels can be toggled and the last one stays visible',async t=>{
  const {history,host}=sampleHistory()
  for (const frame of host.shots[0].measurements) delete frame.scale
  const {get,advance}=await page(t,{history})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  assert.ok(get('[data-channel=weight]').disabled)
  assert.ok(get('[data-channel=outlet]').disabled)
  for (const key of ['pressure','temperature','inlet']) get('[data-channel='+key+']').click()
  assert.equal(get('[data-channel=inlet]').getAttribute('aria-pressed'),'true')
  assert.equal(get('[data-channel=pressure]').getAttribute('aria-pressed'),'false')
  assert.equal(get('.shot-chart canvas').strokes.filter(s=>!s.dashes.length && s.lines>200).length,1)
})

test('reference-only channels follow the overlay without fabricating scale readings',async t=>{
  const {history,host}=sampleHistory()
  for (const frame of host.shots[0].measurements) delete frame.scale
  const {get,advance}=await page(t,{history,storage:{'trace-pro-ai:reference':'previous'}})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  const weight=get('[data-channel=weight]')
  assert.equal(weight.querySelector('strong').textContent,'—')
  assert.equal(weight.querySelector('.reference-reading').textContent,'29.22')
  assert.equal(weight.disabled,false)
  get('.shot-reference').click()
  assert.ok(weight.disabled)
  assert.equal(weight.getAttribute('aria-pressed'),'false')
  assert.equal(get('[data-channel=outlet]').getAttribute('aria-pressed'),'false')
  get('.shot-reference').click()
  assert.equal(weight.disabled,false)
  assert.equal(weight.getAttribute('aria-pressed'),'true')
})

test('a shot recap overlays the saved reference on local samples before the host has stored them',async t=>{
  const {history,host}=sampleHistory()
  host.shots[0].measurements=[]
  const {get,brew,advance}=await page(t,{history,storage:{'trace-pro-ai:reference':'previous'}})
  brew('example')
  await advance()
  get('#recap').click()
  await advance()
  assert.equal(get('.shot-chart input').value,'2.9')
  assert.equal(get('.shot-chart input').max,'28')
  assert.equal(get('[data-channel=weight] strong').textContent,'5.7')
  assert.equal(get('[data-channel=weight] .reference-reading').textContent,'0')
  assert.equal(get('.shot-reference').getAttribute('aria-pressed'),'true')
})

test('missing history samples keep the record editable and omit the chart',async t=>{
  const {history,host}=sampleHistory()
  host.shots[0].measurements=[]
  const {get,advance}=await page(t,{history})
  get('#shots').click()
  await advance()
  assert.equal(get('.journal-row').querySelector('canvas'),null)
  get('.journal-row').click()
  await advance()
  assert.match(get('#sheetBody').textContent,/缺少曲线采样/)
  assert.equal(get('.shot-chart'),null)
  assert.ok(sheetButton('保存评分与笔记'))
})

test('shot recap uses live points for a newly saved shot with no stored samples yet',async t=>{
  const {brew,get,advance}=await page(t)
  brew('fresh')
  await advance()
  get('#recap').click()
  await advance()
  assert.equal(get('.shot-chart .pair-range').max,'2.9')
  assert.ok(get('.shot-chart canvas').lines>20)
  assert.equal(document.querySelectorAll('.shot-chart [data-channel][aria-pressed=true]').length,5)
  assert.equal(get('.shot-target'),null)
})

test('the current history entry can use local samples until the server has its measurements',async t=>{
  const {history,host}=sampleHistory()
  const row=host.shots[0]
  row.measurements=[]
  const {get,brew,advance}=await page(t,{history})
  brew(row.id)
  await advance()
  get('#shots').click()
  await advance()
  assert.ok(get('.journal-row:first-child canvas')?.lines>10)
  get('.journal-row').click()
  await advance()
  assert.equal(get('.shot-chart .pair-range').max,'2.9')
})

test('reopening shows the saved curve from this machine without replaying completion actions',async t=>{
  const {history}=sampleHistory()
  const {get,advance,rings,writes}=await page(t,{history})
  await advance()
  assert.equal(get('#chart').getAttribute('aria-valuemax'),'26')
  assert.equal(get('[data-read=weight]').textContent,'36.0')
  assert.match(get('#yield').textContent,/36 g/)
  assert.equal(get('#action').getAttribute('aria-label'),'请按机头键')
  assert.equal(rings(),0)
  assert.deepEqual(writes,[])
})

for (const valid of [true,false]) test('Daybreak restores the last shot without firing completion or stock actions, complete='+valid,async t=>{
  const {history,host}=sampleHistory()
  if (!valid) host.shots[0].stopReason='error'
  const {get,advance,rings,writes}=await page(t,{history,preferences:{layout:'daybreak',autoStock:true}})
  await advance()
  assert.equal(get('#chart').getAttribute('aria-valuemax'),'26')
  assert.equal(get('#dayFeedback').hidden,!valid)
  assert.equal(get('#daySaved').hidden,!valid)
  if (valid) {
    assert.equal(get('.screen').dataset.daybreak,'done')
    assert.equal(get('#dayMass').textContent,'36.0')
    get('#dayReplay').click()
    assert.ok(get('.screen.inspecting[data-layout=pro]'))
    chooseLayout(get,'classic')
    assert.ok(get('.screen.inspecting[data-layout=classic]'))
    chooseLayout(get,'daybreak')
    assert.equal(get('.screen').dataset.daybreak,'done')
  } else assert.equal(get('.screen').dataset.layout,'pro')
  get('#history').click()
  assert.equal(get('.screen').dataset.daybreak,'idle')
  assert.equal(rings(),0)
  assert.deepEqual(writes,[])
})

test('reopening skips the saved curve of another machine',async t=>{
  const {history,host}=sampleHistory()
  host.shots[0].workflow.machine.serialNumber='B'
  const {get,advance}=await page(t,{history})
  await advance()
  assert.equal(get('#chart').getAttribute('aria-valuemax'),'0')
})

test('a restored shot stays visible through sleep and scheduled wake without replaying its effects',async t=>{
  const {history}=sampleHistory()
  const {get,machine,advance,rings,writes}=await page(t,{history})
  await advance()
  machine('sleeping')
  await advance()
  assert.equal(get('#standby').open,true)
  get('#showPanel').click()
  assert.equal(get('#phaseStatus').textContent,'休眠')
  assert.match(get('#hint').textContent,/机器已休眠/)
  assert.equal(get('#chart').getAttribute('aria-valuemax'),'26')
  await advance(30000)
  assert.equal(get('#standby').open,true)
  machine('schedIdle')
  await advance()
  assert.equal(get('#standby').open,false)
  assert.equal(get('#chart').getAttribute('aria-valuemax'),'26')
  assert.equal(get('[data-read=weight]').textContent,'36.0')
  assert.equal(rings(),0)
  assert.deepEqual(writes,[])
})

test('a delayed saved curve cannot overwrite a newer live extraction',async t=>{
  const {history}=sampleHistory()
  const pending=Promise.withResolvers()
  const {machine,get,advance}=await page(t,{history:async(path,method)=>{
    if (path==='shots/example') await pending.promise
    return history(path,method)
  }})
  machine('espresso',0,'preinfusion')
  machine('espresso',0,'preinfusion')
  pending.resolve()
  await advance()
  assert.equal(get('#chart').getAttribute('aria-valuemax'),'0.1')
  assert.equal(get('#action').disabled,false)
})

test('a delayed curve cannot bring back a record deleted while the skin was loading',async t=>{
  const {history}=sampleHistory()
  const pending=Promise.withResolvers()
  let waiting=false
  const {get,advance}=await page(t,{history:async(path,method)=>{
    const response=await history(path,method)
    if (!waiting && path==='shots/example') {
      waiting=true
      await pending.promise
    }
    return response
  }})
  assert.equal(waiting,true)
  get('#shots').click()
  await advance()
  sheetButton('管理').click()
  await advance()
  get('.journal-row').click()
  sheetButton('删除').click()
  sheetButton('确认删除').click()
  await advance()
  pending.resolve()
  await advance()
  assert.equal(get('#history').hidden,true)
})

test('deleting the completed shot clears its recap, with no inventory reversal or repeat chime',async t=>{
  const {history,host}=sampleHistory()
  const {get,advance,brew,stock,rings}=await page(t,{history})
  await advance()
  host.shots.unshift({...host.shots[0],id:'fresh'})
  brew('fresh')
  await advance()
  assert.equal(get('#recap').hidden,false)
  assert.equal(stock.weightRemaining,150)
  get('#shots').click()
  await advance()
  sheetButton('管理').click()
  await advance()
  get('.journal-row').click()
  sheetButton('删除').click()
  sheetButton('确认删除').click()
  await advance()
  assert.equal(get('#recap').hidden,true)
  assert.equal(get('#history').hidden,true)
  assert.equal(stock.weightRemaining,150)
  assert.equal(rings(),1)
})

test('sound preview and shot completion use the selected tone, and muting keeps that choice',async t=>{
  const {get,brew,machine,advance,sounds}=await page(t)
  get('#settings').click()
  const tone=get('select[name=chimeTone]')
  assert.ok(tone)
  assert.equal(tone.options.length,5)
  assert.equal(tone.value,'ding')
  const preview=[...document.querySelectorAll('button.setting-row')].find(button=>button.textContent.startsWith('试听'))
  preview.click()
  await tick()
  tone.value='wood'
  tone.dispatchEvent(new window.Event('change'))
  preview.click()
  await tick()
  assert.notEqual(sounds[0],sounds[1])
  machine('sleeping')
  await advance()
  assert.equal(get('#standby').open,true)
  machine('idle')
  await advance()
  assert.equal(get('#standby').open,false)
  assert.equal(get('select[name=chimeTone]').value,'wood')
  assert.equal(sounds.length,2)
  get('#close').click()
  brew('one')
  await advance()
  assert.equal(sounds.length,3)
  assert.equal(sounds[2],sounds[1])
  get('#settings').click()
  get('input[name=chime]').click()
  assert.equal(JSON.parse(localStorage.getItem('trace-pro-ai:preferences:unified')).chimeTone,'wood')
  get('#close').click()
  brew('two')
  await advance()
  assert.equal(sounds.length,3)
})

test('revealing the panel during a history confirmation preserves the selection without deleting shots',async t=>{
  const {history}=sampleHistory()
  const {get,writes,advance,machine}=await page(t,{history})
  get('#shots').click()
  await advance()
  sheetButton('管理').click()
  await advance()
  get('.journal-row').click()
  sheetButton('删除').click()
  machine('sleeping')
  await advance()
  assert.equal(get('#standby').open,true)
  get('#showPanel').click()
  assert.equal(get('#sheet').open,true)
  assert.ok(sheetButton('确认删除'))
  sheetButton('取消').click()
  await advance()
  assert.equal(get('.journal-row').getAttribute('aria-pressed'),'true')
  assert.deepEqual(writes,[])
})

const day=86400000
const cleanupKey='trace-pro-ai:history-cleanup'

function agedHistory() {
  const {host,history}=sampleHistory()
  const add=(id,age,serial='A')=>{
    const record=structuredClone(host.shots[0])
    record.id=id
    record.timestamp=new Date(Date.now()-day*age).toISOString()
    record.workflow.machine={serialNumber:serial}
    host.shots.push(record)
    return record
  }
  host.shots.length=1
  add('young',6)
  add('expired',8)
  add('older',31)
  add('other',40,'B')
  add('legacy',50,null)
  add('service',60).workflow.profile.beverage_type='cleaning'
  add('invalid',70).timestamp='unknown'
  add('invalid-day',70).timestamp='2023-02-29T09:00:00.000Z'
  return {host,history,add}
}

async function previewCleanup({get,advance},days) {
  get('#shots').click()
  await advance()
  sheetButton('自动清理').click()
  const input=get('select[name=retentionDays]')
  input.value=String(days)
  input.dispatchEvent(new window.Event('change'))
  await advance()
}

test('cleanup starts off, previews all eligible shots, persists after confirmation and stops on disable',async t=>{
  const {history,add}=agedHistory()
  const ui=await page(t,{history})
  const {writes,get,advance,machine}=ui
  await previewCleanup(ui,7)
  assert.match(get('.cleanup-preview').textContent,/另一款皮肤/)
  assert.equal(document.querySelectorAll('.delete-list li').length,2)
  assert.match(get('#sheetBody').textContent,/永久删除/)
  get('#close').click()
  machine('idle')
  await advance()
  assert.deepEqual(writes,[])
  assert.equal(localStorage.getItem(cleanupKey),null)
  await previewCleanup(ui,30)
  assert.equal(document.querySelectorAll('.delete-list li').length,1)
  sheetButton('确认开启').click()
  assert.match(get('#sheetBody').textContent,/另一款皮肤/)
  assert.equal(localStorage.getItem(cleanupKey),null)
  assert.deepEqual(writes,[])
  sheetButton('允许自动清理').click()
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).days,30)
  machine('idle')
  machine('idle')
  await advance()
  assert.deepEqual(writes,['shots/older'])
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).deleted,1)
  get('#shots').click()
  await advance()
  sheetButton('自动清理').click()
  assert.match(get('#sheetBody').textContent,/已删除 1 杯/)
  sheetButton('关闭自动清理').click()
  assert.equal(localStorage.getItem(cleanupKey),null)
  add('keep',42)
  machine('idle')
  await advance()
  assert.deepEqual(writes,['shots/older'])
})

test('cleanup with zero expired shots can be cancelled and allowed again while the machine sleeps',async t=>{
  const {history}=sampleHistory()
  const ui=await page(t,{history})
  const {get,advance,machine,writes}=ui
  machine('sleeping')
  get('#showPanel').click()
  await previewCleanup(ui,30)
  assert.match(get('.cleanup-preview').textContent,/预计清理 0 杯/)
  sheetButton('确认开启').click()
  assert.equal(get('#sheetBody [role=alert]')?.textContent,undefined)
  assert.match(get('#sheetTitle').textContent,/允许 Trace Pro/)
  assert.match(get('#sheetBody').textContent,/机器 A.*30 天.*0 杯/)
  assert.match(get('#sheetBody').textContent,/永久删除/)
  sheetButton('取消').click()
  await advance()
  assert.equal(get('select[name=retentionDays]').value,'30')
  assert.equal(localStorage.getItem(cleanupKey),null)
  sheetButton('确认开启').click()
  sheetButton('允许自动清理').click()
  await advance()
  assert.equal(get('#sheet').open,false)
  assert.deepEqual(JSON.parse(localStorage.getItem(cleanupKey)),{serial:'A',days:30,checked:0,preview:[]})
  get('#shots').click()
  await advance()
  sheetButton('自动清理').click()
  assert.match(get('#sheetBody h3').textContent,/自动清理已开启.*保留 30 天.*A/)
  get('#close').click()
  machine('idle')
  await advance()
  assert.ok(JSON.parse(localStorage.getItem(cleanupKey)).checked>0)
  assert.deepEqual(writes,[])
})

test('cleanup can be enabled during heating but rechecks only previewed shots at first idle',async t=>{
  const {history,add,host}=agedHistory()
  const ui=await page(t,{history})
  await previewCleanup(ui,7)
  ui.machine('heating')
  ui.get('.cleanup-preview .emphasis').click()
  sheetButton('允许自动清理').click()
  await ui.advance()
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).checked,0)
  assert.deepEqual(ui.writes,[])
  host.shots.find(row=>row.id==='expired').workflow.machine.serialNumber='B'
  add('later-import',40)
  ui.machine('idle')
  await ui.advance()
  assert.deepEqual(ui.writes,['shots/older'])
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).deleted,1)
})

test('cleanup refreshes a stale preview for the same machine without reopening history',async t=>{
  const {history,add}=agedHistory()
  const ui=await page(t,{history})
  const {visibility,machine,advance,get,writes}=ui
  await previewCleanup(ui,30)
  await visibility('hidden')
  add('imported',35)
  await visibility('visible')
  machine('idle')
  machine('idle')
  await advance()
  sheetButton('确认开启').click()
  assert.match(get('#sheetBody [role=alert]').textContent,/重新预览/)
  assert.equal(localStorage.getItem(cleanupKey),null)
  sheetButton('重新读取').click()
  await advance()
  assert.equal(get('select[name=retentionDays]').value,'30')
  assert.equal(document.querySelectorAll('.cleanup-preview li').length,2)
  sheetButton('确认开启').click()
  assert.deepEqual(writes,[])
  sheetButton('允许自动清理').click()
  await advance()
  assert.deepEqual(writes.sort(),['shots/imported','shots/older'])
})

test('cleanup consent cannot replace the previous rule after switching machines',async t=>{
  const {history}=agedHistory()
  const previous=JSON.stringify({serial:'A',days:90,checked:Date.now()})
  const ui=await page(t,{history,storage:{[cleanupKey]:previous}})
  const {get,api,emit,machine,advance,writes}=ui
  await previewCleanup(ui,30)
  sheetButton('确认更改').click()
  api['machine/info'].serialNumber='B'
  emit('devices',{devices:[{type:'machine',id:'B',state:'connected'}]})
  machine('idle')
  await advance()
  sheetButton('允许自动清理').click()
  assert.equal(localStorage.getItem(cleanupKey),previous)
  assert.match(get('#sheetBody [role=alert]').textContent,/重新预览/)
  sheetButton('重新读取').click()
  assert.match(get('#sheetBody').textContent,/机器 B/)
  assert.equal(get('select[name=retentionDays]').value,'')
  assert.equal(get('.cleanup-preview button'),null)
  assert.deepEqual(writes,[])
})

test('an incomplete history scan never triggers an automatic delete or records success',async t=>{
  const {history}=agedHistory()
  const storage={[cleanupKey]:JSON.stringify({serial:'A',days:7,checked:0})}
  const {writes,advance}=await page(t,{storage,history:async(path,method)=>{
    const response=await history(path,method)
    if (!path.startsWith('shots?')) return response
    const page=await response.json()
    return Response.json({...page,total:page.total+1})
  }})
  await advance()
  assert.deepEqual(writes,[])
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).checked,0)
})

test('cleanup protects a repeatable shot at preview and rechecks its note before deleting',async t=>{
  const {history,host,add}=agedHistory()
  const favorite=add('favorite',20)
  const repeat=record=>JSON.stringify({timestamp:record.timestamp,values:{taste:'repeat'}})
  const storage={'trace-pro-ai:shot-note:favorite':repeat(favorite),'trace-pro-ai:shot-note:expired':repeat(favorite)}
  const ui=await page(t,{history,storage})
  await previewCleanup(ui,7)
  assert.equal(document.querySelectorAll('.delete-list li').length,2)
  assert.match(ui.get('#sheetBody').textContent,/满意/)
  sheetButton('确认开启').click()
  const held=holdRequest('shots/expired','DELETE')
  sheetButton('允许自动清理').click()
  await ui.advance()
  assert.ok(held.release)
  const older=host.shots.find(row=>row.id==='older')
  localStorage.setItem('trace-pro-ai:shot-note:older',repeat(older))
  held.release()
  await ui.advance()
  assert.deepEqual(ui.writes,['shots/expired'])
  assert.equal(localStorage.getItem('trace-pro-ai:shot-note:favorite'),repeat(favorite))
  assert.equal(localStorage.getItem('trace-pro-ai:shot-note:older'),repeat(older))
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).deleted,1)
})

test('a due cleanup runs across pages and keeps the latest espresso, best and reference',async t=>{
  const now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const {history,host,add}=agedHistory()
  host.shots.length=1
  host.shots[0].timestamp=new Date(now-8*day).toISOString()
  add('best',9)
  add('ref',10)
  for (let i=0;i<100;i++) add('foreign-'+i,12,'B')
  add('last-page',13)
  const storage={
    [cleanupKey]:JSON.stringify({serial:'A',days:7,checked:now-day}),
    'trace-pro-ai:reference':'ref','trace-pro-ai:best':JSON.stringify([['bean','best']])
  }
  const {writes,advance,get}=await page(t,{history,storage,review:false})
  await advance()
  assert.deepEqual(writes,['shots/last-page'])
  assert.equal(get('#history').hidden,true)
  assert.equal(localStorage.getItem('trace-pro-ai:reference'),'ref')
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).checked,now)
})

test('cleanup runs once per day, defers to idle and stops when a shot starts during deletion',async t=>{
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const {history,add}=agedHistory()
  add('boundary',6)
  const storage={[cleanupKey]:JSON.stringify({serial:'A',days:7,checked:now})}
  const pending=Promise.withResolvers()
  const {writes,machine,advance,get}=await page(t,{storage,history:async(path,method)=>{
    if (method==='DELETE') await pending.promise
    return history(path,method)
  }})
  machine('idle')
  await advance()
  assert.deepEqual(writes,[])
  now+=day
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
  machine('idle')
  await advance()
  assert.equal(writes.length,1)
  machine('espresso',0,'preinfusion')
  machine('espresso',0,'pouring')
  pending.resolve()
  await advance()
  assert.equal(writes.length,1)
  assert.equal(get('#chart').getAttribute('aria-valuemax'),'0.1')
  machine('idle')
  await advance()
  assert.deepEqual(writes.sort(),['shots/expired','shots/older'])
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).checked,now)
})

test('cleanup skips malformed policies and policies for a different machine',async t=>{
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const {history}=agedHistory()
  const {machine,advance,writes}=await page(t,{history,storage:{[cleanupKey]:'broken json'}})
  for (const rule of [{serial:'B',days:7,checked:0},{serial:'A',days:-1,checked:0},{serial:'A',days:7}]) {
    now+=day
    localStorage.setItem(cleanupKey,JSON.stringify(rule))
    machine('idle')
    await advance()
  }
  assert.deepEqual(writes,[])
})

test('a placeholder machine serial cannot enable automatic deletion',async t=>{
  const {history,host}=agedHistory()
  for (const row of host.shots) row.workflow.machine={serialNumber:'0'}
  const storage={[cleanupKey]:JSON.stringify({serial:'0',days:7,checked:0})}
  const {get,advance,writes}=await page(t,{history,storage,serialNumber:'0'})
  get('#shots').click()
  await advance()
  sheetButton('自动清理').click()
  assert.equal(get('select[name=retentionDays]'),null)
  assert.match(get('#sheetBody').textContent,/序列号/)
  assert.deepEqual(writes,[])
})

test('switching off during the first delete preserves the remaining shots and the disabled setting',async t=>{
  const {history}=agedHistory()
  const pending=Promise.withResolvers()
  const storage={[cleanupKey]:JSON.stringify({serial:'A',days:7,checked:0})}
  const {get,writes,advance,machine}=await page(t,{storage,history:async(path,method)=>{
    if (method==='DELETE') await pending.promise
    return history(path,method)
  }})
  await advance()
  assert.equal(writes.length,1)
  get('#shots').click()
  await advance()
  sheetButton('自动清理').click()
  sheetButton('关闭自动清理').click()
  pending.resolve()
  await advance()
  get('#close').click()
  machine('idle')
  await advance()
  assert.equal(writes.length,1)
  assert.equal(localStorage.getItem(cleanupKey),null)
})

test('changing the period discards an older preview and enabling fails closed if storage is full',async t=>{
  const {history}=agedHistory()
  const pending=Promise.withResolvers()
  let delayed=true
  const ui=await page(t,{history:async(path,method)=>{
    if (path.includes('limit=100') && delayed) await pending.promise
    return history(path,method)
  }})
  const {get,advance,writes}=ui
  await previewCleanup(ui,7)
  assert.equal(get('.cleanup-preview button'),null)
  delayed=false
  const select=get('select[name=retentionDays]')
  select.value='30'
  select.dispatchEvent(new window.Event('change'))
  await advance()
  pending.resolve()
  await advance()
  assert.equal(document.querySelectorAll('.cleanup-preview li').length,1)
  const save=t.mock.method(window.Storage.prototype,'setItem',()=>{throw Error('quota')})
  sheetButton('确认开启').click()
  sheetButton('允许自动清理').click()
  await advance()
  assert.match(get('#sheetBody [role=alert]').textContent,/无法保存/)
  assert.match(get('#sheetBody .warning:not([role=alert])').textContent,/永久删除/)
  assert.equal(localStorage.getItem(cleanupKey),null)
  assert.deepEqual(writes,[])
  save.mock.restore()
  sheetButton('允许自动清理').click()
  await advance()
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).days,30)
  assert.deepEqual(writes,['shots/older'])
})

test('a hidden page cannot resume an old cleanup after reconnecting to another machine',async t=>{
  const {history}=agedHistory()
  const pending=Promise.withResolvers()
  const storage={[cleanupKey]:JSON.stringify({serial:'A',days:7,checked:0})}
  const {api,machine,visibility,writes,advance}=await page(t,{storage,history:async(path,method)=>{
    if (path.startsWith('shots?')) await pending.promise
    return history(path,method)
  }})
  await visibility('hidden')
  api['machine/info'].serialNumber='B'
  await visibility('visible')
  machine('idle')
  pending.resolve()
  await advance()
  assert.deepEqual(writes,[])
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).checked,0)
})

test('disabling cleanup during a pending page read cancels its writes',async t=>{
  const {history}=agedHistory()
  const pending=Promise.withResolvers()
  const storage={[cleanupKey]:JSON.stringify({serial:'A',days:7,checked:0})}
  let requested=false
  const {writes,advance}=await page(t,{storage,history:async(path,method)=>{
    if (path.startsWith('shots?')) {requested=true;await pending.promise}
    return history(path,method)
  }})
  assert.equal(requested,true)
  localStorage.removeItem(cleanupKey)
  pending.resolve()
  await advance()
  assert.deepEqual(writes,[])
  assert.equal(localStorage.getItem(cleanupKey),null)
})

test('unconfirmed automatic deletions are reported and retried on the next daily run',async t=>{
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const {history}=agedHistory()
  const storage={[cleanupKey]:JSON.stringify({serial:'A',days:7,checked:0})}
  let fail=true
  const {machine,advance,writes}=await page(t,{storage,history:async(path,method)=>{
    if (method==='DELETE' && path==='shots/expired' && fail) return Response.json({},{status:500})
    return history(path,method)
  }})
  await advance()
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).failed,1)
  fail=false
  machine('idle')
  await advance()
  assert.equal(writes.length,2)
  now+=day
  machine('idle')
  await advance()
  assert.equal(writes.at(-1),'shots/expired')
  assert.equal(writes.length,3)
  assert.equal(JSON.parse(localStorage.getItem(cleanupKey)).failed,0)
})

test('history manages filtered shots across pages and requires confirmation before deleting exact IDs',async t=>{
  const {host,history}=sampleHistory()
  const sample=host.shots[0]
  const others=Array.from({length:20},(_,i)=>({...sample,id:'cup-'+i,measurements:[]}))
  host.shots.push(...others)
  const {get,writes,advance}=await page(t,{history})
  const rows=()=>[...document.querySelectorAll('.journal-row')]
  get('#shots').click()
  await advance()
  sheetButton('筛选').click()
  get('[type=search]').value='daybreak'
  sheetButton('应用筛选').click()
  await advance()
  sheetButton('管理').click()
  await advance()
  assert.equal(sheetButton('删除').disabled,true)
  sheetButton('全选本页').click()
  assert.equal(rows().filter(row=>row.getAttribute('aria-pressed')==='true').length,20)
  sheetButton('取消全选本页').click()
  rows()[1].click()
  sheetButton('下一页').click()
  await advance()
  assert.equal(rows().length,1)
  rows()[0].click()
  assert.match(get('#sheetBody').textContent,/已选 2 杯/)
  sheetButton('导出所选').click()
  await advance()
  window.HTMLAnchorElement.prototype.click=()=>{}
  sheetButton('导出 JSON').click()
  await advance()
  assert.deepEqual(JSON.parse(get('#sheetBody textarea').value).map(record=>record.id),['cup-0','cup-19'])
  sheetButton('返回选择').click()
  await advance()
  sheetButton('删除').click()
  assert.match(get('#sheetBody').textContent,/无法撤销/)
  assert.deepEqual(writes,[])
  sheetButton('取消').click()
  await advance()
  assert.equal(rows()[0].getAttribute('aria-pressed'),'true')
  sheetButton('删除').click()
  const confirm=sheetButton('确认删除')
  confirm.click()
  confirm.click()
  await advance()
  assert.deepEqual(writes,['shots/cup-0','shots/cup-19'])
  assert.equal(host.shots.length,20)
  assert.equal(rows().length,19)
  assert.equal(get('[type=search]').value,'daybreak')
  assert.match(get('#sheetBody').textContent,/已删除 2 杯/)
  rows()[0].click()
  await tick()
  assert.equal(get('#sheetTitle').textContent,'萃取详情')
})

test('partial deletion keeps only failed shots selected and clears deleted markers and last curve',async t=>{
  const {history,host}=sampleHistory()
  let fail=true
  const {get,writes,advance}=await page(t,{history:async(path,method)=>{
    if (path==='shots/previous' && method==='DELETE' && fail) return Response.json({error:'busy'},{status:503})
    return history(path,method)
  }})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  sheetButton('设为此豆最佳').click()
  sheetButton('叠加参考曲线').click()
  assert.equal(get('#ghost').hidden,false)
  get('#shots').click()
  await advance()
  sheetButton('管理').click()
  await advance()
  sheetButton('全选本页').click()
  sheetButton('删除').click()
  assert.match(get('#sheetBody').textContent,/★ 最佳/)
  assert.match(get('#sheetBody').textContent,/参考曲线/)
  sheetButton('确认删除').click()
  await advance()
  assert.deepEqual(host.shots.map(row=>row.id),['previous'])
  assert.match(get('#sheetBody').textContent,/1 杯未确认/)
  assert.equal(get('.journal-row').getAttribute('aria-pressed'),'true')
  assert.equal(get('#ghost').hidden,true)
  assert.equal(get('#history').hidden,true)
  assert.equal(get('#recap').hidden,true)
  assert.deepEqual(JSON.parse(localStorage.getItem('trace-pro-ai:best')),[])
  assert.ok(!localStorage.getItem('trace-pro-ai:reference'))
  fail=false
  sheetButton('删除').click()
  sheetButton('确认删除').click()
  await advance()
  assert.deepEqual(writes,['shots/example','shots/previous','shots/previous'])
  assert.equal(host.shots.length,0)
  assert.match(get('#sheetBody').textContent,/暂无记录/)
})

test('a lost delete response is reconciled by reading the shot and never repeating the write',async t=>{
  const {host,history}=sampleHistory()
  const {get,writes,advance}=await page(t,{history:async(path,method)=>{
    if (method==='DELETE') {
      await history(path,method)
      throw TypeError('offline')
    }
    if (path==='shots/example' && host.shots.length===1) return Response.json({error:'Shot not found'},{status:404})
    return history(path,method)
  }})
  get('#shots').click()
  await advance()
  sheetButton('管理').click()
  await advance()
  get('.journal-row').click()
  sheetButton('删除').click()
  sheetButton('确认删除').click()
  await advance()
  assert.deepEqual(writes,['shots/example'])
  assert.match(get('#sheetBody').textContent,/已删除 1 杯/)
  assert.equal(get('#history').hidden,true)
})

test('a head-key start interrupts deletion without replacing the live shot or sending further requests',async t=>{
  const {history}=sampleHistory()
  const pending=Promise.withResolvers()
  const {get,writes,advance,machine}=await page(t,{history:async(path,method)=>{
    if (method==='DELETE') await pending.promise
    return history(path,method)
  }})
  get('#shots').click()
  await advance()
  sheetButton('管理').click()
  await advance()
  sheetButton('全选本页').click()
  sheetButton('删除').click()
  sheetButton('确认删除').click()
  await tick()
  machine('espresso',0,'preinfusion')
  machine('espresso',0,'pouring')
  pending.resolve()
  await advance()
  assert.deepEqual(writes,['shots/example'])
  assert.equal(get('#sheet').open,false)
  assert.equal(get('#action').disabled,false)
  assert.equal(get('#chart').getAttribute('aria-valuemax'),'0.1')
})

function holdReads(t,path) {
  const held=Promise.withResolvers()
  const request=globalThis.fetch
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if (url.pathname==='/api/v1/'+path && options.method==='GET') await held.promise
    return request(url,options)
  })
  return held
}

test('Stop during the start check cancels the espresso request of that start',async t=>{
  const {get,api,machine,writes,advance}=await page(t,{GHC:false})
  api['machine/state']={state:{state:'idle'}}
  machine('idle')
  await advance()
  const held=holdReads(t,'workflow')
  get('#action').click()
  get('#confirm').click()
  await advance()
  assert.equal(get('#action').classList.contains('stop'),true)
  machine('espresso',0,'preparingForShot')
  await advance()
  assert.equal(get('#action').disabled,false)
  get('#action').click()
  await advance()
  machine('idle')
  held.resolve()
  await advance()
  machine('idle')
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
  assert.equal(get('#action').classList.contains('stop'),false)
})

test('a shot that starts and ends elsewhere during the start check cancels that start',async t=>{
  const {get,api,machine,writes,advance}=await page(t,{GHC:false})
  api['machine/state']={state:{state:'idle'}}
  machine('idle')
  await advance()
  const held=holdReads(t,'workflow')
  get('#action').click()
  get('#confirm').click()
  await advance()
  machine('espresso',0,'preparingForShot')
  machine('idle')
  held.resolve()
  await advance()
  assert.deepEqual(writes,[])
  assert.match(get('#hint').textContent,/机器状态已改变/)
})

test('Stop during the steam check cancels the steam request of that panel',async t=>{
  const {get,api,machine,writes,advance}=await page(t,{GHC:false})
  api['machine/state']={state:{state:'idle'}}
  machine('idle')
  await advance()
  const held=holdReads(t,'workflow')
  get('[data-command=steam]').click()
  sheetButton('启动蒸汽').click()
  get('#confirm').click()
  await advance()
  machine('espresso',0,'preparingForShot')
  await advance()
  get('#action').click()
  await advance()
  machine('idle')
  held.resolve()
  await advance()
  machine('idle')
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
})

test('Stop during the read-only start check cancels that start without a machine command',async t=>{
  const {get,api,machine,writes,advance}=await page(t,{GHC:false})
  Object.assign(api,{'machine/state':{state:{state:'idle'}},'machine/state/espresso':{},'machine/state/steam':{}})
  machine('idle')
  await advance()
  let held=holdReads(t,'workflow')
  get('#action').click()
  get('#confirm').click()
  await advance()
  assert.equal(get('#action').classList.contains('stop'),true)
  assert.equal(get('#action').disabled,false)
  get('#action').click()
  await advance()
  held.resolve()
  await advance()
  machine('idle')
  await advance()
  assert.deepEqual(writes,[])
  assert.match(get('#hint').textContent,/已取消启动/)
  assert.equal(get('#action').classList.contains('stop'),false)
  assert.equal(get('#action').disabled,false)
  held=holdReads(t,'workflow')
  get('[data-command=steam]').click()
  sheetButton('启动蒸汽').click()
  get('#confirm').click()
  await advance()
  get('#action').click()
  await advance()
  held.resolve()
  await advance()
  machine('idle')
  await advance()
  assert.deepEqual(writes,[])
  assert.equal(get('#action').classList.contains('stop'),false)
})

test('a steam target below 135 °C keeps Start off and says why',async t=>{
  const workflow=new Demo(()=>{}).workflow
  workflow.steamSettings.targetTemperature=120
  const {get,api,machine,writes,advance}=await page(t,{GHC:false,endpoints:{workflow}})
  Object.assign(api,{'machine/state':{state:{state:'idle'}},'machine/state/steam':{}})
  machine('idle')
  await advance()
  get('[data-command=steam]').click()
  const start=sheetButton('启动蒸汽')
  assert.equal(start.disabled,true)
  assert.match(get('#sheetBody').textContent,/蒸汽温度须为 135–160 °C，低于 135 °C 即关闭蒸汽/)
  start.click()
  await advance()
  assert.equal(get('#sheetTitle').textContent,'蒸汽设置')
  assert.deepEqual(writes,[])
  const temperature=get('#sheetBody input')
  temperature.value='140'
  temperature.dispatchEvent(new window.Event('input'))
  assert.equal(sheetButton('保存参数').disabled,false)
  assert.equal(start.disabled,true)
})

test('a cached machine state older than the live snapshots cannot pass a start, steam or settings check',async t=>{
  const {get,api,machine,writes,advance}=await page(t,{GHC:false})
  Object.assign(api,{'machine/state':{state:{state:'idle'},timestamp:'2024-03-09T15:59:59.950123'},'machine/state/espresso':{},'machine/state/steam':{}})
  machine('idle')
  await advance()
  get('#action').click()
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,[])
  get('[data-command=steam]').click()
  sheetButton('启动蒸汽').click()
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,[])
  get('#close')?.click()
  get('#settings').click()
  sheetButton('萃取与秤').click()
  await advance()
  const mode=get('select[name=gatewayMode]')
  mode.value='full'
  mode.dispatchEvent(new window.Event('change'))
  sheetButton('保存到 Decaid').click()
  await advance()
  assert.deepEqual(writes,[])
})

function holdWrite(t,path) {
  const held=Promise.withResolvers()
  const request=globalThis.fetch
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if (url.pathname!=='/api/v1/'+path) return request(url,options)
    const response=request(url,options)
    await new Promise((resolve,reject)=>{
      held.promise.then(resolve)
      options.signal.addEventListener('abort',()=>reject(new DOMException('The operation was aborted.','AbortError')))
    })
    return response
  })
  return held
}

test('while a start is unanswered Stop stays available and later idle snapshots never confirm the stop',async t=>{
  const {get,api,machine,writes,advance}=await page(t,{GHC:false})
  Object.assign(api,{'machine/state':{state:{state:'idle'}},'machine/state/espresso':{},'machine/state/idle':{}})
  machine('idle')
  await advance()
  const held=holdWrite(t,'machine/state/espresso')
  get('#action').click()
  get('#confirm').click()
  await advance()
  get('#action').click()
  await advance()
  assert.deepEqual(writes,['machine/state/espresso','machine/state/idle'])
  for (let i=0;i<10;i++) {
    machine('idle')
    await advance()
  }
  assert.doesNotMatch(get('#hint').textContent,/已确认停机/)
  assert.match(get('#hint').textContent,/可能仍会执行/)
  assert.equal(get('#action').classList.contains('stop'),true)
  held.resolve()
  await advance()
  machine('idle')
  await advance()
  assert.doesNotMatch(get('#hint').textContent,/已确认停机/)
  assert.equal(get('#action').classList.contains('stop'),false)
  assert.deepEqual(writes,['machine/state/espresso','machine/state/idle'])
})

test('a failed profile upload for this machine warns and blocks Brew only while Decaid reports it',async t=>{
  const {get,api,emit,machine,writes,advance}=await page(t,{GHC:false})
  Object.assign(api,{'machine/state':{state:{state:'idle'}},'machine/state/espresso':{}})
  const devices=[{type:'machine',id:'A',state:'connected'}]
  const failure=deviceId=>({kind:'profileUploadFailed',severity:'warning',timestamp:'2024-03-09T16:00:00.000Z',deviceId,message:'Profile upload to the machine failed; retrying automatically'})
  emit('devices',{devices,connectionStatus:{phase:'ready',error:failure('B')}})
  machine('idle')
  await advance()
  assert.equal(get('#action').disabled,false)
  emit('devices',{devices,connectionStatus:{phase:'ready',error:failure('A')}})
  machine('idle')
  await advance()
  assert.match(get('#hint').textContent,/配方尚未写入咖啡机/)
  assert.equal(get('.support').classList.contains('warn'),true)
  assert.equal(get('#action').disabled,true)
  assert.match(get('#action').textContent,/配方未同步/)
  emit('devices',{devices})
  machine('idle')
  await advance()
  assert.equal(get('#action').disabled,true)
  get('#action').click()
  get('#confirm')?.click()
  await advance()
  assert.deepEqual(writes,[])
  emit('devices',{devices,connectionStatus:{phase:'ready',error:{...failure('A'),kind:'scaleDisconnected'}}})
  machine('idle')
  await advance()
  assert.doesNotMatch(get('#hint').textContent,/配方尚未写入咖啡机/)
  assert.equal(get('#action').disabled,false)
  emit('devices',{devices,connectionStatus:{phase:'ready',error:failure('A')}})
  machine('idle')
  await advance()
  assert.equal(get('#action').disabled,true)
  emit('devices',{devices,connectionStatus:{phase:'ready',error:null}})
  machine('idle')
  await advance()
  assert.doesNotMatch(get('#hint').textContent,/配方尚未写入咖啡机/)
  assert.equal(get('#action').disabled,false)
  get('#action').click()
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,['machine/state/espresso'])
})

test('a profile upload failure reported during the start check stops that start',async t=>{
  const {get,api,emit,machine,writes,advance}=await page(t,{GHC:false})
  Object.assign(api,{'machine/state':{state:{state:'idle'}},'machine/state/espresso':{}})
  machine('idle')
  await advance()
  const held=holdReads(t,'workflow')
  get('#action').click()
  get('#confirm').click()
  await advance()
  emit('devices',{devices:[{type:'machine',id:'A',state:'connected'}],connectionStatus:{phase:'ready',error:{kind:'profileUploadFailed',severity:'warning',timestamp:'2024-03-09T16:00:00.000Z',message:'failed'}}})
  held.resolve()
  await advance()
  assert.deepEqual(writes,[])
  assert.match(get('#hint').textContent,/配方尚未写入咖啡机/)
})

test('a scale reading an hour older than the machine cannot enable or send a start',async t=>{
  const {get,api,emit,writes,advance}=await page(t,{GHC:false})
  api['machine/state']={state:{state:'idle'}}
  const now=Date.now()
  emit('scale/snapshot',{timestamp:new Date(now-3600000).toISOString(),weight:90,weightFlow:0})
  emit('machine/snapshot',{timestamp:new Date(now).toISOString(),state:{state:'idle',substate:'idle'},profileFrame:0,pressure:1,flow:1,mixTemperature:92})
  await advance()
  assert.match(get('#linkState').textContent,/秤离线/)
  assert.equal(get('#action').disabled,true)
  get('#action').click()
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,[])
})

test('Full mode read in the settings panel warns to stop manually during an external shot',async t=>{
  const {get,api,machine,advance}=await page(t)
  api.settings={gatewayMode:'full'}
  get('#settings').click()
  sheetButton('萃取与秤').click()
  await advance()
  assert.equal(get('select[name=gatewayMode]').value,'full')
  machine('espresso',0,'preparingForShot')
  for (let i=0;i<10;i++) machine('espresso',i*.3,'pouring')
  await advance()
  assert.match(get('#hint').textContent,/完整网关模式/)
  assert.equal(get('.support').classList.contains('warn'),true)
})

test('a shot started on the machine rereads the gateway mode without writes and warns after a switch to Full',async t=>{
  const {get,api,machine,writes,advance}=await page(t)
  let reads=0
  const request=globalThis.fetch
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if (url.pathname==='/api/v1/settings' && options.method==='GET') reads++
    return request(url,options)
  })
  api.settings={gatewayMode:'full'}
  machine('espresso',0,'preparingForShot')
  for (let i=0;i<10;i++) machine('espresso',i*.3,'pouring')
  await advance()
  assert.equal(reads,1)
  assert.match(get('#hint').textContent,/完整网关模式/)
  assert.match(get('.foot #stopStatus').textContent,/完整网关模式.*手动停止/)
  assert.equal(get('.summary .scale').hidden,true)
  assert.equal(get('.support').classList.contains('warn'),true)
  assert.deepEqual(writes,[])
})

test('a live shot without shot-state tracking frames warns to stop manually until Decaid reports tracking',async t=>{
  const {get,emit,machine,writes,advance,sockets}=await page(t)
  machine('espresso',0,'preparingForShot')
  for (let i=0;i<10;i++) machine('espresso',i*.3,'pouring')
  await advance()
  assert.match(get('#hint').textContent,/未确认 Decaid 跟踪本杯/)
  assert.match(get('.foot #stopStatus').textContent,/跟踪未确认.*手动停止/)
  assert.equal(get('.summary .scale').hidden,true)
  assert.equal(get('.support').classList.contains('warn'),true)
  emit('machine/shotState',{event:'state',state:'pouring',shotId:'x',scaleConnected:true,scaleLost:false})
  machine('espresso',3.3,'pouring')
  await advance()
  assert.doesNotMatch(get('#hint').textContent,/手动停止/)
  assert.equal(get('#stopStatus').hidden,true)
  assert.equal(get('.summary .scale').hidden,false)
  sockets.get('machine/shotState').onclose()
  await tick()
  assert.match(get('#stopStatus').textContent,/跟踪未确认.*手动停止/)
  assert.equal(get('.summary .scale').hidden,true)
  await advance(650)
  emit('machine/shotState',{event:'terminal',state:'idle',shotId:'x',scaleConnected:true,scaleLost:false,decision:{kind:'terminal',reason:'disconnected'}})
  machine('espresso',3.6,'pouring')
  await advance()
  assert.match(get('#hint').textContent,/Decaid 未跟踪本杯，不会自动停机/)
  assert.match(get('#stopStatus').textContent,/未跟踪.*手动停止/)
  assert.deepEqual(writes,[])
})

for (const decision of [{kind:'stop',reason:'targetVolume'},{kind:'stop',reason:'targetWeight'},{kind:'abort',reason:'tareUnconfirmed'}]) {
  test(`a shot Decaid ends by ${decision.reason} does not flash a manual stop warning while the machine winds down`,async t=>{
    const {get,emit,machine,writes,advance}=await page(t)
    const shot=(state,extra)=>emit('machine/shotState',{event:'state',state,shotId:'x',scaleConnected:true,scaleLost:false,...extra})
    shot('preheating')
    machine('espresso',0,'preparingForShot')
    shot('pouring')
    for (let i=0;i<10;i++) machine('espresso',i*.3,'pouring')
    await advance()
    assert.doesNotMatch(get('#hint').textContent,/跟踪本杯/)
    shot('pouring',{event:'decision',decision})
    shot('finished')
    shot('idle',{shotId:null})
    for (let i=0;i<3;i++) {
      machine('espresso',3+i*.3,'pouring')
      await advance(100)
      assert.doesNotMatch(get('#hint').textContent,/跟踪本杯/)
      assert.match(get('#stopStatus').textContent,/等待停机确认/)
      assert.equal(get('.summary .scale').hidden,true)
    }
    machine('idle',4)
    await advance()
    assert.doesNotMatch(get('#hint').textContent,/跟踪本杯/)
    assert.deepEqual(writes,[])
  })
}

test('Tracking read in the settings panel re-enables Brew after Full was set elsewhere',async t=>{
  const {get,api,emit,machine,advance}=await page(t,{GHC:false})
  api.settings={gatewayMode:'full'}
  emit('devices',{devices:[]})
  emit('devices',{devices:[{type:'machine',id:'A',state:'connected'}]})
  machine('idle')
  await advance()
  assert.match(get('#action').textContent,/请开启跟踪/)
  api.settings={gatewayMode:'tracking'}
  get('#settings').click()
  sheetButton('萃取与秤').click()
  await advance()
  assert.equal(get('select[name=gatewayMode]').value,'tracking')
  get('#close').click()
  await advance()
  assert.equal(get('#action').disabled,false)
})

test('an unconfirmed gateway mode after a saved switch keeps a manual-stop warning during a shot',async t=>{
  const {get,api,machine,writes,advance}=await page(t)
  api['machine/state']={state:{state:'idle'}}
  get('#settings').click()
  sheetButton('萃取与秤').click()
  await advance()
  const mode=get('select[name=gatewayMode]')
  mode.value='full'
  mode.dispatchEvent(new window.Event('change'))
  let reads=0
  const request=globalThis.fetch
  t.mock.method(globalThis,'fetch',async(url,options)=>url.pathname==='/api/v1/settings' && options.method==='GET' && ++reads===2 ? new Response('{}',{status:503}) : request(url,options))
  sheetButton('保存到 Decaid').click()
  await advance()
  assert.deepEqual(writes,['settings'])
  get('#close').click()
  machine('espresso',0,'preparingForShot')
  for (let i=0;i<10;i++) machine('espresso',i*.3,'pouring')
  await advance()
  assert.match(get('#hint').textContent,/手动停止/)
  assert.equal(get('.support').classList.contains('warn'),true)
})

for (const layout of ['pro','daybreak']) test(layout+' tare sends one direct request without a confirmation sheet',async t=>{
  const {get,api,writes,advance,machine}=await page(t,{preferences:{layout}})
  machine('idle',43.2)
  await tick()
  if (layout==='daybreak') assert.equal(get('#dayHead #dayScaleMass').textContent,'43.2 g')
  api['machine/state']={state:{state:'idle'}}
  api['scale/tare']={}
  const tare=get('[data-command=tare]')
  tare.click()
  assert.equal(get('#sheet').open,false)
  assert.equal(tare.disabled,true)
  tare.click()
  await advance()
  assert.deepEqual(writes,['scale/tare'])
  assert.equal(get('#sheet').open,false)
  assert.equal(tare.disabled,false)
  assert.match(get('#hint').textContent,/已发送秤归零请求/)
  machine('idle',0)
  await tick()
  if (layout==='daybreak') assert.equal(get('#dayScaleMass').textContent,'0.0 g')
})

test('a scale disconnect during the direct tare check warns without sending the command',async t=>{
  const {get,api,emit,writes,advance}=await page(t)
  api['machine/state']={state:{state:'idle'}}
  get('[data-command=tare]').click()
  emit('scale/snapshot',{status:'disconnected'})
  await advance()
  assert.equal(get('#sheet').open,false)
  assert.equal(get('[data-command=tare]').disabled,true)
  assert.match(get('#hint').textContent,/请连接主秤/)
  assert.deepEqual(writes,[])
})

for (const layout of ['pro','daybreak']) test(layout+' in a browser manual sleep waits for confirmation and a tap only reveals the sleeping panel',async t=>{
  const {get,api,machine,writes,advance}=await page(t,{preferences:{layout}})
  api.display={platformSupported:{brightness:true},requestedBrightness:80}
  const sleep=get('[data-command=sleeping]')
  api['machine/state']={state:{state:'idle'}}
  api['machine/state/sleeping']={}
  api['machine/state/idle']={}
  sleep.click()
  await advance()
  assert.equal(get('#sheet').open,true)
  assert.equal(get('#sheetTitle').textContent,'确认休眠？')
  assert.deepEqual(writes,[])
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,['machine/state/sleeping'])
  assert.equal(get('#standby').open,false)
  api['machine/state'].state.state='sleeping'
  machine('sleeping')
  await tick()
  assert.equal(get('#standby').open,true)
  get('#showPanel').click()
  machine('sleeping')
  await tick()
  assert.equal(get('#standby').open,false)
  assert.equal(get('#phaseStatus').textContent,'休眠')
  assert.equal(get('#action').disabled,true)
  assert.equal(sleep.textContent,'唤醒')
  assert.deepEqual(writes,['machine/state/sleeping'])
  sleep.click()
  await advance()
  assert.equal(get('#sheet').open,true)
  assert.equal(get('#sheetTitle').textContent,'确认唤醒？')
  assert.equal(writes.length,1)
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,['machine/state/sleeping','machine/state/idle'])
  machine('idle')
  await advance(31000)
  assert.equal(get('#standby').open,false)
})

for (const [confirmSleep,confirmWake] of [[false,true],[true,false],[false,false]]) {
  test('manual confirmations are independent: sleep='+confirmSleep+', wake='+confirmWake,async t=>{
    const {get,api,writes,machine,advance}=await page(t)
    api['machine/state']={state:{state:'idle'}}
    api['machine/state/sleeping']={}
    api['machine/state/idle']={}
    get('#settings').click()
    sheetButton('设备连接').click()
    const sleep=get('input[name=confirmSleep][role=switch]')
    const wake=get('input[name=confirmWake][role=switch]')
    assert.equal(sleep.checked,true)
    assert.equal(wake.checked,true)
    if (!confirmSleep) sleep.click()
    if (!confirmWake) wake.click()
    const saved=JSON.parse(localStorage.getItem('trace-pro-ai:preferences:unified'))
    assert.equal(saved.confirmSleep,confirmSleep)
    assert.equal(saved.confirmWake,confirmWake)
    get('#close').click()
    assert.deepEqual(writes,[])
    const power=get('[data-command=sleeping]')
    async function press(confirm,title) {
      const before=writes.length
      power.click()
      assert.equal(get('#sheet').open,confirm)
      if (confirm) {
        assert.equal(get('#sheetTitle').textContent,title)
        await tick()
        assert.equal(writes.length,before)
        get('#confirm').click()
      }
      assert.equal(power.disabled,true)
      power.click()
      await advance()
      assert.equal(writes.length,before+1)
    }
    await press(confirmSleep,'确认休眠？')
    api['machine/state'].state.state='sleeping'
    machine('sleeping')
    await tick()
    get('#showPanel').click()
    await tick()
    assert.deepEqual(writes,['machine/state/sleeping'])
    await press(confirmWake,'确认唤醒？')
    assert.deepEqual(writes,['machine/state/sleeping','machine/state/idle'])
  })
}

test('a direct sleep request rechecks the machine and does not write after a device change',async t=>{
  const {get,api,writes,advance}=await page(t,{preferences:{confirmSleep:false}})
  api['machine/state']={state:{state:'idle'}}
  api['machine/info']={serialNumber:'B',GHC:true}
  const sleep=get('[data-command=sleeping]')
  sleep.click()
  await advance()
  assert.equal(get('#sheet').open,false)
  assert.deepEqual(writes,[])
  assert.equal(sleep.disabled,false)
  assert.match(get('#hint').textContent,/设备已改变/)
})

test('restoring skin defaults enables both manual confirmations again',async t=>{
  const {get,writes}=await page(t,{preferences:{confirmSleep:false,confirmWake:false}})
  get('#settings').click()
  sheetButton('设备连接').click()
  assert.equal(get('[name=confirmSleep]').checked,false)
  assert.equal(get('[name=confirmWake]').checked,false)
  sheetButton('界面与读数').click()
  get('.settings-content .settings-group:last-child button').click()
  sheetButton('确认恢复').click()
  sheetButton('设备连接').click()
  assert.equal(get('[name=confirmSleep]').checked,true)
  assert.equal(get('[name=confirmWake]').checked,true)
  assert.deepEqual(writes,[])
})

test('standby uses the installed Streamline image, updates at midnight and stops when dismissed',async t=>{
  const {get,machine,advance,writes}=await page(t)
  const before=new Date(2026,11,31,23,59,59,500)
  const after=new Date(2027,0,1,0,0)
  t.mock.timers.reset()
  t.mock.timers.enable({apis:['Date','setTimeout'],now:before.getTime()})
  const image=get('#standby img')
  assert.equal(image.hasAttribute('src'),false)
  machine('sleeping')
  assert.equal(image.src,'http://localhost:8080/api/v1/webui/skin-assets/streamline.js/src/ui/saver-1.jpg')
  image.dispatchEvent(new window.Event('load'))
  assert.equal(image.hidden,false)
  const time=get('#standbyTime')
  const date=get('#standbyDate')
  const day=value=>value.toLocaleDateString('zh-CN',{weekday:'long',month:'long',day:'numeric'})
  assert.equal(time.textContent,'23:59')
  assert.equal(date.textContent,day(before))
  await advance(500)
  assert.equal(time.textContent,'00:00')
  assert.equal(date.textContent,day(after))
  get('#showPanel').click()
  machine('idle')
  await advance(60000)
  assert.equal(time.textContent,'00:00')
  assert.deepEqual(writes,[])
})

test('standby keeps its clock and panel when the shared image is missing and retries next sleep',async t=>{
  const {get,machine,advance,writes}=await page(t,{language:'en',containerQueries:false})
  machine('sleeping')
  const image=get('#standby img')
  image.dispatchEvent(new window.Event('error'))
  machine('sleeping')
  assert.ok(image.hidden)
  assert.equal(image.hasAttribute('src'),false)
  assert.match(get('#standbyTime').textContent,/\d\d:\d\d/)
  assert.match(get('#standbyDate').textContent,/[A-Za-z]+/)
  get('#showPanel').click()
  assert.equal(get('#standby').open,false)
  await advance(30000)
  assert.equal(get('#standby').open,true)
  assert.ok(image.hasAttribute('src'))
  assert.deepEqual(writes,[])
})

test('automatic sleep covers open forms, respects interaction and restores on scheduled wake',async t=>{
  const {get,brew,machine,advance,writes}=await page(t,{language:'zh-Hant'})
  brew('notes')
  await advance()
  get('#recap').click()
  await tick()
  const input=get('#sheetBody textarea')
  input.value='杏桃'
  input.focus()
  const before=[...writes]
  machine('sleeping')
  await tick()
  const cover=get('#standby')
  assert.equal(cover.open,true)
  assert.equal(document.activeElement,get('#showPanel'))
  get('#showPanel').click()
  await advance(20000)
  input.dispatchEvent(new window.Event('pointerdown',{bubbles:true}))
  await advance(15000)
  assert.equal(cover.open,false)
  assert.equal(get('[data-command=sleeping]').textContent,'喚醒')
  await advance(15000)
  assert.equal(cover.open,true)
  machine('schedIdle')
  await tick()
  assert.equal(cover.open,false)
  assert.equal(get('#sheet').open,true)
  assert.equal(get('#sheetBody textarea').value,'杏桃')
  assert.deepEqual(writes,before)
})

test('a lost connection, a wake on the machine or dispensing clears the sleep screen',async t=>{
  const {get,emit,machine,visibility,writes}=await page(t,{language:'en',containerQueries:false})
  const cover=get('#standby')
  machine('sleeping')
  await tick()
  assert.equal(cover.open,true)
  emit('devices',{devices:[]})
  await tick()
  assert.equal(cover.open,false)
  emit('devices',{devices:[{id:'A',state:'connected',type:'machine'}]})
  machine('sleeping')
  await tick()
  assert.equal(cover.open,true)
  await visibility('hidden')
  await visibility('visible')
  machine('heating')
  await tick()
  assert.equal(cover.open,false)
  machine('sleeping')
  await tick()
  assert.equal(cover.open,true)
  machine('espresso',0,'preparingForShot')
  await tick()
  assert.equal(cover.open,false)
  assert.equal(get('#action').disabled,false)
  assert.match(get('#action').textContent,/Stop/)
  assert.deepEqual(writes,[])
})

function sleepingMachine() {
  return {'machine/state':{state:{state:'sleeping'}},'machine/state/idle':{}}
}

test('a tap on the embedded standby screen wakes once after confirmed manual sleep',async t=>{
  const endpoints={...sleepingMachine(),'machine/state/sleeping':{}}
  endpoints['machine/state'].state.state='idle'
  const {api,get,machine,writes,advance}=await page(t,{platform:'android',endpoints})
  get('[data-command=sleeping]').click()
  get('#confirm').click()
  await advance()
  machine('idle')
  assert.equal(get('#standby').open,false)
  api['machine/state'].state.state='sleeping'
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,['machine/state/sleeping'])
  const tap=get('#showPanel')
  assert.equal(tap.getAttribute('aria-label'),'唤醒')
  tap.click()
  tap.click()
  machine('sleeping')
  await advance()
  assert.equal(get('#standby').open,false)
  assert.equal(get('#sheet').open,false)
  assert.match(get('#hint').textContent,/正在唤醒/)
  assert.deepEqual(writes,['machine/state/sleeping','machine/state/idle'])
  machine('heating')
  machine('idle')
  await advance(31000)
  assert.equal(get('#standby').open,false)
  assert.equal(get('[data-command=sleeping]').textContent,'休眠')
})

test('a standby tap can wait for machine info and verifies the machine again before waking',async t=>{
  const {get,api,emit,machine,writes,advance}=await page(t,{platform:'ios',endpoints:sleepingMachine()})
  emit('devices',{devices:[]})
  emit('devices',{devices:[{id:'A',state:'connected',type:'machine'}]})
  const info=Promise.withResolvers()
  const request=globalThis.fetch
  let reads=0
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if (url.pathname==='/api/v1/machine/info' && ++reads===1) await info.promise
    return request(url,options)
  })
  machine('sleeping')
  get('#showPanel').click()
  await advance()
  assert.deepEqual(writes,[])
  info.resolve()
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
  assert.equal(reads,2)
  machine('idle')
  machine('sleeping')
  api['machine/info'].serialNumber='B'
  get('#showPanel').click()
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
  assert.equal(get('[data-command=sleeping]').disabled,false)
})

test('dismissing standby with Back and a scheduled wake never send a machine command',async t=>{
  const {get,machine,advance,writes}=await page(t,{platform:'android',initialState:'sleeping',endpoints:sleepingMachine()})
  get('#standby').dispatchEvent(new window.Event('cancel',{cancelable:true}))
  assert.equal(get('#standby').open,false)
  get('#showPanel').click()
  await advance(31000)
  assert.equal(get('#standby').open,true)
  machine('schedIdle')
  get('#showPanel').click()
  await advance()
  assert.deepEqual(writes,[])
})

test('a brief focus loss keeps standby asleep and a quick unlock still wakes',async t=>{
  const {get,writes,advance,visibility,machine}=await page(t,{platform:'android',mockClock:true,initialState:'sleeping',endpoints:sleepingMachine()})
  window.dispatchEvent(new window.Event('blur'))
  await advance(1500)
  window.dispatchEvent(new window.Event('focus'))
  await advance(3000)
  window.dispatchEvent(new window.Event('focus'))
  await advance()
  assert.deepEqual(writes,[])
  assert.equal(get('#standby').open,true)
  window.dispatchEvent(new window.Event('blur'))
  await visibility('hidden')
  await visibility('visible')
  window.dispatchEvent(new window.Event('focus'))
  machine('sleeping')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
})

test('a mobile WebView returning through blur and focus alone wakes the same machine once',async t=>{
  const {get,writes,advance,machine}=await page(t,{platform:'ios',mockClock:true,initialState:'sleeping',endpoints:sleepingMachine()})
  window.dispatchEvent(new window.Event('focus'))
  await advance()
  assert.deepEqual(writes,[])
  window.dispatchEvent(new window.Event('blur'))
  window.dispatchEvent(new window.Event('online'))
  machine('sleeping')
  await advance(2000)
  assert.deepEqual(writes,[])
  window.dispatchEvent(new window.Event('focus'))
  machine('sleeping')
  window.dispatchEvent(new window.Event('focus'))
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
  assert.equal(get('#standby').open,false)
})

test('a mobile WebView can resume from a freeze without a visibility event',async t=>{
  const {machine,writes,advance}=await page(t,{platform:'android',endpoints:sleepingMachine()})
  document.dispatchEvent(new window.Event('freeze'))
  document.dispatchEvent(new window.Event('resume'))
  machine('sleeping')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
})

for (const delay of [0,60000]) test('a visible event alone can wake a WebView after '+delay+' ms',async t=>{
  let now=100
  t.mock.method(performance,'now',()=>now)
  const {machine,visibility,writes,advance}=await page(t,{platform:'android',initialState:'sleeping',mockClock:true,endpoints:sleepingMachine()})
  now+=delay
  await advance(350)
  await visibility('visible')
  machine('sleeping')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
})

test('a wake after focus stops if the app loses focus during the REST check',async t=>{
  const {writes,advance}=await page(t,{platform:'ios',mockClock:true,initialState:'sleeping',endpoints:sleepingMachine()})
  const check=Promise.withResolvers()
  const request=globalThis.fetch
  let reads=0
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if (url.pathname==='/api/v1/machine/state' && ++reads===1) await check.promise
    return request(url,options)
  })
  window.dispatchEvent(new window.Event('blur'))
  await advance(2500)
  window.dispatchEvent(new window.Event('focus'))
  await tick()
  assert.equal(reads,1)
  window.dispatchEvent(new window.Event('blur'))
  check.resolve()
  await advance(2500)
  assert.deepEqual(writes,[])
  window.dispatchEvent(new window.Event('focus'))
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
})

test('a permanent placeholder serial only triggers extra reads while waiting for unlock',async t=>{
  const {api,machine,writes,advance,visibility}=await page(t,{platform:'android',mockClock:true,endpoints:sleepingMachine()})
  const request=globalThis.fetch
  let reads=0
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if (url.pathname==='/api/v1/machine/info') reads++
    return request(url,options)
  })
  await visibility('hidden')
  api['machine/info']={serialNumber:'0',GHC:false}
  await visibility('visible')
  machine('sleeping')
  machine('sleeping')
  await advance()
  assert.equal(reads,1)
  await advance(5500)
  await advance(5500)
  assert.equal(reads,3)
  await advance(4000)
  await advance(5500)
  await advance(5500)
  assert.equal(reads,3)
  assert.deepEqual(writes,[])
})

test('unlock waits through a temporary placeholder serial and rechecks the same machine',async t=>{
  const {api,machine,writes,advance,visibility}=await page(t,{platform:'android',mockClock:true,endpoints:sleepingMachine()})
  await visibility('hidden')
  api['machine/info']={serialNumber:'0',GHC:false}
  await visibility('visible')
  machine('sleeping')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
  api['machine/info']={serialNumber:'A',GHC:false}
  await advance(5500)
  assert.deepEqual(writes,['machine/state/idle'])
})

for (const event of ['reload','focus']) test('unlock via '+event+' cannot reverse a new manual sleep',async t=>{
  const session=event==='reload' ? {'trace-pro-ai:resume-machine':JSON.stringify({serial:'A',at:Date.now()})} : {}
  const endpoints={...sleepingMachine(),'machine/state/sleeping':{}}
  endpoints['machine/state'].state.state='idle'
  const {get,api,machine,writes,advance}=await page(t,{platform:'android',mockClock:true,session,endpoints})
  if (event==='focus') {
    window.dispatchEvent(new window.Event('blur'))
    await advance(2500)
    window.dispatchEvent(new window.Event('focus'))
  }
  get('[data-command=sleeping]').click()
  get('#confirm').click()
  await advance()
  api['machine/state'].state.state='sleeping'
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,['machine/state/sleeping'])
  assert.equal(get('#standby').open,true)
})

test('a return via focus cannot wake another machine or interrupt a shot',async t=>{
  const {api,machine,writes,advance}=await page(t,{platform:'android',mockClock:true,initialState:'sleeping',endpoints:sleepingMachine()})
  window.dispatchEvent(new window.Event('blur'))
  api['machine/info'].serialNumber='B'
  await advance(2500)
  window.dispatchEvent(new window.Event('focus'))
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
  api['machine/info'].serialNumber='A'
  window.dispatchEvent(new window.Event('blur'))
  machine('espresso')
  await advance(2500)
  window.dispatchEvent(new window.Event('focus'))
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
})

test('a tap during standby never wakes after the connection switches while waiting for info',async t=>{
  const {get,emit,machine,writes,advance}=await page(t,{platform:'android',endpoints:sleepingMachine()})
  emit('devices',{devices:[]})
  emit('devices',{devices:[{id:'A',state:'connected',type:'machine'}]})
  machine('sleeping')
  get('#showPanel').click()
  emit('devices',{devices:[{id:'B',state:'connected',type:'machine'}]})
  machine('sleeping')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
  assert.equal(get('#standby').open,true)
})

test('unlock still works when sleep confirmation lands after the app was hidden',async t=>{
  const endpoints={...sleepingMachine(),'machine/state/sleeping':{}}
  endpoints['machine/state'].state.state='idle'
  const {get,api,machine,visibility,writes,advance}=await page(t,{platform:'android',endpoints})
  get('[data-command=sleeping]').click()
  get('#confirm').click()
  await advance()
  await visibility('hidden')
  await visibility('visible')
  machine('idle')
  machine('idle')
  await advance()
  assert.deepEqual(writes,['machine/state/sleeping'])
  api['machine/state'].state.state='sleeping'
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,['machine/state/sleeping','machine/state/idle'])
})

test('unlock after a delayed hide rechecks a sleeping machine even if the old frame expired',async t=>{
  let now=100
  t.mock.method(performance,'now',()=>now)
  const {machine,writes,visibility,advance}=await page(t,{platform:'android',initialState:'sleeping',endpoints:sleepingMachine()})
  now+=10000
  await visibility('hidden')
  await visibility('visible')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
})

test('unlock waits for fresh sleep and machine info, wakes once and restores the panel',async t=>{
  const {api,get,machine,writes,visibility,advance}=await page(t,{platform:'android',endpoints:sleepingMachine()})
  api.display={platformSupported:{brightness:true},requestedBrightness:68}
  const levels=displayHost(t,api,brightness=>({brightness,requestedBrightness:brightness}))
  machine('sleeping')
  await advance()
  assert.deepEqual(levels,[10])
  assert.equal(get('#standby').open,true)
  await visibility('hidden')
  const info=Promise.withResolvers()
  const request=globalThis.fetch
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if (url.pathname==='/api/v1/machine/info') await info.promise
    return request(url,options)
  })
  await visibility('visible')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
  assert.match(get('#hint').textContent,/正在唤醒/)
  info.resolve()
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
  assert.equal(get('#standby').open,false)
  assert.equal(get('[data-command=sleeping]').disabled,true)
  machine('sleeping')
  window.dispatchEvent(new window.Event('pageshow'))
  window.dispatchEvent(new window.Event('online'))
  await visibility('visible')
  machine('heating')
  await advance()
  assert.deepEqual(levels,[10,68])
  assert.equal(get('#standby').open,false)
  machine('sleeping')
  await advance()
  assert.equal(get('#standby').open,true)
  assert.deepEqual(writes,['machine/state/idle'])
})

test('unlock also wakes a machine that slept while the embedded view was hidden',async t=>{
  const {machine,writes,visibility,advance}=await page(t,{platform:'ios',endpoints:sleepingMachine()})
  t.mock.method(window.Storage.prototype,'setItem',()=>{throw Error('storage blocked')})
  await visibility('hidden')
  await visibility('visible')
  machine('sleeping')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
})

test('unlock after Decaid unloads the page restores the pending wake only in the returning view',async t=>{
  let storage,session
  const endpoints={...sleepingMachine(),display:{platformSupported:{brightness:true},requestedBrightness:74},'display/brightness':{}}
  const options={platform:'android',initialState:'sleeping',endpoints}
  await t.test('the machine is asleep when the view is unloaded',async t=>{
    const {visibility,writes}=await page(t,options)
    await visibility('hidden')
    window.dispatchEvent(new window.Event('pagehide'))
    storage={...localStorage}
    session={...window.sessionStorage}
    assert.deepEqual(writes,['display/brightness'])
    endpoints.display.requestedBrightness=10
  })
  await t.test('a new view discards the previous wake',async t=>{
    const {writes}=await page(t,{...options,storage})
    assert.deepEqual(writes,[])
  })
  await t.test('a returning session can resume with a one-entry history',async t=>{
    const {writes}=await page(t,{...options,storage,session})
    assert.deepEqual(writes.sort(),['display/brightness','machine/state/idle'])
    assert.equal(window.sessionStorage.getItem('trace-pro-ai:resume-machine'),null)
    assert.equal(localStorage.getItem('trace-pro-ai:resume-machine'),null)
  })
  await t.test('a stale record cannot wake the machine on later navigation',async t=>{
    const later=Date.now()+2*86400000
    t.mock.method(Date,'now',()=>later)
    const {writes}=await page(t,{...options,storage,resumedView:true})
    assert.deepEqual(writes,[])
  })
  await t.test('the returning view wakes without session storage',async t=>{
    const {writes,api,get}=await page(t,{...options,storage,resumedView:true})
    assert.deepEqual(writes.sort(),['display/brightness','machine/state/idle'])
    assert.equal(api['display/brightness'].brightness,74)
    assert.equal(get('#standby').open,false)
    storage={...localStorage}
  })
  await t.test('the wake has been consumed',async t=>{
    const {writes}=await page(t,{...options,storage,resumedView:true})
    assert.deepEqual(writes,[])
  })
})

for (const [reason,options] of [
  ['an interrupted shot',{initialState:'espresso'}],
  ['a placeholder serial',{initialState:'sleeping',serialNumber:'0'}]
]) {
  test('unlock skips '+reason,async t=>{
    const {machine,writes,visibility,advance}=await page(t,{platform:'android',endpoints:sleepingMachine(),...options})
    await visibility('hidden')
    await visibility('visible')
    machine('sleeping')
    machine('sleeping')
    await advance()
    assert.deepEqual(writes,[])
  })
}

test('unlock survives a second hide before the first new snapshot',async t=>{
  const {machine,writes,visibility,advance}=await page(t,{platform:'android',endpoints:sleepingMachine()})
  machine('sleeping')
  await visibility('hidden')
  await visibility('visible')
  await visibility('hidden')
  await visibility('visible')
  machine('sleeping')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
})

test('unlock survives a listener recovery reload before the first new snapshot',async t=>{
  const options={platform:'android',initialState:'sleeping',endpoints:sleepingMachine()}
  let storage
  await t.test('resume starts while the server recovers',async t=>{
    const {visibility,writes}=await page(t,options)
    await visibility('hidden')
    await visibility('visible')
    window.dispatchEvent(new window.Event('pagehide'))
    storage={...localStorage}
    assert.deepEqual(writes,[])
  })
  await t.test('the replacement page wakes the machine once',async t=>{
    const {writes}=await page(t,{...options,storage,resumedView:true})
    assert.deepEqual(writes,['machine/state/idle'])
  })
})

test('unlock when pagehide precedes hidden only wakes in the same WebView session',async t=>{
  const options={platform:'android',initialState:'sleeping',endpoints:sleepingMachine()}
  let session,storage
  await t.test('the page unloads while still visible',async t=>{
    const {visibility,writes}=await page(t,options)
    window.dispatchEvent(new window.Event('blur'))
    window.dispatchEvent(new window.Event('pagehide'))
    await visibility('hidden')
    session={...window.sessionStorage}
    storage={...localStorage}
    assert.deepEqual(writes,[])
  })
  await t.test('a different view with history stays asleep',async t=>{
    const {writes}=await page(t,{...options,storage,resumedView:true})
    assert.deepEqual(writes,[])
  })
  await t.test('reloading the skin in the original view wakes once',async t=>{
    const {writes}=await page(t,{...options,session,storage,resumedView:true})
    assert.deepEqual(writes,['machine/state/idle'])
  })
})

test('unlock rechecks sleep over REST before sending idle',async t=>{
  const endpoints=sleepingMachine()
  endpoints['machine/state'].state.state='espresso'
  const {machine,writes,visibility,advance}=await page(t,{platform:'android',endpoints})
  await visibility('hidden')
  await visibility('visible')
  machine('sleeping')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
})

test('unlock skips a different machine or an already awake machine even if it later sleeps',async t=>{
  const {api,get,machine,writes,visibility,advance}=await page(t,{platform:'android',endpoints:sleepingMachine()})
  machine('sleeping')
  await visibility('hidden')
  api['machine/info'].serialNumber='B'
  await visibility('visible')
  machine('sleeping')
  machine('sleeping')
  await advance()
  assert.equal(get('#standby').open,true)
  await visibility('hidden')
  await visibility('visible')
  machine('sleeping')
  machine('idle')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
})

test('unlock cancels the wake if hidden during the control check',async t=>{
  const {machine,writes,visibility,advance}=await page(t,{platform:'android',endpoints:sleepingMachine()})
  const check=Promise.withResolvers()
  const request=globalThis.fetch
  let reads=0
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if (url.pathname==='/api/v1/machine/state') {reads++;await check.promise}
    return request(url,options)
  })
  await visibility('hidden')
  await visibility('visible')
  machine('sleeping')
  machine('sleeping')
  await tick()
  assert.equal(reads,1)
  await visibility('hidden')
  check.resolve()
  await advance()
  assert.deepEqual(writes,[])
})

test('a failed wake on unlock leaves manual wake available without retrying',async t=>{
  const {get,machine,writes,visibility,advance}=await page(t,{platform:'android',endpoints:sleepingMachine()})
  const request=globalThis.fetch
  let checks=0
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if (url.pathname==='/api/v1/machine/state' && ++checks===1) return new Response('{}',{status:503})
    return request(url,options)
  })
  await visibility('hidden')
  await visibility('visible')
  machine('sleeping')
  machine('sleeping')
  await advance()
  machine('sleeping')
  await advance()
  assert.equal(checks,1)
  assert.deepEqual(writes,[])
  assert.equal(get('#standby').open,false)
  assert.match(get('#hint').textContent,/机器忙/)
  get('[data-command=sleeping]').click()
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
})

for (const platform of [undefined,'android']) test('opening or reconnecting a sleeping '+(platform||'browser')+' panel does not wake it',async t=>{
  const {get,machine,writes,visibility,advance}=await page(t,{platform,initialState:'sleeping',endpoints:sleepingMachine()})
  assert.equal(get('#standby').open,true)
  window.dispatchEvent(new window.Event('online'))
  window.dispatchEvent(new window.Event('pageshow'))
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
  await visibility('hidden')
  await visibility('visible')
  if (platform) await advance(60000)
  machine('sleeping')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,[])
})

test('a replacement WebView can recover brightness after losing the session without waking the machine',async t=>{
  const key='trace-pro-ai:pre-sleep-brightness'
  const endpoints={...sleepingMachine(),display:{platformSupported:{brightness:true},requestedBrightness:71}}
  let storage
  await t.test('the renderer exits while dimmed',async t=>{
    const {api,machine,advance}=await page(t,{platform:'android',endpoints})
    const levels=displayHost(t,api,brightness=>({requestedBrightness:brightness}))
    machine('sleeping')
    await advance()
    assert.deepEqual(levels,[10])
    endpoints.display=api.display
    storage={...localStorage}
  })
  for (const state of ['sleeping','idle']) await t.test('replacement starts '+state,async t=>{
    const {get,writes,advance,api}=await page(t,{platform:'android',initialState:state,storage,endpoints:{...endpoints,'display/brightness':{}}})
    if (state==='sleeping') {
      assert.deepEqual(writes,[])
      get('#standby').dispatchEvent(new window.Event('cancel',{cancelable:true}))
    }
    await advance()
    assert.deepEqual(writes,['display/brightness'])
    assert.equal(api['display/brightness'].brightness,71)
    assert.equal(localStorage.getItem(key),null)
  })
})

test('standby respects a display already below the Streamline brightness',async t=>{
  const {api,machine,advance,writes}=await page(t,{platform:'android'})
  api.display={platformSupported:{brightness:true},requestedBrightness:6}
  machine('sleeping')
  await advance()
  machine('idle')
  await advance()
  assert.deepEqual(writes,[])
})

test('only the embedded skin dims once per sleep and restores requested brightness after a tap or wake',async t=>{
  const {api,get,machine,advance,writes}=await page(t)
  window.__DECENT_HOST__={platform:'android'}
  api.display={platformSupported:{brightness:true},brightness:20,requestedBrightness:67}
  const display=api['display/brightness']={}
  for (let i=0;i<25;i++) machine('sleeping')
  await advance()
  assert.equal(display.brightness,10)
  assert.deepEqual(writes,['display/brightness'])
  get('#showPanel').click()
  await advance()
  assert.equal(display.brightness,67)
  await advance(30000)
  assert.equal(display.brightness,10)
  machine('idle')
  await advance()
  assert.equal(display.brightness,67)
  assert.deepEqual(writes,Array(4).fill('display/brightness'))
  api.display.platformSupported.brightness=false
  machine('sleeping')
  await advance()
  assert.equal(get('#standby').open,true)
  assert.equal(writes.length,4)
})

test('reloading a dimmed skin restores the original request once without overriding a later ten',async t=>{
  const {api,machine,advance,writes}=await page(t)
  window.__DECENT_HOST__={platform:'android'}
  api.display={platformSupported:{brightness:true},requestedBrightness:67,brightness:20}
  const display=api['display/brightness']={}
  machine('sleeping')
  await advance()
  assert.equal(display.brightness,10)
  async function reloadAndReveal() {
    Object.assign(api.display,{requestedBrightness:10,brightness:10})
    const host=new Gateway(location.href,()=>{})
    Object.assign(host,{online:true,state:'sleeping',machineTime:performance.now()})
    host.setDisplayDimmed(true)
    await host.displayTask
    host.setDisplayDimmed(false)
    await host.displayTask
  }
  await reloadAndReveal()
  assert.equal(display.brightness,67)
  await reloadAndReveal()
  assert.deepEqual(writes,['display/brightness','display/brightness'])
})

for (const dimmed of [0,10]) test('a reload while awake restores a display left at '+dimmed+' once',async t=>{
  const key='trace-pro-ai:pre-sleep-brightness'
  const display={platformSupported:{brightness:true},requestedBrightness:dimmed,brightness:dimmed}
  const {api,emit,machine,advance,writes}=await page(t,{session:{[key]:'66'},endpoints:{display,'display/brightness':{}}})
  await advance()
  assert.equal(api['display/brightness'].brightness,66)
  assert.equal(window.sessionStorage.getItem(key),null)
  emit('devices',{devices:[]})
  emit('devices',{devices:[{type:'machine',id:'A',state:'connected'}]})
  machine('idle')
  await advance()
  assert.deepEqual(writes,['display/brightness'])
})

test('a reload while awake leaves a display that is no longer dimmed alone and forgets the saved level',async t=>{
  const key='trace-pro-ai:pre-sleep-brightness'
  const display={platformSupported:{brightness:true},requestedBrightness:40,brightness:40}
  const {emit,machine,advance,writes}=await page(t,{session:{[key]:'66'},endpoints:{display,'display/brightness':{}}})
  await advance()
  assert.equal(window.sessionStorage.getItem(key),null)
  display.requestedBrightness=display.brightness=0
  emit('devices',{devices:[]})
  emit('devices',{devices:[{type:'machine',id:'A',state:'connected'}]})
  machine('idle')
  await advance()
  assert.deepEqual(writes,[])
})

function displayHost(t,api,respond) {
  const levels=[]
  const request=globalThis.fetch
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if (url.pathname!=='/api/v1/display/brightness') return request(url,options)
    const {brightness}=JSON.parse(options.body)
    levels.push(brightness)
    api.display={platformSupported:{brightness:true},...respond(brightness)}
    return Response.json(api.display)
  })
  return levels
}

test('a restore that Decaid reports as not applied keeps the saved level for the next wake without retrying',async t=>{
  const key='trace-pro-ai:pre-sleep-brightness'
  const {api,get,machine,advance}=await page(t)
  window.__DECENT_HOST__={platform:'android'}
  api.display={platformSupported:{brightness:true},brightness:67,requestedBrightness:67}
  let applied=false
  const levels=displayHost(t,api,brightness=>{
    const level=brightness===67 && !applied ? 10 : brightness
    return {brightness:level,requestedBrightness:level,lowBatteryBrightnessActive:false}
  })
  machine('sleeping')
  await advance()
  assert.deepEqual(levels,[10])
  get('#showPanel').click()
  await advance()
  await advance(20000)
  assert.deepEqual(levels,[10,67])
  assert.equal(window.sessionStorage.getItem(key),'67')
  await advance(11000)
  assert.equal(get('#standby').open,true)
  applied=true
  machine('idle')
  await advance()
  await advance(20000)
  assert.deepEqual(levels,[10,67,67])
  assert.equal(window.sessionStorage.getItem(key),null)
})

test('a restore capped by the low-battery limit counts as applied',async t=>{
  const key='trace-pro-ai:pre-sleep-brightness'
  const {api,get,machine,advance}=await page(t)
  window.__DECENT_HOST__={platform:'android'}
  api.display={platformSupported:{brightness:true},brightness:20,requestedBrightness:67,lowBatteryBrightnessActive:true}
  const levels=displayHost(t,api,brightness=>({brightness:Math.min(brightness,20),requestedBrightness:brightness,lowBatteryBrightnessActive:brightness>20}))
  machine('sleeping')
  await advance()
  get('#showPanel').click()
  await advance()
  await advance(20000)
  assert.deepEqual(levels,[10,67])
  assert.equal(window.sessionStorage.getItem(key),null)
  assert.equal(api.display.brightness,20)
})

test('blocked session storage still allows a tap to restore brightness',async t=>{
  const {api,get,machine,advance}=await page(t)
  window.__DECENT_HOST__={platform:'android'}
  Object.defineProperty(window,'sessionStorage',{get(){throw Error('storage blocked')}})
  api.display={platformSupported:{brightness:true},requestedBrightness:72}
  const display=api['display/brightness']={}
  machine('sleeping')
  await advance()
  assert.equal(display.brightness,10)
  get('#showPanel').click()
  await advance()
  assert.equal(display.brightness,72)
})

test('a delayed display read cannot dim an awake machine',async t=>{
  const {get,machine,writes}=await page(t)
  window.__DECENT_HOST__={platform:'android'}
  const read=Promise.withResolvers()
  const request=globalThis.fetch
  t.mock.method(globalThis,'fetch',(url,options)=>url.pathname==='/api/v1/display'?read.promise:request(url,options))
  machine('sleeping')
  await tick()
  assert.equal(get('#standby').open,true)
  machine('idle')
  read.resolve(Response.json({platformSupported:{brightness:true},requestedBrightness:100}))
  await tick()
  assert.equal(get('#standby').open,false)
  assert.deepEqual(writes,[])
})

test('an in-flight dim request is followed by a restore even when wake happens in the background',async t=>{
  const {get,api,machine,visibility,advance}=await page(t)
  window.__DECENT_HOST__={platform:'android'}
  api.display={platformSupported:{brightness:true},requestedBrightness:79}
  const dim=Promise.withResolvers()
  const levels=[]
  const request=globalThis.fetch
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if (url.pathname!=='/api/v1/display/brightness') return request(url,options)
    const {brightness}=JSON.parse(options.body)
    levels.push(brightness)
    if (brightness===10) await dim.promise
    return Response.json({brightness})
  })
  machine('sleeping')
  await tick()
  assert.deepEqual(levels,[10])
  await visibility('hidden')
  dim.resolve()
  await tick()
  await visibility('visible')
  machine('idle')
  await advance()
  assert.deepEqual(levels,[10,79])
  assert.equal(get('#standby').open,false)
})

test('standby does not allow a previous dim request to run twice after rapid sleep changes',async t=>{
  const {api,get,machine,advance,writes}=await page(t)
  window.__DECENT_HOST__={platform:'android'}
  api.display={platformSupported:{brightness:true},requestedBrightness:100}
  api['display/brightness']={}
  machine('sleeping')
  machine('idle')
  machine('sleeping')
  await advance()
  assert.deepEqual(writes,['display/brightness'])
  get('#showPanel').click()
  await advance()
  assert.equal(api['display/brightness'].brightness,100)
})

test('standby restores the display on a lost connection after consecutive failures',async t=>{
  const {api,emit,machine,advance,get}=await page(t)
  window.__DECENT_HOST__={platform:'android'}
  api.display={platformSupported:{brightness:true},requestedBrightness:80}
  const levels=[]
  const request=globalThis.fetch
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if (url.pathname!=='/api/v1/display/brightness') return request(url,options)
    const {brightness}=JSON.parse(options.body)
    levels.push(brightness)
    return new Response('{}',{status:brightness===80 && levels.length<4?503:200})
  })
  machine('sleeping')
  await advance()
  emit('devices',{devices:[]})
  await tick()
  assert.equal(get('#standby').open,false)
  await advance(1500)
  assert.deepEqual(levels,[10,80,80])
  await advance(1500)
  await advance(8000)
  assert.deepEqual(levels,[10,80,80,80])
})

test('a pending brightness retry cannot light a new sleep screen',async t=>{
  const {api,get,machine,advance}=await page(t)
  window.__DECENT_HOST__={platform:'android'}
  api.display={platformSupported:{brightness:true},requestedBrightness:58}
  const levels=[]
  const request=globalThis.fetch
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if (url.pathname!=='/api/v1/display/brightness') return request(url,options)
    const {brightness}=JSON.parse(options.body)
    levels.push(brightness)
    return new Response('{}',{status:brightness===58?503:200})
  })
  machine('sleeping')
  await advance()
  get('#showPanel').click()
  await advance(100)
  machine('idle')
  machine('sleeping')
  await advance(100)
  await advance(10000)
  assert.equal(get('#standby').open,true)
  assert.deepEqual(levels,[10,58,10])
})

test('graph colors stay available until the classic stylesheet loads', async t=>{
  const {get} = await page(t,{containerQueries:false})
  const classic = get('link[href="./classic.css"]')
  assert.ok(classic)
  assert.ok(get('link[href="./style.css"]'))
  classic.dispatchEvent(new window.Event('load'))
  assert.equal(get('link[href="./style.css"]'),null)
  assert.ok(classic.isConnected)
})

test('scheduled idle to scheduled idle produces one chime, one recap and one deduction',async t=>{
  const ui=await page(t)
  ui.brew('one','schedIdle')
  await ui.advance()
  assert.equal(ui.rings(),1)
  assert.match(ui.get('#recap').textContent,/5.7 g/)
  assert.equal(ui.stock.weightRemaining,150.5)
})

for (const delay of [0,1000,5000]) test('each shot saves independently with a delayed first record and '+delay+' ms between shots',async t=>{
  const ui=await page(t)
  ui.brew('one')
  const first=ui.api['shots/one']
  delete ui.api['shots/one']
  delete ui.api['shots/latest']
  await ui.advance(delay)
  ui.brew('two')
  ui.api['shots/one']=first
  await ui.advance()
  await ui.advance(1250)
  assert.equal(ui.stock.weightRemaining,133)
  assert.equal(ui.rings(),2)
  assert.equal(ui.writes.filter(path=>path.startsWith('bean-batches')).length,2)
})

test('a next shot preheating before the last idle frame keeps the finishing shot and both deductions',async t=>{
  const ui=await page(t)
  const shot=(state,id)=>ui.emit('machine/shotState',{state,shotId:id,event:'state'})
  const pour=()=>{
    ui.machine('espresso',0,'preparingForShot')
    for (let i=0;i<30;i++) ui.machine('espresso',Math.max(i-10,0)*.3,'pouring')
  }
  const save=id=>{ui.api['shots/'+id]={id,workflow:ui.api.workflow,annotations:{actualDoseWeight:17.5,actualYield:5.7}}}
  shot('preheating','one')
  pour()
  shot('finished','one')
  shot('preheating','two')
  ui.machine('idle',5.7)
  save('one')
  await ui.advance()
  assert.equal(ui.stock.weightRemaining,150.5)
  assert.match(ui.get('#recap').textContent,/5.7 g/)
  pour()
  ui.machine('idle',5.7)
  shot('finished','two')
  save('two')
  await ui.advance()
  assert.equal(ui.stock.weightRemaining,133)
  assert.equal(ui.rings(),2)
  assert.deepEqual(ui.writes.filter(path=>path.startsWith('bean-batches')),['bean-batches/batch','bean-batches/batch'])
  assert.doesNotMatch(ui.get('#recap').textContent,/核对库存/)
})

for (const mode of ['DYE2','no batch','no scale']) test('normal shot with '+mode+' avoids false warnings',async t=>{
  const ui=await page(t,{scale:mode!=='no scale',dye:mode==='DYE2',batch:mode!=='no batch'})
  for (const id of ['one','two','three']) {
    ui.brew(id)
    await ui.advance()
    assert.doesNotMatch(ui.get('#recap').textContent,/核对库存/)
    assert.equal(ui.get('.support').classList.contains('warn'),false)
  }
  assert.equal(ui.stock.weightRemaining,mode==='no scale'?115.5:168)
  assert.equal(ui.rings(),mode==='no scale'?0:3)
})

test('notes survive backgrounding and a remote edit prevents overwrite',async t=>{
  const ui=await page(t)
  ui.brew('one')
  await ui.advance()
  ui.get('#recap').click()
  await tick()
  ui.get('#sheetBody textarea').value='桃子和红茶'
  ui.get('#sheetBody input[type=number]').value='9.5'
  await ui.visibility('hidden')
  await ui.visibility('visible')
  ui.machine('idle')
  await tick()
  assert.equal(ui.get('#sheetBody textarea').value,'桃子和红茶')
  assert.equal(ui.get('#sheetBody input[type=number]').value,'9.5')
  ui.api['shots/one'].updatedAt='changed'
  ui.get('#sheetBody .emphasis').click()
  await tick()
  assert.equal(ui.writes.includes('shots/one'),false)
  assert.match(ui.get('#sheetBody .warning').textContent,/已更新/)
  assert.equal(ui.get('#sheetBody textarea').readOnly,false)
})

test('the numeric keyboard keeps the pre-focus panel width and the active step in view', async t=>{
  const {get,advance,writes}=await page(t)
  const main=get('main')
  window.innerWidth=1280
  window.innerHeight=800
  main.getBoundingClientRect=()=>({width:window.innerHeight===800 ? 1280 : 800})
  get('#tune').click()
  const goal=get('#value-goal')
  const slot=goal.closest('.slot')
  const scroll=t.mock.method(slot,'scrollIntoView')
  goal.focus()
  goal.value='4.5'
  goal.dispatchEvent(new window.Event('input',{bubbles:true}))
  window.innerHeight=430
  window.dispatchEvent(new window.Event('resize'))
  await tick()
  assert.equal(main.style.maxWidth,'1280px')
  assert.ok(main.classList.contains('typing'))
  assert.ok(scroll.mock.callCount()>0)
  assert.equal(document.activeElement,goal)
  assert.equal(goal.value,'4.5')
  get('[data-trim=goal][data-direction="1"]').focus()
  await advance(700)
  assert.equal(main.style.maxWidth,'1280px')
  const duration=get('#value-duration')
  duration.focus()
  await advance()
  assert.equal(main.style.maxWidth,'1280px')
  duration.blur()
  window.innerHeight=800
  window.dispatchEvent(new window.Event('resize'))
  await advance()
  assert.equal(main.style.maxWidth,'')
  assert.ok(!main.classList.contains('typing'))
  assert.equal(goal.value,'4.5')
  assert.deepEqual(writes,[])
})

test('rotating with an open keyboard releases the previous width and preserves the draft', async t=>{
  const {get,advance}=await page(t)
  const main=get('main')
  main.getBoundingClientRect=()=>({width:window.innerWidth})
  window.innerWidth=800
  window.innerHeight=1280
  get('#recipe').click()
  const dose=get('#value-dose')
  dose.focus()
  dose.value='19'
  dose.dispatchEvent(new window.Event('input',{bubbles:true}))
  window.innerHeight=740
  window.dispatchEvent(new window.Event('resize'))
  await tick()
  assert.equal(main.style.maxWidth,'800px')
  window.innerWidth=1280
  window.innerHeight=410
  window.dispatchEvent(new window.Event('resize'))
  await tick()
  assert.notEqual(main.style.maxWidth,'800px')
  assert.equal(document.activeElement,dose)
  assert.equal(dose.value,'19')
  get('#cancel').click()
  window.innerHeight=800
  window.dispatchEvent(new window.Event('resize'))
  await tick()
  await advance()
  assert.ok(!main.classList.contains('typing'))
  get('#recipe').click()
  assert.equal(get('#value-dose').value,'19')
})

test('the normal wide-screen limit returns when Back closes the rotated keyboard without blur', async t=>{
  const {get,advance}=await page(t)
  window.innerWidth=412
  window.innerHeight=915
  get('#tune').click()
  const goal=get('#value-goal')
  goal.focus()
  const resize=async (width,height)=>{
    window.innerWidth=width
    window.innerHeight=height
    window.dispatchEvent(new window.Event('resize'))
    await tick()
  }
  await resize(412,560)
  await resize(915,190)
  assert.ok(get('main').classList.contains('typing'))
  await resize(915,412)
  await advance()
  assert.equal(document.activeElement,goal)
  assert.ok(!get('main').classList.contains('typing'))
  assert.equal(get('main').style.maxWidth,'')
})

test('a group-head start keeps the focused draft above the live stop bar', async t=>{
  const {get,machine,writes}=await page(t)
  get('#tune').click()
  const goal=get('#value-goal')
  const slot=goal.closest('.slot')
  const style=document.createElement('style')
  style.textContent='.dock.dispensing { position:sticky }'
  document.head.append(style)
  Object.defineProperty(get('.dock'),'offsetHeight',{value:86})
  goal.focus()
  await tick()
  assert.equal(slot.style.scrollMarginBottom,'')
  const scroll=t.mock.method(slot,'scrollIntoView')
  machine('espresso',0,'preparingForShot')
  await tick()
  await tick()
  assert.equal(get('#action').disabled,false)
  assert.ok(get('.dock').classList.contains('dispensing'))
  assert.ok(scroll.mock.callCount()>0)
  assert.ok(parseFloat(slot.style.scrollMarginBottom)>=86)
  assert.equal(document.activeElement,goal)
  assert.deepEqual(writes,[])
})

test('an external grinder edit keeps the local dose usable, a dose conflict requires a choice',async t=>{
  const ui=await page(t)
  ui.get('#recipe').click()
  const dose=ui.get('#value-dose')
  dose.value='19'
  dose.dispatchEvent(new window.Event('input',{bubbles:true}))
  const change=async (revision,context)=>{
    const workflow=structuredClone(ui.api.workflow)
    Object.assign(workflow.context,context)
    ui.emit('app/events',{event:'workflow.updated',data:{workflow,revision}})
    await tick()
  }
  await change(1,{grinderSetting:'4.7'})
  assert.equal(ui.get('#value-dose').value,'19')
  assert.equal(ui.get('#save').disabled,false)
  await change(2,{targetDoseWeight:20})
  assert.equal(ui.get('#save').disabled,true)
  assert.equal(ui.get('#restore').textContent,'解决冲突')
  assert.equal(ui.get('#draftCount').textContent,'解决冲突')
  ui.get('#restore').click()
  ui.get('#keepDraft').click()
  await tick()
  assert.equal(ui.get('#value-dose').value,'19')
  assert.equal(ui.get('#save').disabled,false)
  assert.equal(ui.writes.length,0)
})

test('a missing saved record remains visible after the next successful shot',async t=>{
  const ui=await page(t)
  ui.brew('missing')
  delete ui.api['shots/missing']
  ui.brew('next')
  for (const ms of [480,1250,3000,6000]) await ui.advance(ms)
  assert.equal(ui.stock.weightRemaining,150.5)
  assert.match(ui.get('#recap').textContent,/核对库存/)
  ui.get('#recap').click()
  assert.match(ui.get('#sheetBody').textContent,/未读取到保存记录/)
  assert.match(ui.get('#sheetBody').textContent,/missing/)
})

for (const state of ['pouring','stopping']) for (const order of ['machine','shot']) test('a shot found '+state+' after a suspension starts its own curve when the '+order+' event arrives first',async t=>{
  const ui=await page(t)
  const chart=ui.get('#chart')
  ui.emit('machine/shotState',{state:'preheating',shotId:'one',event:'state'})
  ui.machine('espresso',0,'preparingForShot')
  for (let i=0;i<50;i++) ui.machine('espresso',Math.max(i-8,0)*.3,'pouring')
  await tick()
  assert.equal(chart.getAttribute('aria-valuemax'),'4.9')
  ui.get('#events [data-event=first]').click()
  assert.equal(ui.get('.screen').dataset.status,'inspect')
  await ui.visibility('hidden')
  for (let i=0;i<600;i++) ui.machine('espresso',20,'pouring')
  await ui.visibility('visible')
  const shot=()=>ui.emit('machine/shotState',{state,shotId:'two',event:state==='pouring'?'decision':'state'})
  if (order==='shot') shot()
  ui.machine('espresso',0,'pouring')
  if (order==='machine') shot()
  ui.machine('espresso',0,'pouring')
  ui.machine('espresso',0,'pouring')
  await tick()
  assert.ok(+chart.getAttribute('aria-valuemax') < 1,chart.getAttribute('aria-valuemax'))
  assert.equal(ui.get('#events [data-event=first]'),null)
  assert.equal(ui.get('.screen').dataset.status,'pour')
})

for (const order of ['machine','shot']) test('a cup cut off by a suspension stays in review when the '+order+' event arrives first after the next shot stopped',async t=>{
  const ui=await page(t)
  const chart=ui.get('#chart')
  ui.emit('machine/shotState',{state:'preheating',shotId:'one',event:'state'})
  ui.machine('espresso',0,'preparingForShot')
  for (let i=0;i<50;i++) ui.machine('espresso',Math.max(i-8,0)*.3,'pouring')
  await tick()
  await ui.visibility('hidden')
  for (let i=0;i<600;i++) ui.machine('espresso',20,'pouring')
  await ui.visibility('visible')
  const shot=()=>ui.emit('machine/shotState',{state:'stopping',shotId:'two',event:'decision'})
  if (order==='shot') shot()
  ui.machine('idle',20)
  if (order==='machine') shot()
  ui.machine('idle',20)
  await tick()
  assert.equal(chart.getAttribute('aria-valuemax'),'4.9')
  assert.ok(ui.get('#events [data-event=first]'))
  ui.api['shots/one']={id:'one',workflow:ui.api.workflow,annotations:{actualDoseWeight:17.5,actualYield:5.7}}
  ui.emit('machine/shotState',{state:'finished',shotId:'one',event:'state'})
  await ui.advance(2000)
  assert.match(ui.get('#recap').textContent,/核对库存/)
  assert.deepEqual(ui.writes,[])
  ui.machine('espresso',0,'preparingForShot')
  for (let i=0;i<3;i++) ui.machine('espresso',0,'pouring')
  await tick()
  assert.ok(+chart.getAttribute('aria-valuemax') < 1,chart.getAttribute('aria-valuemax'))
  assert.equal(ui.get('#events [data-event=first]'),null)
})

for (const order of ['machine','shot']) test('the next shot after a suspension leaves no state behind when the '+order+' event arrives first',async t=>{
  const ui=await page(t)
  ui.emit('machine/shotState',{state:'preheating',shotId:'one',event:'state'})
  ui.machine('espresso',0,'preparingForShot')
  for (let i=0;i<50;i++) ui.machine('espresso',Math.max(i-8,0)*.3,'pouring')
  await tick()
  await ui.visibility('hidden')
  await ui.visibility('visible')
  const two=(state,extra)=>ui.emit('machine/shotState',{state,shotId:'two',scaleConnected:true,scaleLost:true,...extra})
  two('stopping',{event:'decision',decision:{kind:'stop',reason:'targetVolume'}})
  if (order==='machine') ui.machine('idle',20)
  two('finished',{event:'state'})
  ui.emit('machine/shotState',{state:'idle',shotId:null,event:'state',scaleConnected:true,scaleLost:false})
  ui.machine('idle',20)
  await ui.advance(2000)
  ui.machine('idle',0)
  const three=state=>ui.emit('machine/shotState',{state,shotId:'three',event:'state',scaleConnected:true,scaleLost:false})
  ui.machine('espresso',0,'preparingForShot')
  three('preheating')
  three('pouring')
  for (let i=0;i<30;i++) ui.machine('espresso',Math.max(i-10,0)*.3,'pouring')
  await tick()
  assert.doesNotMatch(ui.get('#hint').textContent,/秤数据中断/)
  assert.equal(ui.get('.support').classList.contains('warn'),false)
  ui.machine('idle',5.7)
  three('finished')
  ui.api['shots/three']={id:'three',workflow:ui.api.workflow,timestamp:new Date().toISOString(),annotations:{actualDoseWeight:17.5,actualYield:5.7}}
  for (const ms of [480,1250,3000,6000]) await ui.advance(ms)
  assert.equal(ui.rings(),1)
  assert.equal(ui.stock.weightRemaining,150.5)
  assert.ok(ui.writes.includes('bean-batches/batch'),ui.writes.join())
  assert.deepEqual(ui.writes.filter(path=>path.startsWith('machine')),[])
})

test('a disconnected scale during pouring warns and blocks the chime',async t=>{
  const ui=await page(t)
  ui.emit('machine/shotState',{state:'preheating',shotId:'one'})
  ui.machine('espresso',0,'preparingForShot')
  for (let i=0;i<30;i++) ui.machine('espresso',Math.max(i-10,0)*.3,'pouring')
  ui.emit('scale/snapshot',{status:'disconnected'})
  await tick()
  assert.equal(ui.get('.support').classList.contains('warn'),true)
  ui.machine('idle',6)
  ui.emit('machine/shotState',{state:'finished',shotId:'one'})
  assert.equal(ui.rings(),0)
})

test('a lost scale reported before the first machine frame of a resumed shot still warns',async t=>{
  const ui=await page(t)
  ui.emit('machine/shotState',{event:'state',state:'pouring',shotId:'one',scaleConnected:true,scaleLost:true})
  for (let i=0;i<5;i++) ui.machine('espresso',8+i*.3,'pouring')
  await tick()
  assert.match(ui.get('#hint').textContent,/秤数据中断/)
  assert.equal(ui.get('.support').classList.contains('warn'),true)
  assert.deepEqual(ui.writes,[])
})

test('a shot still pouring after Decaid drops its tracking keeps a manual stop warning until it ends',async t=>{
  const ui=await page(t)
  const shot=(state,extra)=>ui.emit('machine/shotState',{event:'state',state,shotId:'one',...extra})
  const device=state=>ui.emit('devices',{devices:[{type:'machine',id:'A',state}]})
  shot('preheating')
  ui.machine('espresso',0,'preparingForShot')
  shot('pouring')
  for (let i=0;i<10;i++) ui.machine('espresso',i*.3,'pouring')
  await tick()
  assert.doesNotMatch(ui.get('#hint').textContent,/未跟踪本杯/)
  device('disconnected')
  shot('pouring',{event:'terminal',decision:{kind:'terminal',reason:'disconnected'}})
  shot('idle',{shotId:null})
  device('connected')
  for (let i=0;i<10;i++) {
    ui.machine('espresso',3+i*.3,'pouring')
    await tick()
    assert.match(ui.get('#hint').textContent,/未跟踪本杯/)
    assert.equal(ui.get('.support').classList.contains('warn'),true)
  }
  ui.machine('idle',6)
  await tick()
  assert.doesNotMatch(ui.get('#hint').textContent,/未跟踪本杯/)
  assert.deepEqual(ui.writes.filter(path=>path.startsWith('machine')),[])
})

test('selecting Traditional Chinese redraws the editor, labels and warnings while retaining the draft',async t=>{
  const {get,writes,machine}=await page(t,{language:'en'})
  get('#tune').click()
  editNumber(get,'goal',4.5)
  get('#settings').click()
  for (const lang of ['zh-Hant','zh','en','zh-Hant']) {
    const select=get('select[name=language]')
    assert.equal(select.querySelector('option[value="zh-Hant"]').textContent,'繁體中文')
    select.value=lang
    select.dispatchEvent(new window.Event('change'))
    assert.equal(document.documentElement.lang,lang==='zh'?'zh-CN':lang)
    assert.equal(get('select[name=language]').value,lang)
    assert.equal(JSON.parse(localStorage.getItem('trace-pro-ai:preferences:unified')).language,lang)
    assert.equal(get('#value-goal').value,'4.5')
  }
  assert.equal(get('#sheetTitle').textContent,'設定')
  assert.equal(get('select[name=language]').getAttribute('aria-label'),'語言')
  get('#close').click()
  assert.equal(get('#save').textContent,'套用配方')
  assert.equal(get('#tune').getAttribute('aria-label'),'開啟分段調壓')
  assert.equal(get('#profileName').textContent,'晨光 · 槓桿')
  assert.equal(get('#fields label').textContent,'目標')
  get('#restore').click()
  assert.equal(get('#sheetTitle').textContent,'還原參數')
  assert.equal(get('#confirm').textContent,'全部還原')
  assert.equal(get('[data-revert="goal"]').getAttribute('aria-label'),'第 1 段 · 預浸 · 將目標由 4.5 mL/s 還原為 4 mL/s')
  get('#decline').click()
  machine('espresso',0,'preparingForShot')
  await tick()
  assert.equal(get('#action').getAttribute('aria-label'),'停止萃取')
  assert.deepEqual(writes,[])
})

test('switching between Spanish, Japanese and Korean updates the editor, accessibility and profile search',async t=>{
  const {get,api,advance,writes}=await page(t)
  get('#tune').click()
  editNumber(get,'goal',4.5)
  get('#settings').click()
  for (const [lang,name,settings,label] of [['es','Español','Ajustes','Idioma'],['ja','日本語','設定','言語'],['ko','한국어','설정','언어']]) {
    const select=get('select[name=language]')
    assert.equal(select.querySelector('option[value="'+lang+'"]').textContent,name)
    select.value=lang
    select.dispatchEvent(new window.Event('change'))
    assert.equal(document.documentElement.lang,lang)
    assert.equal(get('#sheetTitle').textContent,settings)
    assert.equal(get('select[name=language]').getAttribute('aria-label'),label)
    assert.equal(get('#value-goal').value,'4.5')
    assert.equal(JSON.parse(localStorage.getItem('trace-pro-ai:preferences:unified')).language,lang)
  }
  get('#close').click()
  const stock=new Demo(()=>{}).library
  stock[0].profile.title='Traditional lever machine'
  stock[0].profile.author='Díaz'
  api.profiles=stock
  get('#library').click()
  await advance()
  for (const name of ['palanca tradicional','クラシックレバー','전통 레버','traditional lever','傳統槓桿','diaz']) {
    get('#search').value=name
    get('#search').dispatchEvent(new window.Event('input'))
    await advance()
    assert.equal(document.querySelectorAll('.profile-row').length,1,name)
    assert.match(get('.profile-row strong').textContent,/전통 레버/)
    assert.match(get('.profile-row .favorite').getAttribute('aria-label'),/전통 레버/)
  }
  assert.equal(stock[0].profile.title,'Traditional lever machine')
  assert.deepEqual(writes,[])
})

for (const [lang,start,stop] of [['es','Iniciar vapor','Parar extracción'],['ja','スチーム開始','抽出停止'],['ko','스팀 시작','추출 정지']]) {
  test(lang+' localizes the standby date, steam and stop controls',async t=>{
    const {get,machine,advance,writes}=await page(t,{language:lang,GHC:false})
    machine('sleeping')
    await advance()
    assert.equal(get('#standbyDate').textContent,new Date().toLocaleDateString(lang,{weekday:'long',month:'long',day:'numeric'}))
    machine('idle')
    await advance()
    get('[data-command=steam]').click()
    assert.ok(sheetButton(start))
    get('#close').click()
    machine('espresso',0,'pouring')
    await advance()
    assert.equal(get('#action').getAttribute('aria-label'),stop)
    assert.deepEqual(writes,[])
  })
}

for (const [language,save,notice,flow,help] of [
  ['es','Guardar ajustes','Se han guardado y verificado los ajustes de vapor.','Reducción de caudal','La parada por peso se configura por separado'],
  ['ja','設定を保存','スチームの設定を保存し、読み戻して確認しました。','流量低下','重量による自動停止はレシピの目標抽出量で別途設定します'],
  ['ko','설정 저장','스팀 설정을 저장하고 다시 읽어 확인했습니다.','유량 감소','무게 자동 정지는 레시피의 목표 추출량으로 따로 설정합니다']
]) {
  test(language+' shows contextual stage names, independent weight settings and complete save notices',async t=>{
    const workflow=new Demo(()=>{}).workflow
    workflow.context.targetYield=0
    Object.assign(workflow.profile.steps[2],{pump:'flow',flow:1})
    const {get,advance,writes}=await page(t,{language,GHC:false,endpoints:{workflow,'machine/state':{state:{state:'idle'}}}})
    const card=get('[data-phase="2"]')
    assert.equal(card.querySelector('.stage-name').textContent,flow)
    assert.ok(card.getAttribute('aria-label').includes(flow))
    get('#tune').click()
    get('#options').click()
    get('#options').click()
    assert.ok(get('#hint').textContent.includes(help),get('#hint').textContent)
    get('#cancel').click()
    get('[data-command=steam]').click()
    const temperature=get('#sheetBody input')
    temperature.value='145'
    temperature.dispatchEvent(new window.Event('input'))
    sheetButton(save).click()
    await advance()
    assert.ok(get('#hint').textContent.startsWith(notice),get('#hint').textContent)
    assert.deepEqual(writes,['workflow'])
  })
}

test('recap reflects the selected language after the deduction',async t=>{
  const ui=await page(t)
  ui.brew('one')
  await ui.advance()
  ui.get('#settings').click()
  const select=ui.get('select[name=language]')
  select.value='en'
  select.dispatchEvent(new window.Event('change'))
  ui.get('#close').click()
  ui.get('#recap').click()
  await tick()
  assert.match(ui.get('#sheetBody').textContent,/Stock updated/)
  assert.doesNotMatch(ui.get('#sheetBody').textContent,/已扣库存/)
})

test('unsaved edits survive forced closure for dispensing and can be discarded explicitly',async t=>{
  const ui=await page(t)
  ui.brew('one')
  await ui.advance()
  ui.get('#recap').click()
  await tick()
  ui.get('#sheetBody textarea').value='Peach'
  ui.machine('steam')
  assert.equal(ui.get('#sheet').open,false)
  ui.machine('idle')
  await tick()
  ui.get('#recap').click()
  await tick()
  assert.equal(ui.get('#sheetBody textarea').value,'Peach')
  ui.get('#close').click()
  ui.get('#discardForm button:last-child').click()
  ui.get('#recap').click()
  await tick()
  assert.equal(ui.get('#sheetBody textarea').value,'')
})

test('three successive shots retain prior deductions when the last one aborts',async t=>{
  const ui=await page(t)
  ui.brew('a')
  ui.brew('b')
  ui.brew('c')
  ui.emit('machine/shotState',{state:'finished',shotId:'c',decision:{kind:'abort',reason:'error'}})
  await ui.advance()
  assert.equal(ui.stock.weightRemaining,133)
  assert.match(ui.get('#recap').textContent,/核对库存/)
})

for (const type of ['cleaning','calibrate']) test(type+' without a saved record leaves no inventory warning on the next espresso',async t=>{
  const ui=await page(t)
  const workflow=structuredClone(ui.api.workflow)
  const special=structuredClone(workflow)
  special.profile.beverage_type=type
  ui.emit('app/events',{event:'workflow.updated',data:{workflow:special,revision:5}})
  ui.brew('service')
  delete ui.api['shots/service']
  ui.emit('app/events',{event:'workflow.updated',data:{workflow,revision:6}})
  for (const ms of [480,1250,3000,6000]) await ui.advance(ms)
  assert.equal(ui.get('#recap').hidden,true)
  ui.brew('next')
  await ui.advance()
  await ui.advance(45000)
  assert.equal(ui.stock.weightRemaining,150.5)
  assert.equal(ui.rings(),1)
  assert.doesNotMatch(ui.get('#recap').textContent,/核对库存/)
})

test('a prior shot reports a stock handover even after the next shot begins',async t=>{
  const ui=await page(t)
  ui.api['store/trace-pro/stock-device']={device:'other'}
  ui.brew('first')
  ui.brew('next')
  await ui.advance()
  assert.equal(ui.stock.weightRemaining,168)
  ui.get('#recap').click()
  assert.match(ui.get('#sheetBody').textContent,/另一台设备/)
  assert.match(ui.get('#sheetBody').textContent,/first/)
})

test('Pro follows live and replay control without changing layer readings, order, color or hidden choices',async t=>{
  const order=['inlet','temperature','goal','pressure','deviation','outlet']
  const preferences={order,hidden:['outlet'],colors:{inlet:'#2588cc'},threshold:1.5}
  const {get,api,emit,machine}=await page(t,{preferences})
  assert.equal(get('.numbers').classList.contains('standard'),false)
  const remote=structuredClone(api.workflow)
  remote.profile.steps[0].limiter={value:6,range:1}
  emit('app/events',{event:'workflow.updated',data:{workflow:remote,revision:1}})
  await tick()
  assert.equal(get('.numbers').dataset.control,'flow')
  assert.match(get('#controlLimit').textContent,/6 bar/)
  assert.equal(get('#deviationState').hidden,true)
  get('[data-phase="1"]').click()
  assert.equal(get('.numbers').dataset.control,'pressure')
  assert.equal(get('[data-read=target]').textContent,'9.00')
  assert.equal(get('#controlLimit').hidden,true)
  get('#cancel').click()
  machine('espresso',0,'preparingForShot')
  const sample=(i,phase,values)=>emit('machine/snapshot',{timestamp:new Date(1710000000400+i*100).toISOString(),
    state:{state:'espresso',substate:'pouring'},profileFrame:phase,pressure:8,flow:3,targetFlow:4,targetPressure:9,mixTemperature:92,...values})
  sample(0,0,{targetMixTemperature:91.5,pressure:5})
  await tick()
  assert.equal(get('#deviationState').textContent,'注意')
  assert.equal(get('#differenceUnit').textContent,'mL/s')
  assert.equal(get('#targetUnit').textContent,'mL/s')
  assert.match(get('#tempDelta').textContent,/Δ \+0.5/)
  assert.match(get('#mixTarget').textContent,/混水目标.*91.5/)
  assert.match(get('#recipeTemp').textContent,/配方设温.*93/)
  for (const key of ['inlet','temperature','outlet','weight']) {
    const button=get('[data-layer='+key+']')
    const before=button.querySelector('b').textContent
    button.click()
    assert.equal(button.getAttribute('aria-pressed'),'false')
    assert.equal(button.querySelector('b').textContent,before)
  }
  sample(1,0,{pressure:6})
  await tick()
  assert.equal(get('#deviationState').textContent,'压力上限')
  assert.equal(get('.deviation').classList.contains('flag'),false)
  sample(2,0,{flow:5})
  await tick()
  assert.equal(get('#deviationState').textContent,'注意')
  sample(3,0,{pressure:null})
  await tick()
  assert.equal(get('#deviationState').textContent,'注意')
  sample(4,0,{flow:3.5,pressure:5})
  await tick()
  assert.equal(get('#deviationState').textContent,'正常')
  sample(5,1,{})
  await tick()
  assert.ok(get('[data-phase="0"]').classList.contains('completed'))
  assert.ok(!get('[data-phase="1"]').classList.contains('completed'))
  assert.equal(get('.numbers').dataset.control,'pressure')
  assert.equal(get('#controlLimit').hidden,true)
  assert.equal(get('#deviationState').textContent,'正常')
  assert.equal(get('#targetUnit').textContent,'bar')
  assert.equal(get('#differenceUnit').textContent,'bar')
  assert.equal(get('#tempDelta').hidden,true)
  assert.doesNotMatch(get('.temperature').textContent,/Δ/)
  assert.match(get('#recipeTemp').textContent,/93/)
  sample(6,1,{pressure:6})
  await tick()
  assert.equal(get('#deviationState').textContent,'注意')
  get('#chart').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Home'}))
  assert.equal(get('.numbers').dataset.control,'flow')
  assert.ok(!get('[data-phase="0"]').classList.contains('completed'))
  assert.match(get('#tempDelta').textContent,/Δ \+0.5/)
  assert.equal(get('.numbers .outlet').hidden,true)
  assert.equal(get('.screen').style.getPropertyValue('--inlet'),'#2588cc')
  order.forEach((key,index)=>assert.equal(get('.numbers .'+key).style.order,String(index)))
})

test('idle mix temperature delta uses only a reported mix target and updates on target-only frames',async t=>{
  const {get,emit}=await page(t)
  assert.equal(get('#tempDelta').hidden,true)
  assert.match(get('.temperature .label').textContent,/混水/)
  for (const [i,targetMixTemperature] of [91,92.5,0,null].entries()) {
    emit('machine/snapshot',{timestamp:new Date(1710000000300+i*100).toISOString(),state:{state:'idle',substate:'idle'},
      pressure:1,flow:1,mixTemperature:92,targetMixTemperature})
    await tick()
    assert.equal(get('#tempDelta').hidden,!targetMixTemperature)
    assert.equal(get('#tempDelta').textContent,['Δ +1.0','Δ -0.5','',''][i])
  }
})

test('Pro labels planned targets and follows stage time and inlet readings through replay',async t=>{
  const {get,advance,brew}=await page(t)
  assert.ok(get('.numbers').classList.contains('standard'))
  const chart=get('#chart')
  chart.getBoundingClientRect=()=>({left:0,width:1200,height:380})
  get('#mode').click()
  assert.ok(chart.labels.includes('4 mL/s'))
  assert.ok(chart.labels.includes('9 bar'))
  const estimate=()=>get('[data-phase="0"] .estimate').textContent
  assert.equal(estimate(),'5 s')
  brew('pro')
  await advance()
  assert.equal(estimate(),'2.9 / 5 s')
  assert.equal(get('[data-phase="1"] .estimate').textContent,'15 s')
  get('#events [data-event=first]').click()
  const time=chart.getAttribute('aria-valuenow')
  assert.equal(estimate(),time+' / 5 s')
  assert.ok(chart.labels.includes(time+' s · 1.00 mL/s'))
  assert.ok(chart.getAttribute('aria-valuetext').includes('1.00 mL/s'))
  get('.numbers [data-layer=inlet]').click()
  assert.ok(chart.labels.includes(time+' s'))
  assert.ok(!chart.labels.includes(time+' s · 1.00 mL/s'))
  assert.ok(!chart.getAttribute('aria-valuetext').includes('mL/s'))
  chooseLayout(get,'classic')
  assert.equal(estimate(),'5 s')
  assert.equal(get('#cupPhase').textContent,get('[data-phase="0"] .stage-name').textContent)
  assert.equal(get('#cupStage').textContent,'01 / 03')
  chooseLayout(get,'simple')
  chooseLayout(get,'pro')
  assert.equal(estimate(),'2.9 / 5 s')
  get('#history').click()
  assert.equal(estimate(),'5 s')
})

test('Pro inspection uses recorded pressure and does not invent a missing reading',async t=>{
  const {get,emit,machine}=await page(t)
  const chart=get('#chart')
  chart.getBoundingClientRect=()=>({left:0,width:600,height:280})
  machine('espresso',0,'preparingForShot')
  for (const [i,pressure] of [null,8.74,9].entries()) {
    emit('machine/snapshot',{timestamp:new Date(1710000000400+i*100).toISOString(),state:{state:'espresso',substate:'pouring'},profileFrame:1,pressure,targetPressure:9,flow:2})
  }
  await tick()
  const press=key=>chart.dispatchEvent(new window.KeyboardEvent('keydown',{key}))
  assert.ok(chart.labels.includes('0.2 s'))
  press('Home')
  assert.ok(chart.labels.includes('0.0 s'))
  assert.ok(!chart.labels.includes('0.2 s'))
  press('ArrowRight')
  assert.ok(chart.labels.includes('0.1 s · 8.74 bar'))
  assert.equal(get('#phaseStatus').textContent,'实时')
  assert.equal(get('[data-read=time]').textContent,'0.2')
  assert.equal(get('#action').disabled,false)
})

test('dragging a Pro node reports both draft changes and clears its tip on release',async t=>{
  const {get,writes}=await page(t)
  get('#chart').getBoundingClientRect=()=>({left:0,width:800,height:300})
  get('#tune').click()
  const input=get('#value-goal')
  input.value='4.05'
  input.dispatchEvent(new window.Event('input',{bubbles:true}))
  const node=get('[data-node="0"]')
  const pointer={target:node,pointerId:1,button:0,clientX:0,clientY:0,preventDefault(){}}
  const handles=get('#handles')
  handles.onpointerdown(pointer)
  handles.onpointermove({...pointer,clientX:30,clientY:-20})
  await tick()
  const change=Number(input.value)-4.05
  assert.ok(get('#nodeTip').textContent.includes('+'+change.toFixed(2)+' mL/s'))
  assert.match(get('#nodeTip').textContent,/[+][0-9.]+ s/)
  handles.onpointermove({...pointer,clientX:-40})
  await tick()
  assert.match(get('#nodeTip').textContent,/−[0-9.]+ s/)
  assert.doesNotMatch(get('#nodeTip').textContent,/[+−][0-9.]+ mL\/s/)
  node.dispatchEvent(Object.assign(new window.Event('pointerup',{bubbles:true}),{pointerId:1}))
  assert.equal(get('#nodeTip').hidden,true)
  assert.deepEqual(writes,[])
})

async function pourNearGoal({emit,machine}) {
  emit('machine/shotState',{state:'pouring',shotId:'live',scaleConnected:true})
  machine('espresso',120,'preparingForShot')
  for (let i=0;i<=124;i++) machine('espresso',120+Math.max(0,i-10)*.3,'pouring',3)
  await tick()
}

test('stage chart expansion is reversible and preserves live stop and replay controls',async t=>{
  const ui=await page(t)
  const {get,writes}=ui
  const zoom=get('#enlarge')
  get('#tune').click()
  assert.equal(get('#shortcuts').hidden,true)
  get('#cancel').click()
  assert.equal(get('#shortcuts').hidden,false)
  await pourNearGoal(ui)
  get('#tune').click()
  assert.equal(get('#shortcuts').hidden,true)
  assert.equal(zoom.hidden,false)
  assert.equal(zoom.getAttribute('aria-controls'),get('#plot').id)
  assert.equal(zoom.getAttribute('aria-expanded'),'false')
  zoom.click()
  assert.equal(zoom.getAttribute('aria-expanded'),'true')
  assert.ok(get('.screen.editing.enlarged'))
  assert.ok(get('#action.stop:enabled'))
  get('#cancel').click()
  assert.equal(zoom.hidden,true)
  assert.equal(zoom.getAttribute('aria-expanded'),'false')
  assert.equal(get('.screen.enlarged'),null)
  assert.equal(get('#shortcuts').hidden,false)
  get('#events [data-event=first]').click()
  assert.equal(get('#returnLive').hidden,false)
  assert.ok(get('#action.stop:enabled'))
  assert.deepEqual(writes,[])
})

test('Pro chart focus works from idle through a live replay and restores the shot controls',async t=>{
  const ui=await page(t)
  const {get,writes}=ui
  const zoom=get('#chartFocus')
  assert.equal(zoom.hidden,false)
  assert.equal(zoom.getAttribute('aria-controls'),'plot')
  const chart=get('#chart')
  chart.getBoundingClientRect=()=>({left:0,width:960,height:360})
  zoom.click()
  assert.equal(zoom.getAttribute('aria-expanded'),'true')
  assert.ok(get('.screen.chart-focus'))
  await pourNearGoal(ui)
  assert.ok(get('.screen.chart-focus.brewing'))
  assert.ok(get('.top .status-time'))
  assert.ok(get('#action.stop:enabled'))
  chart.onpointerdown({button:0,pointerId:1,clientX:150})
  chart.dispatchEvent(Object.assign(new window.Event('pointerup'),{pointerId:1}))
  assert.equal(get('#returnLive').hidden,false)
  get('#returnLive').click()
  assert.ok(get('#action.stop:enabled'))
  zoom.click()
  assert.ok(get('.top .telemetry #milestones'))
  assert.equal(zoom.getAttribute('aria-expanded'),'false')
  ui.machine('idle',154.2)
  ui.emit('machine/shotState',{state:'finished',shotId:'live'})
  await tick()
  const first=get('#shortcuts.unbound .stage-times #events [data-event=first]')
  assert.ok(first)
  first.click()
  assert.ok(get('.screen.inspecting'))
  zoom.click()
  assert.equal(get('#history').hidden,false)
  window.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'}))
  assert.equal(zoom.getAttribute('aria-expanded'),'false')
  assert.equal(get('#events [data-event=first]'),first)
  get('#history').click()
  chooseLayout(get,'daybreak')
  assert.equal(get('#dayShelf .stage-times'),null)
  assert.equal(get('#dayShelf .replay-bar'),null)
  chooseLayout(get,'classic')
  assert.equal(zoom.hidden,true)
  assert.ok(get('.extraction > #milestones'))
  assert.deepEqual(writes,[])
})

test('compact Pro shares the replay toolbar without losing events or device readings',async t=>{
  const ui=await page(t,{matches:query=>!query.includes('900px') && !query.includes('1100px')})
  const {get}=ui
  const devices=get('#workbar #devices')
  assert.ok(devices)
  await pourNearGoal(ui)
  const first=get('.top #events [data-event=first]')
  assert.ok(first)
  assert.equal(get('.support #devices'),devices)
  ui.machine('idle',154.2)
  ui.emit('machine/shotState',{state:'finished',shotId:'live'})
  await tick()
  assert.equal(get('#shortcuts .stage-times #events [data-event=first]'),first)
  assert.equal(get('.support #devices'),devices)
  first.click()
  assert.ok(get('.screen.inspecting'))
  get('#chartFocus').click()
  assert.equal(get('.workflow .stage-times #events [data-event=first]'),first)
  assert.ok(get('.workflow #history:not([hidden])'))
  get('#chartFocus').click()
  get('#history').click()
  get('#tune').click()
  assert.ok(get('.workflow .stage-times #enlarge'))
  assert.equal(get('#workbar #devices'),devices)
  assert.ok(get('.extraction > #milestones'))
  assert.deepEqual(ui.writes,[])
})

test('Pro keeps pinned slots usable and returns the replay header when switching layouts',async t=>{
  const pins=[{id:'pinned',title:'House'},null,null,null,null]
  const {get,brew,advance}=await page(t,{storage:{'trace-pro-ai:library':JSON.stringify({pins})}})
  brew('one')
  await advance()
  assert.ok(get('.workflow .stage-times #milestones'))
  assert.ok(get('#shortcuts #slots [data-slot="0"]'))
  assert.equal(get('#shortcuts.replay-bar'),null)
  chooseLayout(get,'classic')
  assert.ok(get('.extraction > #milestones'))
  assert.ok(get('.workflow .stage-times #history'))
})

test('Pro releases the shared replay row when Daybreak takes over a finished shot',async t=>{
  const {get,brew,advance}=await page(t)
  brew('one')
  await advance()
  assert.ok(get('#shortcuts.replay-bar'))
  chooseLayout(get,'daybreak')
  assert.equal(get('#shortcuts .stage-times'),null)
  assert.equal(get('#shortcuts.replay-bar'),null)
  chooseLayout(get,'pro')
  assert.ok(get('#shortcuts.replay-bar #history'))
})

test('Pro automatic focus can be relaxed for one shot without changing preferences',async t=>{
  const ui=await page(t,{preferences:{focus:true}})
  const {get,machine,emit}=ui
  await pourNearGoal(ui)
  const zoom=get('#chartFocus')
  assert.equal(zoom.getAttribute('aria-expanded'),'true')
  zoom.click()
  assert.equal(get('.screen.focused'),null)
  assert.ok(get('.top .telemetry #milestones'))
  assert.ok(get('#action.stop:enabled'))
  machine('idle',154.2)
  emit('machine/shotState',{state:'finished',shotId:'live'})
  await tick()
  assert.equal(zoom.getAttribute('aria-expanded'),'false')
  await pourNearGoal(ui)
  assert.ok(get('.screen.focused'))
  assert.equal(zoom.getAttribute('aria-expanded'),'true')
})

test('Pro chart focus yields to the independent stage editor zoom',async t=>{
  const {get}=await page(t)
  get('#chartFocus').click()
  get('#tune').click()
  assert.equal(get('#chartFocus').hidden,true)
  assert.equal(get('.screen.chart-focus'),null)
  assert.equal(get('#enlarge').hidden,false)
  get('#cancel').click()
  assert.equal(get('#chartFocus').getAttribute('aria-expanded'),'false')
})

test('wide live header keeps the same milestones through editing, replay and layout changes',async t=>{
  const ui=await page(t)
  const {get,writes}=ui
  const milestones=get('#milestones')
  const status=get('.status-time')
  await pourNearGoal(ui)
  assert.equal(get('.telemetry #milestones'),milestones)
  assert.equal(get('.telemetry .status-time'),status)
  const first=get('#events [data-event=first]')
  get('#tune').click()
  assert.equal(get('.top .status-time'),status)
  assert.equal(milestones.hidden,true)
  assert.equal(get('#action').disabled,false)
  get('#cancel').click()
  assert.equal(get('.telemetry #milestones'),milestones)
  first.click()
  assert.equal(get('#returnLive').hidden,false)
  assert.equal(get('#phaseStatus').textContent,'实时')
  get('#returnLive').click()
  assert.equal(get('#layout').hidden,true)
  ui.machine('idle',154.2)
  ui.emit('machine/shotState',{state:'finished',shotId:'live'})
  await tick()
  chooseLayout(get,'classic')
  assert.equal(get('.extraction #milestones'),milestones)
  assert.equal(get('.top .status-time'),status)
  assert.equal(get('#events [data-event=first]'),first)
  ui.machine('espresso',0,'preparingForShot')
  ui.machine('espresso',0,'pouring')
  await tick()
  assert.equal(get('#cupPhase').textContent,get('#phaseStatus').textContent)
  assert.equal(get('.cup-header').hidden,false)
  assert.deepEqual(writes,[])
})

test('Classic shares the live reference row with milestones and restores them after the shot',async t=>{
  const {history}=sampleHistory()
  const ui=await page(t,{history,preferences:{layout:'classic'},storage:{'trace-pro-ai:reference':'previous'}})
  const {get,advance}=ui
  await advance()
  const milestones=get('.extraction #milestones')
  assert.equal(get('#ghost').hidden,false)
  await pourNearGoal(ui)
  assert.equal(get('#shortcuts #milestones'),milestones)
  assert.equal(get('#shortcuts').hidden,false)
  assert.ok(get('.top .status-time'))
  const first=get('#events [data-event=first]')
  first.click()
  assert.equal(get('#returnLive').hidden,false)
  get('#returnLive').click()
  ui.machine('idle',154.2)
  ui.emit('machine/shotState',{state:'finished',shotId:'live'})
  await tick()
  assert.equal(get('.extraction #milestones'),milestones)
  assert.equal(get('#events [data-event=first]'),first)
})

test('Daybreak renders the current recipe, live net readings, replay and a separate next-shot draft',async t=>{
  const ui=await page(t,{preferences:{layout:'daybreak'},GHC:false})
  const {get,api,emit,writes}=ui
  const workflow=structuredClone(api.workflow)
  workflow.context.targetDoseWeight=19
  workflow.context.targetYield=38
  workflow.profile.steps[0].temperature=94
  workflow.profile.steps[0].seconds=6
  workflow.profile.title='My own profile'
  emit('app/events',{event:'workflow.updated',data:{workflow,revision:2}})
  await tick()
  assert.equal(get('.screen').dataset.daybreak,'idle')
  assert.equal(get('#profileName').textContent,'My own profile')
  assert.deepEqual([...document.querySelectorAll('#dayRecipe b')].map(x=>x.textContent),['19.0','38.0','94','27'])
  get('#action').click()
  assert.equal(get('#sheet').dataset.type,'start')
  get('#decline').click()
  await pourNearGoal(ui)
  assert.equal(get('.screen').dataset.daybreak,'live')
  assert.equal(get('#dayPercent').textContent,'90%')
  assert.equal(get('#dayRatio').textContent,'1:1.80')
  assert.equal(get('#tune').getAttribute('aria-label'),'下杯调压')
  get('#dayReplay').click()
  assert.equal(get('#returnLive').hidden,false)
  assert.equal(get('[data-read=weight]').textContent,'34.2')
  assert.equal(get('#dayPercent').textContent,'90%')
  get('#tune').click()
  assert.ok(get('.editing[data-layout=pro]'))
  assert.ok(get('#action.stop:enabled'))
  get('#recipe').click()
  editNumber(get,'weight',42)
  assert.equal(get('#save').disabled,true)
  get('#cancel').click()
  assert.equal(get('.screen').dataset.daybreak,'live')
  assert.equal(get('#dayPercent').textContent,'90%')
  assert.match(get('#yield').textContent,/38 g/)
  assert.match(get('#brewText').textContent,/42 g/)
  emit('scale/snapshot',{status:'disconnected'})
  await tick()
  assert.equal(get('#dayPercent').textContent,'')
  assert.equal(get('#dayRatio').textContent,'—')
  assert.match(get('#stopStatus').textContent,/手动停止/)
  assert.ok(get('#action.stop:enabled'))
  assert.deepEqual(writes,[])
})

for (const matched of [false,true]) test('Daybreak gates saved status and feedback on the completed shot ID, match='+matched,async t=>{
  const {get,api,brew,advance,writes}=await page(t,{preferences:{layout:'daybreak',autoStock:false},GHC:false})
  brew('morning')
  await tick()
  assert.equal(get('.screen').dataset.daybreak,'done')
  assert.equal(get('#daySaved').hidden,true)
  assert.equal(get('#dayFeedback').hidden,true)
  assert.equal(get('#dayMass').textContent,'5.7')
  if (!matched) api['shots/morning'].id='different'
  await advance()
  assert.equal(get('#daySaved').hidden,!matched)
  assert.equal(get('#dayFeedback').hidden,!matched)
  get('#dayFeedback button').click()
  await tick()
  assert.equal(get('#sheet').open,matched)
  assert.deepEqual(writes,[])
  if (matched) {
    assert.equal(get('#dayResultRatio').textContent,'1:0.33')
    assert.equal(get('#sheetBody textarea').value,'满意，想复现')
    sheetButton('保存评分与笔记').click()
    await advance()
    assert.deepEqual(writes,['shots/morning'])
    get('#close').click()
  }
  get('#dayReplay').click()
  assert.equal(get('.screen').dataset.layout,'pro')
  get('#history').click()
  assert.equal(get('.screen').dataset.daybreak,'done')
  get('#action').click()
  assert.equal(get('#sheet').dataset.type,'start')
  get('#decline').click()
  get('#history').click()
  assert.equal(get('.screen').dataset.daybreak,'idle')
})

test('Daybreak ends the chart gesture when scrubbing back to the summary',async t=>{
  const {get,brew,advance,writes}=await page(t,{preferences:{layout:'daybreak',autoStock:false}})
  brew('scrub')
  await advance()
  const chart=get('#chart')
  chart.getBoundingClientRect=()=>({left:0,width:960,height:360})
  get('#dayReplay').click()
  chart.onpointerdown({button:0,pointerId:1,clientX:0})
  chart.onpointermove({pointerId:1,clientX:960})
  await tick()
  assert.equal(get('.screen').dataset.daybreak,'done')
  chart.onpointermove({pointerId:1,clientX:600})
  get('#dayReplay').click()
  chart.onpointerdown({button:0,pointerId:2,clientX:0})
  await tick()
  assert.equal(chart.getAttribute('aria-valuenow'),'0')
  assert.deepEqual(writes,[])
})

test('a late failure in the saved shot returns Daybreak to the trace with the actual stop reason',async t=>{
  const {get,api,brew,advance,writes}=await page(t,{preferences:{layout:'daybreak',autoStock:false}})
  brew('late-error')
  api['shots/late-error'].stopReason='error'
  await advance()
  assert.equal(get('.screen').dataset.layout,'pro')
  assert.match(get('#hint').textContent,/机器报错/)
  assert.equal(get('#dayFeedback').hidden,true)
  assert.equal(get('#daySaved').hidden,true)
  assert.deepEqual(writes,[])
})

test('Daybreak accepts a matching record that arrives before machine idle only after completion',async t=>{
  const {get,machine,emit,api,advance,writes}=await page(t,{preferences:{layout:'daybreak',autoStock:false}})
  const shot=state=>emit('machine/shotState',{event:'state',state,shotId:'early'})
  shot('preheating')
  machine('espresso',0,'preparingForShot')
  for (let i=0;i<30;i++) machine('espresso',Math.max(i-10,0)*.3,'pouring')
  api['shots/early']={id:'early',workflow:api.workflow,annotations:{actualDoseWeight:17.5,actualYield:5.7}}
  shot('finished')
  await advance()
  assert.equal(get('.screen').dataset.daybreak,'live')
  assert.equal(get('#dayFeedback').hidden,true)
  assert.ok(get('#action.stop:enabled'))
  machine('idle',5.7)
  await advance()
  assert.equal(get('#daySaved').hidden,false)
  assert.equal(get('#dayFeedback').hidden,false)
  assert.equal(get('#dayResultRatio').textContent,'1:0.33')
  assert.deepEqual(writes,[])
})

test('Daybreak respects disabled automatic replay and never fabricates a target',async t=>{
  const {get,api,brew,emit,advance}=await page(t,{preferences:{layout:'daybreak',review:false}})
  api.workflow.context.targetYield=0
  emit('app/events',{event:'workflow.updated',data:{workflow:api.workflow,revision:2}})
  brew('free')
  await advance()
  assert.equal(get('.screen').dataset.daybreak,'idle')
  assert.match(get('#dayRecipe').textContent,/不限重/)
  get('#history').click()
  assert.equal(get('.screen').dataset.daybreak,'done')
  assert.equal(get('#dayDelta').textContent,'—')
})

test('Daybreak uses the common editor for pending changes and preserves the choice across a language change',async t=>{
  const {get,writes}=await page(t,{preferences:{layout:'daybreak'}})
  get('#dayRecipe').click()
  assert.ok(get('.editing[data-layout=pro]'))
  editNumber(get,'weight',41)
  get('#cancel').click()
  assert.equal(get('#compare').hidden,false)
  assert.equal(get('.screen').dataset.layout,'pro')
  get('#settings').click()
  const lang=get('select[name=language]')
  lang.value='en'
  lang.dispatchEvent(new window.Event('change'))
  get('#close').click()
  assert.equal(get('#layout').textContent,'Daybreak')
  assert.equal(get('#tune span').textContent,'Edit')
  assert.deepEqual(writes,[])
})

test('Daybreak keeps the full profile title, water and pinned slots across layout changes',async t=>{
  const title='Custom house espresso · 低流量'
  const pins=[{id:'pinned',title},null,null,null,null]
  const {get,api,emit,writes}=await page(t,{storage:{'trace-pro-ai:library':JSON.stringify({pins})}})
  api.workflow.profile.title=title
  emit('app/events',{event:'workflow.updated',data:{workflow:api.workflow,revision:2}})
  await tick()
  const water=get('#waterLevel')
  const slot=get('[data-slot="0"]')
  for (const layout of ['daybreak','simple','daybreak','classic','daybreak','pro']) {
    chooseLayout(get,layout)
    assert.equal(get('#waterLevel'),water)
    assert.equal(get('[data-slot="0"]'),slot)
    assert.equal(get('#profileName').textContent,title)
    if (layout==='daybreak') {
      assert.equal(get('#dayHead #waterLevel'),water)
      assert.equal(get('#dayShelf [data-slot="0"]').textContent,title)
      assert.equal(get('#dayName').textContent,'Custom house espresso')
      assert.equal(get('#daySeal').textContent,'低流量')
    } else assert.ok(get('.top #profileName'))
  }
  assert.deepEqual(writes,[])
})

for (const layout of ['pro','classic','simple','daybreak']) test(layout+' keeps live net yield and Stop while replaying first drop',async t=>{
  const ui=await page(t,{preferences:{layout}})
  const {get,machine}=ui
  await pourNearGoal(ui)
  const first=get('#events [data-event=first]')
  first.click()
  assert.equal(get('#chart').getAttribute('aria-valuenow'),first.dataset.time)
  assert.equal(get('.foot #massLabel').textContent,'实时液重')
  assert.equal(get('.foot [data-read=weight]').textContent,'34.2')
  assert.equal(get('#remaining').textContent,'还差 1.8 g')
  assert.equal(get('#remaining').hidden,false)
  assert.match(get('#yield').textContent,/36 g/)
  assert.equal(get('.summary .scale').hidden,false)
  assert.ok(Math.abs(parseFloat(get('#weightBar').style.transform.slice(7))-.95)<1e-6)
  assert.equal(get('#stopStatus').hidden,true)
  const back=get('.dock #returnLive')
  assert.equal(back.hidden,false)
  assert.equal(back.textContent,'仍在萃取 · 返回实时')
  machine('espresso',155.1,'pouring',3)
  await tick()
  assert.equal(get('#chart').getAttribute('aria-valuenow'),first.dataset.time)
  assert.equal(get('[data-read=weight]').textContent,'35.1')
  assert.equal(get('#remaining').textContent,'还差 0.9 g')
  if (layout==='classic') {
    assert.equal(get('#cupMassLabel').textContent,'回看液重')
    assert.equal(get('#cupMass').textContent,'0.3')
  }
  assert.equal(get('#action').disabled,false)
  back.click()
  assert.equal(get('#chart').getAttribute('aria-valuenow'),get('#chart').getAttribute('aria-valuemax'))
  assert.equal(get('.screen').dataset.layout,layout)
  assert.equal(back.hidden,true)
  if (layout==='classic') assert.equal(get('#cupMass').textContent,'35.1')
})

for (const loss of ['disconnect','timeout','shot event','offline state']) test('live replay drops stale progress on scale '+loss,async t=>{
  const ui=await page(t,{preferences:{layout:'classic'}})
  const {get,emit,machine}=ui
  await pourNearGoal(ui)
  get('#events [data-event=first]').click()
  if (loss==='disconnect') emit('scale/snapshot',{status:'disconnected'})
  if (loss==='timeout') for (let i=0;i<16;i++) machine('espresso',null,'pouring')
  if (loss==='shot event') emit('machine/shotState',{state:'pouring',shotId:'live',scaleLost:true})
  if (loss==='offline state') emit('machine/shotState',{state:'pouring',shotId:'live',scaleConnected:false})
  await tick()
  assert.equal(get('#cupMass').textContent,'0.3')
  assert.equal(get('[data-read=weight]').textContent,'—')
  assert.equal(get('#remaining').textContent,'秤无数据')
  assert.equal(get('#weightBar').style.transform,'scaleX(0)')
  assert.equal(get('.summary .scale').hidden,true)
  assert.match(get('.foot #stopStatus').textContent,/秤数据中断.*手动停止/)
  assert.equal(get('#stopStatus').hidden,false)
  assert.equal(get('#returnLive').hidden,false)
  assert.equal(get('#action').disabled,false)
  get('#returnLive').click()
  assert.equal(get('#stopStatus').hidden,false)
  assert.equal(get('#remaining').textContent,'秤无数据')
  emit('machine/shotState',{state:'pouring',shotId:'live',scaleConnected:true,scaleLost:true})
  machine('espresso',154.5,'pouring',3)
  await tick()
  assert.equal(get('[data-read=weight]').textContent,'34.5')
  assert.equal(get('#remaining').textContent,'还差 1.5 g')
  assert.match(get('#stopStatus').textContent,/手动停止/)
  assert.equal(get('.summary .scale').hidden,true)
})

test('dragging the live plot keeps current progress and exposes a touch return in focus mode',async t=>{
  const ui=await page(t,{preferences:{focus:true}})
  const {get}=ui
  const chart=get('#chart')
  chart.getBoundingClientRect=()=>({left:0,width:960,height:360})
  await pourNearGoal(ui)
  chart.onpointerdown({button:0,pointerId:1,clientX:150})
  chart.onpointermove({pointerId:1,clientX:0})
  chart.dispatchEvent(Object.assign(new window.Event('pointerup'),{pointerId:1}))
  assert.ok(get('.screen.focused.inspecting'))
  assert.equal(chart.getAttribute('aria-valuenow'),'0')
  assert.equal(get('#remaining').textContent,'还差 1.8 g')
  assert.equal(get('.dock #returnLive').hidden,false)
  get('#returnLive').click()
  assert.equal(get('.screen.inspecting'),null)
  assert.equal(get('#action').disabled,false)
})

test('an external start keeps the running goal separate from both open and collapsed next-shot edits',async t=>{
  const {get,machine,emit,writes}=await page(t,{preferences:{layout:'simple'}})
  get('#recipe').click()
  editNumber(get,'weight',42)
  machine('espresso',0,'preparingForShot')
  for (let i=0;i<=143;i++) machine('espresso',i*.2,'pouring')
  await tick()
  assert.equal(get('#save').disabled,true)
  assert.equal(get('#restore').disabled,true)
  assert.match(get('#hint').textContent,/跟踪本杯/)
  for (const layout of ['pro','simple']) {
    assert.equal(get('.screen').dataset.layout,layout)
    assert.equal(get('#planLabel').textContent,'下杯草稿')
    assert.match(get('#brewText').textContent,/18 g → 42 g/)
    assert.equal(get('.foot #massLabel').textContent,'本杯萃取中')
    assert.equal(get('.foot [data-read=weight]').textContent,'28.6')
    assert.equal(get('.summary #yield').textContent,'本杯目标 36 g')
    assert.equal(get('#remaining').textContent,'还差 7.4 g')
    assert.equal(get('#remaining').hidden,false)
    assert.equal(get('#action').disabled,false)
    if (layout==='pro') {
      emit('machine/shotState',{state:'pouring',shotId:'live'})
      await tick()
      assert.equal(get('.summary .scale').hidden,false)
      get('#cancel').click()
    }
  }
  assert.deepEqual(writes,[])
})

for (const layout of ['pro','daybreak']) test(layout+' manual weight stop and pending stop are visible by Stop until the idle frame',async t=>{
  const ui=await page(t,{preferences:{layout}})
  const {get,emit,api,writes,advance,machine}=ui
  const workflow=structuredClone(api.workflow)
  workflow.context.targetYield=0
  emit('app/events',{event:'workflow.updated',data:{workflow,revision:2}})
  await pourNearGoal(ui)
  const status=get('.foot #stopStatus')
  assert.match(status.textContent,/按重停机关闭.*手动停止/)
  assert.equal(get('.summary .scale').hidden,true)
  assert.equal(get('#action').disabled,false)
  api['machine/state/idle']={}
  get('#action').click()
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
  assert.equal(get('#action').disabled,true)
  assert.match(status.textContent,/等待停机确认/)
  assert.equal(get('.summary .scale').hidden,true)
  if (layout==='daybreak') assert.equal(get('#dayPercent').textContent,'')
  machine('idle',34.2)
  await tick()
  assert.equal(status.hidden,true)
})

test('an unconfirmed Stop keeps progress hidden and allows retry even while editing',async t=>{
  const ui=await page(t)
  const {get,advance,api,writes}=ui
  await pourNearGoal(ui)
  const request=globalThis.fetch
  const mock=t.mock.method(globalThis,'fetch',async(url,options)=>url.pathname==='/api/v1/machine/state/idle'
    ? new Response('{}',{status:503}) : request(url,options))
  get('#action').click()
  await advance()
  get('#recipe').click()
  assert.match(get('#stopStatus').textContent,/停机未确认/)
  assert.equal(get('.summary .scale').hidden,true)
  assert.equal(get('#action').disabled,false)
  mock.mock.restore()
  api['machine/state/idle']={}
  get('#action').click()
  await advance()
  assert.deepEqual(writes,['machine/state/idle'])
  assert.match(get('#stopStatus').textContent,/等待停机确认/)
})

test('the next tracked shot clears the preceding stop decision and scale warning',async t=>{
  const ui=await page(t)
  const {get,emit,machine}=ui
  await pourNearGoal(ui)
  emit('scale/snapshot',{status:'disconnected'})
  emit('machine/shotState',{state:'stopping',shotId:'live',decision:{kind:'stop',reason:'targetWeight'}})
  machine('idle',155)
  emit('machine/shotState',{state:'preheating',shotId:'next'})
  machine('espresso',0,'preparingForShot')
  machine('espresso',0,'pouring')
  await tick()
  assert.equal(get('#stopStatus').hidden,true)
  assert.equal(get('.summary .scale').hidden,false)
  assert.equal(get('#remaining').textContent,'还差 36.0 g')
})

test('demo stays labeled in focus mode and draft help follows custom colors',async t=>{
  const colors={draft:'#adff7a',weight:'#5089fe'}
  const {get,emit,advance}=await page(t,{preferences:{focus:true,colors}})
  assert.equal(get('#demoBadge').hidden,true)
  emit('devices',{devices:[]})
  await tick()
  get('#demo').click()
  get('#confirm').click()
  await advance()
  assert.equal(get('.demoing .top #demoBadge').textContent,'演示')
  assert.equal(get('#demoBadge').hidden,false)
  get('#tune').click()
  assert.match(get('#hint').textContent,/带节点的曲线为下杯草稿/)
  assert.doesNotMatch(get('#hint').textContent,/紫色/)
  get('#cancel').click()
  get('#action').click()
  get('#confirm').click()
  await advance()
  const screen=get('.screen.demoing.focused')
  assert.equal(screen.style.getPropertyValue('--draft'),colors.draft)
  assert.equal(screen.style.getPropertyValue('--weight'),colors.weight)
  assert.equal(get('#demoBadge').hidden,false)
  assert.equal(get('#demoBadge').closest('#shortcuts'),null)
  assert.equal(get('#shortcuts').hidden,true)
})

test('Classic pairs the recipe limits with an empty glass, then tracks the selected sample',async t=>{
  const {get,machine,advance}=await page(t)
  chooseLayout(get,'classic')
  machine('idle',120)
  await advance()
  assert.equal(get('#cupTimeLabel').textContent,'最长')
  assert.equal(get('#cupTime').textContent,'26')
  assert.equal(get('#cupMassLabel').textContent,'目标液重')
  assert.equal(get('#cupGoal').textContent,'36')
  assert.match(get('#cupRatio').textContent,/1:2[.]00/)
  assert.equal(get('#cupMass').hidden,true)
  assert.equal(get('#cupPercent').textContent,'')
  assert.equal(get('[data-read=weight]').textContent,'120.0')
  machine('espresso',120,'preparingForShot')
  for(let i=0;i<=100;i++) machine('espresso',120+Math.max(0,i-10)*.36,'pouring',3.6)
  await tick()
  assert.equal(get('#cupTimeLabel').textContent,'时间')
  assert.equal(get('#cupTime').textContent,'10.0')
  assert.equal(get('#cupMassLabel').textContent,'液重')
  assert.equal(get('#cupGoal').hidden,true)
  assert.equal(get('#cupMass').hidden,false)
  assert.match(get('#cup').getAttribute('aria-label'),/目标液重 36 g/)
  assert.match(get('#cup').getAttribute('aria-label'),/10[.]0 s.*32[.]4 g.*90%/)
  get('#events [data-event=first]').click()
  assert.equal(get('#cupTime').textContent,get('#chart').getAttribute('aria-valuenow'))
  assert.equal(get('#cupMassLabel').textContent,'回看液重')
  assert.equal(get('[data-read=time]').textContent,'10.0')
  assert.equal(get('#action').disabled,false)
  get('#returnLive').click()
  assert.equal(get('#cupTime').textContent,'10.0')
  get('#cup').click()
  get('#tune').click()
  assert.equal(get('.screen').dataset.layout,'pro')
  get('#cancel').click()
  assert.equal(get('.screen').dataset.layout,'classic')
  assert.equal(get('#cup').getAttribute('aria-pressed'),'false')
})

test('Classic fits long recipe limits and keeps the scale distinct when stop by weight is off',async t=>{
  const {get,emit,api,machine,advance}=await page(t,{language:'en'})
  const workflow=structuredClone(api.workflow)
  workflow.profile.steps=Array.from({length:10},()=>({...workflow.profile.steps[0],seconds:125.5}))
  workflow.context.targetYield=0
  emit('app/events',{event:'workflow.updated',data:{workflow,revision:2}})
  chooseLayout(get,'classic')
  machine('idle',83)
  await advance()
  assert.equal(get('#cupTime').textContent,'1255')
  assert.equal(get('#cupMassLabel').textContent,'Yield')
  assert.equal(get('#cupMass').textContent,'—')
  assert.equal(get('#cupMass').hidden,false)
  assert.equal(get('#cupPercent').textContent,'')
  assert.equal(get('#cupRatio').textContent,'')
  assert.equal(get('[data-read=weight]').textContent,'83.0')
  workflow.profile.steps[0].seconds=125.8
  emit('app/events',{event:'workflow.updated',data:{workflow,revision:3}})
  await advance()
  assert.equal(get('#cupTime').textContent,'1255.3')
  assert.ok(parseFloat(get('#cupTime').style.getPropertyValue('--fit'))<1)
})

test('Classic follows net yield, stays beside the replay chart and clears on next-shot preview',async t=>{
  const {get,brew,advance,machine}=await page(t)
  chooseLayout(get,'classic')
  machine('idle',120)
  await tick()
  const cup=get('#cup')
  assert.equal(get('#weightBar').style.transform,'scaleX(0)')
  assert.equal(get('#cupMass').textContent,'—')
  cup.click()
  assert.equal(cup.getAttribute('aria-pressed'),'true')
  window.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'}))
  assert.equal(cup.getAttribute('aria-pressed'),'false')
  brew('one')
  await advance()
  assert.equal(get('#cupMass').textContent,'5.7')
  assert.equal(get('#cupPercent').textContent,'15%')
  assert.equal(get('#cupTime').textContent,'2.9')
  assert.match(get('#cupRatio').textContent,/1:0[.]32/)
  assert.equal(get('#remaining').textContent,'还差 30.3 g')
  get('#events [data-event=first]').click()
  assert.equal(get('.screen').dataset.layout,'classic')
  assert.equal(get('#cupMass').textContent,'0.3')
  assert.equal(get('#cupMass').textContent,get('[data-read=weight]').textContent)
  assert.equal(get('#events [data-event=first]').getAttribute('aria-pressed'),'true')
  get('#chart').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Home'}))
  assert.equal(get('#cupMass').textContent,'0.0')
  assert.equal(get('#cupTime').textContent,'0.0')
  get('#history').click()
  assert.equal(get('#cupMass').textContent,'5.7')
  get('#history').click()
  assert.equal(get('#cupMass').textContent,'—')
  assert.equal(get('#cupTime').textContent,'26')
  assert.equal(get('#cupGoal').hidden,false)
  assert.equal(get('#cupPercent').textContent,'')
})

for (const language of ['zh','en']) for (const layout of ['pro','classic','simple','daybreak']) test(layout+' online scale waits for net yield during preparation in '+language,async t=>{
  const {get,machine}=await page(t,{language,preferences:{layout}})
  const waiting=language==='zh'?'等待出液':'Awaiting flow'
  machine('idle',120)
  await tick()
  assert.equal(get('[data-read=weight]').textContent,'120.0')
  machine('espresso',120,'preparingForShot')
  await tick()
  assert.equal(get('.screen').dataset.layout,layout)
  assert.equal(get('#remaining').textContent,waiting)
  assert.equal(get('[data-read=weight]').textContent,'—')
  assert.equal(get('#weightBar').style.transform,'scaleX(0)')
  if (layout==='classic') assert.equal(get('#cupMass').textContent,'—')
  machine('espresso',120,'pouring')
  await tick()
  assert.equal(get('#remaining').textContent,waiting)
  for(let i=0;i<5;i++) machine('espresso',120,'pouring')
  await tick()
  assert.equal(get('[data-read=weight]').textContent,'0.0')
  assert.equal(get('#remaining').textContent,language==='zh'?'还差 36.0 g':'Left 36.0 g')
})

for (const layout of ['classic','simple','daybreak']) test(layout+' marks yield as uncertain when the cup changes with the scale online',async t=>{
  const {get,emit,machine}=await page(t,{preferences:{layout}})
  emit('machine/shotState',{event:'state',state:'preheating',shotId:'cup',scaleConnected:true,scaleLost:false})
  machine('espresso',0,'preparingForShot')
  for (let i=0;i<20;i++) machine('espresso',i*.3,'pouring')
  machine('espresso',120,'pouring')
  await tick()
  assert.equal(get('#remaining').textContent,'液重待确认')
  assert.match(get('#hint').textContent,/换杯/)
  assert.match(get('#stopStatus').textContent,/液重异常.*手动停止/)
  assert.equal(get('.summary .scale').hidden,true)
  if (layout==='classic') {
    assert.equal(get('#cupMass').textContent,'—')
    assert.equal(get('#cupPercent').textContent,'')
  }
  assert.equal(get('#weightBar').style.transform,'scaleX(0)')
  if (layout==='simple') {
    assert.equal(get('[data-metric=weight] .detail').textContent,'')
    assert.equal(get('[data-metric=outlet] .detail').textContent,'')
  }
  if (layout==='daybreak') assert.equal(get('#dayPercent').textContent,'')
})

for (const silent of [3,8,12]) test('a scale re-zeroed during '+silent*100+' ms of silence in flow marks yield as uncertain',async t=>{
  const {get,emit,machine,rings}=await page(t)
  emit('machine/shotState',{state:'preheating',shotId:'one'})
  machine('espresso',0,'preparingForShot')
  for (let i=0;i<=40;i++) machine('espresso',Math.max(i-10,0)/3,'pouring')
  for (let i=0;i<silent;i++) machine('espresso',null,'pouring')
  for (let i=0;i<5;i++) machine('espresso',.6+i/10,'pouring')
  await tick()
  assert.equal(get('#remaining').textContent,'液重待确认')
  assert.match(get('#hint').textContent,/换杯/)
  machine('idle',1)
  emit('machine/shotState',{state:'finished',shotId:'one'})
  assert.equal(rings(),0)
})

test('Classic uses net mass from an untared cup and drops stale data on scale loss',async t=>{
  const {get,emit,machine}=await page(t,{language:'en'})
  chooseLayout(get,'classic')
  machine('espresso',120,'preparingForShot')
  for(let i=0;i<=100;i++) machine('espresso',120+Math.max(0,i-10)*.36,'pouring',3.6)
  await tick()
  assert.equal(get('#cupMass').textContent,'32.4')
  assert.equal(get('#cupPercent').textContent,'90%')
  get('#cup').click()
  assert.equal(get('#action').disabled,false)
  assert.match(get('#cup').getAttribute('aria-label'),/32.4/)
  assert.match(get('#cupRatio').textContent,/1:1.80/)
  emit('scale/snapshot',{status:'disconnected'})
  await tick()
  assert.equal(get('#cupMass').textContent,'—')
  assert.equal(get('#cupPercent').textContent,'')
  assert.equal(get('#cupRatio').textContent,'')
  assert.equal(get('#cupGoal').hidden,true)
  assert.equal(get('#remaining').textContent,'No scale')
  assert.equal(get('#action').disabled,false)
})

test('no goal shows net yield without a target or percentage, including after switching layouts',async t=>{
  const {get,api,emit,brew,advance}=await page(t)
  const workflow=structuredClone(api.workflow)
  workflow.context.targetYield=0
  emit('app/events',{event:'workflow.updated',data:{workflow,revision:2}})
  chooseLayout(get,'classic')
  brew('one')
  await advance()
  assert.equal(get('#cupMass').textContent,'5.7')
  assert.equal(get('#cupGoal').textContent,'')
  assert.equal(get('#cupPercent').textContent,'')
  get('#cup').click()
  chooseLayout(get,'simple')
  assert.equal(get('.screen').dataset.layout,'simple')
  assert.equal(get('#cup').getAttribute('aria-pressed'),'false')
  assert.equal(get('#bigReadings div:nth-child(2) strong').textContent,'5.7')
  assert.equal(get('#bigReadings [data-metric=weight] .detail').textContent,'粉液比 1:0.32')
  assert.equal(get('[data-metric=weight]').classList.contains('reached'),false)
  assert.deepEqual(get('[data-metric=weight] .graduations').labels,[])
})

test('Minimal labels the timer range and scales first drop and elapsed time together for long shots',async t=>{
  const {get,machine}=await page(t)
  chooseLayout(get,'simple')
  const timer=get('[data-metric=time] .graduations')
  assert.deepEqual(timer.labels,['0','60'])
  assert.deepEqual(get('[data-metric=weight] .graduations').labels,['0','36'])
  machine('espresso',0,'preparingForShot')
  for (let i=0;i<=750;i++) machine('espresso',i*.04,'pouring',.4)
  await tick()
  assert.deepEqual(timer.labels,['0','120'])
  const [track,elapsed,drop]=timer.arcs
  assert.ok(Math.abs((elapsed.end-elapsed.start)/(track.end-track.start)-75/120)<.0001)
  const angle=Math.atan2(drop.y-track.y,drop.x-track.x)
  assert.ok(Math.abs((angle-track.start)/(track.end-track.start)-.8/120)<.0001)
})

test('Minimal puts grams left on the dial and distinguishes reaching the goal from rounding up',async t=>{
  const {get,machine,emit}=await page(t)
  chooseLayout(get,'simple')
  const weight=get('[data-metric=weight]')
  const detail=()=>weight.querySelector('.detail').textContent
  machine('espresso',100.2,'preparingForShot')
  await tick()
  assert.equal(detail(),'')
  assert.equal(get('#remaining').textContent,'等待出液')
  for(let i=0;i<=109;i++) machine('espresso',100.2+Math.max(0,i-10)*.36,'pouring',3.6)
  await tick()
  assert.equal(detail(),'还差 0.4 g')
  assert.equal(get('[data-metric=time]').classList.contains('has-drop'),true)
  machine('espresso',136.19,'pouring',.1)
  await tick()
  assert.equal(detail(),'还差 <0.1 g')
  assert.equal(weight.classList.contains('reached'),false)
  machine('espresso',136.2,'pouring',.1)
  await tick()
  assert.equal(detail(),'达到目标液重')
  assert.equal(weight.classList.contains('reached'),true)
  machine('espresso',136.5,'pouring',.1)
  await tick()
  assert.equal(detail(),'超出 0.3 g')
  emit('scale/snapshot',{status:'disconnected'})
  await tick()
  assert.equal(detail(),'')
  assert.equal(weight.hasAttribute('aria-label'),false)
  assert.equal(weight.classList.contains('reached'),false)
  assert.equal(get('#remaining').textContent,'秤无数据')
  assert.equal(get('#action').disabled,false)
})

test('Minimal exposes the completion mark alongside the ratio and clears it on the next shot',async t=>{
  const {get,machine}=await page(t)
  chooseLayout(get,'simple')
  machine('espresso',0,'preparingForShot')
  for (let i=0;i<=110;i++) machine('espresso',Math.max(0,i-10)*.36,'pouring',3.6)
  machine('idle',36)
  await tick()
  const weight=get('[data-metric=weight]')
  assert.equal(weight.getAttribute('aria-label'),'达到目标液重')
  assert.equal(weight.querySelector('.detail').textContent,'粉液比 1:2.00')
  machine('espresso',0,'preparingForShot')
  await tick()
  assert.equal(weight.hasAttribute('aria-label'),false)
  assert.equal(weight.classList.contains('reached'),false)
})

test('Minimal interpolates only continuous samples and cancels the pending frame on scale loss and replay',async t=>{
  const {get,machine,emit}=await page(t,{reducedMotion:false})
  chooseLayout(get,'simple')
  machine('espresso',0,'preparingForShot')
  for (let i=0;i<=30;i++) machine('espresso',Math.max(0,i-10)*.3,'pouring',3)
  await tick()
  const frames=new Map()
  let id=0
  t.mock.method(globalThis,'requestAnimationFrame',fn=>{frames.set(++id,fn);return id})
  const cancel=globalThis.cancelAnimationFrame
  globalThis.cancelAnimationFrame=key=>frames.delete(key)
  t.after(()=>{globalThis.cancelAnimationFrame=cancel})
  const flush=()=>{
    const pending=[...frames.values()]
    frames.clear()
    for(const paint of pending) paint(performance.now()+120)
  }
  const dial=get('[data-metric=weight] .graduations')
  const before=dial.arcs[1].end
  machine('espresso',6.3,'pouring',3)
  flush()
  assert.equal(get('[data-metric=weight] strong').textContent,'6.3')
  assert.equal(dial.arcs[1].end,before)
  assert.equal(frames.size,1)
  flush()
  assert.ok(dial.arcs[1].end>before)
  machine('espresso',6.6,'pouring',3)
  flush()
  emit('scale/snapshot',{status:'disconnected'})
  flush()
  assert.equal(dial.arcs.length,1)
  assert.equal(frames.size,0)
  machine('espresso',6.9,'pouring',3)
  flush()
  assert.equal(frames.size,0)
  machine('espresso',7.2,'pouring',3)
  flush()
  assert.equal(frames.size,1)
  get('#events [data-event=first]').click()
  assert.equal(get('.screen').dataset.layout,'pro')
  assert.equal(frames.size,0)
})

test('Minimal shares the wide footer with replay events but yields to warnings and live replay',async t=>{
  const ui=await page(t,{preferences:{layout:'simple'}})
  const {get,emit,writes}=ui
  await pourNearGoal(ui)
  const first=get('.foot #events [data-event=first]')
  assert.ok(first)
  assert.ok(get('.foot #action.stop:enabled'))
  assert.match(get('.foot #yield').textContent,/36 g/)
  first.click()
  assert.ok(get('.top #milestones'))
  assert.equal(get('#returnLive').hidden,false)
  get('#returnLive').click()
  assert.equal(get('.foot #events [data-event=first]'),first)
  emit('scale/snapshot',{status:'disconnected'})
  await tick()
  assert.ok(get('.extraction > #milestones'))
  assert.match(get('.foot #stopStatus').textContent,/手动停止/)
  assert.ok(get('.foot #action.stop:enabled'))
  assert.deepEqual(writes,[])
})

test('Minimal keeps the device line but frees the disabled toolbar on short tablets',async t=>{
  const {history}=sampleHistory()
  const ui=await page(t,{history,preferences:{layout:'simple'},matches:query=>!query.includes('900px'),storage:{'trace-pro-ai:reference':'previous'}})
  const {get,advance,machine,emit}=ui
  await advance()
  const devices=get('#workbar #devices')
  assert.ok(devices)
  await pourNearGoal(ui)
  assert.equal(get('#shortcuts').hidden,true)
  assert.equal(get('.support #devices'),devices)
  machine('idle',154.2)
  emit('machine/shotState',{state:'finished',shotId:'live'})
  await tick()
  assert.equal(get('#shortcuts').hidden,false)
  assert.equal(get('#workbar #devices'),devices)
  assert.ok(get('.foot #milestones'))
  chooseLayout(get,'classic')
  assert.ok(get('.extraction > #milestones'))
})

test('Minimal pairs the two dials with their signals on a tall phone and adapts after rotation',async t=>{
  const {get}=await page(t)
  chooseLayout(get,'classic')
  const panel=get('#bigReadings')
  panel.getBoundingClientRect=()=>({width:364,height:559})
  chooseLayout(get,'simple')
  assert.ok(panel.classList.contains('tall'))
  assert.ok(parseFloat(panel.style.getPropertyValue('--dial'))>225)
  panel.getBoundingClientRect=()=>({width:700,height:190})
  get('#mode').click()
  assert.equal(panel.classList.contains('tall'),false)
  assert.ok(panel.classList.contains('wide'))
  assert.ok(parseFloat(panel.style.getPropertyValue('--dial'))<=200)
  panel.getBoundingClientRect=()=>({width:432,height:138})
  get('#mode').click()
  assert.ok(panel.classList.contains('wide'))
  assert.ok(parseFloat(panel.style.getPropertyValue('--dial'))>=135)
})

test('Minimal keeps the same dial and trend positions when an 800×480 shot ends',async t=>{
  const {get}=await page(t,{preferences:{layout:'simple'}})
  const panel=get('#bigReadings')
  window.innerHeight=480
  for (const height of [265,359,265]) {
    panel.getBoundingClientRect=()=>({width:751,height})
    get('#mode').click()
    assert.equal(panel.classList.contains('wide'),false)
    const diameter=parseFloat(panel.style.getPropertyValue('--dial'))
    assert.ok(diameter>=190 && diameter*.88<=height-76)
  }
})

test('Minimal reduces fine ticks on phones and marks the scale endpoints when there is room',async t=>{
  const {get}=await page(t)
  chooseLayout(get,'simple')
  const dial=get('[data-metric=time] .graduations')
  dial.lines=0
  get('#mode').click()
  const large=dial.lines
  dial.lines=0
  dial.getBoundingClientRect=()=>({width:150,height:133})
  get('#mode').click()
  assert.ok(dial.lines>=13 && dial.lines<large)
  assert.deepEqual(dial.labels,[])
  dial.getBoundingClientRect=()=>({width:350,height:310})
  get('#mode').click()
  assert.deepEqual(dial.labels,['0','60'])
  dial.getBoundingClientRect=()=>({width:420,height:372})
  get('#mode').click()
  assert.deepEqual(dial.labels,['0','10','20','30','40','50','60'])
})

test('Minimal uses readable yield intervals and preserves the exact goal on the dial',async t=>{
  const {get,api,emit}=await page(t,{preferences:{layout:'simple'}})
  const dial=get('[data-metric=weight] .graduations')
  dial.getBoundingClientRect=()=>({width:390,height:343})
  let revision=1
  for (const [goal,labels] of [
    [36,['0','6','12','18','24','30','36']],
    [40,['0','10','20','30','40']],
    [35,['0','7','14','21','28','35']],
    [37,['0','18.5','37']],
    [40.5,['0','40.5']],
    [0,[]]
  ]) {
    const workflow=structuredClone(api.workflow)
    workflow.context.targetYield=goal
    emit('app/events',{event:'workflow.updated',data:{workflow,revision:revision++}})
    await tick()
    assert.deepEqual(dial.labels,labels)
  }
})

test('Minimal uses net yield for progress and clears stale details for a new cup',async t=>{
  const {get,machine,emit,brew,advance}=await page(t,{language:'en'})
  chooseLayout(get,'simple')
  const read=(key,part='.detail')=>get('#bigReadings [data-metric='+key+'] '+part).textContent
  machine('idle',120)
  await tick()
  assert.equal(read('weight','strong'),'120.0')
  assert.equal(read('time'),'Max 26 s')
  assert.equal(read('weight'),'Goal 36 g')
  assert.equal(get('[data-metric=weight] .graduations').arcs.length,1)
  assert.equal(read('pressure'),'')
  brew('one')
  await advance()
  assert.match(read('time'),/Drop ≈ 1.1 s/)
  assert.equal(read('weight'),'Ratio 1:0.32')
  assert.doesNotMatch(get('#durations').textContent,/Total/)
  assert.match(get('#durations').textContent,/Flow time/)
  assert.match(read('pressure'),/Peak 1.00 bar/)
  assert.match(read('outlet'),/Avg 3.17 g\/s/)
  for (const key of ['pressure','outlet','weight']) {
    assert.ok(get('#bigReadings [data-metric='+key+'] .trend').strokes.some(line=>line.lines>20))
  }
  machine('espresso',120,'preparingForShot')
  await tick()
  assert.equal(read('time'),'')
  assert.equal(read('outlet'),'')
  assert.equal(read('weight'),'')
  assert.equal(get('[data-metric=time]').classList.contains('has-drop'),false)
  for (let i=0;i<=100;i++) machine('espresso',120+Math.max(i-10,0)*.36,'pouring',3.6)
  await tick()
  assert.equal(read('weight','strong'),'32.4')
  assert.equal(read('weight'),'Left 3.6 g')
  assert.equal(get('#remaining').hidden,true)
  get('#events [data-event=first]').click()
  assert.equal(get('#remaining').hidden,false)
  assert.equal(get('#remaining').textContent,'Left 3.6 g')
  get('#returnLive').click()
  assert.equal(get('[data-metric=weight] .graduations').arcs.length,3)
  emit('scale/snapshot',{status:'disconnected'})
  await tick()
  assert.equal(read('weight','strong'),'—')
  assert.equal(get('[data-metric=weight] .graduations').arcs.length,1)
  assert.equal(read('weight'),'')
  assert.equal(get('#remaining').hidden,false)
  assert.equal(read('outlet'),'')
  assert.equal(get('#action').disabled,false)
})

test('Minimal starts with one pin action and restores all five slots after pinning', async t=>{
  const {get,api}=await page(t)
  chooseLayout(get,'simple')
  const slots=get('#slots')
  assert.ok(get('#shortcuts').classList.contains('unbound'))
  assert.equal(get('#slots .bind').textContent,'＋ 绑定常用曲线')
  api.profiles=[{id:'demo0',profile:api.workflow.profile}]
  slots.firstElementChild.click()
  await tick()
  get('#list .profile-row button').click()
  assert.equal(get('#shortcuts').classList.contains('unbound'),false)
  assert.equal(slots.children.length,5)
  assert.equal(slots.firstElementChild.textContent,'晨光 · 杠杆')
  assert.equal(slots.lastElementChild.textContent,'＋ 常用 5')
})

test('Minimal opens the selected moment and restores the large readings on exit', async t=>{
  const {get,brew,advance}=await page(t,{language:'en'})
  chooseLayout(get,'simple')
  brew('one')
  await advance()
  const drop=get('#events [data-event=first]')
  assert.match(drop.title,/Replay/)
  assert.match(drop.getAttribute('aria-label'),/Drop.*1.1s/)
  assert.match(get('#durations').dataset.compact,/Flow/)
  drop.click()
  assert.equal(get('#phaseStatus').textContent,'Replay')
  assert.equal(get('.screen').dataset.layout,'pro')
  assert.equal(get('[data-read=weight]').textContent,'0.3')
  get('#history').click()
  assert.equal(get('.screen').dataset.layout,'simple')
  assert.equal(get('#bigReadings div:nth-child(2) strong').textContent,'5.7')
  drop.click()
  chooseLayout(get,'classic')
  assert.equal(get('.screen').dataset.layout,'classic')
  assert.equal(get('#cupMass').textContent,'0.3')
  chooseLayout(get,'simple')
  assert.equal(get('.screen').dataset.layout,'simple')
  assert.equal(get('#bigReadings div:nth-child(2) strong').textContent,'5.7')
  assert.equal(drop.getAttribute('aria-pressed'),'false')
})

test('an event at the last frame stays pinned during flow until tapped again',async t=>{
  const {get,machine}=await page(t)
  chooseLayout(get,'classic')
  machine('espresso',0,'preinfusion')
  machine('espresso',.1,'pouring')
  await tick()
  const main=get('#events [data-event=main]')
  main.click()
  for(let i=2;i<=8;i++) machine('espresso',i*.1,'pouring',1)
  await tick()
  assert.equal(main.getAttribute('aria-pressed'),'true')
  assert.equal(get('#cupMass').textContent,'0.1')
  assert.equal(get('#action').disabled,false)
  main.click()
  assert.equal(get('#cupMass').textContent,'0.8')
  assert.equal(main.getAttribute('aria-pressed'),'false')
})

function editNumber(get, field, value) {
  const input = get('#value-' + field)
  input.value = String(value)
  input.dispatchEvent(new window.Event('input', {bubbles:true}))
}

test('one summary follows stage changes, collapsed drafts, structural edits and apply confirmation',async t=>{
  const {get,writes}=await page(t)
  get('[data-phase="0"]').click()
  assert.equal(get('#draftCount').hidden,true)
  editNumber(get,'duration',8)
  assert.match(get('#contextLine').textContent,/5 s → 8 s/)
  assert.match(get('.phase.modified').getAttribute('aria-label'),/已改/)
  get('#recipe').click()
  editNumber(get,'weight',42)
  assert.equal(get('#restore').textContent,'还原 · 2')
  assert.equal(get('.stage-times #draftCount').textContent,'已改 2 项')
  get('#save').click()
  assert.match(get('#sheetBody').firstElementChild.textContent,/已改 2 项.*36 g → 42 g.*5 s → 8 s/)
  get('#decline').click()
  get('#cancel').click()
  assert.equal(get('#draftCount').hidden,false)
  assert.equal(get('#action').disabled,true)
  get('#draftCount').click()
  get('[data-revert=weight]').click()
  assert.equal(get('#draftCount').textContent,'已改 1 项')
  get('#draftCount').click()
  get('[data-revert=duration]').click()
  assert.equal(get('#draftCount').hidden,true)
  assert.equal(get('.phase.modified'),null)
  get('#tune').click()
  get('#options').click()
  get('[data-op=right]').click()
  assert.equal(get('#save').disabled,false)
  assert.equal(get('#draftCount').textContent,'已改 1 项')
  assert.equal(document.querySelectorAll('.phase.modified').length,2)
  assert.match(get('#contextLine').textContent,/分段顺序 1·2·3 → 2·1·3/)
  get('#save').click()
  assert.match(get('#sheetBody .draft-summary').textContent,/分段顺序 1·2·3 → 2·1·3/)
  assert.deepEqual(writes,[])
})

test('same-title profile shows the workflow difference but reverts manual edits to the loaded value',async t=>{
  const {get,api,advance,writes}=await page(t)
  const profile=structuredClone(api.workflow.profile)
  profile.steps[0].seconds=8
  api.profiles=[{id:'variant',profile}]
  get('#library').click()
  await advance()
  get('.profile-row button').click()
  get('#confirm').click()
  assert.match(get('#contextLine').textContent,/第 1 段 · 最长时长 5 s → 8 s/)
  get('[data-phase="0"]').click()
  assert.match(get('#contextLine').textContent,/最长时长 5 s → 8 s/)
  editNumber(get,'duration',9)
  assert.equal(get('#draftCount').textContent,'已改 1 项')
  get('#save').click()
  assert.match(get('.draft-summary').textContent,/第 1 段 · 最长时长 5 s → 9 s/)
  get('#decline').click()
  get('#restore').click()
  const undo=get('[data-revert=duration]')
  assert.match(undo.textContent,/9 s → 8 s/)
  undo.click()
  assert.equal(get('#value-duration').value,'8')
  get('#save').click()
  assert.match(get('.draft-summary').textContent,/第 1 段 · 最长时长 5 s → 8 s/)
  assert.deepEqual(writes,[])
})

test('revert preinfusion across panels and apply only the new target yield', async t=>{
  const {get,api,writes,advance} = await page(t)
  api['machine/state'] = {state:{state:'idle'}}
  const originalProfile = api.workflow.profile
  get('[data-phase="0"]').click()
  editNumber(get,'duration',7)
  editNumber(get,'duration',8)
  get('#recipe').click()
  editNumber(get,'weight',40)
  get('#cancel').click()
  get('#recipe').click()
  get('#restore').click()
  assert.equal(get('#sheetTitle').textContent,'还原参数')
  const duration = get('[data-revert="duration"]')
  assert.match(duration.getAttribute('aria-label'),/预浸.*最长时长.*8 s.*5 s/)
  assert.match(get('[data-revert="weight"]').textContent,/40 g.*36 g/)
  duration.click()
  assert.equal(get('#sheet').open,false)
  assert.equal(get('#value-weight').value,'40')
  get('[data-phase="0"]').click()
  assert.equal(get('#value-duration').value,'5')
  get('#restore').click()
  assert.equal(get('[data-revert="duration"]'),null)
  get('#decline').click()
  assert.deepEqual(writes,[])
  get('#save').click()
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,['workflow'])
  assert.equal(api.workflow.context.targetYield,40)
  assert.equal(api.workflow.profile,originalProfile)
})

test('an apply response without the requested yield keeps the draft and asks for verification', async t=>{
  const {get,api,writes,advance} = await page(t,{GHC:false})
  api['machine/state'] = {state:{state:'idle'}}
  const request = globalThis.fetch
  t.mock.method(globalThis,'fetch',async(url,options)=>url.pathname==='/api/v1/workflow' && options.method==='PUT' ? Response.json(api.workflow) : request(url,options))
  get('#recipe').click()
  editNumber(get,'weight',42)
  get('#save').click()
  get('#confirm').click()
  await advance()
  assert.match(get('#hint').textContent,/配方写入未确认/)
  assert.equal(get('#action').disabled,true)
  assert.equal(get('#verify').hidden,false)
  get('#verify').click()
  await advance()
  assert.equal(get('#value-weight').value,'42')
  assert.match(get('#action').textContent,/草稿待应用/)
  assert.deepEqual(writes,[])
})

test('revert yield to zero, keep the stage edit and require confirmation to discard everything', async t=>{
  const {get,writes} = await page(t,{language:'en',scale:false})
  get('#tune').click()
  get('[data-trim="duration"][data-direction="1"]').click()
  get('#recipe').click()
  editNumber(get,'weight',40)
  get('#restore').click()
  assert.match(get('[data-revert="weight"]').getAttribute('aria-label'),/Target yield.*40 g.*0 g/)
  get('[data-revert="weight"]').click()
  assert.equal(get('#value-weight').value,'0')
  get('[data-phase="0"]').click()
  assert.equal(get('#value-duration').value,'5.1')
  get('#restore').click()
  assert.equal(get('#confirm').textContent,'Revert all')
  get('#confirm').click()
  assert.equal(get('#sheetTitle').textContent,'Revert all edits?')
  get('#decline').click()
  assert.equal(get('#value-duration').value,'5.1')
  get('#restore').click()
  get('#confirm').click()
  get('#confirm').click()
  assert.equal(get('#editor').hidden,true)
  assert.equal(get('#compare').hidden,true)
  assert.deepEqual(writes,[])
})

test('a copied stage starts at the copied values and moved stages keep their own restore points', async t=>{
  const {get} = await page(t)
  get('[data-phase="0"]').click()
  editNumber(get,'duration',8)
  get('#options').click()
  get('[data-op="right"]').click()
  get('[data-op="copy"]').click()
  get('[data-phase="2"]').click()
  editNumber(get,'duration',9)
  get('#restore').click()
  const [moved,duplicate] = document.querySelectorAll('[data-revert="duration"]')
  assert.match(moved.getAttribute('aria-label'),/第 2 段.*8 s.*5 s/)
  assert.match(duplicate.getAttribute('aria-label'),/第 3 段.*9 s.*8 s/)
  duplicate.click()
  assert.equal(get('#value-duration').value,'8')
  get('#restore').click()
  get('[data-revert="duration"]').click()
  get('[data-phase="1"]').click()
  assert.equal(get('#value-duration').value,'5')
  assert.equal(get('#save').disabled,false)
})

test('the restore list tracks incoming workflow changes without discarding a draft during extraction', async t=>{
  const {get,emit,api,machine,writes} = await page(t)
  get('#recipe').click()
  editNumber(get,'weight',40)
  get('#restore').click()
  const remote = structuredClone(api.workflow)
  remote.context.targetDoseWeight = 19
  emit('app/events',{event:'workflow.updated',data:{workflow:remote,revision:1}})
  await tick()
  assert.equal(get('#sheet').open,false)
  editNumber(get,'dose',20)
  get('#restore').click()
  assert.match(get('[data-revert="dose"]').textContent,/20 g.*19 g/)
  machine('espresso')
  await tick()
  assert.equal(get('#sheet').open,false)
  assert.equal(get('#action').disabled,false)
  get('#restore').click()
  assert.equal(get('#value-weight').value,'40')
  machine('idle')
  await tick()
  get('#restore').click()
  get('[data-revert="dose"]').click()
  assert.equal(get('#value-dose').value,'19')
  get('#restore').click()
  get('[data-revert="weight"]').click()
  assert.equal(get('#save').disabled,true)
  assert.deepEqual(writes,[])
})

test('restore uses the loaded profile, preserves invalid input elsewhere and repairs the chosen field', async t=>{
  const {get,api,emit,writes} = await page(t)
  const remote = structuredClone(api.workflow)
  remote.profile.steps[0].seconds = '6'
  emit('app/events',{event:'workflow.updated',data:{workflow:remote,revision:1}})
  await tick()
  get('#tune').click()
  editNumber(get,'duration',8)
  editNumber(get,'goal',5)
  editNumber(get,'goal','')
  get('#restore').click()
  get('[data-revert="duration"]').click()
  assert.equal(get('#value-duration').value,'6')
  assert.equal(get('#value-goal').value,'')
  assert.equal(get('#save').disabled,true)
  get('#restore').click()
  get('[data-revert="goal"]').click()
  assert.equal(get('#value-goal').value,'4')
  assert.equal(get('#value-goal').getAttribute('aria-invalid'),'false')
  assert.deepEqual(writes,[])
})

test('manual return to numeric string values and optional settings removes phantom edits', async t=>{
  const {get,api,emit} = await page(t)
  const remote = structuredClone(api.workflow)
  const step = remote.profile.steps[0]
  step.seconds = '5.0'
  step.flow = '4'
  delete step.weight
  emit('app/events',{event:'workflow.updated',data:{workflow:remote,revision:1}})
  await tick()
  get('#tune').click()
  editNumber(get,'duration',7)
  editNumber(get,'duration',5)
  get('[data-mode="pressure"]').click()
  get('[data-mode="flow"]').click()
  get('#options').click()
  get('#limiter').click()
  get('#limiter').click()
  get('#options').click()
  editNumber(get,'stageWeight',2)
  editNumber(get,'stageWeight',0)
  assert.equal(get('#save').disabled,true)
  get('#recipe').click()
  editNumber(get,'weight',40)
  get('#restore').click()
  assert.equal(document.querySelectorAll('[data-revert]').length,1)
  assert.ok(get('[data-revert="weight"]'))
})

test('reverting water temperature drops a matching legacy stage temperature and writes only the yield', async t=>{
  const {get,api,emit,advance,writes} = await page(t)
  api['machine/state'] = {state:{state:'idle'}}
  const profile = api.workflow.profile
  profile.steps[0].temperature = '94.0'
  emit('app/events',{event:'workflow.updated',data:{workflow:api.workflow,revision:1}})
  await tick()
  get('#recipe').click()
  editNumber(get,'weight',40)
  editNumber(get,'temperature',96)
  get('[data-phase="0"]').click()
  get('#options').click()
  get('#options').click()
  editNumber(get,'stageTemp',94)
  get('#restore').click()
  get('[data-revert="temperature"]').click()
  get('#restore').click()
  assert.deepEqual([...document.querySelectorAll('[data-revert]')].map(row=>row.dataset.revert),['weight'])
  get('#decline').click()
  get('#save').click()
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,['workflow'])
  assert.equal(api.workflow.context.targetYield,40)
  assert.equal(api.workflow.profile,profile)
})

test('revert the shared water temperature after copying a shifted stage and adjusting again', async t=>{
  const {get,writes} = await page(t)
  get('#recipe').click()
  editNumber(get,'temperature',96)
  get('[data-phase="0"]').click()
  get('#options').click()
  get('[data-op="copy"]').click()
  get('#recipe').click()
  editNumber(get,'temperature',97)
  get('#restore').click()
  assert.match(get('[data-revert="temperature"]').textContent,/97 °C.*93 °C/)
  get('[data-revert="temperature"]').click()
  get('#save').click()
  const stages = [...document.querySelectorAll('.step-overview')]
  assert.equal(stages.length,4)
  for (const row of stages) assert.match(row.textContent,/93 °C/)
  get('#decline').click()
  get('#restore').click()
  assert.equal(get('#sheetTitle').textContent,'还原全部调整？')
  assert.deepEqual(writes,[])
})

test('a draft without any stage duration keeps Revert reachable instead of collapsing', async t=>{
  const {get,api,emit,writes} = await page(t,{language:'en'})
  const remote = structuredClone(api.workflow)
  remote.profile.steps = [remote.profile.steps[0]]
  remote.profile.steps[0].seconds = 5
  emit('app/events',{event:'workflow.updated',data:{workflow:remote,revision:1}})
  await tick()
  const idleAction = get('#action').disabled
  get('#tune').click()
  editNumber(get,'duration',0)
  assert.equal(get('#save').disabled,true)
  get('#cancel').click()
  window.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'}))
  assert.equal(get('#editor').hidden,false,'Revert is out of reach: '+get('#hint').textContent)
  assert.equal(get('#cancel').disabled,true)
  assert.equal(get('#restore').disabled,false)
  get('#restore').click()
  get('[data-revert="duration"]').click()
  assert.equal(get('#value-duration').value,'5')
  get('#cancel').click()
  assert.equal(get('#editor').hidden,true)
  assert.equal(get('#tune').disabled,false)
  assert.equal(get('#action').disabled,idleAction)
  assert.deepEqual(writes,[])
})

function holdRequest(path,method) {
  const send = globalThis.fetch
  const hold = {release:null}
  globalThis.fetch = async(url,options)=>{
    if (url.pathname.endsWith('/'+path) && options.method===method && !hold.release) await new Promise(resolve=>{hold.release = resolve})
    return send(url,options)
  }
  return hold
}

function holdShotRequest(method) {
  return holdRequest('shots/one',method)
}

function typeNotes(get,value) {
  const notes = get('#sheetBody textarea')
  if (notes.readOnly || notes.disabled) return false
  notes.value = value
  notes.dispatchEvent(new window.Event('input',{bubbles:true}))
  return true
}

test('recap feedback edits only the saved shot notes, preserves ratings and keeps repeat available',async t=>{
  const {get,brew,advance,api,writes}=await page(t,{GHC:false,preferences:{autoStock:false}})
  assert.deepEqual([...get('#tools').children].map(node=>node.dataset.command),['steam','hotWater','flush','tare','sleeping'])
  brew('taste')
  assert.equal(get('#recap').hidden,true)
  Object.assign(api['shots/taste'].annotations,{espressoNotes:'桃子',enjoyment:8})
  await advance()
  get('#recap').click()
  await tick()
  assert.ok(get('.workspace').firstElementChild.matches('.taste-feedback'))
  const repeat=sheetButton('再来一杯')
  assert.equal(repeat.disabled,false)
  const notes=get('#sheetBody textarea')
  sheetButton('满意，想复现').click()
  assert.equal(notes.value,'桃子\n满意，想复现')
  assert.equal(get('.taste-feedback').nextElementSibling.querySelector('textarea'),notes)
  sheetButton('还想调').click()
  assert.equal(notes.value,'桃子\n还想调')
  assert.equal(sheetButton('还想调').getAttribute('aria-pressed'),'true')
  sheetButton('稍后再说').click()
  assert.equal(notes.value,'桃子')
  assert.ok(!get('.taste-feedback').nextElementSibling.querySelector('textarea'))
  assert.equal(repeat.disabled,false)
  assert.deepEqual(writes,[])
  sheetButton('满意，想复现').click()
  sheetButton('保存评分与笔记').click()
  await advance()
  assert.deepEqual(writes,['shots/taste'])
  assert.equal(api['shots/taste'].annotations.enjoyment,8)
  assert.equal(api['shots/taste'].annotations.espressoNotes,'桃子\n满意，想复现')
  get('#recap').click()
  await tick()
  assert.equal(sheetButton('满意，想复现').getAttribute('aria-pressed'),'true')
  sheetButton('满意，想复现').click()
  assert.equal(get('#sheetBody textarea').value,'桃子\n满意，想复现')
  sheetButton('还想调').click()
  assert.equal(get('#sheetBody textarea').value,'桃子\n还想调')
  sheetButton('稍后再说').click()
  assert.equal(get('#sheetBody textarea').value,'桃子\n满意，想复现')
  sheetButton('再来一杯').click()
  assert.equal(get('#sheet').dataset.type,'start')
})

test('quick feedback keeps typed notes and waits for an explicit save even after interruption',async t=>{
  const {get,brew,api,machine,advance,writes}=await page(t,{preferences:{autoStock:false},language:'en'})
  brew('taste')
  api['shots/taste'].annotations.espressoNotes='Fresh\n还想调'
  await advance()
  get('#recap').click()
  await tick()
  assert.equal(sheetButton('Needs tweaking').getAttribute('aria-pressed'),'true')
  sheetButton('Loved it, repeat').click()
  assert.equal(get('#sheetBody textarea').value,'Fresh\nLoved it, repeat')
  machine('steam')
  machine('idle')
  await tick()
  get('#recap').click()
  await tick()
  assert.equal(sheetButton('Loved it, repeat').getAttribute('aria-pressed'),'true')
  typeNotes(get,'Fresh\nMy own notes')
  sheetButton('Needs tweaking').click()
  assert.equal(get('#sheetBody textarea').value,'Fresh\nMy own notes\nNeeds tweaking')
  sheetButton('Later').click()
  assert.equal(get('#sheetBody textarea').value,'Fresh\nMy own notes')
  assert.deepEqual(writes,[])
})

test('discarding notes while their save is still checking the record sends no write',async t=>{
  const ui=await page(t)
  ui.brew('one')
  await ui.advance()
  ui.get('#recap').click()
  await tick()
  typeNotes(ui.get,'Peach')
  const hold = holdShotRequest('GET')
  ui.get('#sheetBody .emphasis').click()
  await tick()
  assert.ok(hold.release)
  ui.get('#close').click()
  ui.get('#discardForm button:last-child').click()
  assert.equal(ui.get('#sheet').open,false)
  hold.release()
  await ui.advance()
  assert.deepEqual(ui.writes.filter(path=>path.startsWith('shots')),[])
  ui.get('#recap').click()
  await tick()
  assert.equal(ui.get('#sheetBody textarea').value,'')
})

test('notes typed while a save is being written are never silently dropped',async t=>{
  const ui=await page(t)
  ui.brew('one')
  await ui.advance()
  ui.get('#recap').click()
  await tick()
  typeNotes(ui.get,'Peach')
  const hold = holdShotRequest('PUT')
  ui.get('#sheetBody .emphasis').click()
  await tick()
  await tick()
  assert.ok(hold.release)
  const typed = typeNotes(ui.get,'Peach and jasmine')
  assert.equal(ui.get('#sheetBody input[type=number]').readOnly,!typed)
  hold.release()
  await ui.advance()
  assert.equal(ui.api['shots/one'].annotations.espressoNotes,'Peach')
  ui.get('#recap').click()
  await tick()
  assert.equal(ui.get('#sheetBody textarea').value,typed ? 'Peach and jasmine' : 'Peach')
  assert.equal(ui.get('#sheetBody textarea').readOnly,false)
})

async function openBean(ui) {
  const bean = {id:'bean',name:'Ethiopia Guji',roaster:'Local'}
  Object.assign(ui.api,{beans:[bean],'beans/bean':{...bean},'bean-batches':[ui.stock],'beans/bean/batches':[ui.stock],shots:{items:[],total:0}})
  ui.get('#beans').click()
  await ui.advance()
  ui.get('#sheetBody .journal-row').click()
  await ui.advance()
}

function edit(input,value) {
  if (input.readOnly || input.disabled) return false
  input.value = value
  input.dispatchEvent(new window.Event('input',{bubbles:true}))
  return true
}

function choose(select,value) {
  if (select.disabled) return false
  select.value = value
  select.dispatchEvent(new window.Event('change',{bubbles:true}))
  return true
}

async function openGrinders(ui) {
  ui.api.grinders = [{id:'niche',model:'Niche'}]
  ui.get('#beans').click()
  await ui.advance()
  sheetButton('磨豆机与刻度').click()
  await ui.advance()
}

async function discardWhileChecking(ui,path) {
  const hold = holdRequest(path,'GET')
  ui.get('#sheetBody .emphasis').click()
  await tick()
  assert.ok(hold.release)
  ui.get('#close').click()
  ui.get('#discardForm button:last-child').click()
  assert.equal(ui.get('#sheet').open,false)
  hold.release()
  await ui.advance()
}

test('discarding a stock or bean edit while its save is still checking the record sends no write',async t=>{
  const ui=await page(t)
  await openBean(ui)
  sheetButton('调整库存').click()
  edit(ui.get('#sheetBody input[type=number]'),'100')
  await discardWhileChecking(ui,'bean-batches/batch')
  await openBean(ui)
  sheetButton('编辑资料').click()
  edit(ui.get('#sheetBody input'),'Kenya AA')
  await discardWhileChecking(ui,'beans/bean')
  assert.deepEqual(ui.writes.filter(path=>path.startsWith('bean')),[])
  assert.equal(ui.stock.weightRemaining,168)
  assert.equal(ui.api['beans/bean'].name,'Ethiopia Guji')
  await openBean(ui)
  sheetButton('调整库存').click()
  edit(ui.get('#sheetBody input[type=number]'),'100')
  ui.get('#sheetBody .emphasis').click()
  await ui.advance()
  assert.equal(ui.stock.weightRemaining,100)
})

test('notes that are already being written cannot be discarded and still report the save',async t=>{
  const ui=await page(t)
  ui.brew('one')
  await ui.advance()
  ui.get('#recap').click()
  await tick()
  typeNotes(ui.get,'Peach')
  const check = holdShotRequest('GET')
  const write = holdShotRequest('PUT')
  ui.get('#sheetBody .emphasis').click()
  await tick()
  ui.get('#close').click()
  assert.ok(ui.get('#discardForm'))
  check.release()
  await tick()
  await tick()
  assert.ok(write.release)
  ui.get('#discardForm button:last-child').click()
  ui.get('#close').click()
  ui.get('#discardForm button:last-child')?.click()
  assert.equal(ui.get('#sheet').open,true)
  write.release()
  await ui.advance()
  assert.equal(ui.api['shots/one'].annotations.espressoNotes,'Peach')
  assert.equal(ui.get('#sheet').open,false)
  assert.match(ui.get('#hint').textContent,/评分和笔记已保存/)
})

async function closeWhileWriting(ui,path) {
  const write = holdRequest(path,'POST')
  ui.get('#sheetBody .emphasis').click()
  await tick()
  assert.ok(write.release)
  ui.get('#close').click()
  ui.get('#discardForm button:last-child')?.click()
  assert.equal(ui.get('#sheet').open,true)
  write.release()
  await ui.advance()
}

test('a new batch or grinder that is already being written cannot be discarded',async t=>{
  const ui=await page(t)
  await openBean(ui)
  sheetButton('＋ 添加批次').click()
  edit(ui.get('#sheetBody input[type=number]'),'250')
  await closeWhileWriting(ui,'beans/bean/batches')
  assert.equal(ui.get('#sheetTitle').textContent,'Ethiopia Guji')
  await openGrinders(ui)
  choose(ui.get('#sheetBody select'),'new')
  edit(ui.get('#sheetBody input'),'EK43')
  await closeWhileWriting(ui,'grinders')
  assert.deepEqual(ui.writes,['beans/bean/batches','grinders'])
  assert.match(ui.get('#hint').textContent,/已带入草稿/)
})

test('the grinder choice and setting cannot change while a new grinder is being saved',async t=>{
  const ui=await page(t)
  await openGrinders(ui)
  const select = ui.get('#sheetBody select')
  choose(select,'new')
  const [model,setting] = ui.get('#sheetBody').querySelectorAll('input')
  edit(model,'EK43')
  edit(setting,'12')
  const write = holdRequest('grinders','POST')
  ui.get('#sheetBody .emphasis').click()
  await tick()
  assert.ok(write.release)
  choose(select,'niche')
  write.release()
  await ui.advance()
  assert.match(ui.get('#hint').textContent,/已带入草稿/)
  await openGrinders(ui)
  assert.equal(ui.get('#sheetBody select option').textContent,'EK43')
  assert.equal(ui.get('#sheetBody').querySelectorAll('input')[1].value,'12')
  assert.equal(ui.get('#sheetBody select').disabled,false)
})

test('a fractional stage temperature stays valid while editing another recipe value', async t=>{
  const {get,api,emit,writes,advance} = await page(t,{language:'en'})
  api['machine/state'] = {state:{state:'idle'}}
  for (const step of api.workflow.profile.steps) step.temperature = 93.2
  emit('app/events',{event:'workflow.updated',data:{workflow:api.workflow,revision:1}})
  await tick()
  get('#recipe').click()
  const temperature = get('#value-temperature')
  assert.equal(temperature.value,'93.2')
  editNumber(get,'weight',40)
  assert.equal(temperature.validity.valid,true)
  assert.equal(temperature.getAttribute('aria-invalid'),'false')
  assert.equal(get('#save').disabled,false)
  assert.equal(get('#cancel').disabled,false)
  assert.equal(temperature.title,'50–100 °C')
  editNumber(get,'temperature',94.7)
  assert.equal(temperature.validity.valid,false)
  editNumber(get,'temperature','')
  assert.match(get('#hint').textContent,/^Enter 50–100\b/)
  editNumber(get,'temperature',93.2)
  assert.equal(temperature.validity.valid,true)
  get('[data-trim="temperature"][data-direction="-1"]').click()
  assert.equal(temperature.value,'93')
  editNumber(get,'temperature',93.2)
  assert.equal(temperature.validity.valid,false)
  get('[data-trim="temperature"][data-direction="1"]').click()
  assert.equal(temperature.value,'93.5')
  get('[data-phase="0"]').click()
  get('#options').click()
  get('#options').click()
  assert.equal(get('#value-stageTemp').value,'93.5')
  assert.equal(get('#value-stageTemp').validity.valid,true)
  get('#save').click()
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,['workflow'])
  assert.equal(api.workflow.context.targetYield,40)
  assert.ok(api.workflow.profile.steps.every(step=>step.temperature===93.5))
})

test('the remaining status, cup percent and goal agree when an untared cup reaches the goal through float noise',async t=>{
  const {get,machine}=await page(t,{language:'en'})
  chooseLayout(get,'classic')
  machine('espresso',100.2,'preparingForShot')
  for (let i=0;i<=110;i++) machine('espresso',Math.min(136.2,100.2+Math.max(0,i-10)*.36),'pouring',3.6)
  await tick()
  assert.equal(get('#cupMass').textContent,'36.0')
  assert.equal(get('#cupPercent').textContent,'100%')
  assert.equal(get('#remaining').textContent,'Target yield reached')
  machine('espresso',136.19,'pouring',.1)
  await tick()
  assert.equal(get('#cupPercent').textContent,'99%')
  assert.equal(get('#remaining').textContent,'Left <0.1 g')
})

test('tank calibration saves the level shown when it is chosen, not when Devices opened',async t=>{
  const {get,emit,advance,writes}=await page(t,{language:'en',mockClock:true,endpoints:{'machine/info':{model:'DE1Pro',serialNumber:'A',GHC:true}}})
  const water = currentLevel=>emit('machine/waterLevels',{currentLevel,refillLevel:5})
  const calibration = ()=>[...document.querySelectorAll('#sheetBody .setting-row')].find(row=>row.textContent.includes('Set current level as full'))
  water(12)
  await tick()
  get('#settings').click()
  sheetButton('Devices').click()
  const calibrate = calibration()
  assert.match(calibrate.textContent,/Current level 12 mm/)
  assert.match(get('.settings-content').textContent,/stock DE1.*≈453 mL/)
  water(48)
  await advance(800)
  assert.match(get('#waterLevel').textContent,/^Tank 48 mm\s+≈1559 mL$/)
  assert.match(calibrate.textContent,/Current level 48 mm/)
  assert.match(get('.settings-content').textContent,/≈1559 mL/)
  water(36)
  await tick()
  calibrate.click()
  water(18)
  await tick()
  assert.match(get('#waterLevel').textContent,/^Tank 50%\s+≈620 mL$/)
  water(40)
  await tick()
  sheetButton('Devices').click()
  water(0)
  await tick()
  calibration().click()
  water(18)
  await tick()
  assert.match(get('#waterLevel').textContent,/^Tank 50%\s+≈620 mL$/)
  water(5)
  assert.match(get('#waterLevel').textContent,/^Refill 14%\s+≈261 mL$/)
  assert.deepEqual(writes,[])
  get('#close').click()
})

test('DE1 tank calibration remains available above the volume table',async t=>{
  const {get,emit,advance,writes}=await page(t,{mockClock:true,endpoints:{'machine/info':{model:'DE1Pro',serialNumber:'A',GHC:true}}})
  const water=currentLevel=>emit('machine/waterLevels',{currentLevel,refillLevel:6})
  water(63)
  assert.equal(get('.top #waterVolume').textContent.trim(),'≈2058 mL')
  assert.match(get('#waterLevel').textContent,/^水位 63 mm\s+≈2058 mL$/)
  get('#settings').click()
  sheetButton('设备连接').click()
  const calibrate=[...document.querySelectorAll('.setting-row')].find(row=>row.textContent.includes('将当前水位标为满水位'))
  assert.equal(calibrate.disabled,false)
  assert.match(calibrate.textContent,/当前 63 mm/)
  assert.equal(get('.tank-volume').textContent,'≈2058 mL')
  assert.equal(get('.tank-meter').value,1)
  calibrate.click()
  await advance()
  assert.match(get('#waterLevel').textContent,/^水位 100%\s+≈2058 mL$/)
  water(31.5)
  await advance(800)
  assert.equal(get('.tank-meter').value,.5)
  assert.match(get('#waterLevel').textContent,/^水位 50%\s+≈985 mL$/)
  assert.deepEqual(writes,[])
})

test('invalid water reports and disconnects clear both tank estimates and block calibration',async t=>{
  const {get,emit,advance,sockets,machine,api}=await page(t,{mockClock:true,endpoints:{'machine/info':{model:'DE1 PRO',serialNumber:'A',GHC:true}}})
  const water = currentLevel=>emit('machine/waterLevels',{currentLevel,refillLevel:6})
  const level = ()=>get('#waterLevel').textContent
  water(48)
  get('#settings').click()
  sheetButton('设备连接').click()
  const calibrate = [...document.querySelectorAll('.setting-row')].find(row=>row.textContent.includes('将当前水位标为满水位'))
  for (const bad of [{},{currentLevel:null},{currentLevel:'48'},{currentLevel:-1},{currentLevel:256},{currentLevel:0,refillLevel:0},null]) {
    water(48)
    assert.match(level(),/≈1559 mL/)
    emit('machine/waterLevels',bad)
    await advance(800)
    assert.equal(level(),'水位 —')
    assert.equal(get('.tank-meter').hidden,true)
    assert.doesNotMatch(get('.settings-content').textContent,/≈|48 mm/)
    assert.ok(calibrate.disabled)
  }
  water(48)
  const socket = sockets.get('machine/waterLevels')
  socket.onmessage({data:'{'})
  assert.equal(level(),'水位 —')
  water(48)
  socket.onclose()
  assert.equal(level(),'水位 —')
  water(48)
  assert.equal(level(),'水位 —')
  await advance(800)
  water(12)
  await advance(800)
  assert.match(get('.settings-content').textContent,/≈453 mL/)
  assert.ok(!calibrate.disabled)
  emit('devices',{devices:[]})
  water(48)
  await advance(800)
  assert.equal(level(),'等待连接')
  assert.doesNotMatch(get('.settings-content').textContent,/≈|12 mm|48 mm/)
  assert.ok(calibrate.disabled)
  emit('devices',{devices:[{type:'machine',id:'A',state:'connected'}]})
  machine('idle')
  await advance()
  assert.equal(level(),'水位 —')
  water(4)
  assert.match(level(),/^请加水 4 mm\s+≈233 mL$/)
  api['machine/info'] = {model:'Bengle',serialNumber:'B',GHC:true}
  emit('devices',{devices:[{type:'machine',id:'B',state:'connected'}]})
  machine('idle')
  water(4)
  await tick()
  await advance(800)
  assert.equal(level(),'请加水 4 mm')
  assert.match(get('.settings-content').textContent,/Bengle/)
  assert.doesNotMatch(get('.settings-content').textContent,/≈/)
  assert.ok(calibrate.previousElementSibling.hidden)
  assert.match(calibrate.textContent,/当前 4 mm/)
  get('#close').click()
})

test('offline demo uses its own stock tank and leaves the live tank calibration and reading isolated',async t=>{
  const {get,emit,advance,machine,writes}=await page(t,{mockClock:true,preferences:{fullLevel:40},endpoints:{'machine/info':{model:'DE1Pro',serialNumber:'A',GHC:true}}})
  const water = ()=>emit('machine/waterLevels',{currentLevel:20,refillLevel:6})
  const level = ()=>get('#waterLevel').textContent
  water()
  assert.match(level(),/^水位 50%\s+≈676 mL$/)
  emit('devices',{devices:[]})
  await advance()
  get('#demo').click()
  get('#confirm').click()
  await advance()
  water()
  assert.match(level(),/^水位 48 mm\s+≈1559 mL$/)
  get('#settings').click()
  sheetButton('设备连接').click()
  assert.match(get('.settings-content').textContent,/≈1559 mL/)
  const calibrate = [...document.querySelectorAll('.setting-row')].find(row=>row.textContent.includes('将当前水位标为满水位'))
  calibrate.click()
  assert.match(level(),/^水位 100%\s+≈1559 mL$/)
  assert.equal(JSON.parse(localStorage.getItem('trace-pro-ai:preferences:unified')).fullLevel,40)
  get('#close').click()
  get('#demo').click()
  get('#confirm').click()
  await advance()
  assert.equal(level(),'等待连接')
  machine('idle')
  machine('idle')
  await advance()
  assert.equal(level(),'水位 —')
  water()
  assert.match(level(),/^水位 50%\s+≈676 mL$/)
  assert.deepEqual(writes,[])
})

test('Bengle capabilities override a conflicting DE1 name for the tank estimate',async t=>{
  const {get,emit}=await page(t,{capabilities:['integratedScale'],endpoints:{'machine/info':{model:'DE1Pro',serialNumber:'A',GHC:true}}})
  emit('machine/waterLevels',{currentLevel:48,refillLevel:6})
  assert.equal(get('#waterLevel').textContent,'水位 48 mm')
})

test('a DE1Pro level arriving before machine info is shown after identification and cleared on a snapshot gap',async t=>{
  const {get,emit,machine,sockets,advance}=await page(t,{mockClock:true,endpoints:{'machine/info':{model:'DE1Pro',serialNumber:'A',GHC:true}}})
  const level = ()=>get('#waterLevel').textContent
  emit('devices',{devices:[]})
  emit('devices',{devices:[{type:'machine',id:'A',state:'connected'}]})
  emit('machine/waterLevels',{currentLevel:48.75,refillLevel:6})
  assert.equal(level(),'等待连接')
  machine('idle')
  await advance()
  assert.match(level(),/^水位 48.75 mm\s+≈1559 mL$/)
  sockets.get('machine/snapshot').onclose()
  await advance(800)
  assert.equal(level(),'等待连接')
  machine('idle')
  machine('idle')
  await advance()
  assert.equal(level(),'水位 —')
})

test('reloading after an archived profiles failure stays in the archived view',async t=>{
  const {get,api}=await page(t,{language:'en'})
  api.profiles=[{id:'demo0',profile:api.workflow.profile}]
  const send=globalThis.fetch
  const reads=[]
  let fail=true
  globalThis.fetch=async(url,options)=>{
    if (url.pathname.endsWith('/profiles')) {
      reads.push(url.search)
      if (url.search==='?visibility=hidden' && fail) {fail=false;return new Response('busy',{status:503})}
    }
    return send(url,options)
  }
  get('#library').click()
  await tick()
  sheetButton('Archived').click()
  await tick()
  sheetButton('Reload').click()
  await tick()
  assert.deepEqual(reads,['?visibility=visible','?visibility=hidden','?visibility=hidden'])
  assert.ok(sheetButton('Back to profiles'))
})

test('a rating, stock or new batch weight out of range is rejected before anything is written',async t=>{
  const ui=await page(t)
  ui.brew('one')
  await ui.advance()
  const written = ui.writes.length
  const save = async()=>{
    ui.get('#sheetBody .emphasis').click()
    await ui.advance()
    return ui.get('#sheetBody .warning')?.textContent
  }
  ui.get('#recap').click()
  await tick()
  edit(ui.get('#sheetBody input[type=number]'),'11')
  assert.match(await save(),/0 至 10/)
  assert.equal(ui.get('#sheet').open,true)
  assert.equal(ui.get('#sheetBody input[type=number]').readOnly,false)
  await openBean(ui)
  sheetButton('调整库存').click()
  edit(ui.get('#sheetBody input[type=number]'),'-50')
  assert.match(await save(),/有效克数/)
  await openBean(ui)
  sheetButton('＋ 添加批次').click()
  edit(ui.get('#sheetBody input[type=number]'),'2000000')
  assert.match(await save(),/有效克数/)
  assert.deepEqual(ui.writes.slice(written),[])
  assert.equal(ui.api['shots/one'].annotations.enjoyment,undefined)
  assert.equal(ui.stock.weightRemaining,150.5)
})

test('notes typed again after the sheet closed during a write survive that write',async t=>{
  const ui=await page(t)
  ui.brew('one')
  await ui.advance()
  ui.get('#recap').click()
  await tick()
  typeNotes(ui.get,'Peach')
  const write = holdShotRequest('PUT')
  ui.get('#sheetBody .emphasis').click()
  await tick()
  await tick()
  assert.ok(write.release)
  ui.machine('steam')
  await tick()
  assert.equal(ui.get('#sheet').open,false)
  ui.machine('idle')
  await tick()
  ui.get('#recap').click()
  await tick()
  assert.equal(ui.get('#sheetBody textarea').value,'Peach')
  assert.ok(typeNotes(ui.get,'Peach and jasmine'))
  write.release()
  await ui.advance()
  assert.equal(ui.api['shots/one'].annotations.espressoNotes,'Peach')
  sheetButton('叠加参考曲线').click()
  assert.equal(ui.get('#sheet').open,false)
  ui.get('#recap').click()
  await tick()
  assert.equal(ui.get('#sheetBody textarea').value,'Peach and jasmine')
})

test('buttons in the notes sheet wait while its save is being written',async t=>{
  const ui=await page(t)
  ui.api['machine/info']={serialNumber:'B',GHC:false}
  ui.emit('devices',{devices:[{type:'machine',id:'B',state:'connected'}]})
  ui.machine('idle')
  await ui.advance()
  ui.brew('one')
  await ui.advance()
  ui.get('#recap').click()
  await tick()
  typeNotes(ui.get,'Peach')
  const write = holdShotRequest('PUT')
  ui.get('#sheetBody .emphasis').click()
  await tick()
  await tick()
  assert.ok(write.release)
  assert.equal(sheetButton('再来一杯').disabled,false)
  for (const label of ['叠加参考曲线','选为 A 对比','再来一杯','收起']) {
    sheetButton(label).click()
    await tick()
    assert.equal(ui.get('#sheet').open,true,label)
    assert.equal(ui.get('#sheet').dataset.type,'record',label)
  }
  assert.equal(ui.get('#ghost').hidden,true)
  ui.get('#close').click()
  write.release()
  await ui.advance()
  assert.equal(ui.get('#sheet').open,false)
  assert.match(ui.get('#hint').textContent,/评分和笔记已保存/)
  ui.get('#recap').click()
  await tick()
  assert.doesNotMatch(ui.get('#sheetBody').textContent,/已恢复/)
  ui.get('#shots').click()
  await tick()
  assert.equal(ui.get('#sheetTitle').textContent,'萃取历史')
})

test('a new water temperature must be a half degree the machine can hold', async t=>{
  const {get,api,emit,writes,advance} = await page(t,{language:'en'})
  api['machine/state'] = {state:{state:'idle'}}
  api.workflow.profile.steps[1].temperature = 92.2
  emit('app/events',{event:'workflow.updated',data:{workflow:api.workflow,revision:1}})
  await tick()
  get('#recipe').click()
  const temperature = get('#value-temperature')
  editNumber(get,'temperature',93.3)
  assert.equal(temperature.validity.valid,false)
  assert.equal(get('#save').disabled,true)
  assert.match(get('#hint').textContent,/^Enter 51–100 in steps of 0\.5\./)
  editNumber(get,'temperature',93.5)
  assert.equal(temperature.validity.valid,true)
  get('[data-phase="1"]').click()
  get('#options').click()
  get('#options').click()
  const stage = get('#value-stageTemp')
  assert.equal(stage.value,'92.7')
  assert.equal(stage.validity.valid,true)
  editNumber(get,'stageTemp',92.8)
  assert.equal(stage.validity.valid,false)
  assert.equal(get('#save').disabled,true)
  editNumber(get,'stageTemp',92.5)
  assert.equal(stage.validity.valid,true)
  get('#save').click()
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,['workflow'])
  assert.deepEqual(api.workflow.profile.steps.map(step=>step.temperature),[93.5,92.5,93.5])
})

test('Close and Escape offer no discard while notes are being written',async t=>{
  const ui=await page(t)
  ui.brew('one')
  await ui.advance()
  ui.get('#recap').click()
  await tick()
  typeNotes(ui.get,'Peach')
  const write = holdShotRequest('PUT')
  ui.get('#sheetBody .emphasis').click()
  await tick()
  await tick()
  assert.ok(write.release)
  ui.get('#close').click()
  assert.equal(ui.get('#discardForm'),null)
  ui.get('#sheet').dispatchEvent(new window.Event('cancel',{cancelable:true}))
  assert.equal(ui.get('#discardForm'),null)
  assert.equal(ui.get('#sheet').open,true)
  write.release()
  await ui.advance()
  assert.equal(ui.get('#sheet').open,false)
  assert.equal(ui.api['shots/one'].annotations.espressoNotes,'Peach')
})

function captureBodies(path,method) {
  const send = globalThis.fetch
  const bodies = []
  globalThis.fetch = async(url,options)=>{
    if (url.pathname.endsWith('/'+path) && options.method===method) bodies.push(JSON.parse(options.body))
    return send(url,options)
  }
  return bodies
}

test('a rating-only save leaves notes the operator did not touch, and a cleared note is sent empty',async t=>{
  const ui=await page(t)
  ui.brew('one')
  await ui.advance()
  const bodies = captureBodies('shots/one','PUT')
  ui.get('#recap').click()
  await tick()
  edit(ui.get('#sheetBody input[type=number]'),'9')
  ui.get('#sheetBody .emphasis').click()
  await ui.advance()
  assert.deepEqual(bodies,[{annotations:{enjoyment:9}}])
  ui.api['shots/one'].annotations = {enjoyment:9,espressoNotes:'Peach'}
  ui.get('#recap').click()
  await tick()
  typeNotes(ui.get,'')
  ui.get('#sheetBody .emphasis').click()
  await ui.advance()
  assert.deepEqual(bodies[1],{annotations:{enjoyment:9,espressoNotes:''}})
})

test('hot water shows its requested target instead of the mixer reading',async t=>{
  const {emit,get,advance}=await page(t)
  emit('machine/snapshot',{timestamp:new Date(1710000099000).toISOString(),state:{state:'hotWater',substate:'pouring'},
    pressure:0,flow:2,mixTemperature:35,targetMixTemperature:80,steamTemperature:150})
  await advance()
  assert.equal(get('#process').hidden,false)
  assert.equal(get('#process h2').textContent,'热水 · 目标 80.0 °C')
})

test('hot water without a reported target shows the workflow target',async t=>{
  const {emit,get,advance}=await page(t)
  emit('machine/snapshot',{timestamp:new Date(1710000099000).toISOString(),state:{state:'hotWater',substate:'pouring'},
    pressure:0,flow:2,mixTemperature:35,steamTemperature:150})
  await advance()
  assert.equal(get('#process h2').textContent,'热水 · 目标 80.0 °C')
})

test('a Bengle pressure stage can keep and edit a flow limiter above 12 mL/s',async t=>{
  const {get,api,emit,advance,writes}=await page(t,{capabilities:['integratedScale']})
  api['machine/state']={state:{state:'idle'}}
  api.workflow.profile.steps[1].limiter={value:20,range:1}
  emit('app/events',{event:'workflow.updated',data:{workflow:api.workflow,revision:1}})
  await tick()
  get('[data-phase="1"]').click()
  get('#options').click()
  const limit=get('#value-limit')
  assert.equal(limit.value,'20')
  assert.equal(limit.validity.valid,true)
  editNumber(get,'limit',18)
  assert.equal(limit.validity.valid,true)
  get('#save').click()
  get('#confirm').click()
  await advance()
  assert.deepEqual(writes,['workflow'])
  assert.deepEqual(api.workflow.profile.steps[1].limiter,{value:18,range:1})
})

test('saving stages already kept in an archived or deleted profile says so instead of saved',async t=>{
  const {get,api}=await page(t,{language:'en'})
  api.profiles=[{id:'demo0',profile:api.workflow.profile,visibility:'visible'}]
  const existing={id:'kept',profile:{...api.workflow.profile,title:'Old name'},visibility:'hidden',isDefault:false}
  api['profiles/kept']=existing
  api['profiles/kept/lineage']=[existing]
  const send=globalThis.fetch
  globalThis.fetch=async(url,options)=>{
    if (url.pathname.endsWith('/profiles') && options.method==='POST') return Response.json(existing,{status:201})
    return send(url,options)
  }
  const save=async()=>{
    get('#library').click()
    await tick()
    sheetButton('Save a copy').click()
    sheetButton('Save profile').click()
    await tick()
    await tick()
  }
  await save()
  assert.equal(get('#sheet').open,true)
  assert.match(get('#sheetBody .warning').textContent,/archived/)
  assert.doesNotMatch(get('#hint').textContent,/Saved/)
  sheetButton('View archived profile').click()
  await tick()
  assert.ok(sheetButton('Restore profile'))
  existing.visibility='deleted'
  await save()
  assert.match(get('#sheetBody .warning').textContent,/deleted/)
  assert.equal([...document.querySelectorAll('#sheetBody button')].some(node=>node.textContent==='View archived profile'),false)
  assert.doesNotMatch(get('#hint').textContent,/Saved/)
})

test('AI dial-in uses real history, remembers plans by person, and opens the exact recorded curve',async t=>{
  const {history,host}=sampleHistory()
  const {get,advance,writes}=await page(t,{history,preferences:{autoStock:false}})
  const dial=key=>get('[data-dial="'+key+'"]')
  get('#dialIn').click()
  await advance()
  assert.equal(get('#sheet').dataset.type,'dial')
  assert.match(get('.dial-workspace').textContent,/26 s/)
  assert.ok(get('.dial-workspace canvas'))
  dial('grinders').click()
  edit(dial('name'),'Ultra')
  edit(dial('burr'),'98LS')
  edit(dial('setting'),'4.2')
  edit(dial('step'),'0.1')
  edit(dial('rpm'),'900')
  choose(dial('direction'),'smaller')
  dial('saveMill').click()
  await advance()
  assert.match(get('.dial-workspace').textContent,/98LS/)
  dial('finer').click()
  assert.equal(dial('setting').value,'4.1')
  dial('savePlan').click()
  await advance()
  get('#close').click()
  get('#dialIn').click()
  await advance()
  assert.equal(dial('setting').value,'4.1')
  assert.equal(localStorage.getItem('trace-pro-ai:shot-note:example'),null)
  dial('review').click()
  await advance()
  assert.equal(get('.dial-review').dataset.shot,host.shots[0].id)
  assert.equal(dial('actual').value,'')
  assert.ok(dial('usePlan').hidden)
  choose(dial('usedMill'),dial('usedMill').options[1].value)
  assert.ok(dial('usePlan').hidden)
  assert.equal(dial('actualRpm').value,'')
  edit(dial('actualRpm'),'900')
  edit(dial('actual'),'4.00')
  dial('repeat').click()
  edit(dial('next'),'再做一次')
  dial('saveFeedback').click()
  await advance()
  const note=JSON.parse(localStorage.getItem('trace-pro-ai:shot-note:example')).values
  assert.equal(note.plannedGrind,undefined)
  assert.equal(note.plannedRpm,undefined)
  assert.equal(note.grind,'4.00')
  assert.equal(note.rpm,'900')
  assert.equal(note.taste,'repeat')
  assert.equal(note.next,'再做一次')
  dial('prepare').click()
  await advance()
  assert.match(get('.dial-workspace').textContent,/再做一次/)
  choose(dial('person'),'guest')
  await advance()
  assert.doesNotMatch(get('.dial-workspace').textContent,/再做一次/)
  choose(dial('person'),'self')
  await advance()
  assert.match(get('.dial-workspace').textContent,/再做一次/)
  dial('detail').click()
  await advance()
  assert.ok(get('.workspace .shot-chart'))
  assert.deepEqual(writes,[])
})

test('personal notes invalidate extracted fields on edit and leave manual numbers intact',async t=>{
  const {history}=sampleHistory()
  const {get,advance}=await page(t,{history})
  get('#shots').click()
  await advance()
  get('.journal-row').click()
  await advance()
  sheetButton('补记').click()
  const note=get('.voice-note')
  edit(note,'刻度 21，900 转，流速偏快。')
  sheetButton('提取信息').click()
  edit(get('[data-observation=rpm]'),'890')
  edit(note,'今天很好喝。')
  sheetButton('保存本机补记').click()
  const saved=JSON.parse(localStorage.getItem('trace-pro-ai:shot-note:example')).values
  assert.equal(saved.grind,undefined)
  assert.equal(saved.speed,undefined)
  assert.equal(saved.rpm,'890')
  assert.equal(saved.text,note.value)
})

test('starting a shot cancels personal history and a delayed response cannot reopen it',async t=>{
  let finish
  const {get,machine,advance}=await page(t,{review:false,history:()=>new Promise(resolve=>{finish=resolve})})
  get('#dialIn').click()
  await advance()
  assert.ok(finish)
  machine('espresso',0,'preparingForShot')
  finish(Response.json({items:[],total:0}))
  await advance()
  assert.equal(get('#sheet').open,false)
  assert.equal(get('.dial-workspace'),null)
  assert.equal(get('#action').disabled,false)
})

test('dial-in review keeps the current shot, manual corrections, roast and person through a sheet change',async t=>{
  const {history,host}=sampleHistory()
  const {get,advance,writes}=await page(t,{history})
  const dial=key=>get('[data-dial="'+key+'"]')
  get('#dialIn').click()
  await advance()
  dial('review').click()
  await advance()
  edit(dial('note'),'中浅烘焙，刻度 21，900 转，流速偏快。')
  dial('parse').click()
  dial('apply').click()
  assert.equal(dial('roast').value,'medium-light')
  edit(dial('actual'),'22')
  edit(dial('note'),'今早喝起来不错')
  assert.equal(dial('actual').value,'22')
  assert.equal(dial('actualRpm').value,'')
  assert.equal(dial('fast').getAttribute('aria-pressed'),'false')
  choose(dial('roast'),'medium-dark')
  dial('adjust').click()
  dial('memory').click()
  await advance()
  dial('review').click()
  await advance()
  assert.equal(dial('actual').value,'22')
  assert.equal(dial('adjust').getAttribute('aria-pressed'),'true')
  choose(dial('excluded'),'failed')
  dial('saveFeedback').click()
  await advance()
  dial('review').click()
  await advance()
  assert.equal(get('.dial-review').dataset.shot,host.shots[0].id)
  assert.equal(dial('excluded').value,'failed')
  assert.equal(dial('roast').value,'medium-dark')
  assert.deepEqual(writes,[])
})

test('a brew captures a guest plan at start without inventing actual readings or sending a write',async t=>{
  const {get,advance,brew,writes,api}=await page(t,{preferences:{autoStock:false}})
  api.shots={items:[],total:0}
  const dial=key=>get('[data-dial="'+key+'"]')
  get('#dialIn').click()
  choose(dial('person'),'guest')
  dial('grinders').click()
  edit(dial('name'),'Ultra')
  edit(dial('setting'),'4.2')
  edit(dial('step'),'0.1')
  edit(dial('rpm'),'900')
  choose(dial('direction'),'smaller')
  dial('saveMill').click()
  dial('finer').click()
  dial('savePlan').click()
  get('#close').click()
  brew('guest-coffee')
  await advance()
  const values=JSON.parse(localStorage.getItem('trace-pro-ai:shot-note:guest-coffee')).values
  assert.equal(values.drinker,'guest')
  assert.equal(values.plannedGrind,'4.1')
  assert.equal(values.plannedRpm,'900')
  assert.equal(values.grind,undefined)
  assert.equal(values.rpm,undefined)
  get('#dialIn').click()
  dial('review').click()
  await advance()
  assert.equal(get('.dial-review').dataset.shot,'guest-coffee')
  assert.equal(dial('usePlan').hidden,false)
  dial('usePlan').click()
  assert.equal(dial('actual').value,'4.1')
  assert.equal(dial('actualRpm').value,'900')
  dial('grinders').click()
  dial('addMill').click()
  edit(dial('name'),'Other')
  edit(dial('setting'),'5')
  edit(dial('rpm'),'1200')
  dial('saveMill').click()
  dial('review').click()
  await advance()
  assert.equal(dial('actual').value,'4.1')
  choose(dial('usedMill'),dial('usedMill').options[1].value)
  assert.ok(dial('usePlan').hidden)
  assert.equal(dial('actual').value,'')
  dial('saveFeedback').click()
  await advance()
  const corrected=JSON.parse(localStorage.getItem('trace-pro-ai:shot-note:guest-coffee')).values
  assert.match(corrected.mill,/Other/)
  assert.equal(corrected.plannedGrind,undefined)
  assert.equal(corrected.plannedRpm,undefined)
  dial('review').click()
  await advance()
  assert.ok(dial('usePlan').hidden)
  assert.match(get('.dial-evidence').textContent,/2\.9 s/)
  assert.deepEqual(writes,[])
})

test('dial-in compares aligned traces and opens a scoped assistant on saved observations',async t=>{
  const {history,host}=sampleHistory()
  const [current,previous]=host.shots
  previous.workflow=structuredClone(current.workflow)
  const storage={}
  for (const row of host.shots) {
    const values={mill:'One',bag:'private-bag',next:'private-intent',grind:'4.2',taste:row===previous?'repeat':'ok'}
    storage['trace-pro-ai:shot-note:'+row.id]=JSON.stringify({timestamp:row.timestamp,values})
  }
  const {get,advance,writes}=await page(t,{history,storage})
  const dial=key=>get('[data-dial="'+key+'"]')
  get('#dialIn').click()
  await advance()
  assert.match(get('.dial-delta').textContent,/总时长 -2 s/)
  assert.match(get('.dial-delta').textContent,/主段对齐/)
  dial('ask').click()
  await advance()
  assert.equal(get('[data-chat=scope]').value,'question')
  choose(get('[data-chat=scope]'),'pair')
  edit(get('.chat-question'),'首滴后发生了什么？')
  sheetButton('预览请求').click()
  assert.match(get('.api-preview').textContent,/duration/)
  assert.doesNotMatch(get('.api-preview').textContent,/private-bag|private-intent/)
  edit(get('[data-chat=token]'),'temporary')
  const token=get('[data-chat=token]')
  dial('analysis').click()
  await advance()
  assert.equal(token.value,'')
  assert.ok(get('.brew-row'))
  sheetButton('AI 调豆').click()
  await advance()
  assert.ok(get('.dial-delta'))
  assert.deepEqual(writes,[])
})

test('dial-in protects grinder, preparation and personal drafts across interruptions and close',async t=>{
  const {history}=sampleHistory()
  const {get,advance,emit,api,visibility}=await page(t,{history})
  const dial=key=>get('[data-dial="'+key+'"]')
  let revision=1
  async function interrupt() {
    emit('app/events',{event:'workflow.updated',data:{workflow:api.workflow,revision:++revision}})
    await advance()
    dial('reload').click()
    await advance()
  }
  function keepEditing() {
    get('#close').click()
    assert.ok(get('#discardForm'))
    get('#discardForm button').click()
  }
  get('#dialIn').click()
  dial('grinders').click()
  edit(dial('name'),'Ultra')
  edit(dial('burr'),'98LS')
  edit(dial('zero'),'2')
  edit(dial('setting'),'4.2')
  edit(dial('step'),'0.1')
  choose(dial('direction'),'smaller')
  await visibility('hidden')
  await visibility('visible')
  await advance()
  dial('reload').click()
  assert.equal(dial('name').value,'Ultra')
  assert.equal(dial('burr').value,'98LS')
  assert.equal(dial('zero').value,'2')
  keepEditing()
  dial('saveMill').click()
  dial('finer').click()
  await interrupt()
  assert.equal(dial('setting').value,'4.1')
  keepEditing()
  dial('savePlan').click()
  get('#close').click()
  assert.equal(get('#sheet').open,false)
  get('#dialIn').click()
  dial('memory').click()
  edit(dial('goal'),'巧克力')
  choose(dial('cadence'),'testing')
  edit(dial('newName'),'Alex')
  await interrupt()
  assert.equal(dial('goal').value,'巧克力')
  assert.equal(dial('cadence').value,'testing')
  assert.equal(dial('newName').value,'Alex')
  keepEditing()
  dial('savePerson').click()
  dial('memory').click()
  assert.equal(dial('newName').value,'Alex')
  dial('addPerson').click()
  assert.equal(dial('goal').value,'')
  assert.equal(dial('newName').value,'')
  choose(dial('person'),'self')
  dial('grinders').click()
  dial('addMill').click()
  edit(dial('name'),'Hand')
  choose(dial('kind'),'hand')
  await interrupt()
  assert.equal(dial('name').value,'Hand')
  assert.ok(dial('rpm').parentElement.hidden)
  get('#close').click()
  get('#discardForm button:last-child').click()
  get('#dialIn').click()
  dial('grinders').click()
  assert.equal(dial('name').value,'Ultra')
  dial('addMill').click()
  assert.equal(dial('name').value,'')
})

test('dial-in skips cleaning cycles and keeps unnamed guests out of automatic taste comparisons',async t=>{
  const {history,host}=sampleHistory()
  const [latest,prior]=host.shots
  prior.workflow=structuredClone(latest.workflow)
  const cycle=structuredClone(latest)
  cycle.id='cleaning-cycle'
  cycle.timestamp=new Date(Date.parse(latest.timestamp)+120000).toISOString()
  cycle.workflow.profile.beverage_type='cleaning'
  host.shots.unshift(cycle)
  const storage={}
  for(const row of host.shots) {
    const values={drinker:'guest',mill:'One',taste:'repeat',grind:'4.2',next:'try this again'}
    storage['trace-pro-ai:shot-note:'+row.id]=JSON.stringify({timestamp:row.timestamp,values})
  }
  const {get,advance}=await page(t,{history,storage})
  const dial=key=>get('[data-dial="'+key+'"]')
  get('#dialIn').click()
  choose(dial('person'),'guest')
  await advance()
  assert.equal(get('.dial-advice'),null)
  assert.equal(document.querySelectorAll('[data-dial=record]').length,2)
  dial('review').click()
  await advance()
  assert.equal(get('.dial-review').dataset.shot,latest.id)
  assert.equal(get('.dial-delta'),null)
  assert.equal(dial('better'),null)
  dial('analysis').click()
  await advance()
  assert.equal(sheetButton('对比同批满意杯').hidden,true)
})

test('export includes all dial-in data and leaves machine data and local cleanup rules out',async t=>{
  const memory={selected:'guest',people:[{id:'self'},{id:'guest',goal:'sweet'}],mills:[]}
  const values={taste:'repeat',text:'sweet'}
  const storage={'trace-pro-ai:dial:v1':JSON.stringify(memory),'trace-pro-ai:shot-note:a':JSON.stringify({timestamp:'2026-10-15T12:30:00Z',values}),
    'trace-pro-ai:history-cleanup':'private','trace-pro-ai:service':'private','trace-pro:shot-note:b':'private'}
  const {get,writes}=await page(t,{storage})
  get('#settings').click()
  const action=[...document.querySelectorAll('.settings-content button')].find(button=>button.textContent.startsWith('导出调豆数据'))
  action.click()
  const text=get('.dial-backup').value
  assert.doesNotMatch(text,/private/)
  const data=JSON.parse(text)
  assert.deepEqual(data.memory,memory)
  assert.deepEqual(data.notes[0].values,values)
  assert.deepEqual(writes,[])
})
