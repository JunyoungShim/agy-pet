import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PETS_DIR = path.join(ROOT, 'assets', 'pets');

// --- Minimal Zero-Dependency RGBA PNG Encoder ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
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
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- Pixel Canvas Helpers ---
function createSheet(frameCount, frameW = 32, frameH = 32) {
  const width = frameCount * frameW;
  const height = frameH;
  const rgba = Buffer.alloc(width * height * 4, 0);

  function setPx(frame, x, y, color) {
    if (!color || x < 0 || x >= frameW || y < 0 || y >= frameH) return;
    const gx = frame * frameW + Math.floor(x);
    const idx = (Math.floor(y) * width + gx) * 4;
    rgba[idx] = color[0];
    rgba[idx + 1] = color[1];
    rgba[idx + 2] = color[2];
    rgba[idx + 3] = color[3] ?? 255;
  }

  function fillRect(frame, x, y, w, h, color) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        setPx(frame, x + dx, y + dy, color);
      }
    }
  }

  function fillRoundedBox(frame, x, y, w, h, fill, border) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const isCorner =
          (dx === 0 || dx === w - 1) && (dy === 0 || dy === h - 1);
        if (isCorner) continue;
        const isEdge =
          dx === 0 ||
          dx === w - 1 ||
          dy === 0 ||
          dy === h - 1 ||
          ((dx === 1 || dx === w - 2) && (dy === 1 || dy === h - 2));
        setPx(frame, x + dx, y + dy, isEdge && border ? border : fill);
      }
    }
  }

  return { width, height, rgba, setPx, fillRect, fillRoundedBox };
}

const C = {
  outline: [28, 32, 44, 255],
  shadow: [0, 0, 0, 45],
  white: [248, 250, 252, 255],
  // Bot
  botBody: [71, 85, 105, 255],
  botLight: [148, 163, 184, 255],
  botScreen: [15, 23, 42, 255],
  cyan: [56, 189, 248, 255],
  amber: [251, 191, 36, 255],
  green: [74, 222, 128, 255],
  red: [248, 113, 113, 255],
  indigo: [129, 140, 248, 255],
  // Cat
  catFur: [245, 158, 11, 255],
  catLight: [253, 230, 138, 255],
  catDark: [180, 83, 9, 255],
  pink: [244, 114, 182, 255],
  // Slime
  slimeBlue: [59, 130, 246, 235],
  slimeBlueHi: [147, 197, 253, 245],
  slimeGreen: [34, 197, 94, 235],
  slimeGreenHi: [134, 239, 172, 245],
  slimeAmber: [245, 158, 11, 235],
  slimeAmberHi: [253, 224, 71, 245],
  slimeRed: [239, 68, 68, 235],
  slimeRedHi: [252, 165, 165, 245],
  slimePurple: [139, 92, 246, 220],
  slimePurpleHi: [196, 181, 253, 235],
};

// --- 1. Pixel Bot (Agy Bot) ---
function drawBotFrame(s, f, state) {
  const bob =
    state === 'working'
      ? f % 2 === 0 ? 0 : -1
      : state === 'needs_input'
        ? f % 2 === 0 ? -2 : 0
        : state === 'success'
          ? f === 1 ? -3 : f === 2 ? -2 : 0
          : state === 'idle'
            ? f >= 2 ? 1 : 0
            : 1;
  const shakeX = state === 'error' ? (f % 2 === 0 ? -1 : 1) : 0;

  // Shadow
  s.fillRect(f, 8, 28, 16, 2, C.shadow);

  const bx = 7 + shakeX;
  const by = 9 + bob;

  // Antenna
  const ledColor =
    state === 'needs_input'
      ? C.amber
      : state === 'error'
        ? C.red
        : state === 'success'
          ? C.green
          : state === 'sleeping'
            ? C.indigo
            : C.cyan;
  s.fillRect(f, bx + 8, by - 4, 2, 3, C.outline);
  s.fillRect(f, bx + 7, by - 6, 4, 2, ledColor);

  // Body
  s.fillRoundedBox(f, bx, by, 18, 15, C.botBody, C.outline);
  s.fillRect(f, bx + 2, by + 1, 14, 1, C.botLight);

  // Side ears
  s.fillRect(f, bx - 2, by + 5, 2, 5, C.outline);
  s.fillRect(f, bx + 18, by + 5, 2, 5, C.outline);

  // Screen
  s.fillRect(f, bx + 3, by + 3, 12, 8, C.botScreen);

  // Eyes / expression
  if (state === 'idle') {
    const blink = f === 3;
    if (blink) {
      s.fillRect(f, bx + 5, by + 6, 3, 1, C.cyan);
      s.fillRect(f, bx + 10, by + 6, 3, 1, C.cyan);
    } else {
      s.fillRect(f, bx + 5, by + 5, 2, 3, C.cyan);
      s.fillRect(f, bx + 11, by + 5, 2, 3, C.cyan);
    }
  } else if (state === 'working') {
    const shift = f % 3;
    s.fillRect(f, bx + 4 + shift, by + 5, 2, 2, C.cyan);
    s.fillRect(f, bx + 9 + shift, by + 5, 2, 2, C.cyan);
    s.fillRect(f, bx + 5, by + 9, 8, 1, C.botLight);
  } else if (state === 'needs_input') {
    // Big alert eyes + '!'
    s.fillRect(f, bx + 5, by + 5, 2, 3, C.amber);
    s.fillRect(f, bx + 11, by + 5, 2, 3, C.amber);
    s.fillRect(f, bx + 20, by - 5, 2, 4, C.amber);
    s.fillRect(f, bx + 20, by, 2, 2, C.amber);
  } else if (state === 'success') {
    // Happy ^ ^ eyes
    s.setPx(f, bx + 5, by + 6, C.green);
    s.setPx(f, bx + 6, by + 5, C.green);
    s.setPx(f, bx + 7, by + 6, C.green);
    s.setPx(f, bx + 10, by + 6, C.green);
    s.setPx(f, bx + 11, by + 5, C.green);
    s.setPx(f, bx + 12, by + 6, C.green);
  } else if (state === 'error') {
    // X eyes
    s.setPx(f, bx + 5, by + 5, C.red);
    s.setPx(f, bx + 7, by + 5, C.red);
    s.setPx(f, bx + 6, by + 6, C.red);
    s.setPx(f, bx + 5, by + 7, C.red);
    s.setPx(f, bx + 7, by + 7, C.red);
    s.setPx(f, bx + 10, by + 5, C.red);
    s.setPx(f, bx + 12, by + 5, C.red);
    s.setPx(f, bx + 11, by + 6, C.red);
    s.setPx(f, bx + 10, by + 7, C.red);
    s.setPx(f, bx + 12, by + 7, C.red);
  } else if (state === 'sleeping') {
    s.fillRect(f, bx + 5, by + 7, 3, 1, C.indigo);
    s.fillRect(f, bx + 10, by + 7, 3, 1, C.indigo);
    const zy = f % 2 === 0 ? by - 3 : by - 5;
    s.fillRect(f, bx + 19, zy, 3, 1, C.indigo);
    s.setPx(f, bx + 20, zy + 1, C.indigo);
    s.fillRect(f, bx + 19, zy + 2, 3, 1, C.indigo);
  }

  // Feet
  s.fillRect(f, bx + 3, by + 15, 4, 3, C.outline);
  s.fillRect(f, bx + 11, by + 15, 4, 3, C.outline);
}

// --- 2. Pixel Cat (Agy Cat) ---
function drawCatFrame(s, f, state) {
  const bob =
    state === 'working'
      ? f % 2 === 0 ? 0 : -1
      : state === 'needs_input'
        ? f % 2 === 0 ? -2 : 0
        : state === 'success'
          ? f === 1 ? -3 : 0
          : state === 'sleeping'
            ? 2
            : 0;
  const shakeX = state === 'error' ? (f % 2 === 0 ? -1 : 1) : 0;

  s.fillRect(f, 8, 28, 16, 2, C.shadow);

  const cx = 8 + shakeX;
  const cy = 11 + bob;

  // Ears
  s.fillRect(f, cx + 1, cy - 3, 3, 3, C.catFur);
  s.setPx(f, cx + 2, cy - 2, C.pink);
  s.fillRect(f, cx + 12, cy - 3, 3, 3, C.catFur);
  s.setPx(f, cx + 13, cy - 2, C.pink);

  // Head & body
  s.fillRoundedBox(f, cx, cy, 16, 14, C.catFur, C.outline);
  // Belly / muzzle patch
  s.fillRect(f, cx + 4, cy + 7, 8, 5, C.catLight);
  // Stripes
  s.fillRect(f, cx + 7, cy + 1, 2, 2, C.catDark);

  // Tail
  const tailY = state === 'sleeping' ? cy + 11 : cy + 9 - (f % 2);
  s.fillRect(f, cx + 16, tailY, 4, 2, C.catDark);

  // Eyes & nose
  s.setPx(f, cx + 7, cy + 8, C.pink);
  if (state === 'idle') {
    if (f === 3) {
      s.fillRect(f, cx + 4, cy + 5, 2, 1, C.outline);
      s.fillRect(f, cx + 10, cy + 5, 2, 1, C.outline);
    } else {
      s.fillRect(f, cx + 4, cy + 4, 2, 2, C.outline);
      s.fillRect(f, cx + 10, cy + 4, 2, 2, C.outline);
    }
  } else if (state === 'working') {
    s.fillRect(f, cx + 4, cy + 5, 2, 2, C.outline);
    s.fillRect(f, cx + 10, cy + 5, 2, 2, C.outline);
    // Paw typing
    const pawOffset = f % 2;
    s.fillRect(f, cx + 3, cy + 13 - pawOffset, 3, 2, C.white);
    s.fillRect(f, cx + 10, cy + 12 + pawOffset, 3, 2, C.white);
  } else if (state === 'needs_input') {
    s.fillRect(f, cx + 4, cy + 4, 2, 3, C.outline);
    s.fillRect(f, cx + 10, cy + 4, 2, 3, C.outline);
    s.fillRect(f, cx + 18, cy - 4, 2, 4, C.amber);
    s.fillRect(f, cx + 18, cy + 1, 2, 2, C.amber);
  } else if (state === 'success') {
    s.setPx(f, cx + 4, cy + 5, C.outline);
    s.setPx(f, cx + 5, cy + 4, C.outline);
    s.setPx(f, cx + 10, cy + 4, C.outline);
    s.setPx(f, cx + 11, cy + 5, C.outline);
  } else if (state === 'error') {
    s.setPx(f, cx + 4, cy + 4, C.red);
    s.setPx(f, cx + 5, cy + 5, C.red);
    s.setPx(f, cx + 10, cy + 4, C.red);
    s.setPx(f, cx + 11, cy + 5, C.red);
  } else if (state === 'sleeping') {
    s.fillRect(f, cx + 4, cy + 6, 2, 1, C.outline);
    s.fillRect(f, cx + 10, cy + 6, 2, 1, C.outline);
    const zy = f % 2 === 0 ? cy - 2 : cy - 4;
    s.fillRect(f, cx + 17, zy, 3, 1, C.indigo);
    s.setPx(f, cx + 18, zy + 1, C.indigo);
    s.fillRect(f, cx + 17, zy + 2, 3, 1, C.indigo);
  }
}

// --- 3. Pixel Slime (Agy Slime) ---
function drawSlimeFrame(s, f, state) {
  const palette =
    state === 'needs_input'
      ? [C.slimeAmber, C.slimeAmberHi]
      : state === 'error'
        ? [C.slimeRed, C.slimeRedHi]
        : state === 'success'
          ? [C.slimeGreen, C.slimeGreenHi]
          : state === 'sleeping'
            ? [C.slimePurple, C.slimePurpleHi]
            : [C.slimeBlue, C.slimeBlueHi];

  const [fill, hi] = palette;
  const squash =
    state === 'working' || state === 'success'
      ? f % 2 === 0 ? 0 : -2
      : state === 'needs_input'
        ? f % 2 === 0 ? -2 : 0
        : 0;
  const shakeX = state === 'error' ? (f % 2 === 0 ? -1 : 1) : 0;

  s.fillRect(f, 7, 28, 18, 2, C.shadow);

  const sx = 6 + shakeX;
  const sy = 12 + squash;
  const h = 15 - squash;

  s.fillRoundedBox(f, sx, sy, 20, h, fill, C.outline);
  // Highlight blob
  s.fillRect(f, sx + 4, sy + 3, 4, 2, hi);
  s.fillRect(f, sx + 3, sy + 5, 2, 2, hi);

  // Eyes
  if (state === 'sleeping') {
    s.fillRect(f, sx + 6, sy + 8, 3, 1, C.outline);
    s.fillRect(f, sx + 12, sy + 8, 3, 1, C.outline);
    const zy = f % 2 === 0 ? sy - 2 : sy - 4;
    s.fillRect(f, sx + 20, zy, 3, 1, C.indigo);
    s.setPx(f, sx + 21, zy + 1, C.indigo);
    s.fillRect(f, sx + 20, zy + 2, 3, 1, C.indigo);
  } else if (state === 'error') {
    s.setPx(f, sx + 6, sy + 7, C.white);
    s.setPx(f, sx + 8, sy + 7, C.white);
    s.setPx(f, sx + 7, sy + 8, C.white);
    s.setPx(f, sx + 6, sy + 9, C.white);
    s.setPx(f, sx + 8, sy + 9, C.white);
    s.setPx(f, sx + 12, sy + 7, C.white);
    s.setPx(f, sx + 14, sy + 7, C.white);
    s.setPx(f, sx + 13, sy + 8, C.white);
    s.setPx(f, sx + 12, sy + 9, C.white);
    s.setPx(f, sx + 14, sy + 9, C.white);
  } else {
    const blink = state === 'idle' && f === 3;
    if (blink) {
      s.fillRect(f, sx + 6, sy + 8, 2, 1, C.outline);
      s.fillRect(f, sx + 12, sy + 8, 2, 1, C.outline);
    } else {
      s.fillRect(f, sx + 6, sy + 7, 2, 3, C.outline);
      s.fillRect(f, sx + 12, sy + 7, 2, 3, C.outline);
      s.setPx(f, sx + 6, sy + 7, C.white);
      s.setPx(f, sx + 12, sy + 7, C.white);
    }
    if (state === 'needs_input') {
      s.fillRect(f, sx + 21, sy - 4, 2, 4, C.amber);
      s.fillRect(f, sx + 21, sy + 1, 2, 2, C.amber);
    }
  }
}

// --- 4. Flagship Pet: Agy Arch (matches assets/logo.svg) ---
const ARCH_PALETTE = {
  h: [120, 174, 255, 255], // #78AEFF highlight
  b: [79, 143, 247, 255],  // #4F8FF7 body
  d: [47, 95, 196, 255],   // #2F5FC4 shade
  e: [15, 23, 42, 255],    // #0F172A eyes
};

// Exact 16x16 logo rows (scaled 2x onto 32x32 grid)
const ARCH_BASE_ROWS = [
  '................',
  '................',
  '......hhhh......',
  '.....hbbbbh.....',
  '....hbbbbbbh....',
  '....bbebbebb....',
  '...bbbebbebbb...',
  '...bbbbbbbbbb...',
  '..bbbbddddbbbb..',
  '..bbbdd..ddbbb..',
  '..bbb......bbb..',
  '.bbb........bbb.',
  '.ddd........ddd.',
  '................',
  '................',
  '................',
];

function drawArchFrame(s, f, state) {
  let ox = 0;
  let oy = 0;
  let eyeDx = 0;
  let eyeDy = 0;
  let eyeMode = 'normal';
  let legShift = 0;

  if (state === 'idle') {
    oy = f === 1 || f === 2 ? -1 : 0;
    if (f === 3) eyeMode = 'blink';
  } else if (state === 'walk_left') {
    ox = f % 2 === 0 ? -1 : -2;
    oy = f % 2 === 0 ? 0 : -1;
    eyeDx = -1;
    legShift = f % 2 === 0 ? -1 : 1;
  } else if (state === 'walk_right') {
    ox = f % 2 === 0 ? 1 : 2;
    oy = f % 2 === 0 ? 0 : -1;
    eyeDx = 1;
    legShift = f % 2 === 0 ? 1 : -1;
  } else if (state === 'drag') {
    oy = f % 2 === 0 ? -2 : -1;
    eyeMode = 'wide';
    legShift = f % 2 === 0 ? -2 : 2;
  } else if (state === 'success') {
    oy = f === 1 ? -3 : f === 2 ? -2 : 0;
    eyeMode = 'happy';
  } else if (state === 'look') {
    // 0: center, 1: far-left, 2: up-left, 3: slight-left, 4: slight-right, 5: far-right
    const gaze = [
      [0, 0],
      [-2, 0],
      [-1, -1],
      [-1, 0],
      [1, 0],
      [2, 0],
    ][f % 6];
    eyeDx = gaze[0];
    eyeDy = gaze[1];
  } else if (state === 'working') {
    oy = f % 2 === 0 ? 0 : -1;
    eyeDy = 1;
  } else if (state === 'needs_input') {
    oy = f % 2 === 0 ? -2 : 0;
    eyeMode = 'wide';
  } else if (state === 'error') {
    ox = f % 2 === 0 ? -1 : 1;
    eyeMode = 'error';
  } else if (state === 'sleeping') {
    oy = f % 2 === 0 ? 2 : 3;
    eyeMode = 'blink';
  }

  // Soft ground shadow (kept small for floating feel)
  const shadowW = oy < -1 ? 14 : oy > 1 ? 20 : 16;
  const shadowX = Math.floor((32 - shadowW) / 2) + (state === 'walk_left' ? -1 : state === 'walk_right' ? 1 : 0);
  if (state !== 'drag') {
    s.fillRect(f, shadowX, 28, shadowW, 2, C.shadow);
  }

  // Draw body (skipping base eye pixels so we can place dynamic eyes cleanly)
  for (let y = 0; y < 16; y++) {
    const row = ARCH_BASE_ROWS[y];
    for (let x = 0; x < 16; x++) {
      let ch = row[x];
      if (ch === '.') continue;
      if (ch === 'e') ch = 'b';
      const color = ARCH_PALETTE[ch];
      if (!color) continue;

      let px = x * 2 + ox;
      let py = y * 2 + oy;

      // Subtle alternating leg offset for walk & drag
      if (y >= 11 && legShift !== 0) {
        const isLeftLeg = x < 8;
        if (state === 'drag') {
          py += isLeftLeg ? (legShift > 0 ? 1 : -1) : (legShift > 0 ? -1 : 1);
          px += isLeftLeg ? (legShift > 0 ? -1 : 1) : (legShift > 0 ? 1 : -1);
        } else {
          px += isLeftLeg ? legShift : -legShift;
        }
      }

      // Slight squat on sleeping
      if (state === 'sleeping' && y < 6) {
        py += 1;
      }

      s.fillRect(f, px, py, 2, 2, color);
    }
  }

  // Eyes (base centers at x=12 and x=18, y=10..13)
  const lx = 12 + ox + eyeDx;
  const rx = 18 + ox + eyeDx;
  const ey = 10 + oy + eyeDy + (state === 'sleeping' ? 1 : 0);

  if (eyeMode === 'blink') {
    s.fillRect(f, lx, ey + 2, 2, 1, ARCH_PALETTE.e);
    s.fillRect(f, rx, ey + 2, 2, 1, ARCH_PALETTE.e);
  } else if (eyeMode === 'wide') {
    s.fillRect(f, lx, ey - 1, 2, 4, ARCH_PALETTE.e);
    s.fillRect(f, rx, ey - 1, 2, 4, ARCH_PALETTE.e);
    s.setPx(f, lx, ey - 1, C.white);
    s.setPx(f, rx, ey - 1, C.white);
  } else if (eyeMode === 'happy') {
    s.fillRect(f, lx - 1, ey + 1, 1, 1, ARCH_PALETTE.e);
    s.fillRect(f, lx, ey, 2, 1, ARCH_PALETTE.e);
    s.fillRect(f, lx + 2, ey + 1, 1, 1, ARCH_PALETTE.e);
    s.fillRect(f, rx - 1, ey + 1, 1, 1, ARCH_PALETTE.e);
    s.fillRect(f, rx, ey, 2, 1, ARCH_PALETTE.e);
    s.fillRect(f, rx + 2, ey + 1, 1, 1, ARCH_PALETTE.e);
  } else if (eyeMode === 'error') {
    s.setPx(f, lx, ey, ARCH_PALETTE.e);
    s.setPx(f, lx + 2, ey, ARCH_PALETTE.e);
    s.setPx(f, lx + 1, ey + 1, ARCH_PALETTE.e);
    s.setPx(f, lx, ey + 2, ARCH_PALETTE.e);
    s.setPx(f, lx + 2, ey + 2, ARCH_PALETTE.e);
    s.setPx(f, rx, ey, ARCH_PALETTE.e);
    s.setPx(f, rx + 2, ey, ARCH_PALETTE.e);
    s.setPx(f, rx + 1, ey + 1, ARCH_PALETTE.e);
    s.setPx(f, rx, ey + 2, ARCH_PALETTE.e);
    s.setPx(f, rx + 2, ey + 2, ARCH_PALETTE.e);
  } else {
    s.fillRect(f, lx, ey, 2, 4, ARCH_PALETTE.e);
    s.fillRect(f, rx, ey, 2, 4, ARCH_PALETTE.e);
  }

  // Minimal state accent pixels
  if (state === 'working') {
    const sy = f % 2 === 0 ? 3 : 2;
    s.fillRect(f, 24, sy, 2, 2, C.cyan);
    s.fillRect(f, 27, sy + 2, 1, 1, C.cyan);
  } else if (state === 'success') {
    const sy = f % 2 === 0 ? 2 : 1;
    s.fillRect(f, 25, sy + 1, 3, 1, C.green);
    s.fillRect(f, 26, sy, 1, 3, C.green);
  } else if (state === 'needs_input') {
    const ay = f % 2 === 0 ? 1 : 0;
    s.fillRect(f, 26, ay, 2, 4, C.amber);
    s.fillRect(f, 26, ay + 5, 2, 2, C.amber);
  } else if (state === 'error') {
    s.fillRect(f, 26, 2, 2, 4, C.red);
    s.fillRect(f, 26, 7, 2, 2, C.red);
  } else if (state === 'sleeping') {
    const zy = f % 2 === 0 ? 4 : 2;
    s.fillRect(f, 24, zy, 3, 1, C.indigo);
    s.setPx(f, 25, zy + 1, C.indigo);
    s.fillRect(f, 24, zy + 2, 3, 1, C.indigo);
  }
}

const ARCH_STATES = {
  idle: { frames: 4, fps: 3 },
  walk_left: { frames: 4, fps: 6 },
  walk_right: { frames: 4, fps: 6 },
  drag: { frames: 4, fps: 8 },
  success: { frames: 4, fps: 6 },
  look: { frames: 6, fps: 4 },
  working: { frames: 4, fps: 6 },
  needs_input: { frames: 4, fps: 6 },
  error: { frames: 4, fps: 6 },
  sleeping: { frames: 4, fps: 2 },
};

const TEMPLATE_ROW_ORDER = [
  'idle',
  'walk_left',
  'walk_right',
  'drag',
  'success',
  'look',
  'working',
  'needs_input',
  'sleeping',
];

function generateAgyArchAndTemplate() {
  const petDir = path.join(PETS_DIR, 'agy-arch');
  fs.mkdirSync(petDir, { recursive: true });

  const manifestStates = {};
  const stateSheets = {};

  for (const [stateName, cfg] of Object.entries(ARCH_STATES)) {
    const sheet = createSheet(cfg.frames, 32, 32);
    for (let f = 0; f < cfg.frames; f++) {
      drawArchFrame(sheet, f, stateName);
    }
    stateSheets[stateName] = { sheet, frames: cfg.frames };
    const filename = `${stateName}.png`;
    fs.writeFileSync(
      path.join(petDir, filename),
      encodePng(sheet.width, sheet.height, sheet.rgba)
    );
    manifestStates[stateName] = {
      sprite: filename,
      frames: cfg.frames,
      fps: cfg.fps,
    };
  }

  const manifest = {
    id: 'agy-arch',
    name: 'Agy Arch',
    mode: 'spritesheet',
    frameWidth: 32,
    frameHeight: 32,
    states: manifestStates,
    idleMotions: ['idle', 'walk_left', 'walk_right', 'success'],
  };
  fs.writeFileSync(
    path.join(petDir, 'pet.json'),
    JSON.stringify(manifest, null, 2) + '\n'
  );
  console.log(`Generated agy-arch (${Object.keys(ARCH_STATES).length} states)`);

  // Build combined 9-row reference template PNG (2x nearest-neighbor = 64x64 per frame, 16px gaps)
  const scale = 2;
  const fw = 32 * scale;
  const fh = 32 * scale;
  const gapX = 16;
  const gapY = 16;
  const pad = 16;
  const maxFrames = Math.max(...TEMPLATE_ROW_ORDER.map((k) => stateSheets[k].frames));
  const outW = pad * 2 + maxFrames * fw + (maxFrames - 1) * gapX;
  const outH = pad * 2 + TEMPLATE_ROW_ORDER.length * fh + (TEMPLATE_ROW_ORDER.length - 1) * gapY;
  const outRgba = Buffer.alloc(outW * outH * 4, 0);

  for (let r = 0; r < TEMPLATE_ROW_ORDER.length; r++) {
    const { sheet, frames } = stateSheets[TEMPLATE_ROW_ORDER[r]];
    const dstRowY = pad + r * (fh + gapY);
    for (let f = 0; f < frames; f++) {
      const dstFrameX = pad + f * (fw + gapX);
      for (let sy = 0; sy < 32; sy++) {
        for (let sx = 0; sx < 32; sx++) {
          const srcIdx = (sy * sheet.width + (f * 32 + sx)) * 4;
          const a = sheet.rgba[srcIdx + 3];
          if (a === 0) continue;
          const cr = sheet.rgba[srcIdx];
          const cg = sheet.rgba[srcIdx + 1];
          const cb = sheet.rgba[srcIdx + 2];
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              const dstIdx = ((dstRowY + sy * scale + dy) * outW + (dstFrameX + sx * scale + dx)) * 4;
              outRgba[dstIdx] = cr;
              outRgba[dstIdx + 1] = cg;
              outRgba[dstIdx + 2] = cb;
              outRgba[dstIdx + 3] = a;
            }
          }
        }
      }
    }
  }

  const tplDir = path.join(ROOT, 'assets', 'templates');
  fs.mkdirSync(tplDir, { recursive: true });
  const tplPath = path.join(tplDir, 'agy-arch-template.png');
  fs.writeFileSync(tplPath, encodePng(outW, outH, outRgba));
  console.log(`Generated assets/templates/agy-arch-template.png (${outW}x${outH}, 9 rows)`);
}

const STATES = {
  idle: { frames: 4, fps: 2 },
  working: { frames: 4, fps: 6 },
  needs_input: { frames: 4, fps: 6 },
  success: { frames: 4, fps: 5 },
  error: { frames: 2, fps: 4 },
  sleeping: { frames: 2, fps: 1 },
};

const PETS = [
  { id: 'pixel-bot', name: 'Agy Bot', draw: drawBotFrame },
  { id: 'pixel-cat', name: 'Agy Cat', draw: drawCatFrame },
  { id: 'pixel-slime', name: 'Agy Slime', draw: drawSlimeFrame },
];

for (const pet of PETS) {
  const petDir = path.join(PETS_DIR, pet.id);
  fs.mkdirSync(petDir, { recursive: true });

  const manifestStates = {};
  for (const [stateName, cfg] of Object.entries(STATES)) {
    const sheet = createSheet(cfg.frames, 32, 32);
    for (let f = 0; f < cfg.frames; f++) {
      pet.draw(sheet, f, stateName);
    }
    const filename = `${stateName}.png`;
    fs.writeFileSync(
      path.join(petDir, filename),
      encodePng(sheet.width, sheet.height, sheet.rgba)
    );
    manifestStates[stateName] = {
      sprite: filename,
      frames: cfg.frames,
      fps: cfg.fps,
    };
  }

  const manifest = {
    id: pet.id,
    name: pet.name,
    mode: 'spritesheet',
    frameWidth: 32,
    frameHeight: 32,
    states: manifestStates,
  };
  fs.writeFileSync(
    path.join(petDir, 'pet.json'),
    JSON.stringify(manifest, null, 2) + '\n'
  );
  console.log(`Generated ${pet.id} (${Object.keys(STATES).length} states)`);
}

generateAgyArchAndTemplate();
