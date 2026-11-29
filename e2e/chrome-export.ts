// Chrome control for e2e/export-time.e2e.ts: serve this repo's production build (.acde/backend, made by
// `acdev build`), import SMOKE_EXPORT_MEDIA in headless Chrome, add it to the timeline and export as MP4 with the
// default settings; the download lands in build/smoke/chrome-export/. Records the export time.
// Run: SMOKE_EXPORT_MEDIA=<clip> bun e2e/chrome-export.ts   → build/smoke/chrome-export-result.json
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

const root = join(import.meta.dir, '..')
const OUT = join(root, 'build', 'smoke')
const DOWNLOADS = join(OUT, 'chrome-export')
rmSync(DOWNLOADS, { recursive: true, force: true })
mkdirSync(DOWNLOADS, { recursive: true })
const CLIP = process.env.SMOKE_EXPORT_MEDIA ?? join(import.meta.dir, 'fixtures', 'h264_aac.mp4')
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
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DOWNLOADS })
const name = basename(CLIP)
const log: Record<string, unknown> = { browser: (await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json()).Browser, clip: name }

await send('Page.navigate', { url: `http://127.0.0.1:${port}/projects` })
await wait(5000)
await js(`[...document.querySelectorAll('button')].find(b => /New project/.test(b.textContent))?.click()`)
await wait(7000)
await key('Escape', 'Escape', 27)
await wait(800)
const doc = await send('DOM.getDocument', { depth: -1, pierce: true })
const { nodeId } = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
await send('DOM.setFileInputFiles', { nodeId, files: [CLIP] })
await wait(10000)
log.added = await js(`(() => { const l = [...document.querySelectorAll('[title]')].find(e => e.getAttribute('title') === ${JSON.stringify(name)}); const b = l?.closest('.group')?.querySelector('button'); b?.click(); return b ? 'clicked' : 'none' })()`)
await wait(4000)
await js(`[...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Export')?.click()`)
await wait(1500)
const t0 = Date.now()
log.exportClick = await js(`(() => { const b = [...document.querySelectorAll('[data-radix-popper-content-wrapper] button')].find(b => b.textContent?.trim() === 'Export'); b?.click(); return b ? 'clicked' : 'none' })()`)
let file: string | undefined
while (Date.now() - t0 < 480000) {
  file = readdirSync(DOWNLOADS).find((f) => f.endsWith('.mp4'))
  if (file) break
  await wait(500)
}
log.exportSeconds = Math.round((Date.now() - t0) / 100) / 10
await wait(2000)
log.file = file ? join(DOWNLOADS, file) : null
log.size = file && existsSync(join(DOWNLOADS, file)) ? statSync(join(DOWNLOADS, file)).size : 0
writeFileSync(join(OUT, 'chrome-export-result.json'), JSON.stringify(log, null, 2))
console.log(JSON.stringify(log))
ws.close(); proc.kill(); server.kill()
process.exit(0)
