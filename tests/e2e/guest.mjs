/* Simulación del modo invitado en el navegador (Chromium), con el bioflow.html real.
   node tests/e2e/guest.mjs */
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const APP = pathToFileURL(path.join(ROOT, 'bioflow.html')).href;
const SHOTS = path.join(ROOT, 'test-results', 'screens');
mkdirSync(SHOTS, { recursive: true });

const results = [];
async function step(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log('  ✔ ' + name); }
  catch (e) { results.push({ name, ok: false, error: String(e && e.stack || e) }); console.log('  ✘ ' + name + '\n    ' + String(e && e.message || e).split('\n').join('\n    ')); }
}
const SIZES = [[360, 640], [768, 1024], [1024, 600], [1366, 768], [1920, 1080], [2560, 900], [500, 1400]];
async function noOverflow(p, label, sel) {
  for (const [w, h] of SIZES) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(120);
    const bad = await p.evaluate((sel) => {
      const out = []; const vw = document.documentElement.clientWidth, vh = innerHeight;
      if (document.documentElement.scrollWidth > vw + 1) out.push('scroll horizontal en la página');
      const bar = document.querySelector('.bar'); if (bar && bar.scrollWidth > bar.clientWidth + 1) out.push('la barra superior se desborda');
      const chip = document.getElementById('guestChip');
      if (chip) { const r = chip.getBoundingClientRect(); if (r.right > vw + 1 || r.left < -1) out.push('el aviso de invitado se sale'); }
      const m = sel && document.querySelector(sel);
      if (m) {
        const r = m.getBoundingClientRect();
        if (r.left < -1 || r.right > vw + 1) out.push('el diálogo se sale');
        if (r.height > vh + 1) out.push('el diálogo es más alto que la ventana');
        if (m.scrollWidth > m.clientWidth + 1) out.push('el diálogo tiene scroll horizontal');
        m.querySelectorAll('*').forEach(el => { const e = el.getBoundingClientRect(); if (e.width && (e.right > r.right + 1 || e.left < r.left - 1)) out.push('se sale: «' + (el.textContent || '').trim().slice(0, 30) + '»'); });
      }
      return [...new Set(out)];
    }, sel);
    assert.deepEqual(bad, [], `${label} @ ${w}x${h}`);
    await p.screenshot({ path: path.join(SHOTS, `${label}-${w}x${h}.png`) });
  }
  await p.setViewportSize({ width: 1366, height: 800 });
}

console.log('SmartFlow · simulación del modo invitado');
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, acceptDownloads: true });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', e => errors.push(String(e)));
await p.goto(APP);
await p.waitForFunction(() => typeof window.BFCloud === 'object');

/* Datos del «dueño» del equipo, con imágenes, para comprobar que no se tocan. */
let ownerLS = '', ownerAssets = '', ownerBackups = 0;
await step('preparar datos del usuario del equipo', async () => {
  await p.evaluate(() => {
    closeModal();
    S.projects.push({ id: 'own1', name: 'Proyecto del dueño', color: '#12A793', createdAt: new Date().toISOString(), steps: [], samples: [] });
    assetPut('data:image/png;base64,' + btoa('imagen-del-dueño'.repeat(50)));
    S.syncReminder = false; save(); saveLocalNow();
  });
  await p.evaluate(() => bkSnapshotNow());
  ownerLS = await p.evaluate(() => localStorage.getItem('bioflow_merged1'));
  ownerAssets = await p.evaluate(() => localStorage.getItem('bioflow_assets1'));
  ownerBackups = await p.evaluate(async () => (await bkAll()).length);
  assert.ok(ownerLS.includes('Proyecto del dueño'));
  assert.ok(!ownerLS.includes('imagen-del'), 'las imágenes no deben ir en la clave principal');
  assert.ok(ownerAssets && ownerAssets.length > 100, 'las imágenes van en su propia clave');
});

await step('entrar como invitado desde Configuración', async () => {
  await p.evaluate(() => cfgOpenPanel('nube'));
  await p.locator('#cfgp-nube button', { hasText: 'Entrar como invitado' }).click();
  await p.waitForSelector('.bfc-modal >> text=Tus datos no se tocan');
  await noOverflow(p, 'invitado-entrar', '.bfc-modal');
  await Promise.all([p.waitForEvent('load'), p.locator('.bfc-modal button', { hasText: 'Entrar como invitado' }).click()]);
  await p.waitForFunction(() => typeof GUEST !== 'undefined' && GUEST === true && document.getElementById('guestChip'));
  assert.equal(await p.evaluate(() => S.projects.length), 0, 'el invitado empieza vacío');
  assert.equal(await p.evaluate(() => BFCloud.status()), 'guest');
});

await step('la barra y el aviso de invitado no se desbordan', async () => {
  await p.evaluate(() => closeModal());
  await noOverflow(p, 'invitado-barra', null);
});

await step('lo del invitado no toca los datos del equipo ni las copias', async () => {
  /* Al entrar se guardó lo pendiente del dueño (p. ej. que estaba en Configuración): esa es la referencia. */
  const ref = await p.evaluate(() => localStorage.getItem('bioflow_merged1'));
  assert.ok(ref.includes('Proyecto del dueño'));
  ownerLS = ref;
  await p.evaluate(() => { S.projects.push({ id: 'g1', name: 'Proyecto del invitado', color: '#2E86D4', createdAt: new Date().toISOString(), steps: [], samples: [] }); save(); saveLocalNow(); });
  await p.waitForTimeout(4500);
  assert.equal(await p.evaluate(() => localStorage.getItem('bioflow_merged1')), ownerLS);
  assert.equal(await p.evaluate(() => localStorage.getItem('bioflow_assets1')), ownerAssets);
  assert.equal(await p.evaluate(async () => (await bkAll()).length), ownerBackups);
  assert.ok((await p.evaluate(() => sessionStorage.getItem('bioflow_merged1'))).includes('Proyecto del invitado'));
});

await step('recargar (F5) conserva la sesión de invitado', async () => {
  await p.reload();
  await p.waitForFunction(() => typeof GUEST !== 'undefined' && document.getElementById('guestChip'));
  assert.equal(await p.evaluate(() => GUEST), true);
  assert.ok(await p.evaluate(() => S.projects.some(x => x.id === 'g1')));
});

await step('el aviso ofrece exportar (JSON) y lo confirma', async () => {
  await p.evaluate(() => closeModal());
  await p.click('#guestChip');
  await p.waitForSelector('.bfc-modal >> text=Te recomendamos exportarlos');
  await noOverflow(p, 'invitado-aviso', '.bfc-modal');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('.bfc-modal button', { hasText: 'Exportar datos' }).click()]);
  const f = path.join(ROOT, 'test-results', 'invitado.json');
  await dl.saveAs(f);
  const d = JSON.parse(readFileSync(f, 'utf8'));
  assert.ok(d.projects.some(x => x.id === 'g1'));
  assert.ok(!d.projects.some(x => x.id === 'own1'), 'la exportación no lleva datos del dueño');
  await p.waitForSelector('.bfc-modal >> text=Datos exportados');
});

await step('exportar copia cifrada desde el aviso y volver a él', async () => {
  await p.locator('.bfc-modal button', { hasText: 'Exportar copia cifrada' }).click();
  await p.waitForSelector('#bfcKey2');
  await p.fill('#bfcKey', 'invitado seguro 2026'); await p.fill('#bfcKey2', 'invitado seguro 2026');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('.bfc-modal button', { hasText: /^\s*Exportar\s*$/ }).click()]);
  const text = readFileSync(await dl.path(), 'utf8');
  assert.ok(!text.includes('Proyecto del invitado'));
  await p.waitForSelector('.bfc-modal >> text=Modo invitado');
});

await step('salir del modo invitado borra la sesión y devuelve los datos del equipo', async () => {
  await p.locator('.bfc-modal button', { hasText: 'Salir del modo invitado' }).click();
  await p.waitForSelector('.bfc-modal >> text=Salir y borrar');
  await noOverflow(p, 'invitado-salir', '.bfc-modal');
  await Promise.all([p.waitForEvent('load'), p.locator('.bfc-modal button', { hasText: 'Salir y borrar' }).click()]);
  await p.waitForFunction(() => typeof GUEST !== 'undefined');
  assert.equal(await p.evaluate(() => GUEST), false);
  assert.equal(await p.evaluate(() => document.getElementById('guestChip')), null);
  assert.ok(await p.evaluate(() => S.projects.some(x => x.id === 'own1')));
  assert.ok(!(await p.evaluate(() => S.projects.some(x => x.id === 'g1'))));
  assert.equal(await p.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('bioflow')).length), 0);
  const img = await p.evaluate(() => Object.values(assetStore()).some(v => v.includes(btoa('imagen-del-dueño'.repeat(50)).slice(0, 20))));
  assert.ok(img, 'las imágenes del dueño siguen ahí');
});

await step('cerrar la pestaña (abrir de nuevo) o restaurarla borra la sesión de invitado', async () => {
  await p.evaluate(() => { sessionStorage.setItem('bioflow_guest', '1'); location.reload(); });
  await p.waitForFunction(() => typeof GUEST !== 'undefined' && GUEST === true);
  await p.evaluate(() => { S.projects.push({ id: 'g2', name: 'Otro invitado', color: '#7C5CFC', createdAt: new Date().toISOString(), steps: [], samples: [] }); save(); saveLocalNow(); });
  const p2 = await ctx.newPage();
  await p2.goto(APP);
  await p2.waitForFunction(() => typeof GUEST !== 'undefined');
  assert.equal(await p2.evaluate(() => GUEST), false, 'otra pestaña no hereda el modo invitado');
  await p2.close();
  p.on('dialog', d => d.accept());
  await p.goto(APP);
  await p.waitForFunction(() => typeof GUEST !== 'undefined');
  assert.equal(await p.evaluate(() => GUEST), false);
  assert.equal(await p.evaluate(() => sessionStorage.getItem('bioflow_merged1')), null, 'restos de invitado borrados');
  assert.ok(await p.evaluate(() => S.projects.some(x => x.id === 'own1')));
});

await step('el enlace «Usar sin cuenta» aparece al iniciar sesión (con la nube activa)', async () => {
  const ctx2 = await browser.newContext();
  await ctx2.addInitScript(() => { window.__BF_EMULATOR__ = { host: '127.0.0.1', auth: 9, firestore: 9, projectId: 'demo-bioflow' }; });
  const q = await ctx2.newPage();
  await q.goto(APP);
  await q.waitForFunction(() => typeof window.BFCloud === 'object');
  await q.evaluate(() => { closeModal(); BFCloud.ui.close(); document.getElementById('mroot').innerHTML = ''; });
  await q.evaluate(() => { BFCloud.ui.go(null); });
  await q.evaluate(() => { const r = document.getElementById('mroot'); r.innerHTML = ''; });
  await q.evaluate(() => BFCloud.open());
  await q.waitForSelector('.bfc-modal >> text=Usar sin cuenta');
  await noOverflow(q, 'login-con-invitado', '.bfc-modal');
  await ctx2.close();
});

await step('sin errores de JavaScript', async () => { assert.deepEqual(errors, []); });

await browser.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} escenarios correctos`);
process.exit(failed.length ? 1 : 0);
