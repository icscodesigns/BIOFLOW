// Comprueba que no se sube al repositorio ningún código de seguridad con el que
// otra persona pueda entrar en la base de datos o en otros servicios (claves
// privadas, cuentas de servicio, tokens) ni los datos del usuario. La
// configuración web de Firebase (FIREBASE_CONFIG en bioflow.html) sí puede ir:
// sólo identifica el proyecto. Se ejecuta en GitHub Actions en cada subida y, en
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
  /service-account.*\.json$/i, /firebase-adminsdk.*\.json$/i,
  /(^|\/)credentials.*\.json$/i, /google-services\.json$/i, /\.(pem|key|p12|pfx|cer)$/i,
];
const BAD_TEXT = [
  [/AIza[0-9A-Za-z_-]{35}/, 'clave de API de Google fuera de FIREBASE_CONFIG'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'clave privada'],
  [/"private_key_id"\s*:/, 'cuenta de servicio de Google'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'token de GitHub'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/, 'token de Slack'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'clave de AWS'],
];

const problems = [];
for (const f of files) {
  if (BAD_NAMES.some(r => r.test(f))) { problems.push(`${f}: este archivo no debe estar en el repositorio`); continue; }
  let txt;
  try { txt = staged ? execFileSync('git', ['show', `:${f}`], { encoding: 'utf8', maxBuffer: 64 << 20 }) : readFileSync(f, 'utf8'); }
  catch { continue; }
  if (txt.includes('\u0000')) continue; // binario
  // La clave web de Firebase sólo se admite en la constante FIREBASE_CONFIG.
  if (f === 'bioflow.html') txt = txt.replace(/^const FIREBASE_CONFIG\s*=.*$/m, '');
  for (const [re, what] of BAD_TEXT) if (re.test(txt)) problems.push(`${f}: contiene ${what}`);
}
if (problems.length) {
  console.error('Bloqueado: hay datos que no deben subirse a GitHub.\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log(`Sin credenciales ni datos sensibles (${files.length} archivos revisados).`);
