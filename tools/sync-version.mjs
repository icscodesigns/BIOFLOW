/* package.json toma la versión de APP_VERSION (bioflow.html), la única fuente:
   «4.0.1» se usa tal cual; las antiguas «3.6» → «3.6.0». electron-updater compara versiones semver, y 3.10.0 > 3.9.0,
   igual que el esquema de versiones de la app. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'bioflow.html'), 'utf8');
const m = /const APP_VERSION='(\d+)\.(\d+)(?:\.(\d+))?'/.exec(html);
if (!m) { console.error('APP_VERSION no encontrada en bioflow.html'); process.exit(1); }
const version = `${+m[1]}.${+m[2]}.${+(m[3] || 0)}`;
const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
if (pkg.version !== version) {
  pkg.version = version;
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
}
console.log(version);
