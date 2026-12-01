/* Simulación de la app de escritorio (Electron) sin empaquetar:
   arranque, puente de archivos, escritura atómica, actualizaciones y que la
   interfaz no se desborda a distintos tamaños de ventana.
   npm run test:electron   (en Linux sin pantalla: xvfb-run npm run test:electron) */
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { _electron } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const results = [];
async function step(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log('  ✔ ' + name); }
  catch (e) { results.push({ name, ok: false, error: String(e && e.stack || e) }); console.log('  ✘ ' + name + '\n    ' + String(e && e.message || e)); }
}

const ud = mkdtempSync(path.join(tmpdir(), 'bioflow-ud-'));
const dataFile = path.join(ud, 'bioflow-datos.json');
writeFileSync(dataFile, JSON.stringify({ app: 'bioflow', kind: 'combined', version: 2, projects: [{ id: 'px', name: 'Proyecto del archivo', color: '#12A793', createdAt: new Date().toISOString(), steps: [], samples: [] }] }));
writeFileSync(path.join(ud, 'bioflow-config.json'), JSON.stringify({ dataFile }));

console.log('BioFlow · simulación de la app de escritorio');
const t0 = Date.now();
const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--user-data-dir=' + ud, '--no-sandbox'], cwd: ROOT, env: { ...process.env, ELECTRON_ENABLE_LOGGING: '0' } });
const win = await app.firstWindow();
const errors = [];
win.on('pageerror', e => errors.push(String(e)));
win.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await win.waitForFunction(() => typeof APP_VERSION === 'string' && typeof window.BFCloud === 'object');
const ready = Date.now() - t0;

await step(`arranca y pinta la app (${ready} ms hasta estar lista)`, async () => {
  assert.ok(ready < 15000);
  assert.equal(await win.title(), 'BioFlow');
});
await step('usa la carpeta de datos indicada y el puente seguro', async () => {
  const r = await win.evaluate(async () => ({
    hasNode: typeof require !== 'undefined' || typeof process !== 'undefined',
    desktop: Object.keys(window.desktop).sort(),
    cfg: await window.desktop.getConfig(),
    info: await window.desktop.appInfo()
  }));
  assert.equal(r.hasNode, false, 'la página no debe tener acceso a Node');
  for (const k of ['read', 'write', 'pickCreate', 'pickOpen', 'saveBytes', 'exportPdf', 'updater']) assert.ok(r.desktop.includes(k), k);
  assert.equal(r.cfg.dataFile, dataFile);
  assert.equal(r.info.version, JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version);
});
await step('carga el archivo de datos vinculado al arrancar', async () => {
  await win.waitForFunction(() => S.projects.some(p => p.id === 'px'), null, { timeout: 10000 });
});
await step('guarda en el archivo vinculado con escritura atómica', async () => {
  await win.evaluate(() => { S.projects.push({ id: 'py', name: 'Nuevo en escritorio', color: '#2E86D4', createdAt: new Date().toISOString(), steps: [], samples: [] }); save(); });
  await win.waitForTimeout(1500);
  const disk = JSON.parse(readFileSync(dataFile, 'utf8'));
  assert.ok(disk.projects.some(p => p.id === 'py'));
  assert.equal(readdirSync(ud).filter(f => f.endsWith('.tmp')).length, 0, 'no deben quedar temporales');
});
await step('el panel de actualizaciones usa el actualizador de escritorio', async () => {
  await win.evaluate(() => cfgOpenPanel('actualizaciones'));
  await win.evaluate(() => updCheck(true));
  await win.waitForTimeout(300);
  const txt = await win.locator('#cfgp-actualizaciones').innerText();
  assert.match(txt, /Sin reinstalar/);
  assert.match(txt, /Modo desarrollo|última versión/);
});
await step('enlaces externos no navegan dentro de la app', async () => {
  const before = win.url();
  await win.evaluate(() => { try { window.open('https://example.com', '_blank'); } catch (_) {} });
  await win.waitForTimeout(300);
  assert.equal(win.url(), before);
  assert.equal(app.windows().length, 1);
});
await step('la interfaz no se desborda en ninguna proporción de ventana', async () => {
  const sizes = [[800, 600], [1024, 768], [1366, 768], [1920, 1080], [2560, 1080], [600, 1000], [420, 700]];
  for (const [w, h] of sizes) {
    await app.evaluate(({ BrowserWindow }, [w, h]) => { const b = BrowserWindow.getAllWindows()[0]; b.setContentSize(w, h); }, [w, h]);
    await win.waitForTimeout(250);
    for (const area of ['dashboard', 'config']) {
      await win.evaluate(a => setArea(a), area);
      await win.waitForTimeout(150);
      const over = await win.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(over <= 1, `${area} @ ${w}x${h}: ${over}px de desborde horizontal`);
    }
    await win.screenshot({ path: path.join(ROOT, 'test-results', 'screens', `electron-${w}x${h}.png`) });
  }
});
await step('sin errores de JavaScript', async () => { assert.deepEqual(errors, []); });

await app.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} escenarios correctos`);
process.exit(failed.length ? 1 : 0);
