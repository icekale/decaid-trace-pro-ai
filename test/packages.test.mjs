import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../', import.meta.url))
const assets = ['app.js', 'chime.js', 'cup.js', 'i18n.js', 'zh-Hant.js', 'es.js', 'ja.js', 'ko.js', 'catalog.js', 'library.js', 'journal.js', 'cleanup.js', 'inventory.js', 'analysis.js', 'reports.js', 'machine.js', 'demo.js', 'studio.js', 'preferences.js', 'settings.js', 'gateway.js', 'graph.js', 'recipe.js', 'session.js', 'style.css', 'fonts.css', 'FONT-LICENSES.txt',
  'memory.js', 'dial.js', 'dial.css', 'espresso.js', 'dictation.js', 'assistant.js', 'assistant-api.js', 'coach.js',
  'daybreak.js', 'daybreak.css', 'dawn.webp', 'crema.webp', 'preview-pro.webp', 'preview-classic.webp', 'preview-simple.webp', 'preview-daybreak.webp']
const contents = (archive, entry) => execFileSync('unzip', ['-p', archive, entry])
const names = archive => execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).trim().split('\n').sort()

test('one installable skin supports both themes and rebuilds consistently', async context => {
  const temp = await mkdtemp(join(tmpdir(), 'trace-pro-'))
  context.after(() => rm(temp, { recursive: true, force: true }))
  const { version } = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'))
  const build = (folder, timezone) => execFileSync(process.execPath, [join(project, 'build.mjs'), join(temp, folder)], {
    env: { ...process.env, TZ: timezone }
  })
  build('first', 'UTC')
  build('second', 'Asia/Shanghai')
  const file = 'Decaid-Trace-Pro-AI.zip'
  const built = join(temp, 'first', file)
  const shipped = join(project, 'downloads', file)
  assert.ok((await readFile(built)).equals(await readFile(join(temp, 'second', file))), file + ' is not reproducible')
  const entries = ['index.html', 'skin-manifest.json', 'classic.css', 'LICENSE', ...assets].sort()
  assert.deepEqual(names(built), entries)
  assert.deepEqual(names(shipped), entries)
  const license = await readFile(join(project, 'LICENSE'))
  assert.match(license.toString(), /^MIT License/)
  assert.deepEqual(contents(shipped, 'LICENSE'), license)
  const manifest = JSON.parse(contents(shipped, 'skin-manifest.json'))
  assert.equal(manifest.id, 'trace-pro-ai')
  assert.match(manifest.description,/四种布局/)
  assert.equal(manifest.version, version)
  assert.match(manifest.name,/Trace Pro AI/)
  assert.equal(manifest.repository,undefined)
  assert.ok(manifest.description.startsWith('简体中文 / 繁體中文 / English / Español / 日本語 / 한국어'))
  const classic = contents(shipped, 'classic.css').toString()
  assert.doesNotMatch(classic, /@container|[0-9]cqw/)
  assert.ok(classic.includes(':where([data-size~="min-600"][data-size~="max-899"]) .screen'))
  assert.ok(classic.includes(':where([data-size~="max-599"]):not(:lang(zh)) .screen .stage-kind'))
  assert.ok(!classic.includes(') :not(:lang(zh)) .screen'))
  assert.match(classic, /@media\(prefers-reduced-motion:reduce\)/)
  const html = contents(shipped, 'index.html').toString()
  assert.match(html, /href="\.\/daybreak\.css"/)
  assert.doesNotMatch(contents(shipped,'daybreak.css').toString(), /@container|[0-9]cqw/)
  for (const name of assets.filter(asset=>asset.endsWith('.webp'))) {
    const bytes = contents(shipped,name)
    assert.equal(bytes.toString('ascii',8,12),'WEBP',name)
  }
  assert.match(html, /data-breakpoints="[^"]*min-600 max-899/)
  assert.match(html, /id="mode"/)
  for (const id of ['slots','beans','shots','tools','cup','demo']) assert.ok(html.includes('id="' + id + '"'))
  assert.match(html, /id="library"[^>]*>.*?曲线库/s)
  assert.match(html, /id="settings"[^>]*>.*?设置/s)
  assert.doesNotMatch(html, /__[A-Z]+__|fixture-data|playFilm/)
  for (const name of entries) {
    const packed = contents(shipped, name)
    assert.ok(packed.equals(contents(built, name)), file + ' needs a rebuild: ' + name)
    if (assets.includes(name)) assert.ok(packed.equals(await readFile(join(project, 'src', name))), name)
  }
})
