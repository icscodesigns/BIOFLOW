/* Escala de la interfaz, rueda de expresión, % de expresión, letras griegas,
   frases del informe y estrategias (cálculos y exportación).
   node tests/e2e/features.mjs [ruta de otro bioflow.html] */
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const APP = pathToFileURL(process.argv[2] || path.join(ROOT, 'bioflow.html')).href;

let fallos = 0;
async function step(name, fn) {
  try { await fn(); console.log('  ✔ ' + name); }
  catch (e) { fallos++; console.log('  ✘ ' + name + '\n    ' + String(e && e.message || e).slice(0, 1500)); }
}
const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 1366, height: 800 } });
p.setDefaultTimeout(5000);
const errors = [];
p.on('pageerror', e => errors.push(String(e)));
await p.goto(APP);
await p.waitForFunction(() => typeof S === 'object' && document.querySelector('.bar'));
await p.waitForTimeout(800);
await p.evaluate(() => { S.showLoader = false; S.syncReminder = false; S.updAuto = false; closeModal(); });

console.log('SmartFlow · funciones');
await step('la barra superior y Configuración siguen a la vista a cualquier escala', async () => {
  const bad = [];
  for (const [w, h] of [[1366, 768], [1000, 600], [700, 900], [360, 640], [1920, 1080]]) for (const z of [70, 100, 125, 150, 200, 250]) {
    await p.setViewportSize({ width: w, height: h });
    await p.evaluate(z => zoomSet(z), z); await p.waitForTimeout(40);
    for (const a of ['dashboard', 'strategies', 'config']) {
      const r = await p.evaluate(a => {
        setArea(a); const o = [], R = s => document.querySelector(s).getBoundingClientRect();
        const app = R('#app'), bar = document.querySelector('.bar'), b = R('.bar'), c = document.querySelector('.side:not(.off) .side-bot');
        if (Math.abs(app.bottom - innerHeight) > 1.5) o.push('alto de la app ' + app.bottom);
        if (b.top < -1 || bar.scrollWidth > bar.clientWidth + 1) o.push('barra ' + bar.scrollWidth + '/' + bar.clientWidth);
        if (c) { const q = c.getBoundingClientRect(); if (q.bottom > innerHeight + 1.5 || q.top < b.bottom - 1) o.push('Configuración ' + q.top); }
        return o;
      }, a);
      if (r.length) bad.push([w, h, z, a, ...r].join(' '));
    }
  }
  await p.setViewportSize({ width: 1366, height: 800 });
  await p.evaluate(() => zoomSet(100));
  assert.deepEqual(bad, []);
});

await step('la rueda elige el sector señalado a cualquier escala', async () => {
  await p.evaluate(() => { S.ph.picker = 'dial'; phCreateSample(); closeModal(); const s = S.ph.samples[0]; phAddPop(s.id); phAddPop(s.id); });
  for (const z of [80, 100, 125, 150, 200]) {
    await p.evaluate(z => zoomSet(z), z); await p.waitForTimeout(60);
    const cel = p.locator('.cell-dial').first();
    await cel.scrollIntoViewIfNeeded();
    const n = await p.evaluate(() => S.ph.options.length + 1);
    for (let i = 0; i < n; i++) {
      const b = await cel.boundingBox();
      await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down();
      const t = await p.locator('.dial-seg[data-i="' + i + '"] text').boundingBox();
      await p.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 3 });
      assert.equal(await p.evaluate(() => DIAL.sel), i, 'resaltado a ' + z + ' %');
      await p.mouse.up();
      assert.equal(await p.evaluate(() => { const s = S.ph.samples[0], q = s.populations[0]; return q.values[s.markers[0].id] || ''; }),
        await p.evaluate(i => phDialOptions()[i].id, i), 'elegido a ' + z + ' %');
    }
  }
  await p.evaluate(() => { zoomSet(100); S.ph.picker = 'list'; });
});

await step('el % de expresión se exporta solo cuando se indica', async () => {
  const r = await p.evaluate(() => {
    const s = S.ph.samples[0], q = s.populations[0], [a, b] = s.markers.map(m => m.id), o = S.ph.options[1].id;
    phSetValue(s.id, q.id, a, o); phSetValue(s.id, q.id, b, o); phSetPct(s, q, a, '45 %');
    const r = [phPctTxt(q, a), phPctTxt(q, b)];
    phSetValue(s.id, q.id, a, ''); return r.concat(phPctTxt(q, a));
  });
  assert.deepEqual(r, [' (45%)', '', '']);
});

await step('las letras griegas y las frases se insertan en el cursor', async () => {
  await p.evaluate(() => rNew());
  const f = p.locator('.rp-card input[data-rt]').first();
  await f.fill('IFN- alto'); await f.evaluate(e => e.setSelectionRange(4, 4));
  await p.keyboard.press('Alt+g');
  await p.click('.gk button[title=gamma]');
  assert.equal(await f.inputValue(), 'IFN-γ alto');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#gk').count(), 0);
  await p.click('#frBtn');
  await p.setInputFiles('.fr input[type=file]', { name: 'f.txt', mimeType: 'text/plain', buffer: Buffer.from('Conclusi\xf3n <b>1</b>\r\n\r\nOtra\r\nOtra', 'latin1') });
  await p.waitForSelector('.fr-it');
  assert.deepEqual(await p.evaluate(() => S.reportPresets.frases.map(x => x.text)), ['Conclusión <b>1</b>', 'Otra']);
  const t = p.locator('.rp-card textarea').last();
  await t.click(); await p.click('.fr-tx >> nth=0'); await p.click('.fr-tx >> nth=1');
  assert.equal(await t.inputValue(), 'Conclusión <b>1</b> Otra');
  await p.click('#frBtn');
});

await step('estrategias: los cálculos coinciden con la hoja de ejemplo', async () => {
  await p.evaluate(() => {
    setArea('strategies'); stNew(); const e = stGet();
    e.panel = [{ marker: 'Ab1', fluor: 'FITC', titer: '5' }, { marker: 'Ab2', fluor: 'PE', titer: '1' }]; e.mixOrder = 'manual'; stRender();
  });
  const campo = (id, v) => p.locator('[onchange*="\'' + id + '\'"]').first().fill(v);
  for (const [id, v] of [['wbc', '5100'], ['vol', '5000'], ['pct', '1,8'], ['recov', '50'], ['optM', '15'], ['volT', '400']]) await campo(id, v);
  await p.keyboard.press('Tab');
  const r = await p.evaluate(() => { const e = stGet(), c = stCalc(e); return [c.total, c.recup, c.interes, c.interesRec, c.factor, stVolFinal(e, e.panel[0]), stVolFinal(e, e.panel[1]), c.ab0, c.ab1, c.pbs0, c.pbs1, c.re0, c.re1].map(x => +x.toFixed(6)); });
  assert.deepEqual(r, [25500000, 12750000, 459000, 229500, 0.85, 4.25, 0.85, 6, 5.1, 394, 334.9, 400, 340]);
  const txt = await p.innerText('.st-ed');
  for (const t of ['25\u00a0500\u00a0000', '12\u00a0750\u00a0000', '459\u00a0000', '229\u00a0500', '0,85', '4,25', '334,9', '340']) assert.ok(txt.includes(t), 'falta en el editor ' + t);
});
await step('estrategias: los datos de versiones anteriores conservan su factor', async () => {
  const r = await p.evaluate(() => {
    const x = { ...JSON.parse(JSON.stringify(stGet())), id: 'viejo', loss: '30' }; delete x.recov; const y = { ...x, id: 'viejo2', loss: '' };
    S.strategies.push(x, y); stMigrate(); const f = [x, y].map(e => +stCalc(e).factor.toFixed(4)); S.strategies.splice(-2); return f;
  });
  assert.deepEqual(r, [1.19, 1.7]);
});
await step('estrategias: la hoja lleva el contenido escrito, en una página y sin cortes', async () => {
  const q = await browser.newPage(); q.setDefaultTimeout(5000);
  const casos = [[0, 2, ''], [1, 2, 'CD45+'], [5, 1, 'CD45+'], [6, 9, 'CD45+, CD3−'], [6, 21, 'CD45+, CD3−'], [10, 30, 'CD45+, CD3−, CD16+, CD56−, CD19−, CD2+d <b> & "x" '.repeat(6)], [10, 75, 'Palabra'.repeat(60)]];
  for (const [n, m, fen] of casos) {
    await p.evaluate(([n, m, fen]) => {
      const e = stGet(), c = document.createElement('canvas'); c.width = 500; c.height = 400;
      const g = c.getContext('2d'); g.fillStyle = '#c00'; g.fillRect(0, 0, 500, 400);
      e.steps = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, img: c.toDataURL(), x: 'CD' + i + ' BV421-A <x>', y: i % 2 ? 'SSC-A' : 'Etiqueta de eje bastante larga :: PerCP-Cy5.5-A', xc: '#2E86D4', yc: '#7C5CFC' }));
      e.panel = Array.from({ length: m }, (_, i) => ({ marker: 'CD' + i, fluor: ['FITC', 'PerCP-Cy5.5', 'Brilliant Violet 421'][i % 3], titer: String(i % 7 + 1) }));
      e.phenotype = fen; e.notes = fen && 'Nota\nsegunda línea';
    }, [n, m, fen]);
    const html = await p.evaluate(async () => stPdfHtml(await stHoja(stGet()), 'x').replace(/<script>.*<\/script>/, ''));
    await q.setContent(html);
    const r = await q.evaluate(() => {
      const h = document.querySelector('.hoja').getBoundingClientRect(), o = [];
      document.querySelectorAll('.hoja *').forEach(x => { const b = x.getBoundingClientRect(); if (b.right > h.right + 1 || b.bottom > h.bottom + 1 || b.left < h.left - 1) o.push(x.className + x.textContent.slice(0, 20)); });
      document.querySelectorAll('td,th,.dat>div,.dat b,.eje,.cab>div,.pa,.co,p').forEach(x => { if (x.scrollWidth > x.clientWidth + 2 || x.scrollHeight > x.clientHeight + 2) o.push('corta ' + x.className + ' ' + x.textContent.slice(0, 30)); });
      /* Paneles de la misma fila: mismo ancho, alto y título; 20 px entre todos y con el borde. */
      const z = +getComputedStyle(document.querySelector('.cont')).zoom, filas = {};
      document.querySelectorAll('.pa').forEach(x => { const b = x.getBoundingClientRect(); (filas[Math.round(b.top)] ||= []).push([b.width, b.height, x.querySelector('h2').offsetHeight, b.left, b.right, b.top, b.bottom]); });
      let y = document.querySelector('.cab').getBoundingClientRect().bottom; const casi = (a, b) => Math.abs(a - b) < 1;
      Object.values(filas).forEach(([a, b]) => {
        if (!casi(a[5] - y, 20 * z) || !casi(a[3] - h.left, 20 * z)) o.push('margen');
        if (b && (![0, 1, 2].every(i => casi(a[i], b[i])) || !casi(b[3] - a[4], 20 * z))) o.push('pareja desigual');
        y = a[6];
      });
      return { o: o.slice(0, 5), t: document.body.innerText, zoom: +getComputedStyle(document.querySelector('.cont')).zoom };
    });
    assert.deepEqual(r.o, [], n + ' capturas, ' + m + ' anticuerpos');
    for (const t of ['12\u00a0750\u00a0000', 'CD' + (m - 1), '0,85', 'Muestra', 'Población', 'Fecha']) assert.ok(r.t.includes(t), 'falta ' + t);
    const pdf = await q.pdf({ preferCSSPageSize: true, printBackground: true, path: process.env.OUT && path.join(process.env.OUT, 'h' + n + '-' + m + '.pdf') });
    assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, 1, 'una sola página');
    if (process.env.OUT) { await q.setViewportSize({ width: 1123, height: 1123 }); await q.screenshot({ path: path.join(process.env.OUT, 'h' + n + '-' + m + '.png') }); console.log('     ', n, m, 'escala', r.zoom); }
  }
  await q.close();
});
await step('estrategias: los valores insertados en las notas se actualizan', async () => {
  await p.evaluate(() => { const e = stGet(); e.notes = ''; e.panel = [{ marker: 'Ab1', fluor: 'FITC', titer: '5' }, { marker: 'Ab2', fluor: 'PE', titer: '1' }]; stRender(); });
  await p.fill('#stNotas', 'Añadir  <ya> {otro}'); await p.locator('#stNotas').evaluate(e => e.setSelectionRange(7, 7));
  await p.click('.st-tok:has-text("Sangre + PBS final")');
  assert.equal(await p.inputValue('#stNotas'), 'Añadir {Sangre + PBS final} <ya> {otro}');
  assert.equal(await p.innerText('#stNotaVer'), 'Se exportará: Añadir 334,9 µL <ya> {otro}');
  await p.locator('[onchange*="\'recov\'"]').fill('100'); await p.keyboard.press('Tab');
  assert.match(await p.innerText('#stNotaVer'), /669,8 µL/);
  assert.match(await p.evaluate(async () => (await stHoja(stGet())).cuerpo), /Añadir <b>669,8 µL<\/b> &lt;ya&gt; \{otro\}/);
  await p.evaluate(() => { stGet().recov = '50'; });
});
await step('estrategias: el PNG sale a la calidad elegida y con las capturas', async () => {
  const r = await p.evaluate(async () => {
    S.stDpi = 300; let out; const o = window.saveExportBytes; window.saveExportBytes = async (n, b) => { out = [n, b]; };
    try { await stExportPng(stGet().id); } finally { window.saveExportBytes = o; }
    const im = await createImageBitmap(new Blob([out[1]])), c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data;
    let rojo = 0, verde = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] === 204 && !d[i + 1]) rojo++; if (d[i] === 11 && d[i + 1] === 118) verde++; }
    return [out[0], Math.max(im.width, im.height), rojo > 1e5, verde > 1e3];
  });
  assert.deepEqual(r, ['estrategia_Nueva_estrategia.png', 3508, true, true]);
});

await step('las animaciones de transición se desactivan y se recuerda', async () => {
  const cambio = () => p.evaluate(() => { setArea('agenda'); setArea('projects'); return [!!document.querySelector('.vt-ghost'), Math.max(0, ...document.getAnimations().map(a => a.effect.getComputedTiming().duration))]; });
  let r = await cambio(); assert.ok(r[0] && r[1] > 50, 'con animaciones: ' + r);
  await p.evaluate(() => setArea('config')); await p.waitForTimeout(500); /* que acabe la transición en curso */ await p.locator('#cfgAnim').evaluate(e => e.click());
  r = await cambio(); assert.ok(!r[0] && r[1] < 1, 'sin animaciones: ' + r);
  await p.reload(); await p.waitForFunction(() => typeof setArea === 'function' && document.documentElement.classList.contains('sin-anim'));
  await p.evaluate(() => setArea('config')); assert.equal(await p.locator('#cfgAnim').isChecked(), false);
  await p.waitForTimeout(500); /* que acabe la transición en curso */ await p.locator('#cfgAnim').evaluate(e => e.click());
  assert.ok((await cambio())[0], 'se vuelven a activar');
});

await step('sin errores de página', async () => assert.deepEqual(errors, []));
await browser.close();
process.exit(fallos ? 1 : 0);
