// 小さなPNGの読取り（8bit、RGB・RGBA、interlaceなし。Playwrightのscreenshotの形）。依存なし。
import zlib from 'node:zlib';

export function decodePng(buf) {
  let off = 8;
  let width = 0; let height = 0; let colorType = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off); const type = buf.toString('ascii', off + 4, off + 8); const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); if (data[8] !== 8 || data[12] !== 0) throw new Error('unsupported png'); colorType = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (!bpp) throw new Error(`unsupported color type ${colorType}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0; const b = y ? px[(y - 1) * stride + x] : 0; const c = x >= bpp && y ? px[(y - 1) * stride + x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[y * stride + x] = v & 255;
    }
  }
  return {width, height, bpp, px};
}

// 2つの画像の同じ範囲（CSS px、deviceScaleFactor 1）の画素が同じか。範囲が画像の外へ出るときは違うとする。
export function regionEqual(a, b, clip) {
  const x0 = Math.floor(clip.x); const y0 = Math.floor(clip.y); const x1 = Math.ceil(clip.x + clip.width); const y1 = Math.ceil(clip.y + clip.height);
  for (const im of [a, b]) if (x1 > im.width || y1 > im.height) return false;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let k = 0; k < 3; k++) if (a.px[(y * a.width + x) * a.bpp + k] !== b.px[(y * b.width + x) * b.bpp + k]) return false;
  return true;
}
