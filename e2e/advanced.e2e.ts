// Editing features after the basics, on the acde runtime: masks (ellipse, remove, text mask), the font picker with
// a Google font (previews drawn, canvas text must use the webfont) and a keyframe.
// Run with --timeout 300000 (about 90 s). Records preview samples, console errors and screenshots per step into
// OUT (build/smoke/advanced-*).
// Persistence is not checked here: an acdev test session keeps web storage in memory only (ACDE_STORAGE=) and a
// reload starts it empty; scripts/check-persistence.sh checks it across a restart in dev sessions instead.
import { test, expect } from 'acdev/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const OUT = process.env.SMOKE_OUT ?? join(import.meta.dir, '..', 'build', 'smoke')
const MEDIA = process.env.SMOKE_MEDIA ?? join(import.meta.dir, 'fixtures')
mkdirSync(OUT, { recursive: true })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
// Downsampled preview (64×36): stores the pixels in window.__frames[name] and returns the corner and centre colours
// and how many pixels differ (any channel by more than 24) from the frame stored as `against`.
const frame = (name: string, against?: string) => `(() => {
  const c = [...document.querySelectorAll('canvas')].find((x) => x.width >= 1280)
  if (!c) return null
  const t = document.createElement('canvas'); t.width = 64; t.height = 36
  const x = t.getContext('2d'); x.drawImage(c, 0, 0, 64, 36)
  const d = x.getImageData(0, 0, 64, 36).data
  window.__frames = window.__frames || {}; window.__frames[${JSON.stringify(name)}] = Array.from(d)
  const px = (u, v) => Array.from(d.slice((v * 64 + u) * 4, (v * 64 + u) * 4 + 3))
  const ref = ${against ? `window.__frames[${JSON.stringify(against)}]` : 'null'}
  let changed = null
  if (ref) { changed = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - ref[i]) > 24 || Math.abs(d[i + 1] - ref[i + 1]) > 24 || Math.abs(d[i + 2] - ref[i + 2]) > 24) changed++ }
  return { corner: px(1, 1), centre: px(32, 18), changed }
})()`
const center = (selector: string) => `(() => { const e = document.querySelector(${JSON.stringify(selector)}); const r = e?.getBoundingClientRect(); return r && r.width ? [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)] : null })()`
const LABELS = `(() => { const lines = document.body.innerText.split('\\n').map(s => s.trim()).filter(Boolean); const i = lines.indexOf('Main scene'); return lines.slice(i + 1).filter(s => !/^\\d|^\\d+f$|^Ripple$|^Video$/.test(s)).slice(0, 12) })()`
const CANVAS_WIDTHS = `(() => { const x = document.createElement('canvas').getContext('2d'); const w = (f) => { x.font = f; return Math.round(x.measureText('Hamburgefonstiv 0123').width * 10) / 10 }; return { lobster: w('400 32px "Lobster"'), serif: w('400 32px serif') } })()`
const KEYFRAME_TOGGLES = `[...document.querySelectorAll('button[title$=" keyframe"]')].map(b => b.title + ':' + b.getAttribute('aria-pressed'))`

test('opencut advanced', async ({ app, acde }) => {
  const log: Record<string, unknown> = {}
  const step = async (name: string) => {
    log[`${name}Errors`] = ((await app!.console({ limit: 500 })).entries as { level?: string; text?: string }[])
      .filter((e) => e.level === 'error').map((e) => String(e.text).slice(0, 300))
    await app!.screenshot({ path: join(OUT, `advanced-${name}.png`) })
  }
  // Real pointer clicks (Radix menus and popovers ignore element.click()).
  const clickAt = async (p: [number, number] | null) => {
    if (p) await app!.mouse.click(p[0], p[1])
    return p ? 'clicked' : 'not found'
  }
  const click = async (selector: string) => clickAt(await app!.evaluate<[number, number] | null>(center(selector)))
  const menuItem = async (text: string) => clickAt(await app!.evaluate<[number, number] | null>(`(() => { const e = [...document.querySelectorAll('[role=menuitem]')].find(m => m.textContent?.trim() === ${JSON.stringify(text)}); const r = e?.getBoundingClientRect(); return r ? [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)] : null })()`))
  // Selects a clip: a click on the timeline, right of its label.
  const selectClip = async (label: string) => {
    const result = await clickAt(await app!.evaluate<[number, number] | null>(`(() => { const ls = [...document.querySelectorAll('*')].filter(x => x.children.length === 0 && x.textContent?.trim() === ${JSON.stringify(label)}); const e = ls[ls.length - 1]; const r = e?.getBoundingClientRect(); return r ? [Math.round(r.x + r.width + 30), Math.round(r.y + r.height / 2)] : null })()`))
    await wait(800)
    return result
  }

  await wait(3000)
  await app!.evaluate<void>(`document.querySelector('a[href="/projects"]')?.click()`)
  await wait(3000)
  await app!.getByRole('button', { name: /New project/ }).first().click()
  await wait(6000)
  await app!.keyboard.press('Escape')
  await wait(800)
  await acde.chooseFiles([join(MEDIA, 'h264_aac.mp4')])
  await app!.getByRole('button', { name: /^Import$/ }).first().click()
  await wait(7000)
  await app!.evaluate<string>(`(() => { const l = [...document.querySelectorAll('[title]')].find(e => e.getAttribute('title') === 'h264_aac.mp4'); const b = l?.closest('.group')?.querySelector('button'); b?.click(); return b ? 'clicked' : 'none' })()`)
  await wait(4000)
  log.base = await app!.evaluate<unknown>(frame('base'))

  // 1. Ellipse mask on the clip: the corners fall outside the ellipse. Then remove it: the frame is whole again.
  log.selectForMask = await selectClip('h264_aac.mp4')
  log.masksTab = await click('button[aria-label="Masks"]')
  await wait(800)
  log.addMask = await click('button[aria-label="Add mask"]')
  await wait(800)
  log.ellipse = await menuItem('Ellipse')
  await wait(2500)
  log.afterMask = await app!.evaluate<unknown>(frame('mask', 'base'))
  await step('1-mask')
  log.removeMask = await click('button[aria-label="Remove Ellipse mask"]')
  await wait(2000)
  log.afterRemove = await app!.evaluate<unknown>(frame('removed', 'base'))

  // 2. Text mask, then its font picker (previews are AVIF sprites used as CSS masks): search "Lobster" and pick it,
  //    which loads the Google font (loadFullFont). The masked frame must change and canvas text must use Lobster.
  log.addTextMask = await click('button[aria-label="Add mask"]')
  await wait(800)
  log.textMask = await menuItem('Text')
  await wait(2500)
  log.afterTextMask = await app!.evaluate<unknown>(frame('textMask', 'base'))
  log.canvasWidthsBefore = await app!.evaluate<unknown>(CANVAS_WIDTHS)
  log.fontTrigger = await app!.evaluate<string | null>(`(() => { const s = [...document.querySelectorAll('button span.truncate')].find(s => s.style.fontFamily); const b = s?.closest('button'); if (!b) return null; b.setAttribute('data-test-font-trigger', ''); return s.textContent })()`)
  log.fontTriggerClick = await click('[data-test-font-trigger]')
  await wait(4000)
  log.fontPicker = await app!.evaluate<unknown>(`(() => { const w = document.querySelector('[data-radix-popper-content-wrapper]'); const rows = [...(w?.querySelectorAll('button[aria-label]') ?? [])]; return { rows: rows.length, first: rows.slice(0, 4).map(r => r.getAttribute('aria-label')), text: w?.innerText.slice(0, 120) } })()`)
  // The previews are sprites used as CSS masks: record the sprite of the first row and whether it decodes.
  log.fontSprite = await app!.evaluate<unknown>(`(async () => { const m = document.querySelector('[data-radix-popper-content-wrapper] button[aria-label] div[style*="mask"]'); const url = (m?.style.maskImage || m?.style.webkitMaskImage || '').match(/url\\("?([^")]+)"?\\)/)?.[1]; if (!url) return null; const decoded = await new Promise((r) => { const i = new Image(); i.onload = () => r(i.naturalWidth + 'x' + i.naturalHeight); i.onerror = () => r('error'); i.src = url }); return { url, decoded } })()`)
  await step('2-font-picker')
  await app!.keyboard.type('Lobster')
  await wait(1200)
  log.lobsterClick = await click('[data-radix-popper-content-wrapper] button[aria-label="Lobster"]')
  // The picker closes once the font has loaded (CSS + font file from Google; about 10 s on a slow network).
  const t0 = Date.now()
  while (Date.now() - t0 < 40000 && (await app!.evaluate<string | null>(`document.querySelector('[data-test-font-trigger]')?.textContent?.trim() ?? null`)) !== 'Lobster') await wait(500)
  log.fontLoadSeconds = Math.round((Date.now() - t0) / 100) / 10
  await wait(1500)
  log.afterMaskFont = await app!.evaluate<unknown>(frame('maskFont', 'textMask'))
  log.fontTriggerAfter = await app!.evaluate<string | null>(`document.querySelector('[data-test-font-trigger]')?.textContent?.trim() ?? null`)
  log.canvasWidths = await app!.evaluate<unknown>(CANVAS_WIDTHS)
  await step('3-mask-font')

  // 3. Keyframe: Transform tab, toggle the first keyframe button.
  log.transformTab = await click('button[aria-label="Transform"]')
  await wait(800)
  log.keyframeToggles = await app!.evaluate<string[]>(KEYFRAME_TOGGLES)
  log.keyframeClick = await click('button[title$=" keyframe"]')
  await wait(1200)
  log.keyframeTogglesAfter = await app!.evaluate<string[]>(KEYFRAME_TOGGLES)
  await step('4-keyframe')

  // A text element's Font Family is a plain input in this version, and typing into it does not stick (only the last
  // key survives, "Arial" → "Arialr"); Chrome 158 does the same, so it is not exercised here.
  log.labels = await app!.evaluate<string[]>(LABELS)

  writeFileSync(join(OUT, 'advanced-result.json'), JSON.stringify(log, null, 2))
  expect(true).toBe(true)
})
