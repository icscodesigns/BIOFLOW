/* Celularidad de los informes a partir de un .cyt soltado en la ventana (archivo sintético, sin datos de muestras).
   node tests/e2e/celularidad.mjs */
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
const p = await (await browser.newContext({ viewport: { width: 1366, height: 800 } })).newPage();
const errors = [];
p.on('pageerror', e => errors.push(String(e)));
await p.goto(pathToFileURL(path.join(ROOT, 'bioflow.html')).href);
await p.waitForFunction(() => typeof window.BFCloud === 'object');
await p.evaluate(() => { closeModal(); rNew(); });

/* Suelta un .cyt con el árbol: Debris (50) · Nucleated Cells (200) › Normal › Lymphocytes (80: T-Cells 60, B-Cells 20), Neutrophils (120), Basophils (0). */
const drop = (name, conEpul = true) => p.evaluate(([name, conEpul]) => {
  const pop = (id, n, kids = '') => `<population><id>${id}</id><name>${n}</name><color>#336699</color><subpopulations>${kids}</subpopulations></population>`;
  const xml = `<?xml version="1.0"?><o><rootPopulation><id>1</id><name>EVENTS</name><subpopulations>${pop(2, 'Debris')}${pop(3, 'Nucleated Cells', pop(4, 'Normal', pop(5, 'Lymphocytes', pop(6, 'T-Cells') + pop(7, 'B-Cells')) + pop(8, 'Neutrophils') + pop(9, 'Basophils')))}</subpopulations></rootPopulation>${conEpul ? '<eventsPerMicroliter>8000.0</eventsPerMicroliter>' : ''}<referencePopulation>3</referencePopulation></o>`;
  const ids = [[2, 50], [6, 60], [7, 20], [8, 120]].flatMap(([id, n]) => Array(n).fill(id));
  const pr = new DataView(new ArrayBuffer(6 + 4 * ids.length));
  pr.setUint32(2, ids.length, false); ids.forEach((id, i) => pr.setInt32(6 + 4 * i, id, false));
  const dt = new DataTransfer();
  dt.items.add(new File([fflate.zipSync({ 'data.prmx': fflate.strToU8(xml), 'data.pr': new Uint8Array(pr.buffer) })], name));
  document.querySelector('.phead').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
}, [name, conEpul]);
const rows = () => p.evaluate(() => rGet().celRows.map(r => [r.poblacion, r.freq, r.cel, r.level, r.refFreq]));
const load = async () => { await p.click('#celCytGo'); await p.waitForSelector('.modal.cel-cyt', { state: 'detached' }); };

await drop('nota.txt');
await p.waitForSelector('.toast >> text=no es un archivo .cyt');

await drop('muestra.cyt');
await p.waitForSelector('.modal.cel-cyt');
await load();
assert.deepEqual(await rows(), [
  ['Linfocitos', '40,00', '3200,00', 0, ''], ['Células T', '30,00', '2400,00', 1, ''], ['Células B', '10,00', '800,00', 1, ''],
  ['Neutrófilos', '60,00', '4800,00', 0, ''],
]);

/* Descartar una población, conservar los intervalos escritos y deshacer. */
await p.evaluate(() => { rGet().celRows[1].refFreq = '10-50'; });
await drop('muestra.cyt', false);
await p.waitForSelector('.modal.cel-cyt');
await p.click('.cel-cyt [data-id="5"]');
await p.click('.cel-cyt [data-id="8"]');
await load();
assert.deepEqual(await rows(), [['Células T', '30,00', '', 0, '10-50'], ['Células B', '10,00', '', 0, '']]);
await p.click('.toast-act');
assert.equal((await rows()).length, 4);

/* Otra rama y poblaciones vacías. */
await drop('muestra.cyt');
await p.waitForSelector('.modal.cel-cyt');
assert.equal(await p.locator('.cel-cyt [data-id="9"]').count(), 0);
await p.click('.cel-cyt .cy-chk input');
assert.equal(await p.locator('.cel-cyt [data-id="9"]').count(), 1);
await p.selectOption('#celCytBr', '2');
assert.equal(await p.locator('.cel-cyt [data-id]').count(), 1);

/* Nombre personalizado: se carga en el informe, se recuerda en el siguiente archivo y viaja en las copias; vacío = el original. */
await p.selectOption('#celCytBr', '3');
const name = p.getByLabel('Nombre en el informe de T-Cells');
await name.fill('Linfocitos T <totales>'); await name.press('Enter');
await load();
assert.equal((await rows())[1][0], 'Linfocitos T <totales>');
assert.equal(await p.evaluate(() => combinedPayload().settings.celNames['T-Cells']), 'Linfocitos T <totales>');
await drop('muestra.cyt');
await p.waitForSelector('.modal.cel-cyt');
assert.equal(await name.inputValue(), 'Linfocitos T <totales>');
await name.fill(''); await name.press('Enter');
assert.equal(await name.inputValue(), 'Células T');

/* Vínculo con el inmunofenotipo: la línea sigue a la tabla, aunque se cambie el nombre o se vuelva a cargar el .cyt. */
await p.keyboard.press('Escape');
await p.evaluate(() => {
  const s = { id: 'fs1', title: 'Fenotipo', markers: [], populations: [{ id: 'pop1', title: 'Clon T', freq: '1', count: '2', values: {} }, { id: 'pop2', title: 'Otra', freq: '9', count: '', values: {} }] };
  S.ph.samples.push(s); phMigrate(); rGet().fenoId = 'fs1'; save(); refreshReportEditor();
});
const line = id => p.evaluate(id => { const r = rGet(); return rFenoExportText(rFenoLines(r, phSample(r.fenoId)).find(l => l.p.id === id)); }, id);
const link = p.getByLabel('vinculada a Clon T');
assert.match(await line('pop1'), /^Clon T \(1%; 2 células/);
await link.selectOption({ index: 1 });
assert.match(await line('pop1'), /^Clon T \(40,00%; 3200,00 células/);
assert.match(await p.locator('[data-pop="pop1"] .rp-feno-ta').inputValue(), /40,00%/);
assert.match(await line('pop2'), /^Otra \(9%\)/);
const cell = (i, f) => p.locator('#celTable tbody tr').nth(i).locator('[data-f="' + f + '"]');
await cell(0, 'freq').fill('41,5'); await cell(0, 'freq').press('Tab');
assert.match(await p.locator('[data-pop="pop1"] .rp-feno-ta').inputValue(), /41,5%/);
await cell(0, 'poblacion').fill('Células B'); await cell(0, 'poblacion').press('Tab');
await drop('muestra.cyt');
await p.waitForSelector('.modal.cel-cyt');
await load();
assert.match(await line('pop1'), /^Clon T \(10,00%; 800,00 células/);
await link.selectOption('');
assert.match(await line('pop1'), /^Clon T \(1%; 2 células/);

/* Editor por apartados: pegar desde Excel, vaciar con «⋯» (se puede deshacer), nombre ligado al nº de estudio y confirmar cambios. */
await p.getByRole('button', { name: 'Pegar', exact: true }).click();
await p.fill('#celPaste', 'Población\t%\tCél/µL\nMonocitos\t6,50\t520,00');
await p.click('text=Cargar pegado');
assert.deepEqual((await rows()).map(r => r.slice(0, 3)), [['Monocitos', '6,50', '520,00']]);
assert.equal(await p.locator('#celPaste').count(), 0);
await p.getByRole('button', { name: 'Presets y limpiar: Celularidad' }).click();
await p.click('.mnu-i >> text=Guardar como preset');
await p.locator('.modal input').fill('Mi tabla'); await p.locator('.modal .btn-p').click();
await p.getByRole('button', { name: 'Presets y limpiar: Celularidad' }).click();
await p.click('.mnu-i >> text=Limpiar apartado');
assert.equal((await rows()).length, 0);
assert.ok(await p.isVisible('.cel-drop'));
await p.getByRole('button', { name: 'Presets y limpiar: Celularidad' }).click();
await p.click('.mnu-i >> text=Mi tabla');
assert.equal((await rows()).length, 1);
await p.evaluate(() => rSetInfo('nEstudio', 'EJ-1'));
assert.equal(await p.getByLabel('Nombre del informe').inputValue(), await p.evaluate(() => rGet().name));
const confirm = p.getByRole('button', { name: 'Confirmar cambios' });
assert.equal(await confirm.isVisible(), false);
await p.getByLabel('Conclusión', { exact: true }).fill('Sin hallazgos'); await p.keyboard.press('Tab');
await confirm.click();
assert.equal(await confirm.isVisible(), false);

assert.deepEqual(errors, []);
await browser.close();
console.log('  ✔ celularidad desde .cyt');
