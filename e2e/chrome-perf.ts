// Chrome control for e2e/perf.e2e.ts: serve this repo's production build (.acde/backend, made by `acdev build`) and
// run the same playback measurement in headless Google Chrome over the DevTools protocol: for each clip a new
// project, one layer, then three layers stacked from 0 s, playing PLAY_MS from the start each time.
// Run: SMOKE_PERF_MEDIA=<comma-separated paths> bun e2e/chrome-perf.ts   → build/smoke/chrome-perf-result.json
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { INSTRUMENT, SUMMARY, TIME, addAsset, countLabels } from './perf-probe'

const root = join(import.meta.dir, '..')
const OUT = join(root, 'build', 'smoke')
mkdirSync(OUT, { recursive: true })
const CLIPS = (process.env.SMOKE_PERF_MEDIA ?? join(import.meta.dir, 'fixtures', 'h264_aac.mp4')).split(',')
const PLAY_MS = Number(process.env.SMOKE_PERF_PLAY_MS ?? 2500)
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const wait = (ms: number) => Bun.sleep(ms)
const port = 3400 + Math.floor(Math.random() * 400)
const cdpPort = 9400 + Math.floor(Math.random() * 400)

const serverJs = (await Array.fromAsync(new Bun.Glob('**/server.js').scan({ cwd: join(root, '.acde', 'backend'), dot: true })))
  .filter((p) => !p.includes('node_modules')).map((p) => join(root, '.acde', 'backend', p))[0]
if (!serverJs) throw new Error('no server.js under .acde/backend: run scripts/acdev.sh build first')
const server = Bun.spawn(['node', serverJs], { env: { ...process.env, PORT: String(port), HOSTNAME: '127.0.0.1', NODE_ENV: 'production' }, stdout: 'ignore', stderr: 'ignore' })
const proc = Bun.spawn([chrome, '--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'oc-chrome-'))}`,
  '--enable-unsafe-webgpu', '--window-size=1280,800', 'about:blank'], { stdout: 'ignore', stderr: 'ignore' })
let page: { webSocketDebuggerUrl: string } | undefined
for (let i = 0; i < 60 && !page; i++) {
  await wait(250)
  try { page = ((await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json()) as any[]).find((t) => t.type === 'page') } catch {}
}
const ws = new WebSocket(page!.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const pending = new Map<number, (v: any) => void>()
ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.id) { pending.get(m.id)?.(m.result ?? m.error); pending.delete(m.id) } }
const send = (method: string, params: object = {}) => new Promise<any>((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
const js = async (expression: string) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value
const key = async (k: string, code: string, keyCode: number) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: keyCode })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: keyCode })
}
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break } catch {} await wait(500) }
await send('Page.enable'); await send('DOM.enable'); await send('Runtime.enable')
const log: Record<string, unknown> = { browser: (await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json()).Browser, playMs: PLAY_MS }

const toStart = async () => { await key('Escape', 'Escape', 27); await wait(500); await key('Home', 'Home', 36); await wait(1000); return js(TIME) }
const measure = async (k: string) => {
  const start = await toStart()
  await js('window.__perf.reset()')
  await key(' ', 'Space', 32)
  await wait(PLAY_MS)
  const summary = await js(SUMMARY)
  const end = await js(TIME)
  await key(' ', 'Space', 32)
  await wait(800)
  log[k] = { ...summary, playhead: `${start} → ${end}` }
}

for (const clip of CLIPS) {
  const name = basename(clip)
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/projects` })
  await wait(5000)
  await js(`[...document.querySelectorAll('button')].find(b => /New project/.test(b.textContent))?.click()`)
  await wait(7000)
  await key('Escape', 'Escape', 27)
  await wait(800)
  log[`${name}-instrument`] = await js(INSTRUMENT)
  const doc = await send('DOM.getDocument', { depth: -1, pierce: true })
  const { nodeId } = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
  await send('DOM.setFileInputFiles', { nodeId, files: [clip] })
  await wait(10000)
  await js(addAsset(name))
  await wait(4000)
  await measure(`${name}-x1`)
  for (let i = 0; i < 2; i++) { await toStart(); await js(addAsset(name)); await wait(3000) }
  log[`${name}-layers`] = await js(countLabels(name))
  await measure(`${name}-x3`)
}
writeFileSync(join(OUT, 'chrome-perf-result.json'), JSON.stringify(log, null, 2))
console.log(JSON.stringify(log, null, 2))
ws.close(); proc.kill(); server.kill()
process.exit(0)
