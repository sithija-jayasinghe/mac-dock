import fs from 'node:fs';

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

// Validates the allowlist. Throws with a clear message so a bad apps.json fails at startup.
export function parseApps(list) {
  if (!Array.isArray(list)) throw new Error('apps.json must be an array');
  const seen = new Set();
  return list.map((entry, i) => {
    const where = `apps.json entry ${i}`;
    const { id, label, app } = entry ?? {};
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
      throw new Error(`${where}: "id" must be lowercase letters, digits or dashes`);
    }
    if (seen.has(id)) throw new Error(`${where}: duplicate id "${id}"`);
    seen.add(id);
    if (typeof app !== 'string' || !app.trim() || app.startsWith('-') || /[/\0]/.test(app)) {
      throw new Error(`${where}: "app" must be an application name like "Safari"`);
    }
    const name = typeof label === 'string' && label.trim() ? label.trim() : app;
    return Object.freeze({ id, label: name, app: app.trim() });
  });
}

export function loadApps(file) {
  const raw = fs.readFileSync(file, 'utf8');
  return parseApps(JSON.parse(raw));
}
