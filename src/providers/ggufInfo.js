const fs = require('fs');

const SIZES = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
const CHUNK = 4 * 1024 * 1024;

function readGgufInfo(filePath) {
  const fd = fs.openSync(filePath, 'r');
  let buffer = Buffer.alloc(0);
  let bufferStart = 0;
  let pos = 0;
  const need = (n) => {
    while (pos + n > bufferStart + buffer.length) {
      const more = Buffer.alloc(Math.max(CHUNK, n));
      const got = fs.readSync(fd, more, 0, more.length, bufferStart + buffer.length);
      if (!got) throw new Error('GGUF-Kopf ist unvollständig.');
      const keep = pos - bufferStart;
      buffer = Buffer.concat([buffer.subarray(keep), more.subarray(0, got)]);
      bufferStart = pos;
    }
    return pos - bufferStart;
  };
  const u32 = () => { const at = need(4); pos += 4; return buffer.readUInt32LE(at); };
  const u64 = () => { const at = need(8); pos += 8; return Number(buffer.readBigUInt64LE(at)); };
  const str = () => { const n = u64(); const at = need(n); pos += n; return buffer.toString('utf8', at, at + n); };
  const skip = (n) => { pos += n; };
  const num = (type) => {
    const at = need(SIZES[type]);
    pos += SIZES[type];
    if (type === 4) return buffer.readUInt32LE(at);
    if (type === 5) return buffer.readInt32LE(at);
    if (type === 10) return Number(buffer.readBigUInt64LE(at));
    if (type === 11) return Number(buffer.readBigInt64LE(at));
    return null;
  };
  try {
    const at = need(4);
    if (buffer.toString('latin1', at, at + 4) !== 'GGUF') throw new Error('Keine GGUF-Datei.');
    pos += 4;
    u32();
    u64();
    const kvCount = u64();
    const meta = {};
    for (let i = 0; i < kvCount; i++) {
      const key = str();
      const type = u32();
      if (type === 8) {
        const v = str();
        if (key === 'general.architecture' || key === 'general.name') meta[key] = v;
      } else if (type === 9) {
        const itemType = u32();
        const n = u64();
        if (itemType === 8) for (let k = 0; k < n; k++) str();
        else skip(SIZES[itemType] * n);
      } else {
        const v = num(type);
        if (v != null && /\.(block_count|context_length|expert_count)$/.test(key)) meta[key] = v;
      }
    }
    const arch = meta['general.architecture'] || '';
    return {
      architecture: arch,
      name: meta['general.name'] || '',
      totalLayers: meta[`${arch}.block_count`] ? meta[`${arch}.block_count`] + 1 : null,
      trainContext: meta[`${arch}.context_length`] || null,
      isMoe: !!meta[`${arch}.expert_count`],
      sizeBytes: fs.fstatSync(fd).size
    };
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { readGgufInfo };
