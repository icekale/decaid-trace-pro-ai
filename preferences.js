import { languageNames, localizedError } from './i18n.js'
import { chimeTones } from './chime.js'

export const metrics = ['pressure','goal','deviation','inlet','outlet','temperature']
export const layouts = {pro:'专业',classic:'经典',simple:'极简',daybreak:'破晓'}

export function defaults(theme) {
  return { language: 'auto', theme: theme === 'unified' ? 'auto' : theme, layout: 'pro', focus: false, hidden: [], autoStock: false, lowStock: 54, colors: {}, stroke: 1, fullLevel: 0, confirmSleep: true, confirmWake: true, order: [...metrics], inlet: true, outlet: true, temperature: true, weight: true, threshold: 1, review: true, autoReview: true, chime: true, chimeTone: 'ding', precision: 2 }
}

export function readPreferences(edition, storage) {
  const preferences = defaults(edition)
  try {
    const store = storage ?? window.localStorage
    const saved = JSON.parse(store.getItem('trace-pro-ai:preferences:' + edition) || '{}')
    if (Object.keys(languageNames).includes(saved?.language)) preferences.language = saved.language
    if (chimeTones.includes(saved?.chimeTone)) preferences.chimeTone = saved.chimeTone
    const theme = saved?.theme ?? store.getItem('trace-pro-ai:theme:' + edition)
    if (['night', 'day', 'auto'].includes(theme)) preferences.theme = theme
    if (Object.keys(layouts).includes(saved?.layout)) preferences.layout = saved.layout
    if ([0,36,54,72,90,180].includes(saved?.lowStock)) preferences.lowStock = saved.lowStock
    if (Array.isArray(saved?.hidden)) preferences.hidden = metrics.filter(key=>saved.hidden.includes(key)).slice(0,metrics.length-1)
    if ([.75,1,1.5,2].includes(saved?.stroke)) preferences.stroke = saved.stroke
    if (Number.isFinite(saved?.fullLevel) && saved.fullLevel > 0) preferences.fullLevel = saved.fullLevel
    if (Array.isArray(saved?.order) && saved.order.length === metrics.length && metrics.every(key => saved.order.includes(key))) preferences.order = saved.order
    for (const key of ['pressure','target','inlet','outlet','temperature','weight','draft']) {
      if (/^#[a-f0-9]{6}$/i.test(saved?.colors?.[key])) preferences.colors[key] = saved.colors[key]
    }
    if ([.5, 1, 1.5, 2].includes(saved?.threshold)) preferences.threshold = saved.threshold
    if ([1, 2].includes(saved?.precision)) preferences.precision = saved.precision
    for (const key of Object.keys(preferences)) {
      if (typeof preferences[key] === 'boolean' && typeof saved?.[key] === 'boolean') preferences[key] = saved[key]
    }
  } catch {}
  return preferences
}

export function savePreferences(edition, preferences, storage) {
  try {
    const store = storage ?? window.localStorage
    store.setItem('trace-pro-ai:preferences:' + edition, JSON.stringify(preferences))
    return true
  } catch { return false }
}


const bookmarkPath = 'store/trace-pro-ai/bookmarks'
const validId = value => typeof value === 'string' && value.length > 0

function validateBookmarks(data) {
  const library = data?.library
  if (!Array.isArray(library?.pins) || library.pins.length !== 5 ||
      !library.pins.every(pin => pin === null || validId(pin?.id) && typeof pin.title === 'string') ||
      !Array.isArray(library.stars) || !library.stars.every(validId) ||
      !Array.isArray(library.recent) || !library.recent.every(validId) ||
      !Array.isArray(data.best) || !data.best.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(validId))) {
    throw localizedError('未找到可用的收藏备份。')
  }
  return data
}

export async function saveBookmarks(host, data, allowEmpty = false) {
  if (host.demo) throw localizedError('演示数据仅在本页使用。')
  const { library, best } = validateBookmarks(data)
  if (!allowEmpty && !library.pins.some(Boolean) && !library.stars.length && !best.length) return false
  const payload = data.preferences ? {version:2,library,best,...displayBackup(data)} : {version:1,library,best}
  await host.request(bookmarkPath,'POST',payload)
  return true
}

function displayBackup(data) {
  if (!data.preferences || !Array.isArray(data.preferences.order) || (data.reference != null && !validId(data.reference))) {
    throw localizedError('未找到可用的收藏备份。')
  }
  const preferences = readPreferences('unified',{getItem:()=>JSON.stringify(data.preferences)})
  for (const [key,value] of Object.entries(preferences)) {
    const source = data.preferences[key]
    if (source===undefined && ['chimeTone','confirmSleep','confirmWake','autoReview'].includes(key)) continue
    if (key==='hidden' && Array.isArray(source) && source.length===value.length && value.every(name=>source.includes(name))) continue
    const valid = key==='colors' ? source && Object.keys(source).length===Object.keys(value).length : JSON.stringify(source)===JSON.stringify(value)
    if (!valid) throw localizedError('未找到可用的收藏备份。')
  }
  preferences.autoStock = false
  return {preferences,reference:data.reference ?? null}
}

export async function loadBookmarks(host) {
  if (host.demo) throw localizedError('演示数据仅在本页使用。')
  const saved = await host.request(bookmarkPath).catch(error => {
    if (error.status === 404) return null
    throw error
  })
  if (![1,2].includes(saved?.version)) throw localizedError('未找到可用的收藏备份。')
  return validateBookmarks({library:saved.library, best:saved.best,...(saved.version === 2 ? displayBackup(saved) : {})})
}

export function restoreBookmarks(data, storage = localStorage) {
  validateBookmarks(data)
  const changes = new Map([['trace-pro-ai:library',JSON.stringify(data.library)],['trace-pro-ai:best',JSON.stringify(data.best)]])
  if (data.preferences) {
    changes.set('trace-pro-ai:preferences:unified',JSON.stringify(data.preferences))
    changes.set('trace-pro-ai:reference',data.reference || '')
  }
  const previous = new Map()
  try {
    for (const [key,value] of changes) {
      const old = storage.getItem(key)
      storage.setItem(key,value)
      previous.set(key,old)
    }
  } catch {
    for (const [key,value] of [...previous].reverse()) {
      if (value == null) storage.removeItem(key)
      else storage.setItem(key,value)
    }
    throw localizedError('本机存储空间不足，恢复失败。')
  }
}
