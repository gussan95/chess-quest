import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const iconsDir = path.resolve(__dirname, '..', 'public', 'icons');
mkdirSync(iconsDir, { recursive: true });

// CRC32 テーブル
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const v0x = cx - ax;
  const v0y = cy - ay;
  const v1x = bx - ax;
  const v1y = by - ay;
  const v2x = px - ax;
  const v2y = py - ay;
  const dot00 = v0x * v0x + v0y * v0y;
  const dot01 = v0x * v1x + v0y * v1y;
  const dot02 = v0x * v2x + v0y * v2y;
  const dot11 = v1x * v1x + v1y * v1y;
  const dot12 = v1x * v2x + v1y * v2y;
  const invDenom = 1 / (dot00 * dot11 - dot01 * dot01);
  const u = (dot11 * dot02 - dot01 * dot12) * invDenom;
  const v = (dot00 * dot12 - dot01 * dot02) * invDenom;
  return u >= 0 && v >= 0 && u + v <= 1;
}

function renderChessIcon(size, safeScale = 1.0) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 正規化座標 [-0.5, 0.5]
      const nx = (x + 0.5) / size - 0.5;
      const ny = (y + 0.5) / size - 0.5;
      const sx = nx / safeScale + 0.5;
      const sy = ny / safeScale + 0.5;

      // 背景 (#0f1115)
      let r = 15;
      let g = 17;
      let b = 21;

      // 2x2 チェス盤背景
      if (sx >= 0.12 && sx <= 0.88 && sy >= 0.12 && sy <= 0.88) {
        const isDarkTile = (sx < 0.5) === (sy < 0.5);
        if (isDarkTile) {
          r = 44;
          g = 58;
          b = 36;
        } else {
          r = 28;
          g = 33;
          b = 43;
        }
      }

      // 中央のクラウンシルエット（台座＋3つの山＋頂点丸）
      const inBase = sx >= 0.25 && sx <= 0.75 && sy >= 0.67 && sy <= 0.75;
      const inBody =
        sx >= 0.28 &&
        sx <= 0.72 &&
        sy >= 0.52 &&
        sy <= 0.65;
      const inLeftPeak = pointInTriangle(sx, sy, 0.23, 0.38, 0.28, 0.63, 0.45, 0.55);
      const inCenterPeak = pointInTriangle(sx, sy, 0.5, 0.29, 0.34, 0.63, 0.66, 0.63);
      const inRightPeak = pointInTriangle(sx, sy, 0.77, 0.38, 0.55, 0.55, 0.72, 0.63);

      const dLeft = Math.hypot(sx - 0.23, sy - 0.34);
      const dMid = Math.hypot(sx - 0.5, sy - 0.25);
      const dRight = Math.hypot(sx - 0.77, sy - 0.34);
      const inGem = dLeft <= 0.042 || dMid <= 0.048 || dRight <= 0.042;

      if (inBase || inBody || inLeftPeak || inCenterPeak || inRightPeak || inGem) {
        r = 129;
        g = 182;
        b = 76;
        if (inBase) {
          r = 241;
          g = 245;
          b = 249;
        }
      }

      const idx = (y * size + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }
  return encodePng(size, size, rgba);
}

writeFileSync(path.join(iconsDir, 'icon-192.png'), renderChessIcon(192, 1.0));
writeFileSync(path.join(iconsDir, 'icon-512.png'), renderChessIcon(512, 1.0));
writeFileSync(path.join(iconsDir, 'icon-maskable-512.png'), renderChessIcon(512, 0.78));
console.log('Generated PWA PNG icons in public/icons/');
