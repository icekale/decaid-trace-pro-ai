import { localizedError, t, translateExample } from './i18n.js'
import { Gateway, operations } from './gateway.js'
import { copy, segments, clamp, planOf, shortName } from './recipe.js'

const stage = (name,pump,value,seconds) => ({name,pump,[pump]:value,seconds,temperature:93,sensor:'coffee',transition:'fast',volume:0,weight:0})
function profile(title,pressure,length) {
  return {title, author:'Trace Pro AI', beverage_type:'espresso', tank_temperature:0,target_volume_count_start:1,
    steps:[stage('Preinfusion','flow',4,5),stage('Pressure hold','pressure',pressure,length),{...stage('Decline','pressure',3,6),transition:'smooth'}]}
}
const profiles = [profile('Daybreak · Lever',9,15),profile('Light · Low pressure',6,18),profile('Gentle lungo',7,24)]
function sample(plan,time,origin,weight) {
  const stages = segments(plan)
  const active = stages.find(part=>time<part.finish) || stages[stages.length-1]
  const progress = clamp((time-active.start)/Math.max(.1,active.finish-active.start),0,1)
  const target = active.from+(active.to-active.from)*progress
  const flow = active.mode==='flow'
  const pressure = flow ? Math.min(9,time*.8) : target
  const timestamp = new Date(origin + time*1000).toISOString()
  const setting = +plan.profile.steps[active.index].temperature
  const machine = {timestamp,state:{state:'espresso',substate:active.index?'pouring':'preinfusion'},profileFrame:active.index,
    pressure: Math.max(0,pressure + .12*Math.sin(time*2)),flow:flow ? target : 1.9 + .2*Math.sin(time),
    mixTemperature:setting+.3*Math.sin(time),targetMixTemperature:setting,groupTemperature:setting+.15*Math.sin(time),
    targetGroupTemperature:setting,targetPressure:pressure,targetFlow:flow ? target : 0}
  return {machine,scale:{timestamp,battery:92,weight,weightFlow:time<4?0:1.65}}
}

export class Demo extends Gateway {
  constructor(notify) {
    super('http://localhost',notify)
    this.demo = true
    this.info = {model:'Trace Pro AI Demo',GHC:false,serialNumber:'demo'}
    this.settings = {gatewayMode:'tracking',blockOnNoScale:true,scalePowerMode:'disabled',blockTareDuringShot:true,stopHotWaterAtWeight:true}
    this.state = 'idle'
    this.water = {currentLevel:48,refillLevel:6}
    this.mass = 0
    this.workflow = {id:'demo',profile:copy(profiles[0]),profileHash:'demo0',context:{targetDoseWeight:18,targetYield:36,coffeeName:t('花园拼配'),coffeeRoaster:t('示例烘焙'),beanBatchId:'batch'},
      steamSettings:{targetTemperature:150,duration:30,flow:.8},hotWaterData:{targetTemperature:80,duration:25,volume:60,flow:6},rinseData:{targetTemperature:90,duration:3,flow:5}}
    this.library = copy(profiles.map((profile,i)=>({profile,id:'demo'+i,isDefault:true})))
    this.store = new Map()
    this.data = {
      beans:[{id:'bean',name:t('花园拼配'),roaster:t('示例烘焙'),processing:t('水洗')}],
      'bean-batches':[{id:'batch',beanId:'bean',roastDate:new Date(Date.now()-864000000).toISOString(),weightRemaining:168,weight:250,roastLevel:t('中烘')}],
      grinders:[{id:'mill',model:t('演示磨豆机')}]
    }
    const origin = Date.now()-3600000
    const plan = planOf(this.workflow)
    this.shots = [{id:'example',timestamp:new Date(origin).toISOString(),workflow:copy(this.workflow),annotations:{actualYield:36,enjoyment:8},
      measurements:Array.from({length:261},(_,i)=>sample(plan,i/10,origin,Math.max(0,i-40)*36/220))}]
    const previous = copy(this.shots[0])
    previous.id = 'previous'
    previous.timestamp = new Date(origin-86400000).toISOString()
    previous.workflow.profile = copy(profiles[1])
    previous.workflow.profileHash = 'demo1'
    previous.workflow.context.grinderId = 'mill'
    previous.workflow.context.grinderModel = t('演示磨豆机')
    previous.workflow.context.grinderSetting = '4.2'
    previous.annotations = {actualYield:32,enjoyment:7.5}
    const earlier = planOf(previous.workflow)
    previous.measurements = Array.from({length:281},(_,i)=>sample(earlier,i/10,origin-86400000,Math.max(0,i-50)*32/230))
    this.shots.push(previous)
  }

  get scaleName() { return t('演示秤') }

  displayContext(context) {
    const display = {...context}
    if (context.beanBatchId === 'batch') {
      display.coffeeName = translateExample(context.coffeeName,'花园拼配')
      display.coffeeRoaster = translateExample(context.coffeeRoaster,'示例烘焙')
    }
    if (context.grinderId === 'mill') display.grinderModel = translateExample(context.grinderModel,'演示磨豆机')
    return display
  }

  sampleRow(row) {
    const result = copy(row)
    if (row.id === 'bean') {
      result.name = translateExample(row.name,'花园拼配')
      result.roaster = translateExample(row.roaster,'示例烘焙')
      result.processing = translateExample(row.processing,'水洗')
    }
    if (row.id === 'batch') result.roastLevel = translateExample(row.roastLevel,'中烘')
    if (row.id === 'mill') result.model = translateExample(row.model,'演示磨豆机')
    return result
  }

  connect() {
    if (this.online) return
    this.online = true
    this.setWorkflow(this.workflow)
    this.tick()
    this.watch = setInterval(()=>this.tick(),100)
  }

  disconnect() {
    clearInterval(this.watch)
    this.online = false
    this.epoch++
    this.state = 'idle'
    this.shot = null
    this.pending = ''
    this.workflowReady = false
  }

  change(state) {
    this.since = performance.now()
    this.origin = Date.now()
    this.state = state
    this.pending = ''
    this.sequence = state === 'espresso' ? 'pouring' : 'idle'
    if (state === 'espresso') {
      this.mass = 0
      this.shot = {id:String(this.origin),timestamp:new Date(this.origin).toISOString(),workflow:copy(this.workflow),measurements:[],annotations:{}}
      this.notify('shot',{state:'pouring',shotId:this.shot.id})
    }
    this.tick()
  }

  tick() {
    this.machineTime = this.scaleTime = performance.now()
    this.scaleConnected = true
    const elapsed = (this.machineTime - (this.since ?? this.machineTime))/1000
    const timestamp = new Date().toISOString()
    const config = this.workflow[operations[this.state]]
    if (this.brewing) {
      this.mass = Math.max(0,elapsed-4)*1.65
      const frame = sample(this.plan,elapsed,this.origin,this.mass)
      this.snapshot = frame.machine
      this.scale = frame.scale
      this.shot.measurements.push(frame)
      const timeline = segments(this.plan)
      if (elapsed >= timeline[timeline.length-1].finish || this.plan.weight > 0 && this.mass >= this.plan.weight) return this.change('idle')
    } else {
      if (config && elapsed >= config.duration) return this.change('idle')
      if (this.state === 'hotWater') {
        this.mass = elapsed*config.flow
        if (this.mass >= config.volume) return this.change('idle')
      }
      this.snapshot = {timestamp,state:{state:this.state,substate:config?'pouring':'idle'},pressure:0,flow:config?.flow || 0,mixTemperature:config?.targetTemperature ?? 93,steamTemperature:150}
      this.scale = {timestamp,battery:92,weight:this.mass,weightFlow:0}
    }
    this.notify('machine',this.snapshot)
    if (!this.brewing && this.shot) {
      this.shot.annotations.actualYield = this.mass
      this.shots.unshift(this.shot)
      this.notify('shot',{state:'finished',shotId:this.shot.id})
      this.notify('saved',this.shot)
      this.shot = null
    }
  }

  async request(path,method='GET',body) {
    if (!this.online) throw localizedError('演示已关闭')
    const url = new URL(path,'http://localhost/')
    const [type,key,extra] = url.pathname.slice(1).split('/')
    if (type === 'store') {
      if (method === 'POST') this.store.set(path,copy(body))
      return copy(this.store.get(path) ?? null)
    }
    if (type === 'profiles') {
      if (key) {
        const item = this.library.find(row=>row.id===key)
        if (!item) throw localizedError('记录不存在')
        if (extra === 'lineage') {
          const family = [item]
          let parent = item.parentId
          while (parent) {
            const row = this.library.find(candidate=>candidate.id===parent)
            if (!row || family.includes(row)) break
            family.unshift(row)
            parent = row.parentId
          }
          return copy(family.concat(this.library.filter(row=>row.parentId===key)))
        }
        if (method === 'PUT' && !item.isDefault) Object.assign(item,copy(body))
        return copy(item)
      }
      if (method !== 'POST') return copy(this.library.filter(row=>(row.visibility || 'visible') === (url.searchParams.get('visibility') || 'visible')))
      const record = {profile:copy(body.profile),id:'demo'+this.library.length,isDefault:false,parentId:body.parentId}
      this.library.push(record)
      return copy(record)
    }
    if (path === 'machine/info') return copy(this.info)
    if (path === 'machine/state') return copy(this.snapshot)
    if (type === 'machine' && key === 'state' && method === 'PUT') return this.change(extra)
    if (path === 'scale/tare') { this.mass = 0; return }
    if (path === 'settings') return copy(Object.assign(this.settings,body))
    if (path === 'workflow') {
      const next = copy(this.workflow)
      for (const [key,value] of Object.entries(body || {})) {
        if (key === 'profile') {
          next.profile = copy(value)
          next.profileHash = this.library.find(item=>JSON.stringify(item.profile) === JSON.stringify(value))?.id
        } else Object.assign(next[key],value)
      }
      return next
    }
    if (type === 'shots' && !key) {
      const filters = url.searchParams
      if (filters.has('ids')) {
        const ids = new Set(filters.getAll('ids'))
        return copy(this.shots.filter(row=>ids.has(row.id)))
      }
      const offset = +filters.get('offset')
      const rows = this.shots.filter(row=>{
        const ctx = row.workflow.context
        if (filters.has('beanId') && !this.data['bean-batches'].some(batch=>batch.beanId===filters.get('beanId') && batch.id===ctx.beanBatchId)) return false
        for (const key of ['grinderId','beanBatchId']) if (filters.has(key) && filters.get(key)!==ctx[key]) return false
        if (filters.has('minEnjoyment') && !(row.annotations.enjoyment>=+filters.get('minEnjoyment'))) return false
        const name = row.workflow.profile.title
        if (filters.has('profileTitle') && row.workflow.profile.title!==filters.get('profileTitle')) return false
        const display = this.displayContext(ctx)
        const text = [name,shortName(name),ctx.coffeeName,ctx.coffeeRoaster,ctx.grinderModel,
          display.coffeeName,display.coffeeRoaster,display.grinderModel,row.annotations.espressoNotes].join(' ')
        return text.toLowerCase().includes((filters.get('search') || '').toLowerCase())
      })
      if (filters.get('order')==='asc') rows.reverse()
      const items = rows.slice(offset,offset+(+filters.get('limit')||20)).map(({measurements,...record})=>record)
      return {total:rows.length,items:copy(items)}
    }
    const batches = extra==='batches'
    const rows = type === 'shots' ? this.shots : this.data[batches?'bean-batches':type]
    if (!Array.isArray(rows)) throw localizedError('演示不支持此操作')
    if (method==='POST') {
      const value = {id:type+rows.length,...body}
      if (batches) Object.assign(value,{beanId:key,weightRemaining:body.weight})
      rows.push(value)
      return copy(value)
    }
    if (batches) return rows.filter(row=>row.beanId===key).map(row=>this.sampleRow(row))
    if (!key) return rows.map(row=>this.sampleRow(row))
    const row = rows.find(row=>row.id===key)
    if (!row) throw localizedError('记录不存在')
    if (type==='shots' && method==='DELETE') {
      rows.splice(rows.indexOf(row),1)
      return {success:true,id:key}
    }
    if (body?.annotations) Object.assign(row.annotations,body.annotations)
    else if (body) Object.assign(row,body)
    return this.sampleRow(row)
  }
}
