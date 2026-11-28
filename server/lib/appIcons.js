import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

const APP_DIRS = [
  '/Applications',
  '/System/Applications',
  '/System/Applications/Utilities',
  path.join(os.homedir(), 'Applications'),
  '/System/Volumes/Preboot/Cryptexes/App/System/Applications',
];

function findBundle(appName) {
  return APP_DIRS.map((dir) => path.join(dir, `${appName}.app`)).find((p) => fs.existsSync(p));
}

async function plistValue(plist, key) {
  try {
    const { stdout } = await run('plutil', ['-extract', key, 'raw', plist]);
    return stdout.trim();
  } catch {
    return undefined;
  }
}

async function findIcns(bundle) {
  const plist = path.join(bundle, 'Contents', 'Info.plist');
  for (const key of ['CFBundleIconFile', 'CFBundleIconName']) {
    const name = await plistValue(plist, key);
    if (!name) continue;
    const file = path.join(bundle, 'Contents', 'Resources', name.endsWith('.icns') ? name : `${name}.icns`);
    if (fs.existsSync(file)) return file;
  }
  return undefined;
}

// Converts an app's .icns icon to a cached PNG. Returns the PNG path, or null when the
// app or its icon can't be found (the client then shows a letter tile).
export function createIconResolver({ cacheDir, size = 192 }) {
  const pending = new Map();

  async function resolve({ id, app }) {
    const out = path.join(cacheDir, `${id}.png`);
    if (fs.existsSync(out)) return out;

    const bundle = findBundle(app);
    const icns = bundle && (await findIcns(bundle));
    if (!icns) return null;

    fs.mkdirSync(cacheDir, { recursive: true });
    try {
      await run('sips', ['-s', 'format', 'png', '-Z', String(size), icns, '--out', out], { timeout: 10_000 });
      return out;
    } catch {
      return null;
    }
  }

  return (entry) => {
    if (!pending.has(entry.id)) pending.set(entry.id, resolve(entry));
    return pending.get(entry.id);
  };
}
