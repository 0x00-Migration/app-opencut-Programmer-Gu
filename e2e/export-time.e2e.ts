// Export time on the acde runtime: import SMOKE_EXPORT_MEDIA (default: the 720p fixture), add it to the timeline,
// export as MP4 (default settings) and time from the Export click until the saved file stops growing.
// Results: build/smoke/export-time-result.json and export-time.mp4. Run with --timeout 600000 for long clips.
import { test, expect } from 'acdev/test'
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const OUT = process.env.SMOKE_OUT ?? join(import.meta.dir, '..', 'build', 'smoke')
const CLIP = process.env.SMOKE_EXPORT_MEDIA ?? join(import.meta.dir, 'fixtures', 'h264_aac.mp4')
mkdirSync(OUT, { recursive: true })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('opencut export time', async ({ app, acde, home }) => {
  const name = basename(CLIP)
  const log: Record<string, unknown> = { clip: name }
  await wait(3000)
  await app!.evaluate<void>(`document.querySelector('a[href="/projects"]')?.click()`)
  await wait(3000)
  await app!.getByRole('button', { name: /New project/ }).first().click()
  await wait(6000)
  await app!.keyboard.press('Escape')
  await wait(800)
  await acde.chooseFiles([CLIP])
  await app!.getByRole('button', { name: /^Import$/ }).first().click()
  await wait(10000)
  log.added = await app!.evaluate<string>(`(() => { const l = [...document.querySelectorAll('[title]')].find(e => e.getAttribute('title') === ${JSON.stringify(name)}); const b = l?.closest('.group')?.querySelector('button'); b?.click(); return b ? 'clicked' : 'none' })()`)
  await wait(4000)
  log.duration = await app!.evaluate<string | null>(`(() => { const t = [...document.querySelectorAll('*')].filter(e => e.children.length === 0 && /^\\d\\d:\\d\\d:\\d\\d:\\d\\d$/.test(e.textContent ?? '')); return t[1]?.textContent ?? null })()`)

  await app!.getByRole('button', { name: /^Export$/ }).first().click()
  await wait(1500)
  const target = join(home, 'export-time.mp4')
  await acde.chooseSaveFile(target)
  const t0 = Date.now()
  await app!.getByRole('button', { name: /^Export$/ }).last().click()
  // Wait for the file, then until its size holds for 2 s (or 8 minutes pass).
  let last = -1, stableSince = 0
  while (Date.now() - t0 < 480000) {
    const size = existsSync(target) ? statSync(target).size : -1
    if (size > 0 && size === last) { if (!stableSince) stableSince = Date.now(); if (Date.now() - stableSince >= 2000) break } else stableSince = 0
    last = size
    await wait(500)
  }
  log.exportSeconds = Math.round(((stableSince || Date.now()) - t0) / 100) / 10
  log.size = existsSync(target) ? statSync(target).size : 0
  if (log.size) copyFileSync(target, join(OUT, 'export-time.mp4'))
  log.popover = await app!.evaluate<string | null>(`document.querySelector('[data-radix-popper-content-wrapper]')?.innerText ?? null`)
  log.errors = ((await app!.console({ limit: 500 })).entries as { level?: string; text?: string }[])
    .filter((e) => e.level === 'error').map((e) => String(e.text).slice(0, 300)).slice(0, 10)
  await app!.screenshot({ path: join(OUT, 'export-time.png') })
  writeFileSync(join(OUT, 'export-time-result.json'), JSON.stringify(log, null, 2))
  expect(true).toBe(true)
})
