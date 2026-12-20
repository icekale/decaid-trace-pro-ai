import test from 'node:test'
import assert from 'node:assert/strict'
import { readPreferences, savePreferences } from '../src/preferences.js'
import { Demo } from '../src/demo.js'
import { Gateway } from '../src/gateway.js'
import { shortName, stageName, patchOf, planOf } from '../src/recipe.js'
import { titles, categoryIds } from '../src/catalog.js'
import { milestones } from '../src/studio.js'
import { readFile, readdir } from 'node:fs/promises'
import { firstDrop, summary } from '../src/session.js'
import { countLabel, dateLocale, localizedError, setLanguage, resolveLanguage, t } from '../src/i18n.js'

test('language follows the device by default and persists alongside old preferences', () => {
  const values = new Map([['trace-pro-ai:preferences:unified', JSON.stringify({ theme: 'day', layout: 'classic' })]])
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  const prefs = readPreferences('unified', storage)
  assert.equal(prefs.language, 'auto')
  for (const device of ['zh-HK','zh-Hant','zh_Hant_HK','ZH-hant','zh-Hant-TW','zh-TW','zh-MO','yue','yue-HK','yue-Hant']) {
    assert.equal(resolveLanguage('auto',device),'zh-Hant',device)
  }
  for (const device of ['zh','zh-CN','zh-SG','zh-Hans-HK','yue-Hans','zh-CN-u-rg-hkzzzz']) {
    assert.equal(resolveLanguage('auto',device),'zh',device)
  }
  assert.equal(resolveLanguage('auto','en-HK'),'en')
  assert.equal(resolveLanguage('zh','zh-HK'),'zh')
  assert.equal(resolveLanguage('zh-Hant','en-US'),'zh-Hant')
  assert.equal(resolveLanguage('auto', 'en-GB'), 'en')
  assert.equal(resolveLanguage('auto', 'de'), 'en')
  assert.equal(resolveLanguage('zh', 'en-US'), 'zh')
  for (const language of ['en','zh-Hant','zh','es','ja','ko']) {
    prefs.language = language
    assert.ok(savePreferences('unified', prefs, storage))
    assert.deepEqual(readPreferences('unified', storage), prefs)
  }
  savePreferences('unified', { ...prefs, language: 'bogus' }, storage)
  assert.equal(readPreferences('unified', storage).language, 'auto')
})

test('regional locales use local espresso terms, counters and dates without changing profile data',()=>{
  const workflow={profile:{title:'Traditional lever machine',beverage_type:'espresso',steps:[]}}
  const plan=planOf(workflow)
  for (const [lang,locale,dose,yieldLabel,preinfusion,lever,unit] of [
    ['es','es-MX','Dosis','Peso en taza','Preinfusión','Palanca tradicional','2 perfiles'],
    ['ja','ja_JP','粉量','抽出量','プレインフュージョン','クラシックレバー','2件'],
    ['ko','KO-kr','도징량','추출량','프리인퓨전','전통 레버','2개']
  ]) {
    setLanguage('auto',locale)
    assert.equal(dateLocale().split('-')[0],lang)
    assert.equal(resolveLanguage(lang,'en-US'),lang)
    assert.equal(t('粉量'),dose)
    assert.equal(t('液重'),yieldLabel)
    assert.notEqual(t('杯流'),t('进水'))
    assert.equal(stageName('Preinfusion #2'),preinfusion+' 2')
    assert.equal(shortName(workflow.profile.title),lever)
    assert.equal(countLabel(2,'条'),unit)
    assert.equal(shortName('Casa · 春のブレンド 원두'),'Casa · 春のブレンド 원두')
    assert.equal(stageName('My stage 3'),'My stage 3')
    assert.deepEqual(patchOf(workflow,plan),{})
  }
  setLanguage('es')
  assert.equal(countLabel(1,'杯'),'1 extracción')
  assert.equal(countLabel(0,'杯'),'0 extracciones')
  assert.equal(countLabel(1,'天'),'1 día')
  for (const title of ['Palanca lungo','レバー・ルンゴ','레버 룽고']) {
    assert.deepEqual(categoryIds({title,beverage_type:'espresso'}),['espresso','lever','lungo'])
  }
  setLanguage('zh')
})

test('coffee stages follow the pump and distinguish Japanese pour-over bloom from espresso',()=>{
  for (const [lang,flow,pressure] of [['es','Reducción de caudal','Descenso de presión'],['ja','流量低下','減圧'],['ko','유량 감소','감압'],['zh','流量渐降','降压'],['zh-Hant','流量漸降','降壓']]) {
    setLanguage(lang)
    assert.equal(stageName({name:'Decline',pump:'flow'}),flow)
    assert.equal(stageName({name:'Decline #2',pump:'flow'}),flow+' 2')
    assert.equal(stageName({name:'Decline',pump:'pressure'}),pressure)
    assert.equal(stageName({name:'Pressure decline',pump:'flow'}),pressure)
    assert.equal(stageName({name:'My decline',pump:'flow'}),'My decline')
  }
  setLanguage('ja')
  assert.equal(stageName('Bloom','pourover'),'蒸らし')
  assert.equal(stageName('Bloom*','pourover'),'蒸らし*')
  assert.equal(stageName('0.1 mL/s bloom','pourover'),'蒸らし 0.1 mL/s')
  assert.equal(stageName('Preinfusion','pourover'),'プレインフュージョン')
  assert.equal(stageName('Bloom','espresso'),'ブルーミング')
  assert.equal(stageName('My Bloom','pourover'),'My Bloom')
  assert.equal(shortName('Blooming Espresso'),'ブルーミング・エスプレッソ')
  setLanguage('zh')
})

test('coffee labels distinguish measurements, maintenance, roasts and stage counts',()=>{
  setLanguage('ko')
  assert.equal(countLabel(5,'段'),'5개 단계')
  assert.equal(t('第 {n} 段',{n:5}),'5단계')
  assert.ok(t('超过 20 段，当前配方仅供查看').includes(countLabel(20,'段')))
  assert.equal(shortName('Test/temperature calibration'),'온도 교정')
  assert.equal(stageName('temp comp'),'온도 보상')
  assert.equal(shortName('A-Flow / default-very-dark'),'A-Flow · 베리 다크 로스트')
  setLanguage('ja')
  assert.equal(t('蒸汽冲洗'),'スチームパージ')
  assert.equal(t('除垢'),'デスケーリング')
  setLanguage('es')
  assert.equal(t('条件'),'Condiciones')
  assert.equal(t('杯流'),'Flujo en taza')
  assert.equal(t('杯流 g/s'),t('杯中流速')+' (g/s)')
  assert.equal(stageName('Drawdown'),'Drenado final')
  assert.match(shortName('Gentle flat 2.5 ml per second'),/2[.]5 mL/)
  setLanguage('zh')
})

test('names, category identifiers and profile data survive a round trip', () => {
  const workflow = {profile: {title: 'Traditional lever machine', beverage_type: 'espresso', steps: []}, context: {coffeeName:'自家豆'}}
  const plan = planOf(workflow)
  for (const lang of ['en','zh','en','zh']) {
    setLanguage(lang)
    for (const [name, translated] of Object.entries(titles)) assert.equal(shortName(name), lang === 'en' ? name : translated)
    assert.equal(stageName('Pressure rise 4'), lang === 'en' ? 'Pressure rise 4' : '升压 4')
    assert.equal(shortName('自定义 2'), '自定义 2')
    assert.deepEqual(categoryIds(plan.profile), ['espresso','lever'])
    assert.deepEqual(patchOf(workflow,plan), {})
    assert.equal(t('曲线库'), lang === 'en' ? 'Profiles' : '曲线库')
    assert.match(milestones({main:1,output:4}, false)[1], lang === 'en' ? /Flow time/ : /出液时长/)
  }
})

test('Traditional Chinese names and units apply only to known profiles and stages', () => {
  setLanguage('zh-Hant')
  assert.equal(shortName('Traditional lever machine'),'傳統槓桿')
  assert.equal(shortName('Pour over basket/Decent pour over'),'Decent 手沖粉碗')
  assert.equal(stageName('Pressure rise #4'),'升壓 4')
  assert.equal(stageName('6 bar hold'),'保壓 6 bar')
  assert.equal(stageName('Scan 1.5 ml.s'),'掃描 1.5 mL/s')
  assert.equal(stageName('Hold at 1.2 ml/s'),'恆流 1.2 mL/s')
  assert.equal(countLabel(3,'条'),'3 條')
  assert.equal(shortName('自定义 2'),'自定义 2')
  assert.equal(stageName('调压'),'调压')
  assert.ok(categoryIds({title:'自訂槓桿長萃',beverage_type:'espresso'}).includes('lever'))
  assert.equal(t('电子秤'),'電子磅')
  assert.equal(t('保存文件'),'儲存檔案')
  assert.equal(t('蒸汽'),'蒸氣')
  setLanguage('zh')
})

test('start blocks and unconfirmed workflow writes have language-independent identifiers', async () => {
  const host = new Gateway('http://localhost', () => {})
  host.loadWorkflow = () => {}
  for (const lang of ['en','zh-Hant','zh']) {
    setLanguage(lang)
    assert.equal(host.startBlock, 'offline')
    for (const response of [null, Error('timeout')]) {
      host.request = async () => { if (response) throw response; return null }
      await assert.rejects(host.writeWorkflow({}), error => {
        assert.equal(error.writeUnconfirmed, true)
        assert.equal(/[一-龥]/.test(error.message), lang !== 'en')
        return true
      })
    }
  }
})

test('a pending gateway warning follows language switches', async () => {
  const host = new Gateway('http://localhost', () => {})
  setLanguage('zh')
  const offline = await host.request('workflow').catch(error => error)
  assert.match(offline.message,/连接已断开/)
  setLanguage('zh-Hant')
  assert.match(offline.localize(),/連線已中斷/)
  setLanguage('en')
  assert.equal(offline.localize(),t('连接已断开，请在机器上确认状态'))
  setLanguage('zh')
  assert.equal(offline.localize(),offline.message)
})

test('workflow, settings and recipe errors can be retranslated after the operation ends', async () => {
  const host = new Gateway('http://localhost', () => {})
  Object.assign(host, { online:true, state:'idle', machineTime:performance.now() })
  host.loadWorkflow = () => {}
  const before = {keepAwake:false}
  for (const language of ['zh','en']) {
    setLanguage(language)
    host.request = async (path, method) => {
      if (method === 'POST' || method === 'PUT') throw localizedError('等待 Decaid 超时')
      return path === 'settings' ? before : {state:{state:'idle'},timestamp:new Date().toISOString()}
    }
    const workflow = await host.writeWorkflow({}).catch(error => error)
    const settings = await host.saveSettings(before,{keepAwake:true}).catch(error => error)
    const recipe = await host.apply({profile:{}}).catch(error => error)
    host.request = async () => null
    const missing = await host.writeWorkflow({}).catch(error => error)
    assert.equal(workflow.writeUnconfirmed, true)
    assert.equal(missing.writeUnconfirmed, true)
    setLanguage(language === 'zh' ? 'en' : 'zh')
    assert.equal(workflow.localize(),t('等待 Decaid 超时') + t('。写入可能不完整，请在 Decaid 核对后再萃取'))
    assert.equal(settings.localize(),t('等待 Decaid 超时') + t('。部分更改可能已生效，请重新读取核对。'))
    assert.equal(recipe.localize(),t('请先在 Decaid 选择配方'))
    assert.equal(missing.localize(),t('配方写入未确认，请在 Decaid 核对'))
  }
})

test('nonfinite recipe errors keep the original reason and stage across language changes', async () => {
  const host = new Demo(() => {})
  for (const value of [NaN, Infinity, -Infinity]) {
    const plan = planOf(host.workflow)
    setLanguage('zh')
    plan.dose = value
    const dose = await host.apply(plan).catch(error => error)
    assert.equal(dose.message, '请检查粉量')
    plan.dose = 18
    plan.profile.steps[0].weight = value
    const stage = await host.apply(plan).catch(error => error)
    plan.profile.steps[0].weight = 0
    assert.match(stage.message, /第 1 段：体积或阶段液重无效/)
    setLanguage('en')
    assert.equal(dose.localize(), 'Check the dose.')
    assert.equal(stage.localize(), 'Stage 1 · Invalid water volume or stage weight')
  }
  setLanguage('zh')
})

test('an initial stable offset can establish the baseline, but a rising partial shot cannot', () => {
  const points = weights => weights.map((weight, index) => ({ time:index / 10, weight }))
  assert.equal(firstDrop(points([7,7,7.02,7,7.4,7.6,8])), .4)
  const stable = points([7,7,7,7,7.4,7.6,8])
  assert.equal(summary(stable).weight, 8)
  assert.ok(Math.abs(summary(stable).average - 5) < 1e-6)
  assert.ok(Math.abs(summary(stable,1.2).average - 6) < 1e-6)
  assert.equal(firstDrop(stable.map(point => ({...point,phase:2}))), null)
  assert.equal(firstDrop(points([7,7,7,7,0,0,.4,.8,1])), .6)
  assert.equal(firstDrop(points([9,10,11,12,13,14])), null)
  assert.equal(firstDrop(points([7,7,7,7,null,8,8.5,9])), null)
})

test('switching the demo translates examples without changing the workflow or user entries', async () => {
  setLanguage('zh')
  const demo = new Demo(() => {})
  demo.connect()
  try {
    const workflow = JSON.stringify(demo.workflow)
    const custom = await demo.request('beans','POST',{name:'花园拼配',roaster:'自家烘焙'})
    setLanguage('en')
    assert.equal(demo.displayContext(demo.plan.context).coffeeName, 'Garden blend')
    const [bean, extra] = await demo.request('beans')
    assert.equal(bean.name, 'Garden blend')
    assert.deepEqual(extra, custom)
    assert.equal(JSON.stringify(demo.workflow), workflow)
    setLanguage('zh')
    assert.equal(demo.displayContext(demo.plan.context).coffeeName, '花园拼配')
  } finally {
    demo.disconnect()
  }
})

test('demo examples switch between all languages without editing user data or the workflow', async () => {
  setLanguage('ja')
  const demo = new Demo(() => {})
  demo.connect()
  try {
    const before = structuredClone(demo.workflow)
    const custom = await demo.request('beans','POST',{name:'花园拼配',roaster:'自家烘焙'})
    for (const [lang,name] of [['zh-Hant','花園拼配'],['en','Garden blend'],['zh','花园拼配'],['es','Mezcla Jardín'],['ko','가든 블렌드'],['ja','ガーデンブレンド']]) {
      setLanguage(lang)
      assert.equal(demo.displayContext(demo.plan.context).coffeeName,name)
      const [bean, extra] = await demo.request('beans')
      assert.equal(bean.name,name)
      assert.deepEqual(extra,custom)
      assert.equal((await demo.request('shots?search='+encodeURIComponent(name))).total,2)
      assert.deepEqual(demo.workflow,before)
    }
  } finally {
    demo.disconnect()
    setLanguage('zh')
  }
})

test('translations cover the interface, the stock profiles and all interpolation slots', async () => {
  const directory = new URL('../src/', import.meta.url)
  const labels = new Set()
  const html = await readFile(new URL('index.html', directory), 'utf8')
  for (const match of html.matchAll(/>([^<>]+)<|(?:aria-label|title)="([^"]+)"/g)) labels.add((match[1] || match[2]).trim())
  for (const name of await readdir(directory)) {
    if (!name.endsWith('.js')) continue
    const source = await readFile(new URL(name, directory), 'utf8')
    for (const match of source.matchAll(/\b(?:t|localizedError)\('([^']+)'/g)) labels.add(match[1])
    for (const match of source.matchAll(/stageIssue\(index, '([^']+)'/g)) labels.add(match[1])
  }
  const slots = text => (text.match(/\{\w+\}/g) || []).sort()
  setLanguage('en')
  for (const label of labels) {
    if (!/[一-龥]/.test(label)) continue
    assert.doesNotMatch(t(label), /[一-龥]/, label)
    assert.deepEqual(slots(t(label)), slots(label), label)
  }
  const {traditional} = await import('../src/zh-Hant.js')
  const keys = await readFile(new URL('i18n.js',directory),'utf8')
  for (const match of keys.matchAll(/^  "([^"]+)": /gm)) labels.add(match[1])
  for (const name of Object.values(titles)) labels.add(name)
  setLanguage('zh-Hant')
  for (const label of labels) {
    if (!/[一-龥]/.test(label)) continue
    assert.ok(traditional[label],label)
    assert.deepEqual(slots(t(label)),slots(label),label)
  }
  for (const lang of ['es','ja','ko']) {
    const {default:dictionary}=await import('../src/'+lang+'.js')
    setLanguage(lang)
    for (const label of Object.keys(traditional)) {
      assert.ok(dictionary[label]?.trim(),lang+' '+label)
      assert.equal(t(label),dictionary[label])
      assert.deepEqual(slots(t(label)),slots(label),lang+' '+label)
      if (lang!=='ja') assert.doesNotMatch(t(label),/\p{Script=Han}/u,lang+' '+label)
    }
    for (const [original,label] of Object.entries(titles)) assert.equal(shortName(original),dictionary[label])
  }
  setLanguage('zh')
})
