import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { cupLevel, renderCup } from '../src/cup.js'
import { drawGraph } from '../src/graph.js'

const {window} = new JSDOM('<!doctype html><html><body style="--weight:#b5a4ff;--paper:#0c0e11"></body></html>')
const {document} = window

function strictContext(calls, log = []) {
  const finite = (name,args) => {
    for (const value of args) if (typeof value === 'number' && !Number.isFinite(value)) throw TypeError(name + ' received ' + value)
  }
  const gradient = args => {
    const stops = []
    return {args,stops,addColorStop(at,color) {
      if (!(at >= 0 && at <= 1)) throw RangeError('addColorStop offset ' + at)
      if (typeof color !== 'string' || !color) throw SyntaxError('addColorStop color ' + color)
      stops.push([at,color])
    }}
  }
  let state = {matrix:[1,0,0,1,0,0],globalCompositeOperation:'source-over',fillStyle:'#000',strokeStyle:'#000',lineWidth:1}
  const stack = []
  let path = []
  const point = (x,y) => {
    const [a,b,c,d,e,f] = state.matrix
    return {x:a*x + c*y + e,y:b*x + d*y + f}
  }
  const segment = (name,args) => path.push({name,points:[[args[0],args[1]],[args[2],args[3]],[args[4],args[5]]].filter(pair=>pair[1] != null).map(([x,y])=>point(x,y))})
  const draw = (name,detail) => log.push({name,...detail,state:{...state}})
  const target = {
    createLinearGradient(...args) {finite('createLinearGradient',args);return gradient(args)},
    createRadialGradient(...args) {
      finite('createRadialGradient',args)
      if (args[2] < 0 || args[5] < 0) throw RangeError('createRadialGradient radius')
      return gradient(args)
    },
    ellipse(...args) {
      finite('ellipse',args)
      if (args[2] < 0 || args[3] < 0) throw RangeError('ellipse radius ' + args[2] + ',' + args[3])
      path.push({name:'ellipse',points:[point(args[0],args[1])],rx:args[2],ry:args[3]})
    },
    arc(...args) {
      finite('arc',args)
      if (args[2] < 0) throw RangeError('arc radius ' + args[2])
      path.push({name:'arc',start:args[3],end:args[4]})
    },
    setLineDash(list) {finite('setLineDash',list)},
    measureText(text) {return {width:String(text).length*8}},
    fillText(text,left,top) {draw('fillText',{text,left,top})},
    roundRect(left,top,width,height) {draw('roundRect',{left,top,width,height})},
    save() {stack.push({...state})},
    restore() {if (stack.length) state = stack.pop()},
    setTransform(...args) {finite('setTransform',args);state.matrix = args},
    translate(x,y) {
      finite('translate',[x,y])
      const [a,b,c,d,e,f] = state.matrix
      state.matrix = [a,b,c,d,a*x + c*y + e,b*x + d*y + f]
    },
    scale(x,y) {
      finite('scale',[x,y])
      const [a,b,c,d,e,f] = state.matrix
      state.matrix = [a*x,b*x,c*y,d*y,e,f]
    },
    beginPath() {path = []},
    moveTo(...args) {finite('moveTo',args);segment('moveTo',args)},
    lineTo(...args) {finite('lineTo',args);segment('lineTo',args)},
    quadraticCurveTo(...args) {finite('quadraticCurveTo',args);segment('quadraticCurveTo',args)},
    bezierCurveTo(...args) {finite('bezierCurveTo',args);segment('bezierCurveTo',args)},
    fill(shape) {draw('fill',{path:shape ? null : path})},
    stroke(shape) {draw('stroke',{path:shape ? null : path})},
    fillRect(...args) {
      finite('fillRect',args)
      const [x,y,width,height] = args
      draw('fillRect',{corners:[point(x,y),point(x + width,y + height)]})
    }
  }
  return new Proxy(target,{
    get(object,name) {
      if (name in object) return (...args) => {calls.push(name);return object[name](...args)}
      return (...args) => {calls.push(name);finite(name,args)}
    },
    set(object,name,value) {
      if (typeof value === 'number' && !Number.isFinite(value)) throw TypeError(name + ' set to ' + value)
      if (name in state) state[name] = value
      return true
    }
  })
}

function cup(width,height) {
  const button = document.createElement('button')
  const canvas = document.createElement('canvas')
  canvas.style.cssText = '--weight:#b5a4ff;--paper:#0c0e11'
  button.append(canvas)
  document.body.append(button)
  canvas.getBoundingClientRect = () => ({width,height})
  const calls = []
  const log = []
  canvas.getContext = () => strictContext(calls,log)
  const nodes = {'#cup':button,'#cup canvas':canvas}
  return {calls,log,canvas,get:selector => nodes[selector] ?? document.createElement('span')}
}

function withCanvasGlobals(run) {
  const Path2D = class {constructor(path) {if (path != null && typeof path !== 'string') throw TypeError('Path2D')}}
  for (const name of ['moveTo','lineTo','quadraticCurveTo','bezierCurveTo','ellipse','arc','rect','closePath']) Path2D.prototype[name] = function(...args) {strictContext([])[name](...args)}
  const globals = {window,document,Path2D,getComputedStyle:window.getComputedStyle.bind(window)}
  const saved = Object.fromEntries(Object.keys(globals).map(key=>[key,globalThis[key]]))
  Object.assign(globalThis,globals)
  try {
    run()
  } finally {
    Object.assign(globalThis,saved)
    delete document.documentElement.dataset.base
  }
}

test('the Classic scale follows net yield up to the goal and leaves the close-up clear',()=>withCanvasGlobals(()=>{
  function dial(netYield,weight=36,expanded=false) {
    const {log,get}=cup(380,310)
    renderCup({netYield,plan:{weight},statsSummary:{}},get,()=>{},expanded,false,true)
    return log.map(entry=>entry.path?.[0]).filter(path=>path?.name==='arc').map(arc=>arc.end-arc.start)
  }
  assert.deepEqual(dial(18,0),[])
  assert.deepEqual(dial(18,36,true),[])
  const [range]=dial(null)
  assert.ok(range>Math.PI)
  assert.deepEqual(dial(0),[range])
  assert.deepEqual(dial(18),[range,range/2])
  assert.deepEqual(dial(36),[range,range])
  assert.deepEqual(dial(42),dial(36))
  assert.equal(cupLevel(42,36).percent,'116%')
}))

test('the dial keeps major divisions on compact screens with fewer fine ticks',()=>withCanvasGlobals(()=>{
  function ticks(width,height) {
    const {log,get}=cup(width,height)
    renderCup({netYield:18,plan:{weight:36},statsSummary:{}},get,()=>{},false,false,true)
    const dial=log.find(entry=>entry.path?.[0]?.name==='arc')
    const marks=log.filter(entry=>entry.name==='stroke' && entry.state.matrix[5]===dial.state.matrix[5])
    return marks.flatMap(entry=>entry.path.filter(part=>part.name==='lineTo').map(()=>entry.state.lineWidth))
  }
  const large=ticks(420,278)
  const compact=ticks(182,139)
  assert.ok(compact.length>=11 && compact.length<large.length)
  assert.equal(compact.filter(w=>w===Math.max(...compact)).length,11)
  assert.equal(large.filter(w=>w===Math.max(...large)).length,11)
}))

test('Pro keeps the pressure scale usable as the chart grows through the annotation breakpoint',()=>withCanvasGlobals(()=>{
  function plot(height) {
    const {canvas}=cup(1200,height)
    return drawGraph(canvas,{layout:'pro',points:[],layers:new Set(['pressure','target']),extent:30})
  }
  const short=plot(169)
  const annotated=plot(170)
  const normal=plot(200)
  assert.ok(annotated.bottom-annotated.top>=short.bottom-short.top)
  assert.equal(normal.levelMax,10)
  assert.ok(normal.levelAt(0)-normal.levelAt(10)>=138)
  assert.equal(normal.timeAt(15),short.timeAt(15))
}))

test('Pro leaves room for stage names and the cursor badge without taking height from short pressure plots',()=>withCanvasGlobals(()=>{
  const steps=[{name:'保压',pump:'pressure',pressure:9,transition:'fast',seconds:35}]
  for (const [width,height] of [[320,130],[760,160],[1200,200],[1200,400]]) {
    const {canvas,log}=cup(width,height)
    const bounds=drawGraph(canvas,{layout:'pro',points:[],plan:{profile:{steps}},layers:new Set(['temperature','weight']),ghost:[],inspector:true,cursorTime:17.1})
    const marker=log.find(entry=>entry.name==='roundRect')
    const title=log.find(entry=>entry.text==='保压')
    assert.ok(title.top>=11 && title.top<bounds.top-10)
    assert.ok(marker.top>bounds.bottom && marker.top+marker.height<=height-3)
    assert.ok(bounds.bottom-bounds.top>=height-62)
  }
}))

test('Classic keeps stage names, time labels and the replay marker inside short charts',()=>withCanvasGlobals(()=>{
  const steps=[2,6,3,32].map((seconds,index)=>({
    name:['提温','预浸','升压','升压保持'][index],pump:'pressure',pressure:9,transition:'fast',seconds
  }))
  const scene={layout:'classic',points:[],plan:{profile:{steps}},layers:new Set(['temperature','weight']),ghost:[]}
  for (const width of [360,588]) {
    let previous=0
    for (const height of [98,133,169,170,205]) {
      const {canvas,log}=cup(width,height)
      const bounds=drawGraph(canvas,{...scene,inspector:true,cursorTime:17.1})
      const title=log.find(entry=>entry.text==='升压保持')
      const time=log.find(entry=>entry.text==='0' && entry.top>bounds.bottom)
      const marker=log.find(entry=>entry.name==='roundRect')
      assert.ok(title.top>=12 && title.top<bounds.top-10)
      assert.ok(height-time.top>=12)
      assert.ok(marker.top>bounds.bottom && marker.top+marker.height<=height-3)
      assert.ok(bounds.bottom-bounds.top>previous)
      assert.equal(bounds.extent,45)
      previous=bounds.bottom-bounds.top
    }
  }
}))

test('the Classic time scale adds subdivisions inside the plot without moving samples',()=>withCanvasGlobals(()=>{
  function plot(axis, width=740) {
    const {canvas,log}=cup(width,300)
    canvas.style.setProperty('--axis',axis)
    const bounds=drawGraph(canvas,{points:[],layers:new Set(['temperature','weight']),extent:30})
    const marks=log.filter(entry=>entry.name==='stroke' && entry.state.strokeStyle===axis)
    return {bounds,marks:marks.flatMap(entry=>entry.path.filter(part=>part.name==='lineTo').map(part=>part.points[0]))}
  }
  const classic=plot('#85643a')
  const plain=plot('')
  assert.deepEqual(plain.marks.filter(point=>point.y>plain.bounds.bottom),[])
  const {bounds}=classic
  assert.equal(bounds.timeAt(15),plain.bounds.timeAt(15))
  assert.equal(bounds.bottom,plain.bounds.bottom)
  const ticks=classic.marks.filter(point=>point.y>bounds.bottom)
  assert.ok(ticks.length>7)
  assert.ok(ticks.every(point=>point.x>=bounds.left && point.x<=bounds.right && point.y<300))
  assert.ok(ticks.some(point=>near(point.x,bounds.timeAt(15))))
  assert.equal(plot('#85643a',80).bounds,null)
}))

test('the cup paints every pouring state without invalid canvas arguments',()=>withCanvasGlobals(()=>{
  for (const base of ['night','day']) {
    document.documentElement.dataset.base = base
    for (const [width,height] of [[340,296],[244,216],[420,520],[620,180]]) {
      for (const outlet of [.01,.4,.74,.75,1.65,4.5,12]) {
        for (const netYield of [.05,4.1,36,60]) {
          for (const time of [0,4.2,99999.7]) {
            for (const reduceMotion of [false,true]) {
              const {calls,get} = cup(width,height)
              const view = {live:true,inspector:false,netYield,plan:{weight:36,dose:18},point:{outlet,time},statsSummary:{first:4.2}}
              const state = [base,width,height,outlet,netYield,time,reduceMotion].join(' ')
              assert.doesNotThrow(()=>renderCup(view,get,()=>{},false,false,reduceMotion),state)
              assert.ok(calls.length > 40,state)
            }
          }
        }
      }
    }
  }
}))

const near = (first,second) => Math.abs(first - second) < 1e-6

function pourOf({width=340,height=296,outlet,netYield=18,time=4.2,reduceMotion=false,stopped=false,live=true,inspector=false}) {
  const {log,canvas,get} = cup(width,height)
  const view = {live,inspector,netYield,plan:{weight:36,dose:18},point:{outlet,time},statsSummary:{first:4.2}}
  renderCup(view,get,()=>{},false,stopped,reduceMotion)
  const centre = canvas.width / 2
  const {surface} = cupLevel(netYield,36)
  const level = ({state}) => state.matrix[3] * surface + state.matrix[5]
  const axial = point => near(point.x,centre)
  const streams = log.filter(entry=>entry.name === 'stroke' && entry.path?.[0]?.name === 'moveTo' && axial(entry.path[0].points[0]) && near(entry.path[0].points[0].y,0))
  const drops = log.filter(entry=>entry.name === 'fill' && entry.path?.length === 1 && entry.path[0].name === 'ellipse' && axial(entry.path[0].points[0]) && entry.path[0].ry > entry.path[0].rx)
  const fades = log.filter(entry=>entry.state.globalCompositeOperation !== 'source-over')
  return {log,streams,drops,fades,level,centre}
}

test('larger flows broaden the crema ripple and quiet states leave a still surface',()=>withCanvasGlobals(()=>{
  function ripples(options) {
    const {log,centre,level}=pourOf(options)
    return log.filter(entry=>{
      const shape=entry.path?.[0]
      if (entry.name!=='stroke' || shape?.name!=='ellipse') return false
      const {x,y}=shape.points[0]
      return near(x,centre) && near(y,level(entry)) && shape.rx<55
    }).map(entry=>entry.path[0].rx)
  }
  const slow=ripples({outlet:1})
  const fast=ripples({outlet:4})
  assert.ok(slow.length>0 && Math.max(...fast)>Math.max(...slow))
  assert.notDeepEqual(slow,ripples({outlet:1,time:4.4}))
  for (const state of [{reduceMotion:true},{stopped:true},{inspector:true},{live:false}]) {
    assert.deepEqual(ripples({outlet:4,...state}),[])
  }
}))

test('the first drops touch the inside floor of the glass before spreading',()=>withCanvasGlobals(()=>{
  const innerFloor=130
  for (const netYield of [.1,.4,1]) {
    const {log,level}=pourOf({netYield,outlet:.4,live:false})
    const surface=log.find(entry=>entry.name==='fill' && entry.path?.[0]?.name==='ellipse' && near(entry.path[0].points[0].y,level(entry)))
    const floorY=surface.state.matrix[5]+innerFloor*surface.state.matrix[3]
    assert.ok(level(surface)+surface.path[0].ry*surface.state.matrix[3]>=floorY)
  }
}))

test('the stream and first drops fall from the top edge of the cup panel with no spout',()=>withCanvasGlobals(()=>{
  for (const base of ['night','day']) {
    document.documentElement.dataset.base = base
    for (const [width,height] of [[340,296],[244,216],[420,520],[620,180]]) {
      for (const netYield of [.05,4.1,36,60]) {
        for (const outlet of [.75,1.65,12]) {
          for (const reduceMotion of [false,true]) {
            const state = [base,width,height,outlet,netYield,reduceMotion].join(' ')
            const {streams,drops,level} = pourOf({width,height,outlet,netYield,reduceMotion})
            assert.equal(streams.length,1,state)
            assert.equal(drops.length,0,state)
            const [stream] = streams
            const {points} = stream.path[stream.path.length - 1]
            const end = points[points.length - 1]
            assert.ok(near(end.y,level(stream)),state)
            assert.ok(stream.state.lineWidth >= 2,state)
          }
        }
        for (const outlet of [.01,.4,.74]) {
          const slow = pourOf({width,height,outlet,netYield,reduceMotion:true})
          assert.equal(slow.streams.length,1,'reduced motion streams below the bead threshold')
          assert.equal(slow.drops.length,0)
          for (const time of [0,4.2,99999.7]) {
            const state = [base,width,height,outlet,netYield,time].join(' ')
            const {streams,drops,level} = pourOf({width,height,outlet,netYield,time})
            assert.equal(streams.length,0,state)
            assert.equal(drops.length,1,state)
            const {y} = drops[0].path[0].points[0]
            if (time === 0) assert.ok(near(y,0),state)
            assert.ok(y >= -1e-6 && y <= level(drops[0]) + 1e-6,state)
          }
        }
      }
    }
  }
}))

test('the top fade only erases the falling stream and is restored before the rim and goal',()=>withCanvasGlobals(()=>{
  for (const [outlet,time] of [[.4,0],[.4,4.2],[1.65,4.2]]) {
    for (const [width,height] of [[340,296],[620,180]]) {
      const {log,streams,drops,fades,centre} = pourOf({width,height,outlet,time})
      const state = [outlet,time,width,height].join(' ')
      assert.equal(fades.length,1,state)
      const [fade] = fades
      assert.equal(fade.name,'fillRect',state)
      assert.equal(fade.state.globalCompositeOperation,'destination-out',state)
      const [first,second] = fade.corners
      assert.ok(Math.min(first.y,second.y) <= 0 && Math.max(first.y,second.y) > 0,state)
      assert.ok(Math.min(first.x,second.x) < centre && Math.max(first.x,second.x) > centre,state)
      const [x1,y1,x2,y2] = fade.state.fillStyle.args
      const {matrix} = fade.state
      assert.equal(x1,x2,state)
      assert.ok(near(matrix[1]*x1 + matrix[3]*y1 + matrix[5],0) && y2 > y1,state)
      const index = log.indexOf(fade)
      const painted = log.indexOf(streams[0] ?? drops[0])
      assert.ok(painted >= 0 && painted < index,state)
      const after = log.slice(index + 1)
      assert.ok(after.length > 0,state)
      for (const entry of after) assert.equal(entry.state.globalCompositeOperation,'source-over',state)
    }
  }
}))

test('stopped, replay and inspector states draw no pour',()=>withCanvasGlobals(()=>{
  for (const outlet of [.4,1.65]) {
    for (const state of [{stopped:true},{inspector:true},{live:false},{netYield:0}]) {
      const {streams,drops,fades} = pourOf({outlet,...state})
      const label = JSON.stringify({outlet,...state})
      assert.equal(streams.length,0,label)
      assert.equal(drops.length,0,label)
      assert.equal(fades.length,0,label)
    }
  }
}))

test('a goal reached through float noise fills the cup, shows 100% and the check, unlike a real 35.99 g',()=>withCanvasGlobals(()=>{
  for (const [netYield,percent,reached] of [[136.2 - 100.2,'100%',true],[36,'100%',true],[35.99,'99%',false],[36.04,'100%',true]]) {
    const {log,canvas,get} = cup(340,296)
    const view = {live:false,inspector:false,netYield,plan:{weight:36,dose:18},point:null,statsSummary:{first:4.2}}
    renderCup(view,get,()=>{},false,true,true)
    const goal = cupLevel(netYield,36)
    assert.equal(goal.percent,percent,String(netYield))
    const left = entry=>entry.path[0].points[0].x < canvas.width / 2 - 95 * entry.state.matrix[0]
    const marker = log.find(entry=>entry.name === 'fill' && entry.path?.[0]?.name === 'ellipse' && left(entry))
    assert.ok(marker,String(netYield))
    assert.equal(marker.path[0].rx > 5,reached,String(netYield))
    assert.equal(goal.surface <= 32,reached,String(netYield))
  }
}))
