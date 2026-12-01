/* Simulación completa de la cuenta en la nube con el bioflow.html real,
   contra los emuladores de Firebase (Auth + Firestore), en Chromium.
   npm run test:e2e   (arranca los emuladores y ejecuta este archivo)

   Escenarios: criptografía, integridad del SDK, alta y verificación, clave de
   cifrado, subida cifrada (sin texto en claro en la base de datos), segundo
   equipo, cambios entre equipos, conflicto, clave incorrecta, recuperación,
   copia cifrada .bioflow, cierre de sesión con borrado, baja de la cuenta y
   ausencia de cortes y desbordamientos en todos los diálogos a varios tamaños. */
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const APP = pathToFileURL(path.join(ROOT, 'bioflow.html')).href;
const SHOTS = path.join(ROOT, 'test-results', 'screens');
mkdirSync(SHOTS, { recursive: true });
const PROJECT = 'demo-bioflow';
const AUTH = 'http://127.0.0.1:9099';
const FS = 'http://127.0.0.1:8080';
const EMAIL = 'ana.lab@example.com', PASS = 'Acceso-Seguro-2026', KEY = 'Mi clave de cifrado larga 2026';

const results = [];
async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t }); console.log('  ✔ ' + name); }
  catch (e) { results.push({ name, ok: false, error: String(e && e.stack || e) }); console.log('  ✘ ' + name + '\n    ' + String(e && e.message || e).split('\n').join('\n    ')); }
}

const browser = await chromium.launch();
async function device(name, viewport) {
  const ctx = await browser.newContext({ viewport: viewport || { width: 1366, height: 820 }, acceptDownloads: true });
  await ctx.addInitScript(() => { window.__BF_EMULATOR__ = { host: '127.0.0.1', auth: 9099, firestore: 8080, projectId: 'demo-bioflow' }; });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(APP);
  await page.waitForFunction(() => typeof window.BFCloud === 'object' && document.getElementById('mroot'));
  await page.evaluate(() => { try { closeModal(); } catch (_) {} });
  return { ctx, page, errors, name };
}
const status = p => p.evaluate(() => BFCloud.status());
async function waitStatus(p, want, ms = 20000) {
  const t = Date.now(); let s;
  while (Date.now() - t < ms) { s = await status(p); if ([].concat(want).includes(s)) return s; await p.waitForTimeout(150); }
  throw new Error(`estado esperado ${want}, actual ${s}`);
}
async function fill(p, id, v) { await p.fill('#' + id, v); }
async function click(p, text) { await p.locator('.bfc-modal button', { hasText: text }).first().click(); }
async function shot(p, name) { await p.screenshot({ path: path.join(SHOTS, name + '.png') }); }
async function modalText(p) { return p.locator('.bfc-modal').innerText(); }

async function verifyEmail() {
  const r = await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`).then(r => r.json());
  const codes = (r.oobCodes || []).filter(c => c.requestType === 'VERIFY_EMAIL' && c.email === EMAIL);
  assert.ok(codes.length, 'no llegó el correo de verificación');
  await fetch(codes[codes.length - 1].oobLink);
}
async function fsList(pathStr) {
  const r = await fetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${pathStr}?pageSize=300`, { headers: { Authorization: 'Bearer owner' } }).then(r => r.json());
  return r.documents || [];
}
async function fsGet(pathStr) {
  const r = await fetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${pathStr}`, { headers: { Authorization: 'Bearer owner' } });
  return r.status === 200 ? r.json() : null;
}
const projectNames = p => p.evaluate(() => S.projects.map(x => x.name).sort());

/* Sin cortes ni desbordamientos: nada se sale de la ventana ni del diálogo,
   y ningún texto queda recortado. */
async function assertNoOverflow(p, label) {
  const bad = await p.evaluate(() => {
    const out = [];
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    if (document.documentElement.scrollWidth > vw + 1) out.push('la página tiene scroll horizontal');
    const m = document.querySelector('.bfc-modal');
    if (m) {
      const r = m.getBoundingClientRect();
      if (r.left < -1 || r.right > vw + 1) out.push('el diálogo se sale de la ventana');
      if (m.scrollWidth > m.clientWidth + 1) out.push('el diálogo tiene scroll horizontal');
      if (r.height > vh + 1) out.push('el diálogo es más alto que la ventana');
      m.querySelectorAll('*').forEach(el => {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        const er = el.getBoundingClientRect();
        if (er.width === 0) return;
        if (er.right > r.right + 1 || er.left < r.left - 1) out.push('se sale: ' + (el.id || el.className || el.tagName) + ' «' + (el.textContent || '').trim().slice(0, 40) + '»');
        if ((cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1 && el.children.length === 0) out.push('texto recortado: «' + el.textContent.trim().slice(0, 40) + '»');
      });
    }
    return [...new Set(out)];
  });
  assert.deepEqual(bad, [], `${label}: ${bad.join('; ')}`);
}
const SIZES = [
  { width: 360, height: 640, n: 'movil' }, { width: 768, height: 1024, n: 'tablet' },
  { width: 1024, height: 600, n: 'pequena' }, { width: 1366, height: 768, n: 'portatil' },
  { width: 1920, height: 1080, n: 'fullhd' }, { width: 2560, height: 900, n: 'panoramica' }, { width: 500, height: 1400, n: 'vertical' }
];
async function checkAllSizes(p, label) {
  const orig = p.viewportSize();
  for (const s of SIZES) {
    await p.setViewportSize({ width: s.width, height: s.height });
    await p.waitForTimeout(120);
    await assertNoOverflow(p, `${label} @ ${s.width}x${s.height}`);
    await shot(p, `${label}-${s.n}`);
  }
  await p.setViewportSize(orig);
}

console.log('SmartFlow · simulación de la nube cifrada');
const A = await device('A');
let recovery = '';

await step('el SDK de Firebase no se carga al abrir la app (arranque rápido)', async () => {
  assert.equal(await A.page.evaluate(() => typeof window.BFFirebaseSDK), 'undefined');
});

await step('criptografía: cifrar, descifrar y rechazar manipulaciones', async () => {
  const r = await A.page.evaluate(async () => {
    const C = BFCloud._test.Crypto, enc = new TextEncoder();
    const dek = await C.newDek();
    const msg = enc.encode('datos sensibles ' + 'x'.repeat(5000));
    const aad = enc.encode('bioflow-data|u|g');
    const blob = await C.seal(dek, msg, aad);
    const back = await C.open(dek, blob, aad);
    const same = back.length === msg.length && back.every((b, i) => b === msg[i]);
    const tampered = blob.slice(); tampered[40] ^= 1;
    let tamperFails = false; try { await C.open(dek, tampered, aad); } catch (_) { tamperFails = true; }
    let aadFails = false; try { await C.open(dek, blob, enc.encode('bioflow-data|otro|g')); } catch (_) { aadFails = true; }
    const other = await C.newDek();
    let keyFails = false; try { await C.open(other, blob, aad); } catch (_) { keyFails = true; }
    const blob2 = await C.seal(dek, msg, aad);
    const ivUnique = blob2.slice(0, 12).some((b, i) => b !== blob[i]);
    const rb = crypto.getRandomValues(new Uint8Array(32));
    const rec = C.recEncode(rb), rd = C.recDecode(rec.toLowerCase().replace(/-/g, ' '));
    const recOk = rd.every((b, i) => b === rb[i]);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const k1 = await C.kekFromPass('clave correcta 123', salt, 1000);
    const w = await C.wrap(dek, k1, aad);
    const k2 = await C.kekFromPass('clave incorrecta 1', salt, 1000);
    let wrongPassFails = false; try { await C.unwrap(w.w, w.iv, k2, aad, false); } catch (_) { wrongPassFails = true; }
    const un = await C.unwrap(w.w, w.iv, k1, aad, false);
    const viaUnwrapped = await C.open(un, blob, aad);
    let nonExtractable = false; try { await crypto.subtle.exportKey('raw', un); } catch (_) { nonExtractable = true; }
    return { same, tamperFails, aadFails, keyFails, ivUnique, recOk, wrongPassFails, unwrapOk: viaUnwrapped.length === msg.length, nonExtractable };
  });
  for (const [k, v] of Object.entries(r)) assert.equal(v, true, k);
});

await step('copia cifrada .bioflow: ida y vuelta, y contraseña incorrecta rechazada', async () => {
  const r = await A.page.evaluate(async () => {
    const T = BFCloud._test;
    const text = await T.exportEncrypted('contraseña del archivo 1');
    const plainInside = text.includes('Proyecto') || text.includes('MU-2025');
    const data = await T.decryptFile(text, 'contraseña del archivo 1');
    let wrong = ''; try { await T.decryptFile(text, 'otra contraseña 12'); } catch (e) { wrong = e.message; }
    return { plainInside, projects: data.projects.length, local: S.projects.length, wrong };
  });
  assert.equal(r.plainInside, false);
  assert.equal(r.projects, r.local);
  assert.equal(r.wrong, 'bf/wrong-key');
});

await step('integridad del SDK incrustado: se rechaza si está alterado', async () => {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(APP);
  await p.waitForFunction(() => typeof window.BFCloud === 'object');
  const err = await p.evaluate(async () => {
    const el = document.getElementById('bfFirebaseSdk');
    el.setAttribute('data-sha256', 'AAAA' + el.getAttribute('data-sha256').slice(4));
    try { await BFCloud._test.loadSdk(); return 'cargó'; } catch (e) { return e.message; }
  });
  assert.equal(err, 'sdk-integrity');
  await ctx.close();
});

await step('panel «Cuenta y nube» en Configuración sin desbordes', async () => {
  await A.page.evaluate(() => { cfgOpenPanel('nube'); });
  await A.page.waitForSelector('#cfgp-nube');
  for (const s of SIZES) {
    await A.page.setViewportSize({ width: s.width, height: s.height });
    await A.page.waitForTimeout(150);
    const bad = await A.page.evaluate(() => {
      const out = []; const vw = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth > vw + 1) out.push('scroll horizontal');
      const pn = document.getElementById('cfgp-nube'); const r = pn.getBoundingClientRect();
      pn.querySelectorAll('b,span,button').forEach(el => { const e = el.getBoundingClientRect(); if (e.width && (e.right > r.right + 1 || e.left < r.left - 1)) out.push('se sale: ' + el.textContent.trim().slice(0, 30)); });
      return out;
    });
    assert.deepEqual(bad, [], `${s.width}x${s.height}`);
    await A.page.locator('#cfgp-nube').screenshot({ path: path.join(SHOTS, `panel-nube-${s.n}.png`) });
  }
  await A.page.setViewportSize({ width: 1366, height: 820 });
});

await step('crear cuenta (equipo A) y verificar el correo', async () => {
  await A.page.evaluate(() => BFCloud.open());
  await A.page.waitForSelector('.bfc-modal #bfcEmail');
  await checkAllSizes(A.page, 'login');
  await click(A.page, 'Crear cuenta');
  await A.page.waitForSelector('#bfcPass2');
  await fill(A.page, 'bfcEmail', EMAIL); await fill(A.page, 'bfcPass', 'corta'); await fill(A.page, 'bfcPass2', 'corta');
  await click(A.page, 'Crear cuenta');
  await A.page.waitForSelector('.bfc-err');
  assert.match(await modalText(A.page), /al menos 10/);
  await checkAllSizes(A.page, 'alta-error');
  await fill(A.page, 'bfcPass', PASS); await fill(A.page, 'bfcPass2', PASS);
  await click(A.page, 'Crear cuenta');
  await waitStatus(A.page, 'unverified');
  await A.page.waitForSelector('text=Ya lo he verificado');
  await checkAllSizes(A.page, 'verificar');
  await click(A.page, 'Ya lo he verificado');
  await A.page.waitForSelector('.bfc-err');
  await verifyEmail();
  await click(A.page, 'Ya lo he verificado');
  await waitStatus(A.page, 'setup');
});

await step('crear la clave de cifrado y guardar la clave de recuperación', async () => {
  await A.page.waitForSelector('#bfcKey2');
  await checkAllSizes(A.page, 'clave');
  await fill(A.page, 'bfcKey', PASS); await fill(A.page, 'bfcKey2', PASS);
  await click(A.page, 'Crear clave');
  await A.page.waitForSelector('.bfc-err');
  assert.match(await modalText(A.page), /distinta de la contraseña/);
  await fill(A.page, 'bfcKey', KEY); await fill(A.page, 'bfcKey2', KEY);
  await click(A.page, 'Crear clave');
  await A.page.waitForSelector('#bfcRec', { timeout: 30000 });
  recovery = (await A.page.locator('#bfcRec').innerText()).trim();
  assert.match(recovery, /^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
  await checkAllSizes(A.page, 'recuperacion');
  assert.equal(await A.page.locator('#bfcRecGo').isDisabled(), true);
  await A.page.check('#bfcRecOk');
  await click(A.page, 'Continuar');
  await waitStatus(A.page, 'ready', 30000);
  await A.page.waitForFunction(() => BFCloud.state().rev === 1, null, { timeout: 20000 });
  await checkAllSizes(A.page, 'cuenta');
});

let uidA = '';
await step('en la base de datos sólo hay datos cifrados', async () => {
  uidA = await A.page.evaluate(() => BFCloud.state().uid);
  const keys = await fsGet(`users/${uidA}/meta/keys`);
  assert.ok(keys, 'no hay claves');
  assert.deepEqual(Object.keys(keys.fields).sort(), ['at', 'iter', 'iv', 'kdf', 'riv', 'rsalt', 'rwk', 'salt', 'v', 'wk'].sort());
  const head = await fsGet(`users/${uidA}/meta/head`);
  assert.equal(head.fields.rev.integerValue, '1');
  const chunks = await fsList(`users/${uidA}/chunks`);
  assert.equal(String(chunks.length), head.fields.n.integerValue);
  const names = await projectNames(A.page);
  const all = JSON.stringify(chunks) + JSON.stringify(keys) + JSON.stringify(head);
  for (const n of names) assert.equal(all.includes(n), false, 'texto en claro: ' + n);
  for (const c of chunks) {
    const raw = Buffer.from(c.fields.d.bytesValue, 'base64').toString('latin1');
    for (const n of names) assert.equal(raw.includes(n), false, 'texto en claro en bytes');
    assert.equal(raw.includes('"projects"'), false);
  }
});

const B = await device('B', { width: 1280, height: 800 });
await step('segundo equipo (B): clave incorrecta rechazada, conflicto y carga de la nube', async () => {
  /* B ya tenía datos propios antes de iniciar sesión. */
  await B.page.evaluate(() => { S.projects.push({ id: 'p-local-B', name: 'Local de B', color: '#0EA5C9', createdAt: new Date().toISOString(), steps: [], samples: [] }); save(); });
  await B.page.evaluate(() => BFCloud.open());
  await B.page.waitForSelector('#bfcEmail');
  await fill(B.page, 'bfcEmail', EMAIL); await fill(B.page, 'bfcPass', 'contraseña mala 1');
  await click(B.page, 'Iniciar sesión');
  await B.page.waitForSelector('.bfc-err');
  assert.match(await modalText(B.page), /incorrectos/);
  await fill(B.page, 'bfcPass', PASS);
  await click(B.page, 'Iniciar sesión');
  await waitStatus(B.page, 'locked');
  await B.page.waitForSelector('#bfcKey');
  await checkAllSizes(B.page, 'desbloquear');
  await fill(B.page, 'bfcKey', 'no es la clave 123');
  await click(B.page, 'Desbloquear');
  await B.page.waitForSelector('.bfc-err', { timeout: 30000 });
  assert.match(await modalText(B.page), /no es correcta/);
  await fill(B.page, 'bfcKey', KEY);
  await click(B.page, 'Desbloquear');
  await waitStatus(B.page, 'conflict', 30000);
  await checkAllSizes(B.page, 'conflicto');
  await click(B.page, 'Usar los datos de la nube');
  await waitStatus(B.page, 'ready', 20000);
  assert.deepEqual(await projectNames(B.page), await projectNames(A.page));
  const ids = p => p.evaluate(() => S.projects.map(x => x.id).sort().join());
  assert.equal(await ids(B.page), await ids(A.page));
  const bk = await B.page.evaluate(async () => (await bkAll()).some(b => b.label && /nube/.test(b.label)));
  assert.equal(bk, true, 'debería quedar copia local antes de cargar la nube');
});

await step('un cambio en B llega a A', async () => {
  await B.page.evaluate(() => { S.projects.push({ id: 'p-nube-1', name: 'Proyecto creado en B', color: '#12A793', createdAt: new Date().toISOString(), steps: [], samples: [] }); save(); });
  await B.page.waitForFunction(() => BFCloud.state().rev === 2 && !BFCloud.state().dirty, null, { timeout: 20000 });
  await A.page.evaluate(() => BFCloud.syncNow());
  await A.page.waitForFunction(() => S.projects.some(p => p.id === 'p-nube-1'), null, { timeout: 20000 });
});

await step('cambios simultáneos: se detecta el conflicto y no se pierde nada', async () => {
  await A.page.evaluate(() => { S.projects.push({ id: 'p-A', name: 'Sólo en A', color: '#2E86D4', createdAt: new Date().toISOString(), steps: [], samples: [] }); save(); });
  await A.page.waitForFunction(() => BFCloud.state().rev === 3 && !BFCloud.state().dirty, null, { timeout: 20000 });
  await B.page.evaluate(() => { S.projects.push({ id: 'p-B', name: 'Sólo en B', color: '#7C5CFC', createdAt: new Date().toISOString(), steps: [], samples: [] }); save(); });
  await waitStatus(B.page, 'conflict', 20000);
  await click(B.page, 'Subir los de este equipo');
  await waitStatus(B.page, 'ready', 20000);
  await B.page.waitForFunction(() => BFCloud.state().rev === 4, null, { timeout: 20000 });
  const saved = await B.page.evaluate(async () => (await bkAll()).some(b => b.data.includes('Sólo en A')));
  assert.equal(saved, true, 'la versión de A debe quedar en las copias de B');
  await A.page.evaluate(() => BFCloud.syncNow());
  await A.page.waitForFunction(() => S.projects.some(p => p.id === 'p-B'), null, { timeout: 20000 });
  const chunks = await fsList(`users/${uidA}/chunks`);
  const head = await fsGet(`users/${uidA}/meta/head`);
  assert.ok(chunks.every(c => c.fields.gen.stringValue === head.fields.gen.stringValue), 'quedan trozos de generaciones antiguas');
});

await step('datos grandes (varios trozos de 700 KB)', async () => {
  await A.page.evaluate(() => {
    const rnd = n => { let o = ''; for (let i = 0; i < n; i += 65536) o += Array.from(crypto.getRandomValues(new Uint8Array(Math.min(65536, n - i))), b => b.toString(36)).join(''); return o; };
    S.notes = (S.notes || []).concat([{ id: 'big', title: 'grande', text: rnd(1200000) }]); save();
  });
  await A.page.waitForFunction(() => BFCloud.state().rev === 5 && !BFCloud.state().dirty, null, { timeout: 60000 });
  const head = await fsGet(`users/${uidA}/meta/head`);
  assert.ok(+head.fields.n.integerValue >= 2, 'debería ocupar varios trozos');
  await B.page.evaluate(() => BFCloud.syncNow());
  await B.page.waitForFunction(() => (S.notes || []).some(n => n.id === 'big'), null, { timeout: 30000 });
  await A.page.evaluate(() => { S.notes = S.notes.filter(n => n.id !== 'big'); save(); });
  await A.page.waitForFunction(() => BFCloud.state().rev === 6 && !BFCloud.state().dirty, null, { timeout: 30000 });
});

const C = await device('C', { width: 390, height: 844 });
await step('tercer equipo (C, móvil): recuperar con la clave de recuperación', async () => {
  await C.page.evaluate(() => BFCloud.open());
  await C.page.waitForSelector('#bfcEmail');
  await fill(C.page, 'bfcEmail', EMAIL); await fill(C.page, 'bfcPass', PASS);
  await click(C.page, 'Iniciar sesión');
  await waitStatus(C.page, 'locked');
  await click(C.page, 'He olvidado la clave');
  await C.page.waitForSelector('#bfcRecIn');
  await checkAllSizes(C.page, 'recuperar');
  await fill(C.page, 'bfcRecIn', 'AAAA-BBBB-CCCC'); await fill(C.page, 'bfcKey', 'Nueva clave larga 2026'); await fill(C.page, 'bfcKey2', 'Nueva clave larga 2026');
  await click(C.page, 'Recuperar');
  await C.page.waitForSelector('.bfc-err', { timeout: 30000 });
  await fill(C.page, 'bfcRecIn', recovery.toLowerCase());
  await click(C.page, 'Recuperar');
  await waitStatus(C.page, ['conflict', 'ready'], 30000);
  if (await status(C.page) === 'conflict') { await click(C.page, 'Usar los datos de la nube'); await waitStatus(C.page, 'ready', 20000); }
  assert.ok(await C.page.evaluate(() => S.projects.some(p => p.id === 'p-B')));
});

await step('la clave antigua deja de valer y la nueva sí (en otro equipo)', async () => {
  const D = await device('D');
  await D.page.evaluate(() => BFCloud.open());
  await D.page.waitForSelector('#bfcEmail');
  await fill(D.page, 'bfcEmail', EMAIL); await fill(D.page, 'bfcPass', PASS);
  await click(D.page, 'Iniciar sesión');
  await waitStatus(D.page, 'locked');
  await fill(D.page, 'bfcKey', KEY); await click(D.page, 'Desbloquear');
  await D.page.waitForSelector('.bfc-err', { timeout: 30000 });
  await fill(D.page, 'bfcKey', 'Nueva clave larga 2026'); await click(D.page, 'Desbloquear');
  await waitStatus(D.page, ['conflict', 'ready'], 30000);
  await D.ctx.close();
});

await step('los equipos ya desbloqueados siguen funcionando tras cambiar la clave', async () => {
  await A.page.evaluate(() => { S.projects.push({ id: 'p-A2', name: 'Tras cambio de clave', color: '#E0962B', createdAt: new Date().toISOString(), steps: [], samples: [] }); save(); });
  await A.page.waitForFunction(() => !BFCloud.state().dirty && BFCloud.status() === 'ready', null, { timeout: 20000 });
  await C.page.evaluate(() => BFCloud.syncNow());
  await C.page.waitForFunction(() => S.projects.some(p => p.id === 'p-A2'), null, { timeout: 20000 });
});

await step('cambiar la clave de cifrado desde la cuenta', async () => {
  await C.page.evaluate(() => { BFCloud.open(); BFCloud.ui.go('changeKey'); });
  await C.page.waitForSelector('#bfcKeyOld');
  await checkAllSizes(C.page, 'cambiar-clave');
  await fill(C.page, 'bfcKeyOld', 'Nueva clave larga 2026'); await fill(C.page, 'bfcKey', KEY + ' b'); await fill(C.page, 'bfcKey2', KEY + ' b');
  await click(C.page, 'Cambiar');
  await C.page.waitForFunction(() => !document.querySelector('#bfcKeyOld'), null, { timeout: 30000 });
});

await step('al reabrir la app, la sesión y la clave se recuerdan en el equipo', async () => {
  await A.page.reload();
  await A.page.waitForFunction(() => typeof window.BFCloud === 'object');
  await waitStatus(A.page, 'ready', 30000);
});

await step('exportar e importar la copia cifrada desde la interfaz', async () => {
  await A.page.evaluate(() => BFCloud.exportEncrypted());
  await A.page.waitForSelector('#bfcKey2');
  await checkAllSizes(A.page, 'exportar-cifrada');
  await fill(A.page, 'bfcKey', 'archivo seguro 2026'); await fill(A.page, 'bfcKey2', 'archivo seguro 2026');
  const [dl] = await Promise.all([A.page.waitForEvent('download'), click(A.page, 'Exportar')]);
  const file = path.join(ROOT, 'test-results', 'copia.bioflow');
  await dl.saveAs(file);
  const text = readFileSync(file, 'utf8');
  assert.equal(text.includes('Tras cambio de clave'), false);
  const [chooser] = await Promise.all([A.page.waitForEvent('filechooser'), A.page.evaluate(() => BFCloud.importEncrypted())]);
  await chooser.setFiles(file);
  await A.page.waitForSelector('.bfc-modal #bfcKey');
  await checkAllSizes(A.page, 'importar-cifrada');
  await fill(A.page, 'bfcKey', 'archivo seguro 2026');
  await click(A.page, 'Importar');
  await A.page.waitForFunction(() => !document.querySelector('.bfc-modal'), null, { timeout: 30000 });
  assert.ok(await A.page.evaluate(() => S.projects.some(p => p.id === 'p-A2')));
  await A.page.waitForFunction(() => !BFCloud.state().dirty && BFCloud.status() === 'ready', null, { timeout: 30000 });
});

await step('cerrar sesión y borrar los datos del equipo C', async () => {
  await C.page.evaluate(() => { BFCloud.open(); BFCloud.ui.logoutAsk(); });
  await C.page.waitForSelector('text=borrar los datos de este equipo');
  await checkAllSizes(C.page, 'cerrar-sesion');
  await C.page.locator('.bfc-modal button', { hasText: 'borrar los datos' }).click();
  await waitStatus(C.page, 'signedout', 20000);
  assert.equal(await C.page.evaluate(() => S.projects.length), 0);
  const keyLeft = await C.page.evaluate(() => new Promise(res => { const r = indexedDB.open('bioflow_cloud_keys', 1); r.onsuccess = () => { const tx = r.result.transaction('k', 'readonly'); const q = tx.objectStore('k').getAllKeys(); q.onsuccess = () => res(q.result.length); }; }));
  assert.equal(keyLeft, 0, 'la clave no debe quedar en el equipo');
});

await step('eliminar la cuenta borra todo de la nube', async () => {
  await B.page.evaluate(() => { BFCloud.open(); BFCloud.ui.go('delete'); });
  await B.page.waitForSelector('.bfc-modal #bfcPass');
  await checkAllSizes(B.page, 'eliminar');
  await fill(B.page, 'bfcPass', PASS);
  await click(B.page, 'Eliminar definitivamente');
  await waitStatus(B.page, 'signedout', 30000);
  assert.equal((await fsList(`users/${uidA}/chunks`)).length, 0);
  assert.equal(await fsGet(`users/${uidA}/meta/keys`), null);
  assert.equal(await fsGet(`users/${uidA}/meta/head`), null);
});

await step('sin errores de JavaScript en ningún equipo', async () => {
  const errs = [...A.errors, ...B.errors, ...C.errors];
  assert.deepEqual(errs, []);
});

await browser.close();
writeFileSync(path.join(ROOT, 'test-results', 'e2e.json'), JSON.stringify(results, null, 2));
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} escenarios correctos`);
process.exit(failed.length ? 1 : 0);
