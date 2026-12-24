/* Menú lateral, Dashboard y rejillas de Proyectos, Fenotipos, Informes y Estrategias: mismo hueco para cada
   elemento en todos los paneles, contenido centrado, margen constante y ningún
   texto cortado con cualquier ventana, escala y densidad.
   node tests/e2e/paneles.mjs   (PW_CHANNEL=chrome para usar el Chrome instalado) */
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'test-results');
fs.mkdirSync(OUT, { recursive: true });

let fallos = 0;
async function step(name, fn) {
  try { await fn(); console.log('  ✔ ' + name); }
  catch (e) { fallos++; console.log('  ✘ ' + name + '\n    ' + String(e && e.message || e).slice(0, 2500)); }
}
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const p = await browser.newPage({ viewport: { width: 1366, height: 800 } });
p.setDefaultTimeout(5000);
const errors = [];
p.on('pageerror', e => errors.push(String(e)));
p.on('console', m => { if (/ResizeObserver/.test(m.text())) errors.push(m.text()); });
await p.goto(pathToFileURL(path.join(ROOT, 'bioflow.html')).href);
await p.waitForFunction(() => typeof S === 'object' && document.querySelector('.bar'));
await p.waitForTimeout(800);

const AREAS = ['projects', 'phenotype', 'reports', 'strategies'];
await p.evaluate(() => {
  S.showLoader = false; S.syncReminder = false; S.updAuto = false; closeModal(); setAnim(false);
  const d = new Date().toISOString();
  const largo = 'Linfocitos T y NK en sangre periférica tras estimulación con PMA e ionomicina y bloqueo del transporte de proteínas';
  const junto = 'NK_CD56bright_CD16neg_perforina_granzimaB_muestra_donante_07';
  S.projects.length = 0; S.ph.samples.length = 0; S.reports.length = 0; stList().length = 0;
  [largo, 'NK', junto, 'Donantes <b>sanos</b>'].forEach((n, i) => {
    S.projects.push({ id: 'p' + i, name: n, color: ['#12A793', '#2E86D4', '#E09B2D', '#E0483F'][i], steps: [{ id: 'e' + i, name: 'Recepción', branches: [] }], samples: [{ id: 'm' + i, code: 'CLM-041' + i, validations: {} }], createdAt: d });
    phCreateSample(); closeModal(); S.ph.samples[0].title = n;
    rNew(); S.reports[0].name = n; S.reports[0].nameManual = true;
    stNew(); closeModal(); const e = stList()[0]; e.name = n; e.population = ''; e.pct = i ? '' : '12,34567';
  });
  S.ph.samples[0].link = { pid: 'p0', sid: 'm0' };
  S.ph.samples[1].link = { pid: 'zz', sid: 'zz' };
  V.fpage = V.rpage = V.stpage = V.page = 'home'; document.querySelectorAll('.toast').forEach(t => t.remove());
});

const medir = area => p.evaluate(area => {
  V.fpage = V.rpage = V.stpage = V.page = 'home'; setArea(area);
  const o = [], z = (S.scale || 100) / 100, g = document.querySelector('.home-grid'), cs = [...g.querySelectorAll('.pcard')];
  if (cs.length !== 4) o.push('paneles ' + cs.length);
  const R = e => { const r = e.getBoundingClientRect(); return { l: r.left / z, r: r.right / z, t: r.top / z, b: r.bottom / z, h: r.height / z }; };
  if (g.scrollWidth > g.clientWidth + 1) o.push('rejilla desborda');
  for (const s of ['.pc-ic', '.pc-ttl', '.pc-stats', '.pc-foot']) {
    const m = cs.map(c => { const a = R(c), b = R(c.querySelector(s)); return [b.t - a.t, b.h]; });
    if (m.some(x => Math.abs(x[0] - m[0][0]) > 1 || Math.abs(x[1] - m[0][1]) > 1)) o.push(s + ' desigual ' + JSON.stringify(m));
  }
  cs.forEach((c, i) => {
    const a = R(c), M = 12;
    if (Math.abs(R(c.querySelector('.pc-ic')).t - a.t - M - 1) > 1) o.push(i + ' margen superior');
    if (Math.abs(a.b - R(c.querySelector('.pc-foot')).b - M - 1) > 1) o.push(i + ' margen inferior');
    c.querySelectorAll('.pc-ic,.pc-ttl,.pc-stats,.pc-foot').forEach(e => { const b = R(e); if (Math.abs((b.l + b.r) - (a.l + a.r)) > 2) o.push(i + ' descentrado ' + e.className); });
    /* El texto real se mide con un Range: debe caber en su hueco. */
    c.querySelectorAll('.pc-ttl,.pc-stats,.pc-stats div,.pc-foot').forEach(e => {
      const q = document.createRange(); q.selectNodeContents(e); const b = R(e);
      for (const t of q.getClientRects()) if (t.left / z < b.l - 1.5 || t.right / z > b.r + 1.5 || t.top / z < b.t - 3 || t.bottom / z > b.b + 3) { o.push(i + ' texto fuera de ' + (e.className || 'dato')); break; }
    });
  });
  return { o, ttl: g.style.getPropertyValue('--ttl-h') };
}, area);

console.log('SmartFlow · paneles');
await step('huecos iguales, centrados y sin cortes con cualquier ventana y escala', async () => {
  const bad = [];
  for (const [w, h] of [[1366, 768], [1920, 1080], [1000, 600], [700, 900], [360, 640]]) for (const z of [70, 100, 125, 150, 200, 250]) for (const compact of [false, true]) {
    await p.setViewportSize({ width: w, height: h });
    await p.evaluate(([z, c]) => { S.compact = c; applyWorkspace(); zoomSet(z); }, [z, compact]);
    for (const a of AREAS) { const r = await medir(a); if (r.o.length) bad.push([w, h, z, compact, a, ...r.o].join(' ')); }
  }
  await p.evaluate(() => { S.compact = false; applyWorkspace(); zoomSet(100); });
  await p.setViewportSize({ width: 1366, height: 800 });
  assert.deepEqual(bad.slice(0, 12), [], bad.length + ' casos\n' + bad.slice(0, 12).join('\n'));
});
await step('al cambiar el ancho sin repintar se vuelve a medir', async () => {
  for (const a of AREAS) {
    await p.setViewportSize({ width: 1366, height: 800 }); await medir(a);
    await p.setViewportSize({ width: 620, height: 800 }); await p.waitForTimeout(120);
    const vivo = await p.evaluate(() => ['--ttl-h', '--stats-h', '--foot-h'].map(v => document.querySelector('.home-grid').style.getPropertyValue(v)));
    const nuevo = await p.evaluate(() => { const g = document.querySelector('.home-grid'); gEqual(g); return ['--ttl-h', '--stats-h', '--foot-h'].map(v => g.style.getPropertyValue(v)); });
    assert.deepEqual(vivo, nuevo, a);
  }
  await p.setViewportSize({ width: 1366, height: 800 });
});
await step('abrir, duplicar y eliminar desde el panel', async () => {
  const n = () => p.evaluate(() => [S.projects.length, S.ph.samples.length, S.reports.length, stList().length]);
  p.on('dialog', d => d.accept());
  for (const [i, a] of AREAS.entries()) {
    await medir(a); const antes = await n();
    const c = p.locator('.pcard').first();
    await c.hover(); await c.locator('.pc-acts .ic-dup').click();
    assert.equal((await n())[i], antes[i] + 1, 'duplicar ' + a);
    const d = p.locator('.pcard').first(); await d.hover(); await d.locator('.pc-acts .ic-x:not(.ic-dup)').click();
    assert.deepEqual(await n(), antes, 'eliminar ' + a);
    await p.locator('.pcard .pc-ttl').first().click();
    assert.equal(await p.locator('.pcard').count(), 0, 'abrir ' + a);
  }
});
/* Todo texto visible debe caber en su caja y en la pantalla. */
const cortes = raiz => p.evaluate(raiz => {
  const o = [], c = document.querySelector(raiz), R = c.getBoundingClientRect();
  if (c.scrollWidth > c.clientWidth + 1) o.push(raiz + " desborda " + c.scrollWidth + "/" + c.clientWidth);
  const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const n = w.currentNode, e = n.parentElement; if (!n.data.trim() || !e.offsetParent) continue;
    const q = document.createRange(); q.selectNodeContents(n);
    for (const t of q.getClientRects()) {
      if (t.left < R.left - 1 || t.right > R.right + 1) { o.push("fuera: " + n.data.trim().slice(0, 30)); break; }
      const b = e.closest("button,.sitem,.db-card,.side-hd,.side-hint,.side-empty,p,h1"); if (!b) continue; const k = b.getBoundingClientRect();
      if (t.left < k.left - 1.5 || t.right > k.right + 1.5 || t.top < k.top - 3 || t.bottom > k.bottom + 3) { o.push("se sale: " + n.data.trim().slice(0, 30)); break; }
    }
  }
  return o;
}, raiz);
await step("menú lateral y Dashboard sin cortes con cualquier ventana y escala", async () => {
  const bad = [];
  await p.evaluate(() => {
    const hoy = todayYmd(); agEvents().length = 0;
    [["Reunión de grupo y revisión de resultados del trimestre con el servicio", 0], ["Adquisición_en_el_citómetro_LSRFortessa_X20", 1], ["Calibrar", 5]].forEach(([t, n], i) => agEvents().push({ id: "ev" + i, title: t, date: agAddDays(hoy, n), time: i ? "" : "10:00" }));
    agMigrate(); S.projects.forEach((q, i) => { q.samples[0].due = agAddDays(hoy, i - 1); }); S.projects[0].samples[0].validations = { e0: new Date().toISOString() };
  });
  for (const [w, h] of [[1366, 768], [1920, 1080], [1000, 600], [700, 900], [360, 640]]) for (const z of [70, 100, 150, 200, 250]) {
    await p.setViewportSize({ width: w, height: h }); await p.evaluate(z => zoomSet(z), z);
    for (const a of ["dashboard", "agenda", ...AREAS, "cyt", "config"]) {
      await p.evaluate(a => { setArea(a); S.sideOff = false; applySide(); }, a);
      const r = await cortes("#sideIn"); if (a === "dashboard") { await p.evaluate(() => { S.sideOff = true; applySide(); }); r.push(...await cortes(".wrap")); await p.evaluate(() => { S.sideOff = false; applySide(); }); if (w >= 1000 && z <= 100) r.push(...await cortes(".wrap")); }
      if (r.length) bad.push([w, h, z, a, ...r.slice(0, 4)].join(" | "));
    }
  }
  await p.evaluate(() => zoomSet(100)); await p.setViewportSize({ width: 1366, height: 800 });
  assert.deepEqual(bad.slice(0, 12), [], bad.length + " casos\n" + bad.slice(0, 12).join("\n"));
});
await step("duplicar y eliminar desde el menú lateral en todas las áreas", async () => {
  const n = () => p.evaluate(() => [S.projects.length, S.ph.samples.length, S.reports.length, stList().length, agEvents().length]);
  await p.evaluate(() => document.querySelectorAll(".toast").forEach(t => t.remove()));
  for (const [i, a] of [...AREAS, "agenda"].entries()) {
    await p.evaluate(a => { setArea(a); S.sideOff = false; applySide(); }, a); const antes = await n();
    const f = p.locator("#sideIn .sitem").first();
    assert.ok(await f.locator(".pact").first().isVisible(), "iconos a la vista en " + a);
    await f.locator(".pact:not(.dng)").click(); assert.equal((await n())[i], antes[i] + 1, "duplicar " + a);
    await p.locator("#sideIn .sitem").first().locator(".pact.dng").click(); assert.deepEqual(await n(), antes, "eliminar " + a);
  }
});
await step("el Dashboard cuenta lo que hay en cada área", async () => {
  const r = await p.evaluate(() => { setArea("dashboard"); return [[...document.querySelectorAll(".db-kpi b")].map(b => +b.textContent), [S.projects.length, allSamplesN(), S.ph.samples.length, S.reports.length, stList().length, 3]]; function allSamplesN() { return S.projects.reduce((n, q) => n + q.samples.length, 0); } });
  assert.deepEqual(r[0], r[1]);
});
await step('capturas en varios temas', async () => {
  for (const [t, a] of [['light', 'phenotype'], ['dark', 'strategies'], ['smartflow', 'reports'], ['contrast', 'projects'], ['midnight', 'projects']]) {
    await p.evaluate(t => document.documentElement.setAttribute('data-theme', t), t);
    await medir(a); await p.mouse.move(5, 790); await p.addStyleTag({ content: '.toast{display:none!important}' }); await p.waitForTimeout(400);
    await p.screenshot({ path: path.join(OUT, 'paneles-' + t + '.png') });
  }
});
await step('sin errores de página', async () => assert.deepEqual(errors, []));
await browser.close();
process.exit(fallos ? 1 : 0);
