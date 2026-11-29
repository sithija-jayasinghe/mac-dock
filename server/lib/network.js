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

// The Mac's Bonjour name (e.g. "my-macbook-air.local"). Unlike the IP address,
// it does not change when the router hands out a new lease.
export function localHostname(hostname = os.hostname()) {
  const name = hostname.trim().toLowerCase();
  return name.endsWith('.local') ? name : `${name.split('.')[0]}.local`;
}

export function dockUrls(port) {
  return {
    stable: `http://${localHostname()}:${port}/`,
    ip: `http://${lanAddress()}:${port}/`,
    local: `http://localhost:${port}/`,
  };
}

export function signInUrl(base, token) {
  return `${base}?token=${encodeURIComponent(token)}`;
}
