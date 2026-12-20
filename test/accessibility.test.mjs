import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const css = await readFile(new URL('../src/style.css', import.meta.url), 'utf8')

function luminance(channels) {
  const linear = channels.map(channel => {
    const value = channel / 255
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4
  })
  return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722
}

test('Stop labels retain ordinary-text contrast through the Classic tint and hover', () => {
  const background = css.match(/\.primary\.stop\s*\{[^}]*background:\s*([^;}]+)/)[1]
  const color = background.startsWith('#') ? background : css.match(/\.screen\{[^}]*--danger:(#[a-f\d]{6})/i)[1]
  const channels = color.slice(1).match(/../g).map(value => parseInt(value, 16))
  const hover = Number(css.match(/button:hover\{filter:brightness\(([\d.]+)\)/)[1])
  const action = css.match(/\[data-layout=classic\] #action:enabled\s*\{([^}]+)\}/)[1]
  const tint = parseInt(action.match(/#ffffff([a-f\d]{2})/i)[1], 16) / 255
  assert.match(css, /\.primary\{[^}]*color:white/)
  for (const brightness of [1, hover]) for (const alpha of [0, tint]) {
    const rendered = channels.map(channel => Math.min(255, (channel * (1 - alpha) + 255 * alpha) * brightness))
    const ratio = 1.05 / (luminance(rendered) + .05)
    assert.ok(ratio >= 4.5, `Stop contrast is ${ratio.toFixed(3)}:1 with brightness ${brightness} and tint ${alpha}`)
  }
})

test('Daybreak keeps white Stop text readable at rest, on hover and when pressed', async () => {
  const daybreak = await readFile(new URL('../src/daybreak.css', import.meta.url), 'utf8')
  const idle = daybreak.match(/#action\.stop\s*\{([^}]*background:[^}]+)\}/)[1]
  const pressed = daybreak.match(/#action\.stop:enabled:active\s*\{([^}]+)\}/)[1]
  assert.match(idle, /color:#fff;/)
  assert.match(idle, /filter:none/)
  for (const state of [idle,pressed]) {
    const background = state.match(/background:#([a-f0-9]{6})/i)[1]
    const channels = background.match(/../g).map(value => parseInt(value,16))
    assert.ok(1.05 / (luminance(channels) + .05) >= 4.5)
  }
})

test('enabled Stop buttons remain opaque while pressed in every layout', () => {
  assert.ok(/\.primary\.stop:enabled:active\s*\{[^}]*opacity:\s*1(?:[;}])/.test(css), 'Stop needs an opaque enabled pressed state')
})

test('curve handles use the shared 44px touch minimum in every layout', () => {
  const touch = Number(css.match(/--touch:\s*(\d+)px/)[1])
  const minimum = css.match(/\.node\s*\{min-width:([^;]+);min-height:([^}]+)\}/)
  assert.ok(touch >= 44)
  assert.equal(minimum[1], 'var(--touch)')
  assert.equal(minimum[2], 'var(--touch)')
})

test('Pro expansion overrides the regular plot minimum even when the editor needs scrolling',()=>{
  const minimum=selector=>{
    const body=css.split(selector+' {').at(-1).split('}')[0]
    const match=body.match(/min-height:clamp\((\d+)px,([\d.]+)vh,(\d+)px\)/)
    assert.ok(match,selector)
    const [floor,ratio,ceiling]=match.slice(1).map(Number)
    return height=>Math.max(floor,Math.min(ceiling,ratio*height/100))
  }
  const regular=minimum('.screen[data-layout=pro] #plot')
  const enlarged=minimum('.screen[data-layout=pro].editing.enlarged #plot')
  for (const height of [480,500,600,800]) assert.ok(enlarged(height)>regular(height))
})

test('Pro chart focus reclaims space from secondary controls, not the primary shot controls',()=>{
  const focus=css.split('.screen[data-layout=pro].chart-focus :is(')[1]?.split('}')[0] || ''
  for (const selector of ['#shortcuts','#tools','#phases']) assert.ok(focus.includes(selector))
  assert.match(focus,/display:none/)
  assert.doesNotMatch(focus,/\.numbers|\.dock|\.foot|#action|#returnLive|#stopStatus|\.support/)
  assert.match(css,/#chartFocus\s*\{[^}]*min-width:var\(--touch\)[^}]*min-height:var\(--touch\)/)
})

test('Pro only switches to five columns when the target and deviation share a column',()=>{
  const container=css.split('@container (min-width:900px) {').find(block=>block.includes('.numbers.standard .pressure { grid-area:pressure }'))
  const rule=container.split('.screen[data-layout=pro] .numbers.standard {')[1].split('}')[0]
  assert.match(rule,/grid-template-columns:(?: *[\d.]+fr){5}/)
  assert.match(rule,/pressure goal inlet outlet temperature.*pressure deviation inlet outlet temperature/)
})

test('Classic landscape gives the plot both the cup and reading rows, with stages below it',()=>{
  const tablet=css.match(/@media \(min-width:800px\) and \(min-height:590px\) and \(orientation:landscape\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/)
  assert.ok(tablet,'Classic tablet layout must cover both sides of the 640px height breakpoint')
  const rule=selector=>tablet[1].split('.screen[data-layout=classic]:not(.cup-expanded) '+selector+' {')[1]?.split('}')[0]
  const column=rule('.extraction').match(/grid-template-columns:clamp\((\d+)px,(\d+)%,(\d+)px\) minmax\(0,1fr\)/)
  assert.ok(column && Number(column[1])<=300 && Number(column[2])<=30,'reserve most of the tablet width for the plot')
  assert.match(rule('#cup'),/grid-area:1\/1;/)
  assert.match(rule('.extraction .numbers'),/grid-area:2\/1;/)
  assert.match(rule('#plot'),/grid-area:1\/2\/3\/3/)
  assert.match(rule('.workflow'),/grid-area:4\/1\/5\/3/)
})

test('Classic switches the stage name between the top bar and cup at the same breakpoint',()=>{
  const landscape=[...css.matchAll(/@media\s*([^{]+)\{((?:[^{}]|\{[^{}]*\})*)\}/g)]
    .filter(([,query])=>query.includes('orientation:landscape'))
  const switchPoint=landscape.find(([,,body])=>body.includes('.cup-stage[data-status=pour] .top .status-time { display:none }'))
  assert.ok(switchPoint,'hide the top status only when the cup can show the stage')
  assert.match(switchPoint[1],/min-height:590px/)
  assert.match(switchPoint[2],/\.cup-header\s*\{\s*display:flex/)
})

test('Classic short screens keep the graph readable and compact duration only with a value',()=>{
  const events=css.split('.screen[data-layout=classic]:not(.cup-expanded) .extraction #events b {')[1]?.split('}')[0] || ''
  assert.match(events,/display:block/,'stack times below event labels without shrinking their touch targets')
  const narrow=css.split('@media (min-width:600px) and (max-width:899px) and (min-height:456px) and (orientation:landscape) {')[1]?.split('@media')[0]
  assert.match(narrow,/#durations\[data-compact\]:not\(\[data-compact=""\]\):before\s*\{\s*content:attr\(data-compact\)/)
  const short=css.split('@media (min-width:600px) and (min-height:456px) and (max-height:640px) and (orientation:landscape) {')[1]?.split('@media')[0] || ''
  assert.match(short,/\.cup-expanded \.numbers \.control-mode\s*\{\s*display:none/)
})

test('Classic can wrap the draft comparison label without pushing shot history off the row',()=>{
  const selector='.screen[data-layout=classic]:not(.cup-expanded) .stage-times.with-draft #compare'
  const rule=css.split(selector+' {')[1]?.split('}')[0] || ''
  assert.match(rule,/flex-shrink:\s*1/)
  assert.match(rule,/white-space:\s*normal/)
  assert.match(rule,/min-height:\s*var\(--touch\)/)
})

test('live replay provides a full-size return button and keeps the live summary in the editor', () => {
  const button = css.match(/#returnLive\s*\{([^}]+)\}/)[1]
  assert.match(button, /min-width:\s*var\(--touch\)/)
  assert.match(button, /min-height:\s*var\(--touch\)/)
  assert.doesNotMatch(css, /\.screen\.editing \.summary[^{]*\{[^}]*display:\s*none/)
})

test('milestones and replay have separate 44px targets and a visible selection on a single mobile strip',()=>{
  for (const selector of ['#events button','.screen .stage-times #history']) {
    const rule=css.split(selector+' {').slice(1).map(block=>block.split('}')[0])
    assert.ok(rule.some(body=>body.includes('min-width:var(--touch)') && body.includes('min-height:var(--touch)')),selector)
  }
  assert.doesNotMatch(css,/#(?:events button|history)\s*\{[^}]*min-height:(?:1\d|2\d|3\d)px/)
  assert.match(css,/#events button\[aria-pressed=true\]\s*\{[^}]*box-shadow/)
  const phone=[...css.matchAll(/@container\s*\(max-width:599px\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)].map(match=>match[1]).join(' ')
  assert.match(phone,/\.screen\[data-layout=simple\]\.brewing #shortcuts[^{}]*\{[^}]*display:none/)
  assert.match(phone,/#milestones\s*\{[^}]*white-space:nowrap[^}]*overflow-x:auto/)
  assert.doesNotMatch(phone,/#durations:not\(:empty\)\s*\{[^}]*display:block/)
})

test('Minimal keeps the primary reading size and unit placement when dial numbers appear',()=>{
  assert.match(css,/#bigReadings \.digits\s*\{[^}]*align-items:baseline[^}]*font-size:calc\(var\(--dial\)/)
  assert.doesNotMatch(css,/#bigReadings\.numbered \.dial \.digits\s*\{[^}]*(?:font-size|flex-direction)/)
})

test('tool groups and layer buttons retain feedback and full-strength readings when toggled off',()=>{
  assert.match(css,/#tools button[^{}]*\{[^}]*border:1px solid/)
  assert.match(css,/#tools \[data-command=tare\][^{]*\{[^}]*margin-inline/)
  assert.match(css,/#tools button:enabled:active[^{}]*\{[^}]*box-shadow/)
  assert.match(css,/button\[data-layer\]:active\s*\{[^}]*box-shadow/)
  assert.match(css,/button\[data-layer\]\[aria-pressed=false\][^{]*\{[^}]*dashed/)
  assert.doesNotMatch(css,/\[data-layer\]\[aria-pressed=false\] (?:b|\.value)\s*\{/)
  assert.match(css,/\.numbers\[data-control=flow\][^{]*\{[^}]*var\(--inlet\)/)
  assert.match(css,/\.numbers\[data-control=pressure\][^{]*\{[^}]*var\(--pressure\)/)
})

function palette(theme, layout) {
  const colors = {}
  const screen = '.screen[data-layout=' + layout + ']'
  const day = '#instrument[data-theme=day] '
  const selectors = ['.screen',screen]
  if (theme === 'day') selectors.push(day+'.screen',day+screen)
  for (const selector of selectors) {
    for (const [,rule,body] of css.matchAll(/^([^{}\n]+)\{([^{}]+)\}/gm)) {
      if (rule.trim() !== selector) continue
      for (const [,key,hex] of body.matchAll(/--(\w+):\s*#([\da-f]{6})\b/gi)) {
        colors[key] = hex.match(/../g).map(value=>parseInt(value,16))
      }
    }
  }
  return colors
}

test('demo, reference and stop status use colors independent of draft and yield', () => {
  assert.doesNotMatch(css, /[^{}]*(?:#demo|#ghost|\.demoing|#stopStatus)[^{}]*\{[^{}]*var\(--(?:draft|draftBg|weight)\)/)
  assert.match(css, /#workbar #ghost::before\s*\{[^}]*dotted/)
  assert.match(css, /#weightBar\s*\{[^}]*background:var\(--weight\)/)
})

for (const theme of ['night','day']) for (const layout of ['pro','classic','simple']) {
  test(theme+' '+layout+' demo, reference, stop status and draft text meet 4.5:1 contrast', () => {
    const colors = palette(theme,layout)
    const pairs = [['draft','draftBg']]
    for (const selector of ['#workbar #demo','#demoBadge','#workbar #ghost','#stopStatus','#returnLive']) {
      const rule = [...css.matchAll(/([^{}]+)\{([^{}]+)\}/g)].find(([,selectors,body])=>
        selectors.split(',').some(item=>item.trim() === selector) && body.includes('background:'))
      assert.ok(rule,selector)
      const foreground = rule[2].match(/\bcolor:\s*var\(--(\w+)\)/)[1]
      const background = rule[2].match(/\bbackground:\s*var\(--(\w+)\)/)[1]
      pairs.push([foreground,background])
    }
    for (const [foreground,background] of pairs) {
      const a = luminance(colors[foreground]) + .05
      const b = luminance(colors[background]) + .05
      const ratio = Math.max(a/b,b/a)
      assert.ok(ratio >= 4.5, foreground+' on '+background+' is '+ratio.toFixed(3)+':1')
    }
  })
}
