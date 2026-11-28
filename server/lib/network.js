import os from 'node:os';

// First non-internal IPv4 address, preferring Wi-Fi/Ethernet (en*).
export function lanAddress() {
  const candidates = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) candidates.push({ name, address: addr.address });
    }
  }
  const preferred = candidates.find((c) => c.name.startsWith('en')) ?? candidates[0];
  return preferred?.address ?? 'localhost';
}
