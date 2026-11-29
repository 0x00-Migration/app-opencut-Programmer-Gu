// Does a Google font reach the exported video, not only the preview? On the acde runtime: a clip with a text mask,
// exported once in Arial and once after picking Lobster in the mask's font picker. Each time the preview frame is
// saved as PNG next to the MP4 (build/smoke/font-export-{arial,lobster}.{png,mp4}), so the text outline of each
// export can be compared with its preview (frame 0 at 1280×720). Run with --timeout 300000.
import { test, expect } from 'acdev/test'
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const OUT = process.env.SMOKE_OUT ?? join(import.meta.dir, '..', 'build', 'smoke')
const MEDIA = process.env.SMOKE_MEDIA ?? join(import.meta.dir, 'fixtures')
mkdirSync(OUT, { recursive: true })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const center = (selector: string) => `(() => { const e = document.querySelector(${JSON.stringify(selector)}); const r = e?.getBoundingClientRect(); return r && r.width ? [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)] : null })()`
// The preview canvas copied into a 2D canvas at full size, as a PNG data URL.
const PREVIEW_PNG = `(() => { const c = [...document.querySelectorAll('canvas')].find((x) => x.width >= 1280); if (!c) return null; const t = document.createElement('canvas'); t.width = c.width; t.height = c.height; t.getContext('2d').drawImage(c, 0, 0); return t.toDataURL('image/png') })()`

test('opencut font export', async ({ app, acde, home }) => {
  const log: Record<string, unknown> = {}
  const clickAt = async (p: [number, number] | null) => { if (p) await app!.mouse.click(p[0], p[1]); return p ? 'clicked' : 'not found' }
  const click = async (selector: string) => clickAt(await app!.evaluate<[number, number] | null>(center(selector)))
  const menuItem = async (text: string) => clickAt(await app!.evaluate<[number, number] | null>(`(() => { const e = [...document.querySelectorAll('[role=menuitem]')].find(m => m.textContent?.trim() === ${JSON.stringify(text)}); const r = e?.getBoundingClientRect(); return r ? [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)] : null })()`))
  const errors = async () => ((await app!.console({ limit: 500 })).entries as { level?: string; text?: string }[])
    .filter((e) => e.level === 'error').map((e) => String(e.text).slice(0, 300))
  // Save the preview frame, then export to <name>.mp4 through the save picker.
  const capture = async (name: string) => {
    const png = await app!.evaluate<string | null>(PREVIEW_PNG)
    if (png) writeFileSync(join(OUT, `font-export-${name}.png`), Buffer.from(png.split(',')[1], 'base64'))
    await app!.getByRole('button', { name: /^Export$/ }).first().click()
    await wait(1500)
    const target = join(home, `font-export-${name}.mp4`)
    await acde.chooseSaveFile(target)
    await app!.getByRole('button', { name: /^Export$/ }).last().click()
    for (let i = 0; i < 60 && !existsSync(target); i++) await wait(1000)
    await wait(2000)
    log[`${name}Export`] = existsSync(target) ? statSync(target).size : 0
    if (existsSync(target)) copyFileSync(target, join(OUT, `font-export-${name}.mp4`))
    await app!.keyboard.press('Escape')
    await wait(1000)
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

  // Selects the clip (a click on the timeline right of its label) and opens its Masks tab.
  const openMasks = async () => {
    const selected = await clickAt(await app!.evaluate<[number, number] | null>(`(() => { const ls = [...document.querySelectorAll('*')].filter(x => x.children.length === 0 && x.textContent?.trim() === 'h264_aac.mp4'); const e = ls[ls.length - 1]; const r = e?.getBoundingClientRect(); return r ? [Math.round(r.x + r.width + 30), Math.round(r.y + r.height / 2)] : null })()`))
    await wait(800)
    const tab = await click('button[aria-label="Masks"]')
    await wait(800)
    return `${selected}, masks tab ${tab}`
  }

  // Text mask on the clip (default font Arial).
  log.masksTab = await openMasks()
  await wait(800)
  log.addMask = await click('button[aria-label="Add mask"]')
  await wait(800)
  log.textMask = await menuItem('Text')
  await wait(2500)
  await capture('arial')

  // Pick Lobster in the mask's font picker; wait until it has loaded.
  log.masksTabAgain = await openMasks()
  log.fontTrigger = await app!.evaluate<string | null>(`(() => { const s = [...document.querySelectorAll('button span.truncate')].find(s => s.style.fontFamily); const b = s?.closest('button'); if (!b) return null; b.setAttribute('data-test-font-trigger', ''); return s.textContent })()`)
  await click('[data-test-font-trigger]')
  await wait(3000)
  await app!.keyboard.type('Lobster')
  await wait(1200)
  log.lobsterClick = await click('[data-radix-popper-content-wrapper] button[aria-label="Lobster"]')
  const t0 = Date.now()
  while (Date.now() - t0 < 40000 && (await app!.evaluate<string | null>(`document.querySelector('[data-test-font-trigger]')?.textContent?.trim() ?? null`)) !== 'Lobster') await wait(500)
  log.fontLoadSeconds = Math.round((Date.now() - t0) / 100) / 10
  await wait(2000)
  await capture('lobster')
  log.errors = await errors()
  await app!.screenshot({ path: join(OUT, 'font-export-end.png') })

  writeFileSync(join(OUT, 'font-export-result.json'), JSON.stringify(log, null, 2))
  expect(true).toBe(true)
})
