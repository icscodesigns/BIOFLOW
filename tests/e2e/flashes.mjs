/* Parpadeos en la primera pantalla: se crea una cuenta, se inicia sesión en
   otro equipo y se entra como invitado igual que lo haría una persona (sin
   cerrar el diálogo inicial por código), y se mide todo lo que ve:
   - cuántas veces se vuelve a montar el diálogo (cada montaje repite la
     animación de entrada y se ve como un parpadeo),
   - cuántas veces arrancan las animaciones de entrada del diálogo,
   - qué pantallas se ven y cuánto tiempo (una pantalla que dura menos de
     150 ms es un destello),
   - si la app vacía asoma entre el inicio de sesión y la carga de los datos.
   npm run test:flashes   (arranca los emuladores y ejecuta este archivo) */
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const APP = pathToFileURL(path.join(ROOT, 'bioflow.html')).href;
const PROJECT = 'demo-bioflow';
const AUTH = 'http://127.0.0.1:9099';
const EMAIL = 'parpadeo.' + Date.now() + '@example.com', PASS = 'Acceso-Seguro-2026', KEY = 'Mi clave de cifrado larga 2026';
const FLASH_MS = 150;

const results = [];
async function step(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log('  ✔ ' + name); }
  catch (e) { results.push({ name, ok: false }); console.log('  ✘ ' + name + '\n    ' + String(e && e.message || e).split('\n').join('\n    ')); }
}

/* Se instala antes de que cargue la página: registra montajes del diálogo,
   arranques de sus animaciones de entrada y, en cada fotograma, la pantalla
   visible (título del diálogo, capa de carga o la app sin diálogo). */
function probe() {
  window.__BF_EMULATOR__ = { host: '127.0.0.1', auth: 9099, firestore: 8080, projectId: 'demo-bioflow' };
  const L = window.__flash = { mounts: 0, anims: 0, frames: [], on: false };
  new MutationObserver(ms => {
    if (!L.on) return;
    for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains('modal-ov')) L.mounts++;
  }).observe(document, { childList: true, subtree: true });
  document.addEventListener('animationstart', e => {
    if (L.on && (e.animationName === 'fov' || e.animationName === 'sup') && e.target.closest('#mroot')) L.anims++;
  }, true);
  const tick = () => {
    if (L.on) {
      const busy = document.querySelector('.bfc-busy:not(.out)');
      const busyOn = busy && parseFloat(getComputedStyle(busy).opacity) > 0.5;
      const tt = document.querySelector('#mroot .bfc-tt');
      const key = busyOn ? 'carga: ' + (busy.textContent || '').trim() : tt ? 'diálogo: ' + tt.textContent.trim() : document.getElementById('mroot').innerHTML ? 'otro diálogo' : 'app';
      const last = L.frames[L.frames.length - 1];
      if (!last || last.key !== key) L.frames.push({ key, t: performance.now() });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
const start = p => p.evaluate(() => { const L = window.__flash; L.on = true; L.mounts = 0; L.anims = 0; L.frames = []; });
async function report(p, label) {
  const L = await p.evaluate(() => { const L = window.__flash; L.frames.push({ key: 'fin', t: performance.now() }); L.on = false; return L; });
  const seen = L.frames.slice(0, -1).map((f, i) => ({ key: f.key, ms: Math.round(L.frames[i + 1].t - f.t) }));
  console.log(`    ${label}: ${L.mounts} montajes del diálogo, ${L.anims} animaciones de entrada`);
  for (const s of seen) console.log(`      ${String(s.ms).padStart(6)} ms  ${s.key}`);
  return { mounts: L.mounts, anims: L.anims, seen };
}
/* La primera pantalla dura lo que tarda la persona (aquí, el robot) en pulsar: no cuenta. */
const flashes = seen => seen.filter((s, i) => i > 0 && i < seen.length - 1 && s.ms < FLASH_MS);

const browser = await chromium.launch();
async function device() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
  await ctx.addInitScript(probe);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(APP);
  await page.waitForSelector('#mroot .bfc-modal #bfcEmail');
  await page.waitForSelector('#appLoader', { state: 'detached', timeout: 8000 }).catch(() => {});
  return { ctx, page, errors };
}
const status = p => p.evaluate(() => BFCloud.status());
async function waitStatus(p, want, ms = 30000) {
  const t = Date.now(); let s;
  while (Date.now() - t < ms) { s = await status(p); if ([].concat(want).includes(s)) return s; await p.waitForTimeout(100); }
  const err = await p.evaluate(() => { const e = document.querySelector('.bfc-err'); return e ? e.textContent.trim() : ''; });
  throw new Error(`estado esperado ${want}, actual ${s}${err ? ' · error en pantalla: ' + err : ''}`);
}
const click = (p, text) => p.locator('.bfc-modal button', { hasText: text }).first().click();
async function verifyEmail() {
  const r = await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`).then(r => r.json());
  const c = (r.oobCodes || []).filter(c => c.requestType === 'VERIFY_EMAIL' && c.email === EMAIL).pop();
  assert.ok(c, 'no llegó el correo de verificación');
  await fetch(c.oobLink);
}

console.log('SmartFlow · parpadeos en la primera pantalla');
const A = await device();

await step('crear cuenta desde la primera pantalla sin parpadeos', async () => {
  await A.page.evaluate(() => { S.projects = [{ id: 'p1', name: 'Proyecto de prueba', color: '#15AA9E', samples: [], steps: [] }]; save(); });
  await start(A.page);
  await click(A.page, 'Crear cuenta');
  await A.page.waitForSelector('#bfcPass2');
  await A.page.fill('#bfcEmail', EMAIL); await A.page.fill('#bfcPass', PASS); await A.page.fill('#bfcPass2', PASS);
  await click(A.page, 'Crear cuenta');
  await waitStatus(A.page, 'unverified');
  await A.page.waitForSelector('text=Ya lo he verificado');
  await A.page.waitForTimeout(400);
  await verifyEmail();
  await click(A.page, 'Ya lo he verificado');
  await A.page.waitForSelector('#bfcKey2');
  await A.page.fill('#bfcKey', KEY); await A.page.fill('#bfcKey2', KEY);
  await click(A.page, 'Crear clave');
  await A.page.waitForSelector('#bfcRec', { timeout: 30000 });
  await A.page.check('#bfcRecOk');
  await click(A.page, 'Continuar');
  await waitStatus(A.page, 'ready');
  await A.page.waitForFunction(() => !document.getElementById('mroot').innerHTML);
  await A.page.waitForTimeout(500);
  const r = await report(A.page, 'alta');
  assert.equal(r.mounts, 0, 'el diálogo no debe volver a montarse');
  assert.equal(r.anims, 0, 'la animación de entrada no debe repetirse');
  assert.deepEqual(flashes(r.seen), [], 'pantallas que sólo se ven un instante');
  assert.equal(await A.page.evaluate(() => BFCloud.state().rev), 1);
});

await step('iniciar sesión en otro equipo y cargar los datos sin parpadeos', async () => {
  const B = await device();
  await start(B.page);
  await B.page.fill('#bfcEmail', EMAIL); await B.page.fill('#bfcPass', PASS);
  await click(B.page, 'Iniciar sesión');
  await waitStatus(B.page, 'locked');
  await B.page.waitForSelector('#bfcKey');
  await B.page.fill('#bfcKey', KEY);
  await click(B.page, 'Desbloquear');
  await waitStatus(B.page, 'ready');
  await B.page.waitForFunction(() => !document.getElementById('mroot').innerHTML);
  await B.page.waitForTimeout(500);
  const r = await report(B.page, 'inicio de sesión');
  assert.equal(r.mounts, 0, 'el diálogo no debe volver a montarse');
  assert.equal(r.anims, 0, 'la animación de entrada no debe repetirse');
  assert.deepEqual(flashes(r.seen), [], 'pantallas que sólo se ven un instante');
  assert.deepEqual(await B.page.evaluate(() => S.projects.map(p => p.name)), ['Proyecto de prueba']);
  assert.deepEqual(B.errors, []);
  await B.ctx.close();
});

await step('entrar como invitado desde la primera pantalla', async () => {
  const G = await device();
  await G.page.locator('.bfc-modal .bfc-link', { hasText: 'invitado' }).click();
  await G.page.locator('.modal button', { hasText: 'Entrar como invitado' }).click();
  await G.page.waitForFunction(() => typeof GUEST !== 'undefined' && GUEST === true && typeof BFCloud === 'object', null, { timeout: 15000 });
  assert.equal(await status(G.page), 'guest');
  await G.page.waitForTimeout(600);
  assert.equal(await G.page.evaluate(() => !!document.querySelector('#mroot .bfc-modal')), false, 'no debe pedir cuenta en modo invitado');
  assert.deepEqual(G.errors, []);
  await G.ctx.close();
});

await step('con la sesión iniciada, sincronizar en Configuración no hace parpadear la página', async () => {
  await A.page.evaluate(() => { setArea('config'); try { cfgOpenPanel('nube'); } catch (_) {} });
  await A.page.waitForTimeout(600);
  await A.page.evaluate(() => { window.__views = []; document.addEventListener('animationstart', e => { if (['viewIn', 'vtIn', 'fov', 'sup'].includes(e.animationName)) window.__views.push(e.animationName); }, true); });
  for (let i = 0; i < 3; i++) {
    await A.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await waitStatus(A.page, 'ready');
    await A.page.waitForTimeout(300);
  }
  assert.deepEqual(await A.page.evaluate(() => window.__views), []);
});

await step('sin errores de JavaScript', async () => { assert.deepEqual(A.errors, []); });

await browser.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} escenarios correctos`);
process.exit(failed.length ? 1 : 0);
