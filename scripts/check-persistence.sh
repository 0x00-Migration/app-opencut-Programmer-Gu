#!/bin/sh
# Project persistence across a full restart, on the acde runtime. `acdev test` cannot check this: a test session
# keeps web storage in memory only (ACDE_STORAGE=), and even a reload starts it empty. So this uses two
# `acdev dev --headless` sessions, which keep web storage on disk:
#   session 1 creates a project, imports MEDIA (answering the picker with `acdev choose open`), adds it and a text
#   to the timeline;
#   session 2 (a new process) opens the project list, reopens that project and prints its timeline labels,
#   assets and a preview sample. Expect the same labels, the asset and the same preview as session 1.
# The project stays in this machine's acde web storage (delete it in the app afterwards).
# Usage: scripts/check-persistence.sh [MEDIA]   (default e2e/fixtures/h264_aac.mp4)
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
media=$(cd "$(dirname "${1:-$here/e2e/fixtures/h264_aac.mp4}")" && pwd)/$(basename "${1:-h264_aac.mp4}")
cd "$here"
A=./scripts/acdev.sh
logs=$(mktemp -d)
start() {
	$A dev --headless >"$logs/dev-$1.log" 2>&1 &
	DEV=$!
	for _ in $(seq 1 90); do $A webs >"$logs/webs.txt" 2>&1 && grep -q opencut "$logs/webs.txt" && break; sleep 2; done
	sleep 8
}
stop() { $A stop >/dev/null 2>&1; kill "$DEV" 2>/dev/null; wait "$DEV" 2>/dev/null; }
run() { $A eval opencut "$1"; }
W='const w = (ms) => new Promise((r) => setTimeout(r, ms));'
LABELS='(() => { const lines = document.body.innerText.split("\n").map(s => s.trim()).filter(Boolean); const i = lines.indexOf("Main scene"); return i < 0 ? null : lines.slice(i + 1).filter(s => !/^\d|^\d+f$|^Ripple$|^Video$/.test(s)).slice(0, 8) })()'
SAMPLE='(() => { const c = [...document.querySelectorAll("canvas")].find((x) => x.width >= 1280); if (!c) return null; const t = document.createElement("canvas"); t.width = 64; t.height = 36; const x = t.getContext("2d"); x.drawImage(c, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; const s = new Set(); for (let i = 0; i < d.length; i += 12) s.add((d[i] >> 4) + "," + (d[i + 1] >> 4) + "," + (d[i + 2] >> 4)); return { colours: s.size, centre: Array.from(x.getImageData(32, 18, 1, 1).data) } })()'
ESC='document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))'

echo "== session 1"
start 1
run "(async () => { location.href = '/projects'; return 'ok' })()"
sleep 5
project=$(run "(async () => { $W [...document.querySelectorAll('button')].find(b => /New project/.test(b.textContent))?.click(); await w(7000); $ESC; return location.pathname })()" | tr -d '"')
echo "project $project"
$A choose open "$media"
run "(async () => { $W [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Import')?.click(); await w(8000); const l = [...document.querySelectorAll('[title]')].find(e => e.getAttribute('title') === '$(basename "$media")'); l?.closest('.group')?.querySelector('button')?.click(); await w(4000); [...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || '').trim() === 'Text')?.click(); await w(2500); document.querySelector('.group button')?.click(); await w(4000); return JSON.stringify({ path: location.pathname, labels: $LABELS, preview: $SAMPLE }) })()"
sleep 4
stop
echo "== session 2 (new process)"
start 2
run "(async () => { location.href = '/projects'; return 'ok' })()"
sleep 6
run "(async () => { $W const a = document.querySelector('a[href=\"$project\"]'); if (!a) return 'project not in the list'; a.click(); await w(9000); $ESC; await w(1500); return JSON.stringify({ path: location.pathname, labels: $LABELS, assets: [...document.querySelectorAll('[title]')].map(e => e.getAttribute('title')).filter(t => /\.(mp4|webm|mov|mp3|wav)$/.test(t)), preview: $SAMPLE }) })()"
stop
echo "logs: $logs"
