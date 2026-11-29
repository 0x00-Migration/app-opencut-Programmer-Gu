// Page-side playback measurement shared by e2e/perf.e2e.ts (acde runtime) and e2e/chrome-perf.ts (Chrome control).

// Wraps GPUQueue methods once; window.__perf.reset() starts a new measurement. One submit per composited frame.
export const INSTRUMENT = `(() => {
  if (window.__perf) return 'already'
  if (typeof GPUQueue === 'undefined') return 'no GPUQueue global'
  const p = window.__perf = { submits: [], uploads: 0, uploadMs: 0, reset() { this.submits = []; this.uploads = 0; this.uploadMs = 0 } }
  const q = GPUQueue.prototype
  const submit = q.submit
  q.submit = function (...a) { p.submits.push(performance.now()); return submit.apply(this, a) }
  for (const name of ['writeTexture', 'copyExternalImageToTexture']) {
    const f = q[name]
    q[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a) } finally { p.uploads++; p.uploadMs += performance.now() - t } }
  }
  return 'ok'
})()`

// The playhead's timecode (hh:mm:ss:ff) under the preview.
export const TIME = `(() => { const t = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && /^\\d\\d:\\d\\d:\\d\\d:\\d\\d$/.test(e.textContent ?? '')); return t?.textContent ?? null })()`

// Frames composited per second, gaps between frames (ms), texture upload calls and the JS time spent in them.
export const SUMMARY = `(() => {
  const p = window.__perf, s = p.submits, gaps = []
  for (let i = 1; i < s.length; i++) gaps.push(s[i] - s[i - 1])
  gaps.sort((a, b) => a - b)
  const q = (x) => gaps.length ? Math.round(gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * x))] * 10) / 10 : null
  const span = s.length > 1 ? s[s.length - 1] - s[0] : 0
  return { submits: s.length, fps: span ? Math.round((s.length - 1) / span * 10000) / 10 : 0, gapP50: q(0.5), gapP95: q(0.95), gapMax: q(1), uploads: p.uploads, uploadMsPerSecond: span ? Math.round(p.uploadMs / span * 1000) : 0 }
})()`

export const countLabels = (name: string) => `(() => { const lines = document.body.innerText.split('\\n').map(s => s.trim()); const i = lines.indexOf('Main scene'); return lines.slice(i + 1).filter(s => s === ${JSON.stringify(name)}).length })()`
export const addAsset = (name: string) => `(() => { const l = [...document.querySelectorAll('[title]')].find(e => e.getAttribute('title') === ${JSON.stringify(name)}); const b = l?.closest('.group')?.querySelector('button'); b?.click(); return b ? 'clicked' : 'none' })()`
