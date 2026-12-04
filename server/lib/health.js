import fs from 'node:fs/promises';
import os from 'node:os';
import { runCommand } from './run.js';

// ---------- CPU ----------

function cpuTimes(cpus) {
  let idle = 0;
  let total = 0;
  for (const { times } of cpus) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

/** Percent of CPU time spent busy between two `os.cpus()` samples. */
export function cpuPercent(before, after) {
  const a = cpuTimes(before);
  const b = cpuTimes(after);
  const total = b.total - a.total;
  if (total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((1 - (b.idle - a.idle) / total) * 100)));
}

/**
 * Measures CPU use since the last call (the phone asks every few seconds), or
 * over a short window the first time.
 */
export function createCpuMeter({ cpus = os.cpus, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let last = null;
  return async () => {
    if (!last) {
      last = cpus();
      await wait(250);
    }
    const now = cpus();
    const percent = cpuPercent(last, now);
    last = now;
    return percent;
  };
}

// ---------- Memory ----------

// "System-wide memory free percentage: 38%" -> 62 (% in use, as macOS counts it)
export function parseMemoryPressure(text) {
  const match = /memory free percentage:\s*(\d{1,3})%/i.exec(text);
  return match ? 100 - Math.min(100, Number(match[1])) : null;
}

export async function readMemory({ exec = runCommand } = {}) {
  const { stdout } = await exec('memory_pressure', ['-Q'], { timeout: 5_000 });
  return parseMemoryPressure(stdout);
}

// ---------- Disk ----------

export async function readDisk({ statfs = fs.statfs } = {}) {
  const s = await statfs('/');
  const total = s.blocks * s.bsize;
  const free = s.bavail * s.bsize;
  if (!total) return null;
  return { freeBytes: free, totalBytes: total, percent: Math.round((1 - free / total) * 100) };
}

// ---------- Battery health ----------

/** Cycle count, condition and maximum capacity from `system_profiler SPPowerDataType -json`. */
export function parseBatteryHealth(json) {
  const battery = json?.SPPowerDataType?.find((x) => x?._name === 'spbattery_information');
  const info = battery?.sppower_battery_health_info;
  if (!info) return null;
  const capacity = /(\d{1,3})%/.exec(String(info.sppower_battery_health_maximum_capacity ?? ''));
  return {
    cycles: Number.isFinite(info.sppower_battery_cycle_count) ? info.sppower_battery_cycle_count : null,
    condition: typeof info.sppower_battery_health === 'string' ? info.sppower_battery_health : null,
    maxCapacity: capacity ? Number(capacity[1]) : null,
  };
}

export async function readBatteryHealth({ exec = runCommand } = {}) {
  const { stdout } = await exec('system_profiler', ['SPPowerDataType', '-json'], { timeout: 15_000 });
  return parseBatteryHealth(JSON.parse(stdout));
}

// ---------- All together ----------

/**
 * Reads everything for the health card. Battery health barely changes, so it
 * is read at most every 30 minutes. A part that can't be read comes back null.
 */
export function createHealth({
  cpu = createCpuMeter(),
  memory = readMemory,
  disk = readDisk,
  battery,
  batteryHealth = readBatteryHealth,
  uptime = os.uptime,
  clock = Date.now,
  healthMs = 30 * 60_000,
} = {}) {
  let health = null;
  const safe = (fn) => Promise.resolve().then(fn).catch(() => null);

  async function cachedHealth() {
    if (!health || clock() - health.at >= healthMs) {
      const value = await safe(batteryHealth);
      if (value || !health) health = { at: clock(), value };
    }
    return health.value;
  }

  return async () => {
    const [cpuValue, memoryValue, diskValue, batteryValue, healthValue] = await Promise.all([
      safe(cpu),
      safe(memory),
      safe(disk),
      safe(battery),
      safe(cachedHealth),
    ]);
    return {
      cpu: cpuValue,
      memory: memoryValue,
      disk: diskValue,
      battery: batteryValue ? { percent: batteryValue.percent, charging: batteryValue.charging, ...healthValue } : null,
      uptimeSeconds: Math.round(uptime()),
    };
  };
}
