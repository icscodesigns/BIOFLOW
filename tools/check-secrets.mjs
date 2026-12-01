// Comprueba que no se sube ninguna credencial ni configuración del proyecto de
// Firebase al repositorio. Se ejecuta en GitHub Actions en cada subida y, en
// local, antes de cada commit (git config core.hooksPath .githooks).
// Uso: node tools/check-secrets.mjs [--staged]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const staged = process.argv.includes('--staged');
const files = execFileSync('git', staged
  ? ['diff', '--cached', '--name-only', '--diff-filter=ACMR']
  : ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);

const BAD_NAMES = [
  /(^|\/)bioflow-datos\.json$/i, /\.bioflow$/i, /(^|\/)\.env(\..*)?$/i, /(^|\/)\.firebaserc$/i,
  /firebase-config.*\.json$/i, /service-account.*\.json$/i, /firebase-adminsdk.*\.json$/i,
  /(^|\/)credentials.*\.json$/i, /google-services\.json$/i, /\.(pem|key|p12|pfx|cer)$/i,
];
const BAD_TEXT = [
  [/AIza[0-9A-Za-z_-]{35}/, 'clave de API de Google/Firebase'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'clave privada'],
  [/"private_key_id"\s*:/, 'cuenta de servicio de Google'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'token de GitHub'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/, 'token de Slack'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'clave de AWS'],
  [/firebaseConfig\s*=\s*\{[^}]*projectId\s*:\s*["'](?!demo-)[a-z0-9-]+["']/, 'configuración de un proyecto de Firebase real'],
];

const problems = [];
for (const f of files) {
  if (BAD_NAMES.some(r => r.test(f))) { problems.push(`${f}: este archivo no debe estar en el repositorio`); continue; }
  let txt;
  try { txt = staged ? execFileSync('git', ['show', `:${f}`], { encoding: 'utf8', maxBuffer: 64 << 20 }) : readFileSync(f, 'utf8'); }
  catch { continue; }
  if (txt.includes('\u0000')) continue; // binario
  for (const [re, what] of BAD_TEXT) if (re.test(txt)) problems.push(`${f}: contiene ${what}`);
}
if (problems.length) {
  console.error('Bloqueado: hay datos que no deben subirse a GitHub.\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log(`Sin credenciales ni datos sensibles (${files.length} archivos revisados).`);
