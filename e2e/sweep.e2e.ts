// Feature sweep on the acde runtime: import MP3 audio and a VP9/Opus WebM, split a clip and undo / redo it,
// check the export formats (WebM only where VP9 can be encoded) and export, and import an SRT subtitle file. Records toasts, console errors and timeline labels per step.
// Results go to build/smoke/sweep-*.
import { test, expect } from 'acdev/test'
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const OUT = process.env.SMOKE_OUT ?? join(import.meta.dir, '..', 'build', 'smoke')
const MEDIA = process.env.SMOKE_MEDIA ?? join(import.meta.dir, 'fixtures')
mkdirSync(OUT, { recursive: true })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const LABELS = `(() => { const lines = document.body.innerText.split('\\n').map(s => s.trim()).filter(Boolean); const i = lines.indexOf('Main scene'); return lines.slice(i + 1).filter(s => !/^\\d|^\\d+f$|^Ripple$|^Video$/.test(s)).slice(0, 20) })()`
const TIME = `(() => { const t = [...document.querySelectorAll('*')].filter(e => e.children.length === 0 && /^\\d\\d:\\d\\d:\\d\\d:\\d\\d$/.test(e.textContent ?? '')).map(e => e.textContent); return t.slice(0, 2) })()`
const addAsset = (name: string) => `(() => { const l = [...document.querySelectorAll('[title]')].find(e => e.getAttribute('title') === ${JSON.stringify(name)}); const b = l?.closest('.group')?.querySelector('button'); b?.click(); return b ? 'clicked' : 'none' })()`

test('opencut sweep', async ({ app, acde, home }) => {
  const log: Record<string, unknown> = {}
  const step = async (name: string) => {
    log[`${name}Toasts`] = await app!.evaluate<string[]>('window.__toasts.splice(0)')
    log[`${name}Errors`] = ((await app!.console({ limit: 500 })).entries as { level?: string; text?: string }[])
      .filter((e) => e.level === 'error').map((e) => String(e.text).slice(0, 300))
    await app!.screenshot({ path: join(OUT, `sweep-${name}.png`) })
  }
  await wait(3000)
  await app!.evaluate<void>(`document.querySelector('a[href="/projects"]')?.click()`)
  await wait(3000)
  await app!.getByRole('button', { name: /New project/ }).first().click()
  await wait(6000)
  await app!.keyboard.press('Escape')
  await wait(800)
  await app!.evaluate<void>(`window.__toasts = []; new MutationObserver(() => { for (const t of document.querySelectorAll('[data-sonner-toast]')) { const s = t.innerText.trim(); if (s && !window.__toasts.includes(s)) window.__toasts.push(s) } }).observe(document.body, { subtree: true, childList: true, characterData: true })`)

  // 1. Import MP3 audio and a VP9/Opus WebM, add both to the timeline.
  for (const file of ['tone.mp3', 'vp9_opus.webm']) {
    await acde.chooseFiles([join(MEDIA, file)])
    await app!.getByRole('button', { name: /^Import$/ }).first().click()
    await wait(6000)
    log[`add-${file}`] = await app!.evaluate<string>(addAsset(file))
    await wait(3000)
  }
  log.importLabels = await app!.evaluate<string[]>(LABELS)
  log.importTime = await app!.evaluate<string[]>(TIME)
  await step('1-import')

  // 2. Put the playhead at 1 s (click the ruler's "00:01" mark), select the WebM clip (click its label on the
  //    timeline), split at the playhead (s), undo, redo. Clips are counted by their labels on the timeline.
  const countClips = `(() => { const lines = document.body.innerText.split('\\n').map(s => s.trim()); const i = lines.indexOf('Main scene'); return lines.slice(i + 1).filter(s => s === 'vp9_opus.webm').length })()`
  log.clipsBefore = await app!.evaluate<number>(countClips)
  const mark = await app!.evaluate<{ x: number; y: number } | null>(`(() => { const ruler = document.querySelector('[aria-label="Timeline ruler"]'); const m = [...(ruler?.querySelectorAll('*') ?? [])].find(e => e.children.length === 0 && /^00:01/.test(e.textContent ?? '')); const r = m?.getBoundingClientRect(); return r ? { x: Math.round(r.x + 1), y: Math.round(r.y + r.height / 2) } : null })()`)
  if (mark) await app!.mouse.click(mark.x, mark.y)
  await wait(800)
  log.playhead = await app!.evaluate<string[]>(TIME)
  const clip = await app!.evaluate<{ x: number; y: number } | null>(`(() => { const lines = [...document.querySelectorAll('*')].filter(x => x.children.length === 0 && x.textContent?.trim() === 'vp9_opus.webm'); const e = lines[lines.length - 1]; const r = e?.getBoundingClientRect(); return r ? { x: Math.round(r.x + r.width + 30), y: Math.round(r.y + r.height / 2) } : null })()`)
  if (clip) await app!.mouse.click(clip.x, clip.y)
  await wait(500)
  log.playheadAfterSelect = await app!.evaluate<string[]>(TIME)
  await app!.keyboard.press('s')
  await wait(1500)
  log.clipsAfterSplit = await app!.evaluate<number>(countClips)
  // OpenCut reads "ctrl" as ⌘ when navigator.platform says Mac (utils/platform.ts); record what the page sees.
  log.platform = await app!.evaluate<string>(`navigator.platform + ' | ' + navigator.userAgent`)
  await app!.keyboard.press('Control+z')
  await wait(1500)
  log.clipsAfterCtrlZ = await app!.evaluate<number>(countClips)
  await app!.keyboard.press('Meta+z')
  await wait(1500)
  log.clipsAfterMetaZ = await app!.evaluate<number>(countClips)
  await app!.keyboard.press('Meta+Shift+z')
  await wait(1500)
  log.clipsAfterMetaShiftZ = await app!.evaluate<number>(countClips)
  await step('2-split')

  // 3. Export: WebM is offered only where VP9 can be encoded (not on the acde runtime on macOS); export MP4.
  await app!.getByRole('button', { name: /^Export$/ }).first().click()
  await wait(1500)
  try {
    await app!.getByText('Format', { exact: true }).click()
    await wait(800)
    // Where VP9 cannot be encoded the WebM option is disabled (export-button.tsx); a click must not select it.
    log.webmOption = await app!.evaluate<unknown>(`(() => { const r = document.querySelector('[role=radio][value=webm]'); return { disabled: r?.hasAttribute('disabled') || r?.getAttribute('data-disabled') !== null, label: document.querySelector('label[for=webm]')?.textContent?.trim() } })()`)
    await app!.mouse.click(...(await app!.evaluate<[number, number]>(`(() => { const r = document.querySelector('[role=radio][value=webm]').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)] })()`)))
    await wait(500)
    log.formatChecked = await app!.evaluate<string | null>(`document.querySelector('[role=radio][aria-checked=true]')?.getAttribute('value') ?? null`)
  } catch (e) { log.webmOption = String(e).slice(0, 200) }
  await acde.chooseSaveFile(join(home, 'sweep-export.mp4'))
  await app!.getByRole('button', { name: /^Export$/ }).last().click()
  await wait(20000)
  log.exportPopover = await app!.evaluate<string | null>(`document.querySelector('[data-radix-popper-content-wrapper]')?.innerText ?? null`)
  log.exportSaved = existsSync(join(home, 'sweep-export.mp4')) ? statSync(join(home, 'sweep-export.mp4')).size : 0
  if (log.exportSaved) copyFileSync(join(home, 'sweep-export.mp4'), join(OUT, 'sweep-export.mp4'))
  await step('3-export')
  await app!.keyboard.press('Escape')
  await wait(800)

  // 4. Import an SRT subtitle file in the Captions tab.
  await app!.evaluate<string>(`(() => { const b = [...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || '').trim() === 'Captions'); b?.click(); return b ? 'clicked' : 'none' })()`)
  await wait(1500)
  await acde.chooseFiles([join(MEDIA, 'sample.srt')])
  await app!.getByRole('button', { name: /^Import$/ }).first().click()
  await wait(4000)
  log.subtitleLabels = await app!.evaluate<string[]>(LABELS)
  await step('4-srt')

  writeFileSync(join(OUT, 'sweep-result.json'), JSON.stringify(log, null, 2))
  expect(true).toBe(true)
})
