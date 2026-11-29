// Minimal streaming ZIP writer and a small ZIP reader, built on node:zlib only (no extra packages).
// Writer: sequential entries with data descriptors, so files are streamed and never held in memory.
// Reader: reads a whole archive from a Buffer. ZIP64 is not supported (archives must stay under 4 GB / 65,535 entries).
import fsSync from "node:fs";
import zlib from "node:zlib";
import { Transform, pipeline } from "node:stream";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  return table;
})();
function crc32Update(crc, buf) {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export const crc32 = buf => crc32Update(0, buf);

function dosDateTime(date) {
  const d = date instanceof Date && !isNaN(date) ? date : new Date();
  const year = Math.min(Math.max(d.getFullYear(), 1980), 2107);
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  };
}

const writeChunk = (out, chunk) => new Promise((resolve, reject) => {
  if (out.destroyed || out.writableEnded) return reject(new Error("Connection closed"));
  if (out.write(chunk)) return resolve();
  const cleanup = () => { out.off("drain", onDrain); out.off("close", onClose); out.off("error", onError); };
  const onDrain = () => { cleanup(); resolve(); };
  const onClose = () => { cleanup(); reject(new Error("Connection closed")); };
  const onError = error => { cleanup(); reject(error); };
  out.on("drain", onDrain); out.on("close", onClose); out.on("error", onError);
});

// Formats that are already compressed are stored as-is; everything else is deflated.
const STORE_EXT = /\.(png|jpe?g|webp|jxl|ai|psd)$/i;

export class ZipWriter {
  constructor(out) { this.out = out; this.offset = 0; this.entries = []; }
  async _write(chunk) { this.offset += chunk.length; await writeChunk(this.out, chunk); }
  _header(nameBuf, method, time, flags, crc, csize, usize) {
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(flags & 8 ? 20 : 10, 4); h.writeUInt16LE(flags | 0x0800, 6);
    h.writeUInt16LE(method, 8); h.writeUInt16LE(time.time, 10); h.writeUInt16LE(time.date, 12);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(csize, 18); h.writeUInt32LE(usize, 22);
    h.writeUInt16LE(nameBuf.length, 26); h.writeUInt16LE(0, 28);
    return Buffer.concat([h, nameBuf]);
  }
  async addDirectory(name, mtime) {
    const nameBuf = Buffer.from(name.replace(/\/*$/, "/"), "utf8"), time = dosDateTime(mtime), offset = this.offset;
    await this._write(this._header(nameBuf, 0, time, 0, 0, 0, 0));
    this.entries.push({ nameBuf, method: 0, time, crc: 0, csize: 0, usize: 0, offset, dir: true, flags: 0 });
  }
  async addBuffer(name, data, mtime) {
    const nameBuf = Buffer.from(name, "utf8"), time = dosDateTime(mtime), offset = this.offset;
    const crc = crc32(data), packed = zlib.deflateRawSync(data, { level: 6 });
    const method = packed.length < data.length ? 8 : 0, body = method === 8 ? packed : data;
    await this._write(this._header(nameBuf, method, time, 0, crc, body.length, data.length));
    await this._write(body);
    this.entries.push({ nameBuf, method, time, crc, csize: body.length, usize: data.length, offset, flags: 0 });
  }
  async addFile(name, filePath, mtime) {
    const nameBuf = Buffer.from(name, "utf8"), time = dosDateTime(mtime), offset = this.offset;
    const method = STORE_EXT.test(name) ? 0 : 8;
    await this._write(this._header(nameBuf, method, time, 8, 0, 0, 0));
    let crc = 0, usize = 0, csize = 0;
    const counter = new Transform({ transform(chunk, _enc, cb) { crc = crc32Update(crc, chunk); usize += chunk.length; cb(null, chunk); } });
    const stages = [fsSync.createReadStream(filePath), counter];
    if (method === 8) stages.push(zlib.createDeflateRaw({ level: 6 }));
    const packed = pipeline(...stages, () => {}); // errors surface through the async iteration below
    for await (const chunk of packed) { csize += chunk.length; await this._write(chunk); }
    if (csize > 0xffffffff || usize > 0xffffffff) throw new Error(`${name} is too large for a ZIP backup (4 GB limit).`);
    const d = Buffer.alloc(16);
    d.writeUInt32LE(0x08074b50, 0); d.writeUInt32LE(crc, 4); d.writeUInt32LE(csize, 8); d.writeUInt32LE(usize, 12);
    await this._write(d);
    this.entries.push({ nameBuf, method, time, crc, csize, usize, offset, flags: 8 });
  }
  async finish() {
    if (this.entries.length > 0xffff) throw new Error("Too many files for one ZIP backup (65,535 limit).");
    const start = this.offset;
    for (const e of this.entries) {
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(e.flags & 8 ? 20 : 10, 6); c.writeUInt16LE(e.flags | 0x0800, 8);
      c.writeUInt16LE(e.method, 10); c.writeUInt16LE(e.time.time, 12); c.writeUInt16LE(e.time.date, 14);
      c.writeUInt32LE(e.crc, 16); c.writeUInt32LE(e.csize, 20); c.writeUInt32LE(e.usize, 24);
      c.writeUInt16LE(e.nameBuf.length, 28); c.writeUInt32LE(e.dir ? 0x10 : 0, 38); c.writeUInt32LE(e.offset, 42);
      await this._write(Buffer.concat([c, e.nameBuf]));
    }
    const size = this.offset - start, end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(this.entries.length, 8); end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(size, 12); end.writeUInt32LE(start, 16);
    await this._write(end);
  }
}

// Reads every entry of a ZIP held in a Buffer. Returns [{ name, dir, read() }]; read() inflates and CRC-checks on demand.
export function readZip(buf, { maxEntryBytes = 256 * 1024 * 1024 } = {}) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This is not a valid ZIP file.");
  const count = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || pos === 0xffffffff) throw new Error("ZIP64 archives are not supported.");
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) throw new Error("The ZIP file is damaged.");
    const flags = buf.readUInt16LE(pos + 8), method = buf.readUInt16LE(pos + 10), crc = buf.readUInt32LE(pos + 16);
    const csize = buf.readUInt32LE(pos + 20), usize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28), extraLen = buf.readUInt16LE(pos + 30), commentLen = buf.readUInt16LE(pos + 32);
    const local = buf.readUInt32LE(pos + 42);
    const name = buf.toString(flags & 0x0800 ? "utf8" : "latin1", pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;
    entries.push({
      name, dir: name.endsWith("/"), size: usize,
      read() {
        if (flags & 1) throw new Error("Encrypted ZIP files are not supported.");
        if (usize > maxEntryBytes) throw new Error(`${name} is too large.`);
        if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error("The ZIP file is damaged.");
        const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
        const raw = buf.subarray(start, start + csize);
        let data;
        if (method === 0) data = Buffer.from(raw);
        else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(usize, 1) });
        else throw new Error(`Unsupported compression method in ${name}.`);
        if (data.length !== usize || crc32(data) !== crc) throw new Error(`${name} failed its integrity check.`);
        return data;
      }
    });
  }
  return entries;
}
