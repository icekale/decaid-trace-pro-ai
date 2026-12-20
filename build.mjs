import { readFile, writeFile, copyFile, mkdir, mkdtemp, rm, rename, utimes, chmod } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolve, join } from 'node:path'

const project = fileURLToPath(new URL('.', import.meta.url))
const output = resolve(process.argv[2] || join(project, 'downloads'))
const archiveDate = new Date('2026-01-01T00:00:00Z')
await mkdir(output, { recursive: true })
const { version } = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'))
const source = name => join(project, 'src', name)
const template = await readFile(source('index.html'), 'utf8')
const assets = ['app.js', 'chime.js', 'cup.js', 'i18n.js', 'zh-Hant.js', 'es.js', 'ja.js', 'ko.js', 'catalog.js', 'library.js', 'journal.js', 'cleanup.js', 'inventory.js', 'analysis.js', 'reports.js', 'machine.js', 'demo.js', 'studio.js', 'preferences.js', 'settings.js', 'recipe.js', 'session.js', 'graph.js', 'gateway.js', 'style.css', 'fonts.css', 'FONT-LICENSES.txt',
  'memory.js', 'dial.js', 'dial.css', 'espresso.js', 'dictation.js', 'assistant.js', 'assistant-api.js', 'coach.js',
  'daybreak.js', 'daybreak.css', 'dawn.webp', 'crema.webp', 'preview-pro.webp', 'preview-classic.webp', 'preview-simple.webp', 'preview-daybreak.webp']
for (const asset of assets.filter(name => name.endsWith('.js'))) execFileSync(process.execPath, ['--check', source(asset)])
const manifest = {
  id: 'trace-pro-ai', name: 'Trace Pro AI · 调豆助手', version,
  author: 'icekale',
  description: '简体中文 / 繁體中文 / English / Español / 日本語 / 한국어 · Personal dial-in, grinders and shot comparison · 亮暗切换与四种布局'
}
const folder = await mkdtemp(join(output, '.trace-pro-ai-'))
const archive = 'Decaid-Trace-Pro-AI.zip'
function classicStyles(css, breakpoints) {
  const blocks = /@container\s*([^{]+)\{((?:[^{}]|\{[^{}]*\})*)\}/g
  const result = css.replace(blocks, (_, condition, rules) => {
    const limits = condition.trim().split(/\s+and\s+/).map(part => {
      const match = part.match(/^\((min|max)-width:\s*(\d+)px\)$/)
      if (!match) throw Error('Unsupported container query: ' + part)
      const token = match[1] + '-' + match[2]
      breakpoints.add(token)
      return '[data-size~="' + token + '"]'
    })
    const prefix = ':where(' + limits.join('') + ')'
    return rules.replace(/([^{}]+)\{([^{}]*)\}/g, (_, selectors, body) => {
      const scoped = selectors.split(',').map(selector => {
        const rule = selector.trim()
        const language = rule.startsWith(':not(:lang(zh)) ') || /^:lang\([^)]+\)\s/.test(rule)
        if (rule.includes(':lang(') && !language) throw Error('Unsupported language selector: ' + rule)
        return prefix + (language ? rule : ' ' + rule)
      })
      return '\n' + scoped.join(',') + '{' + body + '}'
    })
  })
  if (result.includes('@container')) throw Error('Unsupported nested container query')
  return result.replace(/(-?[0-9.]+)cqw/g, 'calc($1 * var(--u))')
}

try {
  const breakpoints = new Set()
  const classic = classicStyles(await readFile(source('style.css'), 'utf8'), breakpoints)
  const html = template.replace('__VERSION__', version).replace('__BREAKPOINTS__', [...breakpoints].join(' '))
  await writeFile(join(folder, 'index.html'), html)
  await writeFile(join(folder, 'skin-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  await copyFile(join(project, 'LICENSE'), join(folder, 'LICENSE'))
  for (const name of assets) await copyFile(source(name), join(folder, name))
  await writeFile(join(folder, 'classic.css'), ':root{--u:1vw}' + classic)
  const entries = ['index.html', 'skin-manifest.json', 'classic.css', 'LICENSE', ...assets]
  for (const name of entries) {
    const path = join(folder, name)
    await chmod(path, 0o644)
    await utimes(path, archiveDate, archiveDate)
  }
  execFileSync('zip', ['-q', '-9', '-X', archive, ...entries], { cwd: folder, env: { ...process.env, TZ: 'UTC' } })
  execFileSync('unzip', ['-tq', archive], { cwd: folder, stdio: 'inherit' })
  await rename(join(folder, archive), join(output, archive))
} finally { await rm(folder, { recursive: true }) }
