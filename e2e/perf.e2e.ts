// Playback performance on the acde runtime (docs D6: texture uploads are slow): for each clip, one layer and then
// three layers of it stacked from 0 s, play for PLAY_MS from the start and measure (e2e/perf-probe.ts)
//   - composited frames: GPUQueue.submit calls per second and the gaps between them (one submit per frame),
//   - texture upload calls (writeTexture / copyExternalImageToTexture) and the JS time spent in them.
// Clips: SMOKE_PERF_MEDIA=<comma-separated paths> (default: the 720p fixture; keep PLAY_MS below the shortest
// clip). Chrome control: e2e/chrome-perf.ts. Run with --timeout 600000.
// Results: build/smoke/perf-result.json, screenshots perf-*.png.
import { test, expect } from 'acdev/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { INSTRUMENT, SUMMARY, TIME, addAsset, countLabels } from './perf-probe'

const OUT = process.env.SMOKE_OUT ?? join(import.meta.dir, '..', 'build', 'smoke')
const MEDIA = process.env.SMOKE_MEDIA ?? join(import.meta.dir, 'fixtures')
const CLIPS = (process.env.SMOKE_PERF_MEDIA ?? join(MEDIA, 'h264_aac.mp4')).split(',')
const PLAY_MS = Number(process.env.SMOKE_PERF_PLAY_MS ?? 2500)
mkdirSync(OUT, { recursive: true })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('opencut playback performance', async ({ app, acde }) => {
  const log: Record<string, unknown> = { playMs: PLAY_MS }
  const toStart = async () => {
    await app!.keyboard.press('Escape')
    await wait(500)
    await app!.keyboard.press('Home')
    await wait(1000)
    return app!.evaluate<string | null>(TIME)
  }
  const measure = async (key: string) => {
    const start = await toStart()
    await app!.evaluate<void>('window.__perf.reset()')
    await app!.keyboard.press('Space')
    await wait(PLAY_MS)
    const summary = await app!.evaluate<Record<string, unknown>>(SUMMARY)
    const end = await app!.evaluate<string | null>(TIME)
    await app!.keyboard.press('Space')
    await wait(800)
    log[key] = { ...summary, playhead: `${start} → ${end}` }
    await app!.screenshot({ path: join(OUT, `perf-${key}.png`) })
  }

  await wait(3000)
  for (const clip of CLIPS) {
    const name = basename(clip)
    // A new page load per clip (the editor has no link back), so instrument again each time.
    await app!.evaluate<void>(`setTimeout(() => { location.href = '/projects' }, 50)`)
    await wait(6000)
    await app!.getByRole('button', { name: /New project/ }).first().click()
    await wait(6000)
    await app!.keyboard.press('Escape')
    await wait(800)
    log[`${name}-instrument`] = await app!.evaluate<string>(INSTRUMENT)
    await acde.chooseFiles([clip])
    await app!.getByRole('button', { name: /^Import$/ }).first().click()
    await wait(10000)
    await app!.evaluate<string>(addAsset(name))
    await wait(4000)
    await measure(`${name}-x1`)
    // Two more copies at 0 s: OpenCut puts each on a new track above, so three layers overlap fully.
    for (let i = 0; i < 2; i++) { await toStart(); await app!.evaluate<string>(addAsset(name)); await wait(3000) }
    log[`${name}-layers`] = await app!.evaluate<number>(countLabels(name))
    await measure(`${name}-x3`)
  }
  log.errors = ((await app!.console({ limit: 500 })).entries as { level?: string; text?: string }[])
    .filter((e) => e.level === 'error').map((e) => String(e.text).slice(0, 300)).slice(0, 10)
  writeFileSync(join(OUT, 'perf-result.json'), JSON.stringify(log, null, 2))
  expect(true).toBe(true)
})
