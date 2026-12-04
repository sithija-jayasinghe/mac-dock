import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { cpuPercent, createCpuMeter, createHealth, parseBatteryHealth, parseMemoryPressure, readDisk } from '../server/lib/health.js';
import { listen, TEST_TOKEN } from './helpers.js';

const cpu = (user, idle) => ({ times: { user, nice: 0, sys: 0, idle, irq: 0 } });

test('cpuPercent is the busy share of time between two samples', () => {
  const before = [cpu(100, 900), cpu(100, 900)];
  const after = [cpu(150, 950), cpu(200, 1000)]; // 150 busy of 300
  assert.equal(cpuPercent(before, after), 50);
  assert.equal(cpuPercent(before, before), null);
});

test('createCpuMeter waits briefly the first time, then measures since the last call', async () => {
  const samples = [[cpu(0, 0)], [cpu(25, 75)], [cpu(125, 75)]];
  let waits = 0;
  const meter = createCpuMeter({ cpus: () => samples.shift(), wait: async () => waits++ });
  assert.equal(await meter(), 25);
  assert.equal(await meter(), 100);
  assert.equal(waits, 1);
});

test('parseMemoryPressure turns the free percentage into percent used', () => {
  assert.equal(parseMemoryPressure('The system has 8589934592\nSystem-wide memory free percentage: 38%'), 62);
  assert.equal(parseMemoryPressure('nothing'), null);
});

test('readDisk reports free space on the startup disk', async () => {
  const disk = await readDisk({ statfs: async () => ({ blocks: 1000, bavail: 250, bsize: 4096 }) });
  assert.deepEqual(disk, { freeBytes: 250 * 4096, totalBytes: 1000 * 4096, percent: 75 });
});

// Synthetic system_profiler output.
const PROFILER = {
  SPPowerDataType: [
    {
      _name: 'spbattery_information',
      sppower_battery_health_info: {
        sppower_battery_cycle_count: 166,
        sppower_battery_health: 'Good',
        sppower_battery_health_maximum_capacity: '97%',
      },
    },
    { _name: 'sppower_ac_charger_information' },
  ],
};

test('parseBatteryHealth reads cycles, condition and maximum capacity', () => {
  assert.deepEqual(parseBatteryHealth(PROFILER), { cycles: 166, condition: 'Good', maxCapacity: 97 });
  assert.equal(parseBatteryHealth({ SPPowerDataType: [{ _name: 'sppower_ac_charger_information' }] }), null);
});

test('createHealth combines the parts, caches battery health and survives failures', async () => {
  let healthReads = 0;
  let now = 0;
  const read = createHealth({
    cpu: async () => 12,
    memory: async () => {
      throw new Error('no memory_pressure');
    },
    disk: async () => ({ freeBytes: 1, totalBytes: 2, percent: 50 }),
    battery: async () => ({ percent: 80, charging: true, state: 'charging' }),
    batteryHealth: async () => {
      healthReads += 1;
      return { cycles: 10, condition: 'Good', maxCapacity: 100 };
    },
    uptime: () => 3600.4,
    clock: () => now,
  });
  const first = await read();
  assert.deepEqual(first, {
    cpu: 12,
    memory: null,
    disk: { freeBytes: 1, totalBytes: 2, percent: 50 },
    battery: { percent: 80, charging: true, cycles: 10, condition: 'Good', maxCapacity: 100 },
    uptimeSeconds: 3600,
  });
  now += 60_000;
  await read();
  assert.equal(healthReads, 1, 'battery health is cached');
  now += 31 * 60_000;
  await read();
  assert.equal(healthReads, 2);
});

test('createHealth reports no battery on a desktop Mac', async () => {
  const read = createHealth({ cpu: async () => 1, memory: async () => 1, disk: async () => null, battery: async () => null, batteryHealth: async () => null });
  assert.equal((await read()).battery, null);
});

test('/api/mac/health needs the token and returns the reading', async (t) => {
  const reading = { cpu: 5, memory: 40, disk: null, battery: null, uptimeSeconds: 10 };
  const mac = { keepAwake: { status: () => ({ on: false, until: null }) } };
  const server = await listen(createApp({ token: TEST_TOKEN, mac, readHealth: async () => reading }));
  t.after(() => server.close());
  assert.equal((await fetch(`${server.url}/api/mac/health`)).status, 401);
  const res = await fetch(`${server.url}/api/mac/health`, { headers: { authorization: `Bearer ${TEST_TOKEN}` } });
  assert.deepEqual(await res.json(), reading);
});
