import { dyeManagesStock, beanPatch, remaining, saveMark, shotDose, deduct } from './inventory.js'
import { countLabel, dateLocale, t, translateExample } from './i18n.js'
import { planOf, pretty, shortName } from './recipe.js'
import { analyze, detailsFor, invalidateUsage, metadata, statsFor } from './analysis.js'
import { compareShots, exportActions, numbers, ratioText, shotChart, shotPreview, trends } from './reports.js'
import { weightNotice } from './session.js'
import { historyCleanup } from './cleanup.js'
import { shotCoach } from './coach.js'

const id = encodeURIComponent
const compact = items => items.filter(Boolean).join(' · ')
const dateFormats = new Map()
function date(value) {
  const locale = dateLocale()
  const stamp = new Date(value)
  if (!Number.isFinite(stamp.getTime())) return stamp.toLocaleString(locale)
  if (!dateFormats.has(locale)) {
    dateFormats.set(locale,new Intl.DateTimeFormat(locale,{
      year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric',hour12:false
    }))
  }
  return dateFormats.get(locale).format(stamp)
}
const contextLine = ctx => compact([ctx.coffeeName,ctx.grinderModel,ctx.grinderSetting && t('刻度 ') + ctx.grinderSetting])
const doseLine = plan => pretty(plan.dose) + ' → ' + pretty(plan.weight) + ' g'
const roastDay = batch => batch.roastDate?.slice(0,10) || ''

function batchLine(batch) {
  const day = roastDay(batch)
  const now = new Date()
  const days = Math.round((Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()) - Date.parse(day)) / 86400000)
  return compact([day, days >= 0 && t('养豆 ') + countLabel(days,'天'),batch.roastLevel, batch.weightRemaining != null ? t('余 ') + pretty(batch.weightRemaining) + ' g' : t('库存未记')])
}

export function journal(ui) {
  const {gateway, sheet, append, button, field, submit, error, close, selectProfile, setGhost, current, draftContext} = ui
  const request = (...args) => gateway.request(...args)
  const bestKey = 'trace-pro-ai:best'
  const best = new Map()
  const coach = shotCoach(ui,date,shot,compare)
  function compare(a,b,back=list,backLabel) {
    compareShots(ui,a,b,comparison,back,coach,backLabel || (back===list?t('返回历史'):t('分析中心')))
  }
  try {
    if (!gateway.demo) {
      for (const [key,value] of JSON.parse(localStorage.getItem(bestKey) || '[]')) best.set(key,value)
    }
  } catch {}

  function protectedShots() {
    const ids = new Set([...best.values(),ui.reference(),ui.recorder.shotId,...ui.editedShots()])
    if (!gateway.demo) {
      ids.add(localStorage.getItem('trace-pro-ai:reference'))
      for (const [,shotId] of JSON.parse(localStorage.getItem(bestKey) || '[]')) ids.add(shotId)
    }
    return ids
  }
  const cleanup = historyCleanup(ui,protectedShots,deleteShot,coach.markedForRepeat)

  function item(container, title, description, click, value = '', meta = '') {
    const row = button(container, '', click, 'journal-row')
    const main = append('span', '', row)
    append('strong', title, main)
    if (description) append('small', description, main)
    if (value || meta) {
      const aside = append('span', '', row, 'journal-aside')
      if (value) append('span', value, aside, 'journal-stat')
      if (meta) append('small', meta, aside)
    }
    return row
  }

  async function beans() {
    const panel = sheet('beans',t('我的咖啡豆'))
    if (!panel) return
    const actions = append('div','',panel,'filters')
    button(actions,t('＋ 添加豆子'),()=>beanForm())
    button(actions,t('磨豆机与刻度'),()=>grinders())
    const wait = append('p',t('正在读取…'),panel)
    try {
      const [all,batches] = await Promise.all([request('beans'),request('bean-batches')])
      if (!panel.isConnected) return
      wait.textContent = all.length ? t('选择咖啡豆查看批次、库存和上次参数。') : t('先添加咖啡豆，再登记烘焙批次。')
      const byBean = new Map()
      for (const batch of batches) {
        if (!byBean.has(batch.beanId)) byBean.set(batch.beanId,[])
        byBean.get(batch.beanId).push(batch)
      }
      const currentBatch = draftContext().beanBatchId
      for (const bean of all) {
        const stock = byBean.get(bean.id) || []
        const total = stock.reduce((sum,batch)=>sum+(batch.weightRemaining || 0),0)
        const left = stock.length && stock.every(batch=>batch.weightRemaining != null) ? pretty(total) + ' g' : ''
        const active = stock.some(batch=>batch.id === currentBatch)
        const row = item(panel, bean.name, compact([bean.roaster,bean.processing]),
          () => details(bean), left, countLabel(stock.length,'批'))
        if (active) {
          row.setAttribute('aria-current', 'true')
          append('span', t('当前'), row.querySelector('strong'), 'current-bean')
        }
      }
    } catch (err) { error(panel,err) }
  }

  function beanForm(bean) {
    const panel = sheet('editBean',bean ? t('编辑咖啡豆') : t('添加咖啡豆'))
    if (!panel) return
    const name = field(panel,t('豆名'),bean?.name)
    const roaster = field(panel,t('烘焙商'),bean?.roaster)
    const region = field(panel,t('产区'),bean?.region)
    const processing = field(panel,t('处理方式'),bean?.processing)
    const notes = field(panel,t('风味笔记'),bean?.notes,'textarea')
    ui.protectForm(panel,'bean:'+(bean?.id || ''),[name,roaster,region,processing,notes],bean?.updatedAt)
    submit(panel,t('保存咖啡豆'),async commit=>{
      if (!name.value.trim() || !roaster.value.trim()) throw Error(t('请填写豆名和烘焙商。'))
      const data = {name:name.value.trim(),roaster:roaster.value.trim(),region:region.value,processing:processing.value,notes:notes.value}
      let saved
      if (bean) {
        const path = 'beans/'+id(bean.id)
        const fresh = await request(path)
        if (!commit()) return
        const patch = beanPatch(bean,fresh,data)
        saved = Object.keys(patch).length ? await request(path,'PUT',patch) : fresh
      } else if (commit()) saved = await request('beans','POST',data)
      if (panel.isConnected) saved?.id ? details(saved) : beans()
    })
  }

  async function details(bean) {
    const panel = sheet('bean',bean.name)
    if (!panel) return
    append('p',compact([bean.roaster,bean.region,bean.processing,bean.notes]),panel)
    const actions = append('div','',panel,'filters')
    button(actions,t('全部豆子'),beans)
    button(actions,t('编辑资料'),()=>beanForm(bean))
    button(actions,t('＋ 添加批次'),()=>batchForm(bean))
    button(actions,t('萃取记录'),()=>history(bean.id))
    try {
      filters = {beanId:bean.id}
      offset = 0
      pick = null
      const [stock,rows] = await Promise.all([request('beans/'+id(bean.id)+'/batches'),metadata(gateway,()=>panel.isConnected,filters)])
      if (!panel.isConnected) return
      const {rating,common,highest} = statsFor(rows)
      numbers(ui,panel,[[t('杯数'),rows.length],[t('平均评分'),pretty(rating)],[t('常用曲线'),shortName(common?.title) || '—']])
      const marked = rows.find(row=>row.id===best.get(bean.id))
      const featured = new Map()
      for (const [label,record] of [[t('上次 · '),rows[0]],[t('最高分 · '),highest],[t('★ 最佳')+' · ',marked]]) {
        if (record) featured.set(record,(featured.get(record) || '')+label)
      }
      for (const [record,title] of featured) {
        const plan = planOf(record.workflow)
        const ctx = plan.context
        const rating = record.annotations?.enjoyment
        item(panel,title+shortName(plan.profile.title),contextLine(gateway.displayContext(ctx)),
          ()=>shot(record.id),doseLine(plan),compact([rating!=null ? rating+t(' 分') : '',date(record.timestamp)]))
        if (ctx.grinderSetting) {
          button(panel,t('复用研磨刻度')+' · '+ctx.grinderSetting,()=>{
            const {grinderSetting,grinderId,grinderModel,grinderBurrs,grinderRpm} = ctx
            try { ui.setContext({grinderSetting,grinderId,grinderModel,grinderBurrs,grinderRpm}) }
            catch (err) { error(panel,err) }
          })
        }
      }
      append('h3',t('烘焙批次'),panel)
      if (!stock.length) append('p',t('添加烘焙批次后即可选用这款豆子。'),panel)
      for (const batch of stock) {
        const row = append('div','',panel,'stock')
        const dose = gateway.plan?.dose
        const left = batch.weightRemaining
        const cups = dose > 0 && left != null ? t('约 {n} 杯',{n:Math.floor(left/dose)}) : ''
        const low = ui.preferences.lowStock > 0 && left != null && left <= ui.preferences.lowStock
        append('p',compact([batchLine(batch),cups,low ? t('低库存') : '']),row,low ? 'warning' : '')
        button(row,t('选用此批'),()=>grinders(bean,batch))
        button(row,t('调整库存'),()=>batchForm(bean,batch))
      }
    } catch (err) { error(panel,err) }
  }

  function batchForm(bean,batch) {
    const panel = sheet('batch',batch ? t('调整库存') : t('添加批次'))
    if (!panel) return
    const roasted = field(panel,t('烘焙日期'),batch ? roastDay(batch) : '','date')
    const level = field(panel,t('烘焙程度'),batch?.roastLevel)
    const weight = field(panel,batch ? t('剩余克数') : t('初始克数'),batch?.weightRemaining,'number',0,1000000,.1)
    if (batch) {
      const dose = gateway.plan?.dose
      if (dose > 0 && batch.weightRemaining != null) {
        const subtract = button(panel,t('扣除一杯 ') + pretty(dose) + ' g',()=>{
          try {
            if (!weight.checkValidity()) throw Error(t('请输入有效克数。'))
            weight.value = remaining(weight.value,dose)
          } catch (err) { error(panel,err) }
        })
        subtract.disabled = true
        dyeManagesStock(gateway).then(managed=>{
          subtract.disabled = managed
          if (managed) subtract.textContent = t('库存由 DYE2 管理，请查看批次余量。')
        }).catch(err=>error(panel,err))
      }
    }
    ui.protectForm(panel,'batch:'+bean.id+':'+(batch?.id || ''),[roasted,level,weight],batch?.updatedAt)
    submit(panel,t('保存批次'),async commit=>{
      if (!weight.value || !weight.checkValidity()) throw Error(t('请输入有效克数。'))
      const data = {roastDate:roasted.value ? roasted.value + 'T00:00:00Z' : null,roastLevel:level.value || null}
      if (batch) {
        const path = 'bean-batches/'+id(batch.id)
        const fresh = await request(path)
        if (!commit()) return
        if (fresh.updatedAt !== batch.updatedAt || fresh.weightRemaining !== batch.weightRemaining) throw Error(t('库存有变，请重新打开批次。'))
        await request(path,'PUT',{...data,weightRemaining:+weight.value})
      } else if (commit()) await request('beans/'+id(bean.id)+'/batches','POST',{...data,weight:+weight.value})
      if (panel.isConnected) details(bean)
    })
  }

  async function grinders(bean,batch) {
    const panel = sheet('grinder',bean ? bean.name : t('磨豆机与刻度'))
    if (!panel) return
    if (batch) append('p',batchLine(batch),panel)
    const context = draftContext()
    try {
      const list = await request('grinders')
      if (!panel.isConnected) return
      const options = append('select','',panel,'entry')
      options.setAttribute('aria-label',t('磨豆机'))
      append('option',context.grinderModel || t('沿用当前磨豆机'),options).value = ''
      for (const grinder of list) append('option',grinder.model,options).value = grinder.id
      append('option',t('＋ 新增磨豆机'),options).value = 'new'
      const model = field(panel,t('新磨豆机型号'),'')
      model.parentElement.hidden = true
      const setting = field(panel,t('研磨刻度'),context.grinderSetting)
      options.onchange = () => {
        model.parentElement.hidden = options.value !== 'new'
        setting.value = options.value && options.value !== context.grinderId ? '' : context.grinderSetting || ''
      }
      ui.protectForm(panel,'grinder:'+(batch?.id || ''),[options,model,setting],context.grinderId)
      model.parentElement.hidden = options.value!=='new'
      submit(panel,t('带入下一杯草稿'),async commit=>{
        if (!gateway.workflowReady) throw Error(t('请先读取当前配方。'))
        if (options.value === 'new' && !model.value.trim()) throw Error(t('请填写磨豆机型号。'))
        if (!commit()) return
        const grinder = options.value === 'new' ? await request('grinders','POST',{model:model.value.trim()}) : list.find(g=>g.id===options.value)
        if (!panel.isConnected) return
        const changes = {grinderSetting:setting.value.trim() || null}
        if (bean) Object.assign(changes,{coffeeName:bean.name,coffeeRoaster:bean.roaster,beanBatchId:batch.id})
        if (grinder) Object.assign(changes,{grinderModel:grinder.model,grinderId:grinder.id,grinderBurrs:grinder.burrs ?? null,grinderRpm:null})
        ui.setContext(changes)
      })
    } catch (err) { error(panel,err) }
  }

  let filters = {}
  let offset = 0
  let pick = null

  function history(beanId = '') {
    filters = beanId ? {beanId} : {}
    offset = 0
    pick = null
    return list()
  }

  const list = ()=>showHistory()

  function historyFilters(panel,active) {
    const actions = append('div','',panel,'filters')
    const open = button(actions,t('筛选'),()=>{
      form.hidden = controls.hidden = !form.hidden
      if (!form.hidden) loadFilters()
    })
    const favorites = button(actions,t('★ 最佳'),()=>{
      filters.best = !filters.best
      offset = 0
      list()
    })
    favorites.setAttribute('aria-pressed',!!filters.best)
    button(actions,t('萃取统计'),()=>trends(ui,list))
    if (!pick) button(actions,t('AI 调豆'),()=>coach.dial.show('memory'))
    if (!pick) button(actions,t('自动清理'),()=>cleanup.setup(list))
    if (pick) button(actions,t('取消对比'),()=>{pick=null;list()})
    if (ui.reference?.() || ui.ghost()) button(actions,t('移除参考曲线'),()=>{setGhost(null);close()})
    if (!pick) button(actions,t('管理'),()=>showHistory(new Map()),'manage-shots')
    const form = append('div','',panel,'history-filters')
    const inputs = {}
    const search = append('input','',form,'entry')
    search.type = 'search'
    search.placeholder = t('关键词')
    search.setAttribute('aria-label',search.placeholder)
    search.value = filters.search || ''
    inputs.search = search
    const options = (key,label,items)=>{
      const select = append('select','',form,'entry')
      select.setAttribute('aria-label',label)
      append('option',label,select).value = ''
      for (const [value,text] of items) append('option',text,select).value = value
      if (filters[key] && !items.some(([value])=>value===filters[key])) append('option',key==='profileTitle' ? shortName(filters[key]) : filters[key],select).value=filters[key]
      select.value = filters[key] || ''
      inputs[key] = select
      return select
    }
    const profile = options('profileTitle',t('曲线名称'),[])
    const known = new Set([filters.profileTitle])
    let loading = false
    async function loadTitles() {
      if (loading) return
      loading = true
      try {
        let offset = 0
        while (active()) {
          const page = await request('shots?limit=100&offset='+offset)
          if (!active() || !page.items.length) return
          for (const record of page.items) {
            const title = record.workflow?.profile?.title
            if (!title || known.has(title)) continue
            known.add(title)
            append('option',shortName(title),profile).value = title
          }
          offset += page.items.length
          if (offset>=page.total) return
        }
      } catch (err) { loading = false; error(panel,err) }
    }
    options('minEnjoyment',t('最低评分'),[5,6,7,8,9,10].map(n=>[String(n),'≥ '+n+t(' 分')]))
    options('order',t('最新在前'),[['asc',t('最早在前')]])
    const controls = append('div','',panel,'filters')
    const apply = button(controls,t('应用筛选'),()=>{
      filters = {best:filters.best}
      for (const [key,input] of Object.entries(inputs)) {
        const value = key==='search' ? input.value.trim() : input.value
        if (value) filters[key] = value
      }
      offset = 0
      list()
    },'emphasis')
    button(controls,t('重置'),()=>{filters={};offset=0;list()})
    form.onkeydown = event=>{if (event.key==='Enter') apply.click()}
    const filtered = Object.keys(filters).some(key=>key!=='best')
    open.setAttribute('aria-pressed',filtered)
    form.hidden = controls.hidden = !filtered
    let requestedChoices = false
    function loadFilters() {
      void loadTitles()
      if (requestedChoices) return
      requestedChoices = true
      apply.disabled = Boolean(filters.beanId || filters.beanBatchId || filters.grinderId)
      choices().catch(err=>error(panel,err)).finally(()=>{apply.disabled=false})
    }
    async function choices() {
      const [beans,batches,mills] = await Promise.all(['beans','bean-batches','grinders'].map(path=>request(path).catch(()=>[])))
      if (!active()) return
      const names = new Map(beans.map(row=>[row.id,row.name]))
      const bean = options('beanId',t('全部豆子'),[...names])
      const batch = options('beanBatchId',t('烘焙批次'),batches.map(row=>[row.id,compact([names.get(row.beanId),roastDay(row),row.roastLevel]) || row.id]))
      options('grinderId',t('磨豆机'),mills.map(row=>[row.id,row.model]))
      bean.onchange = ()=>{
        for (const [i,item] of batches.entries()) batch.options[i+1].hidden = !!bean.value && item.beanId!==bean.value
        if (batch.selectedOptions[0]?.hidden) batch.value = ''
      }
      bean.onchange()
    }
    if (filtered) loadFilters()
  }

  function selectionBar(panel,selected) {
    const bar = append('div','',panel,'filters shot-selection')
    const count = append('strong','',bar)
    count.setAttribute('role','status')
    const rows = new Map()
    const allSelected = ()=>[...rows.keys()].every(record=>selected.has(record.id))
    const all = button(bar,'',()=>{
      const remove = allSelected()
      for (const record of rows.keys()) {
        if (remove) selected.delete(record.id)
        else selected.set(record.id,record)
      }
      refresh()
    })
    const download = button(bar,t('导出所选'),()=>exportSelected(selected))
    const analyzeSelected = button(bar,t('分析所选'),()=>coach.dashboard([...selected.keys()],()=>showHistory(selected),true))
    button(bar,t('取消'),list)
    const remove = button(bar,t('删除'),()=>confirmDelete(selected),'delete-shots')
    function refresh() {
      count.textContent = t('已选 {n} 杯',{n:selected.size})
      all.disabled = !rows.size
      all.textContent = rows.size && allSelected() ? t('取消全选本页') : t('全选本页')
      analyzeSelected.disabled = download.disabled = remove.disabled = !selected.size
      for (const [record,row] of rows) row.setAttribute('aria-pressed',selected.has(record.id))
    }
    refresh()
    return {
      add(record,row) {
        rows.set(record,row)
        row.onclick = ()=>{
          if (!selected.delete(record.id)) selected.set(record.id,record)
          refresh()
        }
      },
      refresh
    }
  }

  async function exportSelected(selected) {
    const panel = sheet('exportShots',t('导出所选')+' · '+countLabel(selected.size,'杯'))
    if (!panel) return
    button(panel,t('返回选择'),()=>showHistory(selected))
    const wait = append('p',t('读取中…'),panel)
    const results = []
    let loaded = 0
    await detailsFor(gateway,[...selected.values()],()=>panel.isConnected,(value,index)=>{
      results[index] = value
      wait.textContent = t('读取中…')+' '+(++loaded)+' / '+selected.size
    })
    if (!panel.isConnected) return
    wait.remove()
    if (!results.every(Boolean)) return error(panel,Error(t('部分记录读取失败，请返回选择后重试。')))
    exportActions(ui,panel,results)
  }

  function confirmDelete(selected) {
    const panel = sheet('deleteShots',t('永久删除 {n} 杯记录？',{n:selected.size}))
    if (!panel) return
    const stars = new Set(best.values())
    append('p',gateway.demo ? t('仅删除本次演示中的记录。') : t('记录、曲线、评分和笔记将从 Decaid 永久删除，无法撤销。已扣的咖啡豆库存不会退回。'),panel,'warning')
    const actions = append('div','',panel,'filters shot-selection')
    const cancel = button(actions,t('取消'),()=>showHistory(selected))
    const confirm = button(actions,t('确认删除'),async()=>{
      if (!panel.isConnected || confirm.disabled) return
      confirm.disabled = cancel.disabled = true
      await deleteShots(panel,selected,progress)
    },'delete-shots')
    const progress = append('span','',actions)
    progress.setAttribute('role','status')
    const records = append('ul','',panel,'delete-list')
    for (const record of selected.values()) {
      const line = append('li',compact([date(record.timestamp),shortName(record.workflow?.profile?.title)]),records)
      if (stars.has(record.id)) append('span',t('★ 最佳'),line,'journal-best')
      if (ui.reference()===record.id) append('span',t('参考曲线'),line,'journal-best')
    }
  }

  async function confirmRemoval(shotId) {
    const path = 'shots/'+id(shotId)
    try {
      const result = await request(path,'DELETE')
      if (result?.success && result.id===shotId) return true
    } catch (err) {
      if (err.status===404) return true
    }
    try { await request(path) }
    catch (err) { return err.status===404 }
    return false
  }

  async function deleteShot(shotId) {
    if (!await confirmRemoval(shotId)) return false
    invalidateUsage(gateway)
    coach.remove(shotId)
    ui.forgetShot(shotId)
    return true
  }

  async function deleteShots(panel,selected,progress) {
    const total = selected.size
    let processed = 0
    let storageFailed = false
    for (const shotId of selected.keys()) {
      if (!panel.isConnected || gateway.canStop || !gateway.online) break
      progress.textContent = t('正在删除 {current} / {total}',{current:++processed,total})
      if (!await deleteShot(shotId)) continue
      selected.delete(shotId)
      for (const [bean,marked] of best) {
        if (marked!==shotId) continue
        best.delete(bean)
        try { if (!gateway.demo) localStorage.setItem(bestKey,JSON.stringify([...best])) }
        catch { storageFailed = true }
      }
    }
    if (!panel.isConnected) return
    const message = compact([t('已删除 {n} 杯',{n:total-selected.size}),
      selected.size && t('{n} 杯未确认，请核对后重试。',{n:selected.size}),
      storageFailed && t('本机存储空间不足，标记未保存。')])
    return showHistory(selected.size ? selected : null,message)
  }

  async function showHistory(selected=null,message='') {
    const panel = sheet('shots',pick ? t('选择第二杯 B') : t('萃取历史'))
    if (!panel) return
    const active = ()=>panel.isConnected
    if (message) append('p',message,panel,selected?'warning':'').setAttribute('role','status')
    const selection = selected && selectionBar(panel,selected)
    if (!selection) historyFilters(panel,active)
    const wait = append('p',t('读取中…'),panel)
    const rows = append('div','',panel)
    try {
      const {best:onlyBest,...query} = filters
      const size = 20
      let page
      const stars = new Set(best.values())
      if (onlyBest) {
        const matches = stars.size ? (await metadata(gateway,active,query)).filter(row=>stars.has(row.id)) : []
        page = {total:matches.length,items:matches.slice(offset,offset+size)}
      } else page = await request('shots?'+new URLSearchParams({...query,offset,limit:size}))
      if (!active()) return
      if (offset && !page.items.length) {
        offset = Math.max(0,Math.min(offset-size,Math.floor((page.total-1)/size)*size))
        return showHistory(selected,message)
      }
      wait.textContent = page.items.length ? (offset+1)+'–'+(offset+page.items.length)+' / '+countLabel(page.total,'杯') : t('暂无记录。')
      if (!selection && !pick && page.items.length) {
        button(panel.querySelector('.filters'),t('分析中心'),()=>coach.dashboard(page.items.map(row=>row.id),list))
      }
      const stats = []
      for (const record of page.items) {
        const {profile,context} = record.workflow || {}
        const rating = record.annotations?.enjoyment
        const row = item(rows,shortName(profile?.title),contextLine(gateway.displayContext(context || {})),
          ()=>shot(record.id),rating!=null ? rating+t(' 分') : '',pretty(shotDose(record))+' g → …')
        if (pick?.record.id===record.id) row.disabled = true
        append('small',date(record.timestamp),row.firstElementChild,'journal-date')
        if (stars.has(record.id)) append('span',t('★ 最佳'),row.querySelector('strong'),'journal-best')
        if (ui.reference()===record.id) append('span',t('参考曲线'),row.querySelector('strong'),'journal-best')
        selection?.add(record,row)
        stats.push(row.querySelector('.journal-aside small'))
      }
      selection?.refresh()
      if (offset) button(panel,t('上一页'),()=>{offset-=size;showHistory(selected)})
      if (offset+size < page.total) button(panel,t('下一页'),()=>{offset+=size;showHistory(selected)})
      const results = []
      const styles = selection ? null : getComputedStyle(rows)
      const colors = styles && {pressure:styles.getPropertyValue('--pressure'),inlet:styles.getPropertyValue('--inlet'),outlet:styles.getPropertyValue('--outlet')}
      await detailsFor(gateway,page.items,active,(value,i)=>{
        const local = value && value.stats.duration==null && value.record.id===ui.recorder.shotId && ui.recorder.points.length
        const display = local ? analyze(value.record,ui.recorder,true) : value
        if (!selection) shotPreview(ui,rows.children[i],display,colors)
        stats[i].textContent = display ? pretty(display.dose)+' → '+pretty(display.stats.netWeight)+' g · '+ratioText(display)+' · '+pretty(display.stats.duration)+' s' : '—'
        results[i] = value
      })
      if (!selection && active() && results.length && results.every(Boolean)) {
        append('small',t('导出本页记录'),panel)
        exportActions(ui,panel,results)
      }
    } catch (err) { error(panel,err) }
  }

  function tasteFeedback(panel,actions,form,notes,initial) {
    const group = append('div','',panel,'filters taste-feedback')
    panel.prepend(group)
    group.setAttribute('role','group')
    group.setAttribute('aria-label',t('口感反馈'))
    const choices = ['满意，想复现','还想调']
    const later = t('稍后再说')
    let previous = notes.value
    function feedback(text) {
      const line = text.slice(text.lastIndexOf('\n')+1)
      return choices.find(key=>translateExample(line,key)===t(key))
    }
    function select(label) {
      for (const item of group.children) item.setAttribute('aria-pressed',item.textContent===label)
    }
    for (const label of [...choices.map(key=>t(key)),later]) {
      button(group,label,()=>{
        if (notes.readOnly) return
        const lines = previous ? previous.split('\n') : []
        if (feedback(previous)) lines.pop()
        notes.value = label===later ? previous : [...lines,label].join('\n')
        panel.remember()
        select(label)
        if (label===later) actions.after(form)
        else group.after(form)
      })
    }
    function sync() {
      previous = notes.value
      select(t(feedback(previous)))
    }
    notes.addEventListener('input',sync)
    sync()
    if (initial != null) group.children[initial].click()
  }

  async function shot(shotId,recap=false,stockMessage='',initialFeedback=null,back=list,backLabel) {
    if (back!==list) pick=null
    if (recap) { pick=null; filters={}; offset=0 }
    const panel = sheet('record',recap ? t('萃取总结') : t('萃取详情'))
    if (!panel) return
    let data,batch
    const goBack = ()=>back(data,batch)
    if (stockMessage) append('p',stockMessage,panel)
    if (recap) button(panel,t('收起'),close)
    else button(panel,backLabel || (back===list?t('返回历史'):t('分析中心')),goBack)
    try {
      const path = 'shots/'+id(shotId)
      const record = await request(path)
      if (!panel.isConnected) return
      if (record?.id!==shotId) throw Error(t('记录不存在'))
      const live = ui.recorder.shotId===shotId && ui.recorder.points.length && (recap || !record.measurements?.length)
      data = analyze(record,live ? ui.recorder : null)
      const {plan,stats,points,dose,delta} = data
      if (!recap && pick && pick.record.id!==shotId) {
        const first = pick
        pick = null
        return compare(first,data)
      }
      append('h3',shortName(data.title),panel)
      append('p',compact([date(record.timestamp),contextLine(gateway.displayContext(plan.context))]),panel)
      shotChart(ui,panel,data)
      numbers(ui,panel,[[t('粉量'),pretty(dose)+' g'],[t('液重'),pretty(stats.netWeight)+' g'],[t('粉液比'),ratioText(data)],
        [t('总时长'),pretty(stats.duration)+' s'],[t('首滴估算 s'),pretty(stats.first)],[t('出液时长 s'),pretty(stats.output)],
        [t('平均杯流 g/s'),pretty(stats.average)],[t('峰压'),pretty(stats.peak)+' bar'],[t('液重偏差'),(delta>0?'+':'')+pretty(delta)+' g']])
      if (stats.issue) {
        const noScale = !plan.weight && !plan.profile.steps.some(step=>step.weight>0) && !points.some(point=>point.scaleTime!=null)
        append('p',noScale ? t('无秤模式，请手动监看。') : weightNotice(stats.issue),panel,noScale?'':'warning')
      }
      const actions = append('div','',panel,'filters')
      if (recap) {
        button(actions,t('再来一杯'),ui.confirmStart).disabled = !ui.canStart()
        button(actions,t('对比上一杯'),async()=>{
          try {
            const page = await request('shots?limit=2')
            const previous = page.items.find(row=>row.id!==shotId && Date.parse(row.timestamp)<=Date.parse(record.timestamp))
            if (!previous) throw Error(t('暂无记录。'))
            const prior = await request('shots/'+id(previous.id))
            if (prior?.id!==previous.id) throw Error(t('记录不存在'))
            if (panel.isConnected) compare(analyze(prior),data)
          } catch (err) { error(panel,err) }
        })
      }
      if (points.length) button(actions,t('叠加参考曲线'),()=>{setGhost(data);close()})
      button(actions,t('选为 A 对比'),()=>{pick=data;offset=0;list()})
      button(actions,t('复用配方'),()=>selectProfile(plan.profile,plan,null,record.workflow?.profileHash))
      const form = append('div','',panel,'shot-notes')
      const rating = field(form,t('评分 · 0–10'),record.annotations?.enjoyment,'number',0,10,.1)
      const notes = field(form,t('口感笔记'),record.annotations?.espressoNotes ?? record.shotNotes,'textarea')
      const written = notes.value
      ui.protectForm(panel,'shot:'+shotId,[rating,notes],record.updatedAt)
      if (recap) tasteFeedback(panel,actions,form,notes,initialFeedback)
      const batchId = plan.context.beanBatchId
      batch = batchId ? await request('bean-batches/'+id(batchId)).catch(()=>null) : null
      const bucket = batch?.beanId
      if (!panel.isConnected) return
      if (bucket && dose) {
        const stock = button(actions,t('扣除一杯 ')+pretty(dose)+' g',async()=>{
          if (!stock.dataset.confirm) {
            stock.dataset.confirm = 'true'
            stock.textContent = t('确认从这杯的批次扣减 {dose} g？',{dose:pretty(dose)})
            return
          }
          stock.disabled = true
          try {
            stock.textContent = await deduct(gateway,record) ? t('已扣库存') : t('此杯已扣库存')
          } catch (err) { error(panel,err); stock.disabled=false }
        })
        dyeManagesStock(gateway).then(managed=>{
          if (!managed || !stock.isConnected) return
          stock.disabled = true
          stock.textContent = t('库存由 DYE2 管理，请查看批次余量。')
        }).catch(()=>{})
      }
      if (bucket) {
        const label = ()=>best.get(bucket) === shotId ? t('取消最佳') : t('设为此豆最佳')
        const mark = button(actions,label(),()=>{
          try {
            saveMark(best,bucket,shotId,entries=>{
              if (!gateway.demo) localStorage.setItem(bestKey,JSON.stringify(entries))
            })
            mark.textContent = label()
          } catch { error(panel,Error(t('本机存储空间不足，标记未保存。'))) }
        })
      }
      const saveNotes = submit(panel,t('保存评分与笔记'),async commit=>{
        if (!rating.checkValidity()) throw Error(t('请填写 0 至 10 的分数。'))
        const fresh = await request(path)
        if (!commit()) return
        if (fresh.updatedAt !== record.updatedAt || fresh.annotations?.enjoyment !== record.annotations?.enjoyment ||
            (fresh.annotations?.espressoNotes ?? fresh.shotNotes) !== (record.annotations?.espressoNotes ?? record.shotNotes)) {
          throw Error(t('记录已更新，请重新打开。'))
        }
        const annotations = {enjoyment:rating.value ? +rating.value : null}
        if (notes.value !== written) annotations.espressoNotes = notes.value
        await request(path,'PUT',{annotations})
        invalidateUsage(gateway)
        if (panel.isConnected) {
          if (recap) close()
          else goBack()
          ui.notice(t('评分和笔记已保存。'))
        }
      })
      form.append(saveNotes)
      coach.attach(panel,actions,data,batch,recap)
      if (!recap) comparison(panel,stats,current())
      exportActions(ui,panel,[data])
    } catch (err) { error(panel,err) }
  }

  function comparison(panel,reference,actual,pair) {
    if (reference.issue || actual.issue) append('p',weightNotice(reference.issue || actual.issue),panel,'warning')
    const table = append('table','',panel,'comparison')
    const header = append('tr','',table)
    for (const label of [t('指标'),pair ? 'A' : t('所选记录'),pair ? 'B' : t('本页上杯'),t('差值')]) append('th',label,header)
    const metrics = [
      ['first', t('首滴估算 s'), 1], ['peak', t('峰压 bar'), 2], ['average', t('平均杯流 g/s'), 2],
      ['duration', t('总时长 s'), 1], ['output', t('出液时长 s'), 1], ['weight', t('液重 g'), 1]
    ]
    if (pair) {
      const row = append('tr','',table)
      for (const text of [t('研磨刻度'),...pair.map(shot=>shot.plan.context.grinderSetting || '—'),'—']) append('td',text,row)
      const mean = (shot,key)=>{
        const values = shot.points.map(point=>point[key]).filter(Number.isFinite)
        return values.length ? values.reduce((sum,value)=>sum+value,0)/values.length : null
      }
      const measures = shot=>({...shot.stats,dose:shot.dose,temperature:mean(shot,'temperature'),inlet:mean(shot,'inlet'),rating:shot.record.annotations?.enjoyment})
      reference = measures(pair[0])
      actual = measures(pair[1])
      metrics.push(['dose',t('粉量')+' g',1],['temperature',t('平均水温')+' °C',1],['inlet',t('平均进水')+' mL/s',2],['rating',t('评分'),1])
    }
    const valueOf = (stats, key) => key === 'weight' && 'netWeight' in stats ? stats.netWeight : stats[key]
    for (const [key, label, digits] of metrics) {
      const row = append('tr', '', table)
      const format = value => Number.isFinite(value) ? value.toFixed(digits) : '—'
      const from = format(valueOf(reference, key))
      const to = format(valueOf(actual, key))
      const delta = Number(to) - Number(from)
      const sign = delta > 0 ? '+' : delta < 0 ? '−' : ''
      for (const text of [label, from, to, sign + format(Math.abs(delta))]) append('td', text, row)
    }
  }
  function restore(entries) {
    best.clear()
    for (const [bean,shot] of entries) best.set(bean,shot)
  }
  return { dial:coach.dial, beans, history, shot, comparison, snapshot:()=>[...best], restore, checkCleanup:cleanup.check,
    resetReview:coach.resetReview, savedRecord:coach.savedRecord, autoReview:coach.autoReview }
}
