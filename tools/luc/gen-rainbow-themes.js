'use strict';
// Gera variações do tema Rainbow em outras paletas a partir de rainbow.css.
// Uso: node tools/luc/gen-rainbow-themes.js
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', '..', 'src', 'assets', 'themes');
const src = fs.readFileSync(path.join(DIR, 'rainbow.css'), 'utf8');

const NEON_KEYS = [
  'violet',
  'blue',
  'cyan',
  'teal',
  'green',
  'yellow',
  'orange',
  'pink',
  'magenta',
];
const BASE_HUE = 260; // matiz do índigo original

const VARIANTS = {
  'rainbow-oceano': {
    label: 'Oceano',
    hue: 208,
    neon: [
      '#4da6ff',
      '#6b8cff',
      '#2fe0e6',
      '#2ee6c9',
      '#4af2c0',
      '#b6f0ff',
      '#7fd7ff',
      '#a78bfa',
      '#5ec8ff',
    ],
  },
  'rainbow-por-do-sol': {
    label: 'Pôr do Sol',
    hue: 345,
    neon: [
      '#ff7a59',
      '#ff5d8f',
      '#ffb454',
      '#ff9e7a',
      '#9be564',
      '#ffe08a',
      '#ff8a4c',
      '#ff4d8d',
      '#c94bd6',
    ],
  },
  'rainbow-floresta': {
    label: 'Floresta',
    hue: 160,
    neon: [
      '#5fd38a',
      '#3fb6a8',
      '#a3e635',
      '#34d399',
      '#4ade80',
      '#fde047',
      '#fb923c',
      '#f0a35e',
      '#86efac',
    ],
  },
  'rainbow-sakura': {
    label: 'Sakura (pastel)',
    hue: 322,
    neon: [
      '#f4a8d0',
      '#b9a8ff',
      '#9ee7f5',
      '#9af0d4',
      '#b6f2a8',
      '#fff09a',
      '#ffc49a',
      '#ff9ec0',
      '#e5a3ff',
    ],
  },
  'rainbow-eclipse': {
    label: 'Eclipse',
    hue: 225,
    neon: [
      '#8caaff',
      '#5687ff',
      '#d5e8ff',
      '#9ccbf9',
      '#70e6ba',
      '#f7dd9d',
      '#f7ac79',
      '#b29bff',
      '#d4c7ff',
    ],
    signature: true,
  },
  'rainbow-imperial': {
    label: 'Imperial',
    hue: 40,
    neon: [
      '#efc36a',
      '#bb9363',
      '#fff0ad',
      '#e2cea0',
      '#94d9aa',
      '#ffe08a',
      '#ff9d62',
      '#eab7d0',
      '#f6d28c',
    ],
    signature: true,
  },
  'rainbow-ametista': {
    label: 'Ametista',
    hue: 280,
    neon: [
      '#b88bff',
      '#8c92ff',
      '#e5b9ff',
      '#8de3f2',
      '#9ee8c9',
      '#ffe2a0',
      '#ffa5ab',
      '#ff83d7',
      '#dd8bff',
    ],
    signature: true,
  },
  'rainbow-rubi': {
    label: 'Rubi',
    hue: 355,
    neon: [
      '#ff6e91',
      '#df83b7',
      '#ffb8ad',
      '#f5a0ae',
      '#9de8bc',
      '#ffda99',
      '#ffa076',
      '#ff8ccf',
      '#ef8ddf',
    ],
    signature: true,
  },
  'rainbow-titanium': {
    label: 'Titanium',
    hue: 200,
    neon: [
      '#b9cadd',
      '#769bb8',
      '#d9f7ff',
      '#98cbd0',
      '#92d6b5',
      '#eddda6',
      '#d9b1a0',
      '#c9b4e8',
      '#b1c7e0',
    ],
    signature: true,
  },
};

const hexToHsl = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0,
    s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h =
      max === r
        ? (g - b) / d + (g < b ? 6 : 0)
        : max === g
          ? (b - r) / d + 2
          : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
};
const hslToRgb = (h, s, l) => {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
};
const toHex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
const rotate = (hex, shift) => {
  const [h, s, l] = hexToHsl(hex);
  return toHex(hslToRgb((h + shift + 360) % 360, s, l));
};

for (const [id, v] of Object.entries(VARIANTS)) {
  const shift = v.hue - BASE_HUE;
  let css = src;
  // 1) cores neon -> paleta da variação
  NEON_KEYS.forEach((k, i) => {
    css = css.replace(new RegExp(`(--neon-${k}:\\s*)#[0-9a-fA-F]{6}`), `$1${v.neon[i]}`);
  });
  // 2) fundos e textos índigo (matiz ~250-270) -> novo matiz
  const neonSet = new Set(v.neon.map((c) => c.toLowerCase()));
  css = css.replace(/#[0-9a-fA-F]{6}\b/g, (hex) => {
    if (neonSet.has(hex.toLowerCase())) return hex;
    const [h, s] = hexToHsl(hex);
    if (s < 0.08) return hex; // preto/branco/cinza ficam
    if (h < 235 || h > 285) return hex; // só índigo/violeta
    return rotate(hex, shift);
  });
  // 3) ink-on-channel (rgb do texto)
  const ink = rotate('#ece6ff', shift);
  const n = parseInt(ink.slice(1), 16);
  css = css.replace(
    /--ink-on-channel:\s*[\d, ]+;/,
    `--ink-on-channel: ${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255};`,
  );
  // 4) cabeçalho
  css = css.replace(
    /^\/\*\*[\s\S]*?\*\//,
    `/**\n * Rainbow ${v.label} — variação do tema Rainbow do Luc em outra paleta.\n * Gerado por tools/luc/gen-rainbow-themes.js a partir de rainbow.css.\n */`,
  );
  if (v.signature) {
    css +=
      '\n/* Signature: extend the original luminous material to the Caderno. */\nbody.isDarkTheme notes-vault-page :is(.editor-box, .pane-side) {\n  border-color: color-mix(in srgb, var(--neon-cyan) 35%, transparent);\n  background: var(--neon-pane-strong);\n  box-shadow: var(--pane-glow-cyan);\n}\nbody.isDarkTheme notes-vault-page .side {\n  background: var(--neon-pane-strong);\n  border-color: color-mix(in srgb, var(--neon-violet) 35%, transparent);\n  box-shadow: var(--pane-glow);\n}\nbody.isDarkTheme notes-vault-page .item:hover {\n  background-color: color-mix(in srgb, var(--neon-violet) 12%, transparent);\n}\nbody.isDarkTheme notes-vault-page .item:focus-visible {\n  outline: 2px solid var(--neon-cyan);\n  outline-offset: -2px;\n}\n\n/* Signature respects the selected app font instead of forcing cursive. */\nbody.isDarkTheme :is(h1, h2, h3),\nbody.isDarkTheme main-header .current-work-context-title {\n  font-family: var(--font-primary-stack);\n}\n\n/* Fixed attachment can be expensive on mobile Safari. */\n@media (hover: none) {\n  body.isDarkTheme .app-container {\n    background-attachment: scroll !important;\n  }\n}\n';
  }
  fs.writeFileSync(path.join(DIR, `${id}.css`), css);
  console.log('gerado', id);
}
