// Baut die fertige Server-EXE für Windows („TechnikAG-Server.exe“).
//
//   npm run build:exe
//
// Ergebnis: dist/TechnikAG-Server.exe (unter Linux/macOS zum Ausprobieren
// dist/TechnikAG-Server ohne Endung). Gebaut wird mit Node.js „Single Executable
// Applications“: Der Server wird mit esbuild zu einer Datei gebündelt, die
// App-Dateien aus public/ kommen als Anhänge dazu, und alles wird in eine Kopie
// der laufenden node.exe gespritzt. Die EXE läuft deshalb nur auf demselben
// System, auf dem sie gebaut wurde – für Windows also auf Windows bauen
// (das macht GitHub Actions, siehe .github/workflows/windows-exe.yml).

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const win = process.platform === 'win32';
const exe = path.join(dist, win ? 'TechnikAG-Server.exe' : 'TechnikAG-Server');
const bin = (name) => path.join(root, 'node_modules', '.bin', win ? `${name}.cmd` : name);
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, shell: win && cmd.endsWith('.cmd') });

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

// 1. Server zu einer CommonJS-Datei bündeln (SEA kann nur CommonJS).
console.log('1/4 Server bündeln …');
await build({
  entryPoints: [path.join(root, 'src/windows/start.js')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: path.join(dist, 'server.cjs'),
  // import.meta.url gibt es in CommonJS nicht – durch den Pfad der Datei ersetzen.
  define: { 'import.meta.url': '__importMetaUrl' },
  banner: { js: 'const __importMetaUrl = require("node:url").pathToFileURL(__filename).href;' },
  logLevel: 'warning',
});

// 2. App-Dateien (public/) als Anhänge auflisten.
console.log('2/4 App-Dateien einpacken …');
const publicDir = path.join(root, 'public');
const files = fs.readdirSync(publicDir, { recursive: true })
  .map((f) => f.split(path.sep).join('/'))
  .filter((f) => fs.statSync(path.join(publicDir, f)).isFile())
  .sort();
fs.writeFileSync(path.join(dist, 'dateien.json'), JSON.stringify(files));
const assets = { 'dateien.json': path.join(dist, 'dateien.json') };
for (const f of files) assets[`public/${f}`] = path.join(publicDir, f);

fs.writeFileSync(path.join(dist, 'sea-config.json'), JSON.stringify({
  main: path.join(dist, 'server.cjs'),
  output: path.join(dist, 'sea-prep.blob'),
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  assets,
}, null, 2));
run(process.execPath, ['--experimental-sea-config', path.join(dist, 'sea-config.json')]);

// 3. node.exe kopieren, unter Windows Signatur entfernen und Symbol setzen.
console.log('3/4 node kopieren …');
fs.copyFileSync(process.execPath, exe);
if (win) {
  try { run('signtool', ['remove', '/s', exe]); } catch { console.log('   (signtool nicht gefunden – Signatur bleibt, das ist nur eine Warnung)'); }
  const { rcedit } = await import('rcedit');
  const version = (await import('../public/shared/releases.js')).APP_VERSION;
  await rcedit(exe, {
    icon: path.join(root, 'build', 'icon.ico'),
    'file-version': `${version}.0.0.0`,
    'product-version': `${version}.0.0.0`,
    'version-string': {
      ProductName: 'Technik AG – Server',
      FileDescription: 'Technik AG – Server',
      CompanyName: 'Technik AG AEG Sankt Augustin',
      OriginalFilename: 'TechnikAG-Server.exe',
    },
  });
} else if (process.platform === 'darwin') {
  run('codesign', ['--remove-signature', exe]);
}

// 4. Den gebündelten Server in die Kopie spritzen.
console.log('4/4 Server in die EXE packen …');
run(bin('postject'), [exe, 'NODE_SEA_BLOB', path.join(dist, 'sea-prep.blob'),
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  ...(process.platform === 'darwin' ? ['--macho-segment-name', 'NODE_SEA'] : [])]);
if (process.platform === 'darwin') run('codesign', ['--sign', '-', exe]);

for (const f of ['server.cjs', 'sea-prep.blob', 'sea-config.json', 'dateien.json']) fs.rmSync(path.join(dist, f));
console.log(`Fertig: ${path.relative(root, exe)} (${(fs.statSync(exe).size / 1e6).toFixed(0)} MB)`);
