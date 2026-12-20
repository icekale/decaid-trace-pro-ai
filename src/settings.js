import { observation } from './espresso.js'
import { languageNames, t } from './i18n.js'
import { dyeManagesStock, stockOwner, setStockDevice, compactStock } from './inventory.js'
import { defaults, layouts } from './preferences.js'
import { tankFill, tankReading } from './machine.js'
import { pretty } from './recipe.js'

export function layoutChoices(parent,{append,gateway,preferences,update},onSelect) {
  const cards = append('div','',parent,'layout-choices')
  cards.setAttribute('role','group')
  cards.setAttribute('aria-label',t('首页布局'))
  for (const [key,name] of Object.entries(layouts)) {
    const card = append('button','',cards)
    card.type = 'button'
    card.dataset.choice = key
    card.setAttribute('aria-pressed',preferences.layout===key)
    const preview = append('img','',card)
    preview.alt = ''
    preview.src = './preview-'+key+'.webp'
    append('span',t(name),card)
    card.onclick = ()=>{
      if (!card.isConnected || gateway.canStop || gateway.dispensing || gateway.busy) return
      const saved = update({layout:key})
      for (const item of cards.children) item.setAttribute('aria-pressed',item===card)
      onSelect(saved)
    }
  }
}

export function showSettings({ body, append, gateway, edition, preferences, update, reconnect, exit, info, library, edit, canEdit, demo, manage, bookmarks, bell }) {
  const modes = { tracking: t('跟踪'), disabled: t('关闭'), full: t('完整') }
  const powerModes = { disabled: t('保持现状'), displayOff: t('关闭秤屏幕'), disconnect: t('断开电子秤') }
  const channels = { inlet: t('进水流量'), outlet: t('杯中流速'), temperature: t('水温'), weight: t('液重') }
  const layout = append('div', '', body, 'settings-layout')
  const menu = append('nav', '', layout, 'settings-menu')
  menu.setAttribute('aria-label', t('设置分类'))
  const content = append('section', '', layout, 'settings-content')
  const pages = new Map([
    [t('界面与读数'), appearance], [t('曲线显示'), chart], [t('萃取与秤'), extraction], [t('设备连接'), devices], [t('关于与帮助'), about]
  ])
  let modified = false
  let saving = false
  let storageWarning
  let status
  for (const [title, render] of pages) {
    const button = append('button', title, menu)
    button.onclick = () => {
      if (saving) return
      if (modified) {
        status.textContent = t('请先保存或放弃下面的更改。')
        status.scrollIntoView({ block: 'nearest' })
        return
      }
      for (const item of menu.children) item.setAttribute('aria-current', item === button)
      content.replaceChildren()
      content.scrollTop = 0
      render()
    }
  }
  menu.firstChild.click()

  function group(title) {
    append('h3', title, content)
    return append('div', '', content, 'settings-group')
  }

  function row(parent, title, note, tag = 'label') {
    const line = append(tag, '', parent, 'setting-row')
    const copy = append('span', '', line)
    append('strong', title, copy)
    if (note) append('small', note, copy)
    return line
  }

  function action(parent, title, callback, note) {
    const button = row(parent, title, note, 'button')
    append('i', 'chevron_right', button).setAttribute('aria-hidden', 'true')
    button.onclick = callback
    return button
  }

  function option(parent, key, title, value, choices, onChange, note) {
    const line = row(parent, title, note)
    const field = append(choices ? 'select' : 'input', '', line)
    field.name = key
    field.setAttribute('aria-label', title)
    if (choices) {
      for (const [id, text] of Object.entries(choices)) append('option', text, field).value = id
      field.value = value
    } else {
      field.type = 'checkbox'
      field.setAttribute('role', 'switch')
      field.checked = value
    }
    field.onchange = () => {
      const next = choices ? field.value : field.checked
      onChange(key, typeof value === 'number' ? Number(next) : next)
    }
    return line
  }

  function localOption(parent, key, title, choices, note) {
    return option(parent, key, title, preferences[key], choices, (name, value) => {
      if (!update({ [name]: value })) storageWarning.hidden = false
    }, note)
  }

  function localNotice() {
    append('p', t('更改即时生效，保存在此设备的当前皮肤中。'), content)
    storageWarning = append('p', t('浏览器存储不可用，更改仅在本次打开期间有效。'), content, 'warning')
    storageWarning.hidden = true
  }

  function appearance() {
    const display = group(t('显示偏好'))
    option(display, 'language', t('语言'), preferences.language, { auto: t('跟随系统'), ...languageNames }, (_, language) => {
      const saved = update({language})
      const next = body.querySelector('select[name=language]')
      next.focus({preventScroll:true})
      if (!saved) body.querySelector('.warning').hidden = false
    })
    localOption(display, 'theme', t('外观'), { auto: t('跟随系统'), day: t('亮色'), night: t('暗色') })
    append('h3',t('首页布局'),content)
    layoutChoices(content,{append,gateway,preferences,update},saved=>{storageWarning.hidden=saved})
    const readings = group(t('本杯读数'))
    localOption(readings, 'precision', t('压力与流量精度'), { 1: t('一位小数'), 2: t('两位小数') })
    localOption(readings, 'review', t('萃取后自动回看'), null, t('保留本杯曲线到下次萃取。关闭后可点「上杯曲线」回看。'))
    localOption(readings, 'autoReview', t('保存后自动复盘'), null, t('在本机分析，在萃取总结中查看。'))
    localOption(readings,'focus',t('萃取时自动专注'),null,t('萃取时放大图表，保留停止和警示。'))
    const stock = group(t('豆子库存'))
    localOption(stock,'lowStock',t('低库存提醒'),Object.fromEntries([0,36,54,72,90,180].map(g=>[g,g ? g+' g' : t('关闭')])))
    if (!gateway.demo) {
      const hint = '本机负责自动扣减。优先按登记粉量扣减，缺失时用配方粉量。'
      async function configure(enabled,confirmed=false) {
        input.disabled = true
        try {
          if (enabled && await dyeManagesStock(gateway)) throw Error(t('库存由 DYE2 管理，请查看批次余量。'))
          if (enabled && !confirmed && await stockOwner(gateway)==='remote') {
            if (!line.isConnected) return
            note.textContent = t('改由本机扣库存？另一台设备或另一款皮肤将停止自动扣减。')
            transfer.hidden = false
            return
          }
          if (!line.isConnected) return
          await setStockDevice(gateway,enabled)
          if (!update({autoStock:enabled})) storageWarning.hidden = false
          note.textContent = t(hint)
        } catch (err) { note.textContent = err.message }
        finally { input.checked = preferences.autoStock; input.disabled = false }
      }
      const line = option(stock,'autoStock',t('完成后自动扣库存'),preferences.autoStock,null,(_,enabled)=>configure(enabled),t(hint))
      const transfer = action(stock,t('确认切换设备'),()=>{
        transfer.hidden = true
        void configure(true,true)
      })
      transfer.hidden = true
      const input = line.querySelector('input')
      const note = line.querySelector('small')
      input.disabled = true
      Promise.all([dyeManagesStock(gateway),stockOwner(gateway)]).then(([managed,owner])=>{
        if (!line.isConnected) return
        if (managed) note.textContent = t('库存由 DYE2 管理，请查看批次余量。')
        else if (owner==='remote' || owner==='disabled') {
          if (owner==='remote') note.textContent = t('库存由另一台设备或另一款皮肤管理。')
          if (preferences.autoStock) update({autoStock:false})
          input.checked = false
        }
        input.disabled = managed && !preferences.autoStock
      }).catch(err=>{input.disabled = false; note.textContent = err.message})
      const archive = action(stock,t('归档扣减记录'),async()=>{
        archive.disabled = true
        try {
          if (await stockOwner(gateway)!=='local') throw Error(t('请在负责自动扣减的设备上归档。'))
          await compactStock(gateway)
          archive.querySelector('small').textContent = t('归档完成，已保留防重复扣减标记。')
        } catch (err) { archive.querySelector('small').textContent = err.message }
        finally { archive.disabled = false }
      },t('每次合并最多 100 条超过 90 天的已完成记录。'))
    }
    const audio = group(t('萃取提示音'))
    localOption(audio,'chime',t('萃取结束响一声'),null,t('出液并确认结束后响一声。若没有声音，请点试听。'))
    const tones = {ding:t('经典叮声'),soft:t('柔和钟声'),wood:t('木琴轻敲'),double:t('双响铃'),rise:t('三音上行')}
    const tone = localOption(audio,'chimeTone',t('结束音效'),tones)
    tone.addEventListener('change',()=>{result.textContent=''})
    const preview = action(audio,t('试听'),async()=>{
      preview.disabled = true
      const ready = await bell.unlock()
      if (!preview.isConnected) return
      const played = ready && bell.play(preferences.chimeTone)
      result.textContent = played ? t('已播放提示音。') : t('当前浏览器无法播放提示音，请检查声音权限。')
      preview.disabled = false
    })
    const result = append('p','',content)
    result.setAttribute('role','status')
    localNotice()
    const names = {pressure:t('实测压力'),goal:t('目标'),deviation:t('偏差'),inlet:t('进水'),outlet:t('杯流'),temperature:t('水温')}
    const order = group(t('首页读数顺序'))
    function arrange() {
      order.replaceChildren()
      preferences.order.forEach((key,index) => {
        const line = option(order,key,t('第 {n} 位', {n:index+1}),key,names,(_,chosen)=>{
          const next = [...preferences.order]
          next[next.indexOf(chosen)] = key
          next[index] = chosen
          update({order:next})
          arrange()
        })
        const toggle = append('button',preferences.hidden.includes(key) ? t('显示') : t('隐藏'),line.parentElement,'metric-toggle')
        toggle.setAttribute('aria-label',toggle.textContent+' · '+names[key])
        toggle.disabled = !preferences.hidden.includes(key) && preferences.hidden.length === preferences.order.length-1
        toggle.onclick = ()=>{
          const hidden = new Set(preferences.hidden)
          if (!hidden.delete(key)) hidden.add(key)
          update({hidden:[...hidden]})
          arrange()
        }
        const pair = append('div','',order,'metric-order')
        pair.append(line,toggle)
      })
    }
    arrange()
    if (!gateway.demo && bookmarks) {
      const collection = group(t('收藏与标记'))
      action(collection,t('备份到 Decaid'),()=>bookmarks(false))
      action(collection,t('从 Decaid 恢复'),()=>bookmarks(true))
      const output=append('div','',content,'export-preview')
      action(collection,t('导出调豆数据'),()=>{
        output.replaceChildren()
        try {
          const notes=[]
          const prefix='trace-pro-ai:shot-note:'
          for (let i=0;i<localStorage.length;i++) {
            const key=localStorage.key(i)
            if (!key?.startsWith(prefix)) continue
            const {timestamp,values}=JSON.parse(localStorage.getItem(key))
            notes.push({id:key.slice(prefix.length),timestamp,values:observation(values)})
          }
          const memory=JSON.parse(localStorage.getItem('trace-pro-ai:dial:v1') || 'null')
          const text=JSON.stringify({format:'trace-pro-dial',version:1,source:'trace-pro-ai',memory,notes})
          const area=append('textarea','',output,'entry dial-backup')
          area.readOnly=true
          area.value=text
          area.setAttribute('aria-label',t('导出调豆数据'))
          area.onclick=()=>area.select()
          if (URL.createObjectURL) {
            const link=append('a',t('保存文件'),output)
            link.download='trace-pro-ai-dial.json'
            const url=URL.createObjectURL(new Blob([text],{type:'application/json'}))
            link.href=url
            setTimeout(()=>URL.revokeObjectURL(url),120000)
          }
          area.select()
        } catch (error) { append('p',error.message,output,'warning') }
      },t('备份包含饮用者、磨豆机、下杯计划和本机补记。'))
    }
    const reset = action(group(t('本机偏好')), t('恢复皮肤默认设置'), () => {
      reset.hidden = true
      const confirm = append('div', '', reset.parentElement, 'settings-actions')
      append('button', t('取消'), confirm).onclick = () => { reset.hidden = false; confirm.remove() }
      append('button', t('确认恢复'), confirm).onclick = () => {
        const saved = update({...defaults(edition), language: preferences.language})
        menu.firstChild.click()
        storageWarning.hidden = saved
      }
    }, t('恢复外观、读数、回看、曲线偏好和水位标定。'))
  }

  function chart() {
    const curves = group(t('图表曲线'))
    for (const [key, name] of Object.entries(channels)) {
      const line = localOption(curves, key, name)
      line.classList.add('channel-option')
      line.style.setProperty('--channel', 'var(--' + key + ')')
    }
    const lines = group(t('线条与颜色'))
    localOption(lines,'stroke',t('线宽'),{'0.75':t('细线'),1:t('标准'),'1.5':t('加粗'),2:t('粗线')})
    for (const [key,name] of Object.entries({pressure:t('压力'),target:t('目标'),...channels,draft:t('草稿')})) {
      const picker = append('input','',row(lines,name))
      picker.type = 'color'
      picker.value = getComputedStyle(body).getPropertyValue('--'+key).trim()
      picker.onchange = () => update({colors:{...preferences.colors,[key]:picker.value}})
    }
    action(lines,t('恢复主题配色'),()=>{update({colors:{}});menu.children[1].click()})
    localOption(group(t('偏差标记')), 'threshold', t('压力偏差阈值'), { '0.5': '0.5 bar', 1: '1 bar', '1.5': '1.5 bar', 2: '2 bar' }, t('控压时超过阈值的区间以橙色标出。'))
    localNotice()
    const favorites = group(t('绑定与排序'))
    for (let i=0;i<5;i++) action(favorites,t('常用曲线 ')+(i+1),()=>manage(i),t('点此换绑、左移或右移。'))
    action(content, t('打开曲线库'), library, t('选择下一杯的意式萃取曲线。')).disabled = !gateway.workflowReady
  }

  async function extraction() {
    const recipe = group(t('下一杯'))
    const cup = action(recipe, t('整杯参数'), () => edit('brew'), t('粉量、目标液重和水温'))
    const steps = action(recipe, t('分段调压'), () => edit('target'), t('压力、流量、时长和跳段条件'))
    cup.disabled = steps.disabled = !canEdit
    const title = append('h3', t('Decaid 全局设置'), content)
    const message = append('p', t('正在读取…'), content)
    const reload = () => {
      modified = false
      menu.querySelector('[aria-current=true]').click()
    }
    let before
    try {
      before = await gateway.loadSettings()
    } catch (error) {
      if (!title.isConnected) return
      message.textContent = error.message
      action(content, t('重新读取'), reload)
      return
    }
    if (!title.isConnected) return
    if (!before || typeof before !== 'object') {
      message.textContent = t('未读到 Decaid 设置。')
      action(content, t('重新读取'), reload)
      return
    }
    message.textContent = t('保存后对所有皮肤生效。请在机器空闲时保存。')
    const form = append('fieldset', '', content, 'settings-group')
    let patch = {}
    const change = (key, value) => {
      if (before[key] === value) delete patch[key]
      else patch[key] = value
      modified = Object.keys(patch).length > 0
      cup.disabled = steps.disabled = modified || !canEdit
      save.disabled = !modified
      discard.disabled = !modified
      status.textContent = modified ? t('更改待保存，关闭设置将放弃更改。') : ''
    }
    if (modes[before.gatewayMode]) {
      option(form, 'gatewayMode', t('网关模式'), before.gatewayMode, modes, change, t('Trace Pro AI 需「跟踪」才能应用配方和启动。完整模式由其他皮肤接管停机。'))
    }
    if (powerModes[before.scalePowerMode]) {
      option(form, 'scalePowerMode', t('机器休眠时'), before.scalePowerMode, powerModes, change, t('不支持关闭屏幕的秤可能会断开。'))
    }
    const switches = [
      ['blockOnNoScale', t('无秤时禁止启动'), t('按重停机始终需要电子秤。')],
      ['blockTareDuringShot', t('萃取中禁止软件去皮'), t('跟踪模式下阻止外部程序发出去皮指令。')],
      ['stopHotWaterAtWeight', t('热水按重停止'), t('有秤时以热水目标毫升数作为克数。')],
      ['keepAwake', t('保持屏幕常亮'), t('关闭后，机器休眠时平板可按系统设置自动锁屏。')],
      ['lowBatteryBrightnessLimit', t('低电量时限制亮度')]
    ]
    for (const [key, label, note] of switches) {
      if (typeof before[key] === 'boolean') option(form, key, label, before[key], null, change, note)
    }
    if (!form.childElementCount) {
      message.textContent = t('当前 Decaid 版本未提供这些设置。')
      return
    }
    const footer = append('div', '', content, 'settings-footer')
    status = append('p', '', footer)
    status.setAttribute('role', 'status')
    const buttons = append('div', '', footer, 'settings-actions')
    const discard = append('button', t('放弃更改'), buttons)
    discard.onclick = reload
    const save = append('button', t('保存到 Decaid'), buttons)
    discard.disabled = save.disabled = true
    save.onclick = async () => {
      if (saving || !modified) return
      if (!gateway.idle || gateway.busy) {
        status.textContent = t('机器连接且空闲时才能保存。')
        return
      }
      saving = form.disabled = discard.disabled = save.disabled = true
      const navigation = menu.querySelectorAll('button')
      for (const button of navigation) button.disabled = true
      status.textContent = t('正在保存并核对…')
      try {
        await gateway.saveSettings(before, patch)
        before = gateway.settings
        patch = {}
        status.textContent = t('已保存到 Decaid。')
        form.disabled = false
      } catch (error) {
        status.textContent = error.message
        discard.textContent = t('重新读取')
        discard.disabled = false
      } finally {
        for (const button of navigation) button.disabled = false
        cup.disabled = steps.disabled = !canEdit
        saving = modified = false
      }
    }
  }

  function devices() {
    const connections = group(t('实时连接'))
    connections.classList.add('connections')
    const machine = row(connections, t('咖啡机'), '', 'div')
    const scale = row(connections, t('电子秤'), '', 'div')
    const gatewayMode = row(connections, t('网关模式'), '', 'div')
    const machineState = append('span', '', machine)
    const scaleState = append('span', '', scale)
    const mode = append('span', '', gatewayMode)
    const tank = group(t('水箱'))
    tank.classList.add('tank')
    const remaining = row(tank,t('剩余水量'),t('按 DE1 原厂水箱的水位与容积对照表估算。满水位标定只影响百分比。'),'div')
    const volume = append('span','',remaining,'tank-volume')
    const meter = append('meter','',tank,'tank-meter')
    meter.setAttribute('aria-label',t('水箱'))
    const calibrationNote = t('加满水后标定，按高度估算百分比。当前 ')
    const calibrate = action(tank,t('将当前水位标为满水位'),()=>{
      const {level} = tankReading(gateway)
      if (level>0) {update({fullLevel:level});menu.children[3].click()}
    },calibrationNote)
    const refresh = () => {
      machineState.textContent = gateway.fresh ? (gateway.info?.model || t('已连接')) : t('未连接')
      scaleState.textContent = gateway.latestScale() ? t('已连接') : t('未收到数据')
      mode.textContent = modes[gateway.settings?.gatewayMode] || t('未读取')
      machineState.classList.toggle('online',gateway.fresh)
      scaleState.classList.toggle('online',Boolean(gateway.latestScale()))
      const reading = tankReading(gateway)
      remaining.hidden = !reading.volume
      volume.textContent = reading.volume || ''
      const fill = tankFill(reading,preferences.fullLevel)
      meter.hidden = fill == null
      meter.value = fill ?? 0
      meter.classList.toggle('refill',Boolean(reading.refill))
      meter.setAttribute('aria-valuetext',preferences.fullLevel ? Math.round(meter.value*100)+'%' : volume.textContent)
      calibrate.querySelector('small').textContent = calibrationNote + (reading.level == null ? '—' : pretty(reading.level)+' mm')
      calibrate.disabled = !(reading.level>0)
    }
    refresh()
    const timer = setInterval(() => {
      if (!connections.isConnected || !connections.closest('[open]')) clearInterval(timer)
      else refresh()
    }, 800)
    if (preferences.fullLevel) action(tank,t('恢复毫米显示'),()=>{update({fullLevel:0});menu.children[3].click()})
    const confirmations = group(t('首页操作确认'))
    confirmations.classList.add('confirmations')
    localOption(confirmations,'confirmSleep',t('休眠前确认'))
    localOption(confirmations,'confirmWake',t('唤醒前确认'),null,t('不影响轻触待机屏或自动唤醒。'))
    localNotice()
    action(group(t('连接管理')), t('重新连接'), reconnect, t('重新读取设备状态和当前配方。')).disabled = !gateway.available
    if (exit) action(content, t('返回 Decaid 主界面'), exit, t('在「设备」中配对咖啡机和电子秤。'))
    else append('p', t('请在 Decaid 主界面的 Devices（设备）中配对咖啡机和电子秤。'), content)
  }

  function about() {
    const help = group(t('Trace Pro AI · 调豆助手 ') + document.querySelector('meta[name=version]').content)
    action(help, gateway.demo ? t('退出离线演示') : t('进入离线演示'), demo, t('独立的模拟数据，退出时清空。'))
    action(help, t('操作说明与字体许可'), info)
    append('p', t('点首页「曲线库」选曲线，核对分段后载入草稿。编辑完成后点「应用配方」并确认。'), content)
    append('p', t('在「萃取与秤」选择跟踪模式，或从 Decaid 主界面进入 Advanced（高级）→ Gateway Mode（网关模式）→ Tracking（跟踪）。'), content)
  }
}
