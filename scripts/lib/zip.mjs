// A small zip writer that keeps Unix permissions (so the Mac start script and the bundled Node
// program stay runnable after unzipping). No dependencies. Files up to 4 GB, up to 65,535 files.
import { closeSync, openSync, readFileSync, readdirSync, statSync, writeSync } from 'node:fs';
import path from 'node:path';
import { crc32 as nativeCrc32, deflateRawSync } from 'node:zlib';

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(buffer) {
  // Node 22.2+ has a fast native CRC; older versions use the table below.
  if (typeof nativeCrc32 === 'function') return nativeCrc32(buffer) >>> 0;
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) c = TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Every file under `dir`, as { name (with forward slashes, inside `prefix`), file }. */
export function listFiles(dir, prefix = '') {
  const out = [];
  const walk = (current, rel) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name);
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(full, name);
      else if (entry.isFile()) out.push({ name: prefix ? `${prefix}/${name}` : name, file: full });
    }
  };
  walk(dir, '');
  return out;
}

/** Writes `files` ({ name, file }) to `target`. `modeFor(name)` gives the Unix mode (default 0644). */
export function writeZip(target, files, modeFor = () => 0o644) {
  const fd = openSync(target, 'w');
  const central = [];
  let offset = 0;
  const put = (buffer) => {
    writeSync(fd, buffer);
    offset += buffer.length;
  };
  const stamp = new Date();
  const time = (stamp.getHours() << 11) | (stamp.getMinutes() << 5) | (stamp.getSeconds() >> 1);
  const date = ((stamp.getFullYear() - 1980) << 9) | ((stamp.getMonth() + 1) << 5) | stamp.getDate();
  try {
    for (const { name, file } of files) {
      const data = readFileSync(file);
      // Big files (the bundled Node programs) use the fastest level: on a Raspberry Pi level 6 takes minutes.
      const packed = data.length > 64 ? deflateRawSync(data, { level: data.length > 1048576 ? 1 : 6 }) : data;
      const method = packed === data ? 0 : 8;
      const nameBytes = Buffer.from(name, 'utf8');
      const crc = crc32(data);
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(0x0800, 6);
      header.writeUInt16LE(method, 8);
      header.writeUInt16LE(time, 10);
      header.writeUInt16LE(date, 12);
      header.writeUInt32LE(crc, 14);
      header.writeUInt32LE(packed.length, 18);
      header.writeUInt32LE(data.length, 22);
      header.writeUInt16LE(nameBytes.length, 26);
      central.push({ nameBytes, method, crc, csize: packed.length, size: data.length, offset, mode: modeFor(name) });
      put(header);
      put(nameBytes);
      put(packed);
    }
    const start = offset;
    for (const e of central) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE((3 << 8) | 20, 4); // made on Unix, so the permissions below are honoured
      h.writeUInt16LE(20, 6);
      h.writeUInt16LE(0x0800, 8);
      h.writeUInt16LE(e.method, 10);
      h.writeUInt16LE(time, 12);
      h.writeUInt16LE(date, 14);
      h.writeUInt32LE(e.crc, 16);
      h.writeUInt32LE(e.csize, 20);
      h.writeUInt32LE(e.size, 24);
      h.writeUInt16LE(e.nameBytes.length, 28);
      h.writeUInt32LE(((0o100000 | e.mode) << 16) >>> 0, 38);
      h.writeUInt32LE(e.offset, 42);
      put(h);
      put(e.nameBytes);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(offset - start, 12);
    end.writeUInt32LE(start, 16);
    put(end);
  } finally {
    closeSync(fd);
  }
  return { files: central.length, bytes: statSync(target).size };
}
