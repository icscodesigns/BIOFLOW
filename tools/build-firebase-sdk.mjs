/* Regenera el SDK de Firebase incrustado en bioflow.html.
   Uso: npm run build:firebase
   Empaqueta tools/firebase-entry.js como IIFE (global BFFirebaseSDK),
   lo comprime con gzip y lo guarda en base64 dentro de
   <script type="application/octet-stream" id="bfFirebaseSdk">…</script>.
   Al no ser JavaScript, el navegador no lo analiza al abrir la app: sólo se
   descomprime y ejecuta cuando se usa la cuenta en la nube. */
import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = path.join(root, 'bioflow.html');
const pkg = JSON.parse(readFileSync(path.join(root, 'node_modules/firebase/package.json'), 'utf8'));

const res = await build({
  entryPoints: [path.join(root, 'tools/firebase-entry.js')],
  bundle: true,
  format: 'iife',
  globalName: 'BFFirebaseSDK',
  minify: true,
  target: ['chrome110'],
  platform: 'browser',
  legalComments: 'none',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' }
});
const code = res.outputFiles[0].contents;
const gz = gzipSync(code, { level: 9 });
const b64 = gz.toString('base64');
const sha = createHash('sha256').update(code).digest('base64');

const block = `<script type="application/octet-stream" id="bfFirebaseSdk" data-version="${pkg.version}" data-sha256="${sha}">\n${b64.replace(/.{1,2000}/g, '$&\n')}</script>`;
let html = readFileSync(htmlPath, 'utf8');
const re = /<script type="application\/octet-stream" id="bfFirebaseSdk"[^>]*>[\s\S]*?<\/script>/;
if (re.test(html)) html = html.replace(re, () => block);
else html = html.replace(/<\/body>\s*<\/html>\s*$/, () => block + '\n</body>\n</html>\n');
writeFileSync(htmlPath, html);
console.log(`Firebase ${pkg.version}: ${(code.length / 1024).toFixed(0)} KB → gzip ${(gz.length / 1024).toFixed(0)} KB → base64 ${(b64.length / 1024).toFixed(0)} KB. sha256=${sha}`);
