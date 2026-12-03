/* Parpadeos en el resto de la app: cada vez que se redibuja la vista actual
   (guardar, deshacer, cambiar un ajuste, llegar datos de la nube…) o se
   actualiza un diálogo abierto, no debe repetirse la animación de entrada.
   Sólo al cambiar de pantalla o al abrir un diálogo nuevo.
   node tests/e2e/flashes-app.mjs */
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const APP = pathToFileURL(path.join(ROOT, 'bioflow.html')).href;
const ENTRY = ['viewIn', 'vtIn', 'fov', 'sup', 'sheetDrop', 'dialIn'];

const results = [];
async function step(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log('  ✔ ' + name); }
  catch (e) { results.push({ name, ok: false }); console.log('  ✘ ' + name + '\n    ' + String(e && e.message || e).split('\n').join('\n    ')); }
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
await ctx.addInitScript(names => {
  const L = window.__anim = { list: [] };
  document.addEventListener('animationstart', e => { if (names.includes(e.animationName)) L.list.push(e.animationName + ' @ ' + (e.target.id || e.target.className || e.target.tagName)); }, true);
}, ENTRY);
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', e => errors.push(String(e)));
await p.goto(APP);
await p.waitForFunction(() => typeof renderAll === 'function' && typeof BFCloud === 'object');
await p.evaluate(() => {
  try { closeModal(); } catch (_) {}
  S.syncReminder = false; S.showLoader = false;
  S.projects = [{ id: 'p1', name: 'Proyecto de prueba', color: '#15AA9E', created: new Date().toISOString(), samples: [{ id: 's1', code: 'MU-1', validations: {} }], steps: [{ id: 'e1', name: 'Etapa 1', branches: [] }] }];
  save(); renderAll();
});
await p.waitForTimeout(900);

/* Ejecuta una acción (en la página, o en Node si enNode) y devuelve las animaciones de entrada que provocó. */
async function anims(fn, enNode = false) {
  await p.evaluate(() => { window.__anim.list = []; });
  if (enNode) await fn(); else await p.evaluate(fn);
  await p.waitForTimeout(450);
  return p.evaluate(() => window.__anim.list.slice());
}

await step('cambiar de pantalla sigue animando la entrada', async () => {
  const a = await anims(() => setArea('agenda'));
  assert.ok(a.length > 0, 'debería animarse al cambiar de pantalla');
});

await step('redibujar la pantalla actual (guardar, deshacer, datos de la nube) no la hace parpadear', async () => {
  await p.evaluate(() => setArea('projects'));
  await p.waitForTimeout(500);
  assert.deepEqual(await anims(() => { renderAll(); }), []);
  assert.deepEqual(await anims(() => { renderMain(); }), []);
  await p.evaluate(() => openProj('p1')); await p.waitForTimeout(500);
  assert.deepEqual(await anims(() => { renderAll(); }), []);
});

await step('cambiar un ajuste en Configuración no hace parpadear la página', async () => {
  await p.evaluate(() => setArea('config')); await p.waitForTimeout(500);
  assert.deepEqual(await anims(() => { refreshConfig(); }), []);
  assert.deepEqual(await anims(() => { settingsChanged(); }), []);
  await p.evaluate(() => { try { cfgOpenPanel('nube'); } catch (_) {} }); await p.waitForTimeout(400);
  assert.deepEqual(await anims(() => { refreshConfig(); }), []);
});

await step('Configuración se actualiza en el sitio: sin recrear la página, sin perder el foco ni el resaltado', async () => {
  await p.evaluate(() => setArea('config')); await p.waitForTimeout(500);
  await p.evaluate(() => { cfgOpenPanel('apariencia'); cfgOpenPanel('fenotipos'); }); await p.waitForTimeout(400);
  await p.evaluate(() => {
    window.__cfg = { wrap: document.querySelector('#scroll>.wrap'), hd: document.querySelector('#cfgp-apariencia .cfg-pnl-hd'), inp: document.querySelector('#cfgp-fenotipos input.txt-in') };
    if (window.__cfg.inp) { window.__cfg.inp.focus(); window.__cfg.inp.value = 'escribiendo…'; }
  });
  await p.locator('#cfgp-apariencia .cfg-pnl-hd').hover();
  /* Lo que pasaba a menudo: la nube sincroniza (cada minuto y tras cada cambio) y la comprobación de actualizaciones cambia de estado. */
  const a = await anims(() => { for (let i = 0; i < 5; i++) { refreshConfig(); settingsChanged(); renderMain(); } UPD.state = 'checking'; refreshConfig(); UPD.state = 'latest'; refreshConfig(); });
  assert.deepEqual(a, []);
  const r = await p.evaluate(() => ({
    wrap: document.querySelector('#scroll>.wrap') === __cfg.wrap,
    hd: document.querySelector('#cfgp-apariencia .cfg-pnl-hd') === __cfg.hd,
    hover: __cfg.hd.matches(':hover'),
    foco: !__cfg.inp || document.activeElement === __cfg.inp,
    valor: !__cfg.inp || __cfg.inp.value === 'escribiendo…'
  }));
  assert.deepEqual(r, { wrap: true, hd: true, hover: true, foco: true, valor: true });
  /* Y los cambios reales sí se ven. */
  await p.evaluate(() => { document.activeElement && document.activeElement.blur(); setTheme('sepia'); });
  assert.equal(await p.evaluate(() => document.querySelector('.theme-card.on b').textContent), 'Sepia');
  await p.evaluate(() => setTheme('light'));
  assert.equal(await p.evaluate(() => document.querySelector('.theme-card.on b').textContent), 'Claro');
});

await step('deshacer y rehacer no hacen parpadear la vista', async () => {
  await p.evaluate(() => openProj('p1')); await p.waitForTimeout(500);
  await p.evaluate(() => { S.projects[0].name = 'Proyecto renombrado'; save(); renderAll(); });
  await p.waitForTimeout(500);
  const a = await anims(async () => { await p.locator('body').click({ position: { x: 700, y: 400 } }).catch(() => {}); await p.keyboard.press('Control+z'); }, true);
  assert.deepEqual(a, []);
});

await step('un diálogo abierto que se actualiza no repite su animación de entrada', async () => {
  await p.evaluate(() => openModal('proj', 'p1')); await p.waitForTimeout(500);
  assert.deepEqual(await anims(() => { openModal('proj', 'p1'); }), []);
  await p.evaluate(() => closeModal()); await p.waitForTimeout(100);
  const a = await anims(() => { openModal('proj', 'p1'); });
  assert.ok(a.length > 0, 'un diálogo nuevo sí debe animarse al abrirse');
  await p.evaluate(() => closeModal());
});

await step('sin errores de JavaScript', async () => { assert.deepEqual(errors, []); });

await browser.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} escenarios correctos`);
process.exit(failed.length ? 1 : 0);
