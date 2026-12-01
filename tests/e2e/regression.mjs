/* Regresión: compara, con los mismos datos, lo que pinta cada pantalla en dos
   versiones de bioflow.html (p. ej. la publicada y la nueva) y recoge errores.
   node tests/e2e/regression.mjs <antes.html> <despues.html> <datos.json> */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [A, B, DATA] = process.argv.slice(2);
const data = readFileSync(DATA, 'utf8');

async function capture(file) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/Madrid', locale: 'es-ES' });
  await ctx.addInitScript(() => { const fixed = new Date('2026-12-01T12:00:00Z').getTime(); const real = Date.now.bind(Date); const off = fixed - real(); Date.now = () => real() + off; });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(String(e)));
  await p.goto(pathToFileURL(file).href);
  await p.evaluate(d => { applyCombined(JSON.parse(d)); S.showLoader = false; S.syncReminder = false; S.updAuto = false; save(); saveLocalNow(); }, data);
  await p.reload();
  await p.waitForTimeout(1200);
  await p.evaluate(() => { try { closeModal(); } catch (_) {} document.querySelectorAll('.toast').forEach(t => t.remove()); });
  const views = await p.evaluate(async () => {
    const out = {}; const wait = () => new Promise(r => setTimeout(r, 60));
    const grab = (k) => { const sc = document.getElementById('scroll'); out[k] = sc ? sc.innerHTML.replace(/\s+/g, ' ') : ''; };
    const step = async (k, fn) => { try { fn(); await wait(); grab(k); } catch (e) { out[k] = 'ERROR ' + e; } };
    for (const a of ['dashboard', 'projects', 'phenotype', 'reports', 'strategies', 'cyt']) await step('area:' + a, () => setArea(a));
    for (const v of ['month', 'week', 'day', 'list']) await step('agenda:' + v, () => { setArea('agenda'); try { agSetView(v); } catch (_) {} });
    for (const x of S.projects.slice(0, 4)) await step('proj:' + x.id, () => openProj(x.id));
    await step('allSamples', () => openAllSamples());
    for (const x of S.ph.samples.slice(0, 6)) await step('ph:' + x.id, () => phOpenSample(x.id));
    await step('phCompare', () => phOpenCompare());
    for (const x of (S.reports || []).slice(0, 4)) await step('rep:' + x.id, () => rOpen(x.id));
    for (const x of (S.strategies || []).slice(0, 4)) await step('st:' + x.id, () => stOpen(x.id));
    const modals = {};
    for (const [k, fn] of [['atajos', () => openShortcuts()], ['paleta', () => openPalette()], ['notas', () => openNotes()]]) {
      try { fn(); await wait(); modals[k] = (document.getElementById('mroot').innerHTML + (document.getElementById('palRoot') || { innerHTML: '' }).innerHTML).length > 50; } catch (e) { modals[k] = 'ERROR ' + e; }
      try { closeModal(); closePalette && closePalette(); } catch (_) {}
    }
    out.__modals = JSON.stringify(modals);
    return out;
  });
  await browser.close();
  return { views, errors };
}

const a = await capture(A), b = await capture(B);
let same = 0; const diff = [];
for (const k of Object.keys(a.views)) {
  if (a.views[k] === b.views[k]) same++;
  else {
    const x = a.views[k], y = b.views[k]; let i = 0; while (i < x.length && x[i] === y[i]) i++;
    diff.push(`${k}: primera diferencia en ${i}\n   antes:   …${x.slice(Math.max(0, i - 80), i + 120)}\n   después: …${(y || '').slice(Math.max(0, i - 80), i + 120)}`);
  }
}
console.log(`Pantallas idénticas: ${same}/${Object.keys(a.views).length}`);
diff.forEach(d => console.log('≠ ' + d));
console.log('Errores antes:', a.errors.length, a.errors.slice(0, 3));
console.log('Errores después:', b.errors.length, b.errors.slice(0, 3));
process.exit(b.errors.length || diff.length ? 1 : 0);
