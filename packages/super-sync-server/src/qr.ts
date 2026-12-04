/**
 * Tiny QR code encoder (byte mode, error correction level L, versions 1-6, so up to
 * 134 bytes). Enough for an `otpauth://` link; avoids adding a dependency.
 */

interface VersionInfo {
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number;
  align: number[];
}

// Level L parameters by version (index = version).
const VERSIONS: Record<number, VersionInfo> = {
  1: { dataCodewords: 19, ecPerBlock: 7, blocks: 1, align: [] },
  2: { dataCodewords: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
  3: { dataCodewords: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
  4: { dataCodewords: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
  5: { dataCodewords: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
  6: { dataCodewords: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] },
};
const MAX_VERSION = 6;

// --- Reed-Solomon over GF(256), polynomial 0x11D ---

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

const gfMul = (a: number, b: number): number =>
  a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];

const rsGenerator = (degree: number): number[] => {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly; // highest degree first, leading coefficient 1
};

const rsRemainder = (data: number[], degree: number): number[] => {
  const gen = rsGenerator(degree);
  const rem = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.shift();
    rem.push(0);
    for (let i = 0; i < degree; i++) rem[i] ^= gfMul(gen[i + 1], factor);
  }
  return rem;
};

// --- Codewords ---

const buildCodewords = (bytes: Uint8Array, version: number): number[] => {
  const info = VERSIONS[version];
  const bits: number[] = [];
  const push = (value: number, len: number): void => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4); // byte mode
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  const capacityBits = info.dataCodewords * 8;
  push(0, Math.min(4, capacityBits - bits.length)); // terminator
  while (bits.length % 8 !== 0) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    data.push(bits.slice(i, i + 8).reduce((acc, bit) => (acc << 1) | bit, 0));
  }
  for (let pad = 0xec; data.length < info.dataCodewords; pad ^= 0xec ^ 0x11) {
    data.push(pad);
  }

  const blockSize = info.dataCodewords / info.blocks;
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  for (let b = 0; b < info.blocks; b++) {
    const block = data.slice(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(block);
    ecBlocks.push(rsRemainder(block, info.ecPerBlock));
  }
  const out: number[] = [];
  for (let i = 0; i < blockSize; i++) dataBlocks.forEach((blk) => out.push(blk[i]));
  for (let i = 0; i < info.ecPerBlock; i++) ecBlocks.forEach((blk) => out.push(blk[i]));
  return out;
};

// --- Matrix ---

const MASKS: Array<(x: number, y: number) => boolean> = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

const penalty = (m: boolean[][]): number => {
  const size = m.length;
  let score = 0;
  const lines: boolean[][] = [];
  for (let i = 0; i < size; i++) {
    lines.push(m[i]);
    lines.push(m.map((row) => row[i]));
  }
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    const str = line.map((b) => (b ? '1' : '0')).join('');
    for (const pat of ['10111010000', '00001011101']) {
      let from = str.indexOf(pat);
      while (from !== -1) {
        score += 40;
        from = str.indexOf(pat, from + 1);
      }
    }
  }
  let dark = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (m[y][x]) dark++;
      if (
        x < size - 1 &&
        y < size - 1 &&
        m[y][x] === m[y][x + 1] &&
        m[y][x] === m[y + 1][x] &&
        m[y][x] === m[y + 1][x + 1]
      ) {
        score += 3;
      }
    }
  }
  const total = size * size;
  score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
};

/** Returns the QR matrix (true = dark module). Throws if the text is too long. */
export const encodeQr = (text: string): boolean[][] => {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= MAX_VERSION && bytes.length > VERSIONS[version].dataCodewords - 2) {
    version++;
  }
  if (version > MAX_VERSION) throw new Error('Text too long for QR code');

  const size = 17 + 4 * version;
  const modules: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );
  const setFunc = (x: number, y: number, dark: boolean): void => {
    modules[y][x] = dark;
    isFunction[y][x] = true;
  };

  for (let i = 0; i < size; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }
  const finder = (cx: number, cy: number): void => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunc(x, y, dist !== 2 && dist !== 4);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  const align = VERSIONS[version].align;
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      const overlapsFinder =
        (i === 0 && j === 0) ||
        (i === 0 && j === align.length - 1) ||
        (i === align.length - 1 && j === 0);
      if (overlapsFinder) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          setFunc(
            align[i] + dx,
            align[j] + dy,
            Math.max(Math.abs(dx), Math.abs(dy)) !== 1,
          );
        }
      }
    }
  }
  // Format information cells: [x, y, bit index]. Values depend on the mask.
  const formatCells: Array<[number, number, number]> = [];
  for (let i = 0; i <= 5; i++) formatCells.push([8, i, i]);
  formatCells.push([8, 7, 6], [8, 8, 7], [7, 8, 8]);
  for (let i = 9; i < 15; i++) formatCells.push([14 - i, 8, i]);
  for (let i = 0; i < 8; i++) formatCells.push([size - 1 - i, 8, i]);
  for (let i = 8; i < 15; i++) formatCells.push([8, size - 15 + i, i]);
  const formatBits = (mask: number): number => {
    const data = (1 << 3) | mask; // level L = 01
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | rem) ^ 0x5412;
  };
  for (const [x, y] of formatCells) isFunction[y][x] = true;
  isFunction[size - 8][8] = true; // always-dark module
  modules[size - 8][8] = true;

  // Place data bits in the zigzag order.
  const codewords = buildCodewords(bytes, version);
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFunction[y][x] && bitIndex < codewords.length * 8) {
          modules[y][x] =
            ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
          bitIndex++;
        }
      }
    }
  }

  let best: boolean[][] | null = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.map((row) => row.slice());
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!isFunction[y][x] && MASKS[mask](x, y)) candidate[y][x] = !candidate[y][x];
      }
    }
    const bits = formatBits(mask);
    for (const [x, y, i] of formatCells) candidate[y][x] = ((bits >>> i) & 1) !== 0;
    const result = candidate;
    const score = penalty(result);
    if (score < bestScore) {
      bestScore = score;
      best = result;
    }
  }
  return best as boolean[][];
};

/** SVG markup (with a 4-module quiet zone) for the given text. */
export const qrToSvg = (text: string, pixelsPerModule = 6): string => {
  const matrix = encodeQr(text);
  const quiet = 4;
  const dim = matrix.length + quiet * 2;
  let path = '';
  matrix.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
    }),
  );
  const px = dim * pixelsPerModule;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" ` +
    `width="${px}" height="${px}" shape-rendering="crispEdges" role="img" ` +
    `aria-label="QR code"><rect width="${dim}" height="${dim}" fill="#fff"/>` +
    `<path d="${path}" fill="#000"/></svg>`
  );
};
