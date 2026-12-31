// Dev only: capture the site in real Chrome on the real GPU. See CONTRACT.md.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1]?.startsWith('--') || a[i + 1] === undefined ? true : a[i + 1]); };
const w = +arg('w', 1440), h = +arg('h', 900), out = arg('out', 'shots/look'), wait = +arg('wait', 3500);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const killer = setTimeout(() => { console.log('look: 170s limit hit'); b.close().finally(() => process.exit(2)); }, 170000);
const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: +arg('dpr', w < 700 ? 2 : 1), isMobile: w < 700, hasTouch: w < 700, reducedMotion: arg('reduced') ? 'reduce' : 'no-preference' });
const p = await c.newPage(), errs = new Set();
p.on('console', m => ['error', 'warning'].includes(m.type()) && errs.add(m.type() + ': ' + m.text().slice(0, 400)));
p.on('pageerror', e => errs.add('pageerror: ' + e.message));
await p.goto(arg('url', 'http://localhost:5173/'), { waitUntil: 'load' });
const files = [];
const snap = async n => { const f = `${out}/${n}.png`; await p.screenshot({ path: f }); files.push(f); };
const go = f => p.evaluate(f => scrollTo({ top: f * (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' }), f);
const fps = () => p.evaluate(() => new Promise(r => { const d = []; let l = performance.now(); const s = l; const f = t => { d.push(t - l); l = t; if (t - s < 1000) requestAnimationFrame(f); else { d.shift(); d.sort((x, y) => x - y); r(`${Math.round(1000 / (d.reduce((x, y) => x + y, 0) / d.length))}fps p95 ${d[Math.floor(d.length * .95)].toFixed(0)}ms`); } }; requestAnimationFrame(f); }));
const intro = arg('intro');
if (intro) for (let i = 0; i < +intro; i++) { await snap('intro' + String(i).padStart(2, '0')); await p.waitForTimeout(150); }
else await p.waitForTimeout(wait);
const film = arg('film');
if (film) {
  const [s, e, n] = film.split(':').map(Number);
  for (let i = 0; i < n; i++) { await go(s + (e - s) * i / (n - 1)); await p.waitForTimeout(180); await snap('film' + String(i).padStart(2, '0')); }
} else if (arg('go')) {
  // --go hero,about,stack,p0,p3,experience,contact : settled views through the site's own navigation
  for (const id of String(arg('go')).split(',')) {
    await p.evaluate(id => {
      if (/^p\d$/.test(id)) { const s = document.querySelector('#projects'), n = document.querySelectorAll('.project-list > li').length;
        const top = s.getBoundingClientRect().top + scrollY; scrollTo({ top: top + (s.offsetHeight - innerHeight) * +id[1] / (n - 1), behavior: 'instant' });
      } else document.querySelector(`a[href="#${id}"]`).click();
    }, id);
    await p.waitForTimeout(+arg('settle', 3600)); console.log(`${id}: ${await fps()}`); await snap(id);
  }
} else if (!intro || arg('at')) for (const f of String(arg('at', '0,0.2,0.4,0.6,0.8,1')).split(',').map(Number)) {
  await go(f); await p.waitForTimeout(1400); console.log(`at ${f}: ${await fps()}`); await snap('at' + f);
}
await b.close(); clearTimeout(killer);
console.log([...errs].slice(0, 12).join('\n') || 'console clean');
const cols = Math.min(files.length, w < 700 ? 6 : 3), tw = w < 700 ? 300 : 640, th = Math.round(tw * h / w);
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...files.flatMap(f => ['-i', f]), '-filter_complex',
  files.map((_, i) => `[${i}]scale=${tw}:${th}[s${i}]`).join(';') + ';' + files.map((_, i) => `[s${i}]`).join('') + (files.length > 1 ? `xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % cols) * tw}_${Math.floor(i / cols) * th}`).join('|')}:fill=black` : 'null'), '-frames:v', '1', '-q:v', '3', `${out}/sheet.jpg`]);
console.log(`${files.length} shots, ${out}/sheet.jpg`);
