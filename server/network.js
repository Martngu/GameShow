import os from 'node:os';

// Adapters created by VMs, containers and VPNs: not a real network connection.
const VIRTUAL = /virtual|vethernet|vmware|vbox|docker|veth|br-|wsl|utun|tun|tap|tailscale|zerotier|loopback/i;

/** IPv4 addresses of this machine, the most likely real connection first. */
export function lanAddresses() {
  const found = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const a = entry.address;
      let rank = 5;
      if (a.startsWith('192.168.')) rank = 1;
      else if (a.startsWith('10.')) rank = 2;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(a)) rank = 3;
      else if (a.startsWith('169.254.')) rank = 9; // self-assigned, no real connection
      if (VIRTUAL.test(name)) rank += 10;
      found.push({ name, address: a, rank });
    }
  }
  return found.sort((a, b) => a.rank - b.rank);
}

const LOOPBACK = ['localhost', '127.0.0.1', '::1'];

/**
 * True when the request comes from a browser on the computer running the server itself, asking
 * for this server by a local name. Such requests need no host PIN.
 */
export function isHostMachine({ remoteAddress, headers }) {
  // A reverse proxy makes every visitor look local. Never skip the PIN for one.
  if (headers['x-forwarded-for'] || headers['x-real-ip'] || headers.forwarded) return false;
  const own = new Set([...LOOPBACK, ...lanAddresses().map((x) => x.address)]);
  const remote = String(remoteAddress ?? '').replace(/^::ffff:/, '');
  if (!own.has(remote)) return false;
  try {
    const hostname = new URL(`http://${headers.host}`).hostname.replace(/^\[|\]$/g, '');
    if (!own.has(hostname)) return false;
    // Another website open in the host's browser must not get host rights.
    return !headers.origin || new URL(headers.origin).host === headers.host;
  } catch {
    return false;
  }
}
