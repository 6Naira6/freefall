// Makes sure Electron's binary is really installed. npm 11 can skip Electron's install
// script, and on some Node versions its unzip step fails silently; this fixes both.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const dir = path.dirname(require.resolve('electron/package.json'));
const version = require(path.join(dir, 'package.json')).version;
const pathTxt = path.join(dir, 'path.txt');
const ok = () => fs.existsSync(pathTxt) && fs.existsSync(path.join(dir, 'dist', fs.readFileSync(pathTxt, 'utf8').trim()));

if (ok()) process.exit(0);
try { execFileSync(process.execPath, [path.join(dir, 'install.js')], { cwd: dir, stdio: 'inherit' }); } catch { /* fall back below */ }
if (ok()) process.exit(0);

const want = `electron-v${version}-darwin-${process.arch}.zip`;
function find(d, depth = 0) {
  if (depth > 3 || !fs.existsSync(d)) return null;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isFile() && e.name === want) return p;
    if (e.isDirectory()) { const r = find(p, depth + 1); if (r) return r; }
  }
  return null;
}
const zip = find(path.join(os.homedir(), 'Library', 'Caches', 'electron'));
if (!zip) {
  console.error(`Electron ${version} could not be downloaded. Check your internet connection and run "npm install" again.`);
  process.exit(1);
}
fs.rmSync(path.join(dir, 'dist'), { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'dist'));
execFileSync('/usr/bin/ditto', ['-x', '-k', zip, path.join(dir, 'dist')]);
fs.writeFileSync(pathTxt, 'Electron.app/Contents/MacOS/Electron');
if (!ok()) { console.error('Electron install failed.'); process.exit(1); }
console.log(`Electron ${version} installed from cache.`);
