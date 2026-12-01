/* Conexión con Firebase cuando la app no la trae incluida: se pega o se elige el archivo una vez y se guarda sólo en ese equipo.
   node tests/e2e/config.mjs */
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/* Se prueba una copia sin la configuración incluida, para que la prueba valga
   también cuando FIREBASE_CONFIG ya tenga la del proyecto real. */
const SRC = readFileSync(path.join(ROOT, 'bioflow.html'), 'utf8');
mkdirSync(path.join(ROOT, 'test-results'), { recursive: true });
const COPY = path.join(ROOT, 'test-results', 'bioflow-sin-config.html');
writeFileSync(COPY, SRC.replace(/^const FIREBASE_CONFIG\s*=.*$/m, 'const FIREBASE_CONFIG = null;'));
const APP = pathToFileURL(COPY).href;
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

console.log('SmartFlow · configuración de Firebase sólo en el equipo');
/* Una configuración con la forma real, generada aquí para que ninguna clave
   quede escrita en el repositorio. */
const KEY = 'AI' + 'za' + 'Sy' + 'T'.repeat(33);
const PASTE = `const firebaseConfig = {\n  apiKey: "${KEY}",\n  authDomain: "bioflow-prueba.firebaseapp.com",\n  projectId: "bioflow-prueba",\n  storageBucket: "bioflow-prueba.firebasestorage.app",\n  messagingSenderId: "123456789012",\n  appId: "1:123456789012:web:abcdef0123456789"\n};`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
await ctx.route(/^https?:\/\//, r => r.abort()); // sin red: nada sale del equipo
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', e => errors.push(String(e)));

await step('la configuración sólo puede estar en la constante FIREBASE_CONFIG', async () => {
  assert.match(SRC, /^const FIREBASE_CONFIG\s*=/m);
  assert.ok(!/AIza[0-9A-Za-z_-]{35}/.test(SRC.replace(/^const FIREBASE_CONFIG\s*=.*$/m, '')), 'ninguna clave fuera de FIREBASE_CONFIG');
});

await p.goto(APP);
await p.waitForFunction(() => typeof window.BFCloud === 'object');

await step('sin configurar, el panel invita a conectar el equipo', async () => {
  await p.evaluate(() => { closeModal(); cfgOpenPanel('nube'); });
  await p.locator('#cfgp-nube button', { hasText: 'Conectar' }).click();
  await p.waitForSelector('#bfcCfg');
  await noOverflow(p, 'firebase-conectar', '.bfc-modal');
});

await step('rechaza un texto que no es la configuración', async () => {
  await p.fill('#bfcCfg', 'hola, esto no es una configuración');
  await p.locator('.bfc-modal button', { hasText: 'Conectar' }).click();
  await p.waitForSelector('.bfc-err >> text=apiKey');
  assert.equal(await p.evaluate(() => localStorage.getItem('bioflow_fbcfg1')), null);
  await noOverflow(p, 'firebase-error', '.bfc-modal');
});

await step('acepta el bloque de la consola y pasa a iniciar sesión', async () => {
  await p.fill('#bfcCfg', PASTE); // al pegar el bloque completo se conecta sola
  await p.waitForSelector('#bfcEmail');
  const saved = JSON.parse(await p.evaluate(() => localStorage.getItem('bioflow_fbcfg1')));
  assert.equal(saved.projectId, 'bioflow-prueba');
  assert.equal(saved.apiKey, KEY);
  assert.deepEqual(Object.keys(saved).sort(), ['apiKey', 'appId', 'authDomain', 'messagingSenderId', 'projectId', 'storageBucket']);
  await noOverflow(p, 'firebase-conectado', '.bfc-modal');
});

await step('no ejecuta código pegado', async () => {
  await p.evaluate(() => { localStorage.removeItem('bioflow_fbcfg1'); BFCloud.ui.close(); BFCloud.open(); });
  await p.waitForSelector('#bfcCfg');
  await p.fill('#bfcCfg', PASTE.replace('};', '}; window.__pwned = 1;'));
  await p.waitForSelector('#bfcEmail');
  assert.equal(await p.evaluate(() => window.__pwned), undefined);
});

await step('también se conecta eligiendo el archivo', async () => {
  await p.evaluate(() => { localStorage.removeItem('bioflow_fbcfg1'); BFCloud.ui.close(); BFCloud.open(); });
  await p.waitForSelector('#bfcCfg');
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.locator('.bfc-modal button', { hasText: 'Elegir archivo' }).click()]);
  await chooser.setFiles({ name: 'firebase-config.json', mimeType: 'application/json', buffer: Buffer.from(PASTE) });
  await p.waitForSelector('#bfcEmail');
  assert.equal(JSON.parse(await p.evaluate(() => localStorage.getItem('bioflow_fbcfg1'))).projectId, 'bioflow-prueba');
});

await step('se conserva al reiniciar y se puede quitar del equipo', async () => {
  await p.reload();
  await p.waitForFunction(() => typeof window.BFCloud === 'object');
  await p.evaluate(() => { closeModal(); cfgOpenPanel('nube'); });
  await p.waitForSelector('#cfgp-nube >> text=bioflow-prueba');
  await p.waitForTimeout(2500); // fin de la animación de apertura
  await p.evaluate(() => closeModal());
  await noOverflow(p, 'firebase-panel', null);
  await p.locator('#cfgp-nube button', { hasText: 'Quitar' }).click();
  assert.equal(await p.evaluate(() => localStorage.getItem('bioflow_fbcfg1')), null);
});

await step('sin errores de JavaScript', async () => { assert.deepEqual(errors, []); });

await browser.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} escenarios correctos`);
process.exit(failed.length ? 1 : 0);
