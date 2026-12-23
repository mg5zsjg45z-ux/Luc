'use strict';
// Regenerate the five built-in Plainspace Premium themes from the original.
const fs = require('node:fs');
const path = require('node:path');
const DIR = path.join(__dirname, '..', '..', 'src', 'assets', 'themes');
const variants = {
  'plainspace-ivory': {
    name: 'Ivory Atelier',
    light: [
      '#e8dfd2',
      '#f1e9dd',
      '#fffaf1',
      '#fffdf8',
      '#ffffff',
      '#29251e',
      '#655c50',
      '#18150f',
      '#d8cdbc',
      '#a16b36',
      '#4c7775',
    ],
    dark: [
      '#17130f',
      '#211c16',
      '#30291f',
      '#3b3328',
      '#493e31',
      '#f4ebda',
      '#bfb19b',
      '#fff8eb',
      '#574a39',
      '#e6b779',
      '#9bcac1',
    ],
    grid: 26,
  },
  'plainspace-linen': {
    name: 'Nordic Linen',
    light: [
      '#dce4e8',
      '#e9eef0',
      '#f8fafb',
      '#fcfdfd',
      '#ffffff',
      '#28343e',
      '#53646e',
      '#14232e',
      '#cbd5da',
      '#496a87',
      '#517d75',
    ],
    dark: [
      '#10191e',
      '#172329',
      '#233139',
      '#2d3d45',
      '#394b54',
      '#e4eef2',
      '#b1c4ce',
      '#f5fcff',
      '#465b64',
      '#a0c1de',
      '#9ed4c7',
    ],
    grid: 24,
  },
  'plainspace-botanical': {
    name: 'Botanical Paper',
    light: [
      '#dce5d9',
      '#e8eee3',
      '#f6faef',
      '#fbfdf6',
      '#ffffff',
      '#26362c',
      '#526650',
      '#15281c',
      '#cbd8c5',
      '#54764a',
      '#a06a38',
    ],
    dark: [
      '#101a14',
      '#17251b',
      '#253429',
      '#304337',
      '#3d5042',
      '#e4f0df',
      '#afc5ad',
      '#f7fff4',
      '#4b604b',
      '#a6ce96',
      '#e5bc88',
    ],
    grid: 28,
  },
  'plainspace-rosewood': {
    name: 'Rosewood',
    light: [
      '#eadcdf',
      '#f2e6e8',
      '#fff7f7',
      '#fffafa',
      '#ffffff',
      '#39292f',
      '#765961',
      '#291a20',
      '#decbd0',
      '#a34f67',
      '#6e677e',
    ],
    dark: [
      '#1b1217',
      '#261a21',
      '#35252e',
      '#44313b',
      '#533e49',
      '#f6e8ec',
      '#cdb2bc',
      '#fff4f7',
      '#624a55',
      '#efa5b8',
      '#c4b8df',
    ],
    grid: 24,
  },
  'plainspace-ink-gold': {
    name: 'Ink & Gold',
    light: [
      '#e2dfd6',
      '#efede6',
      '#fcfbf7',
      '#fffefa',
      '#ffffff',
      '#2d2d2c',
      '#60605a',
      '#191a1b',
      '#d3d0c6',
      '#8c692e',
      '#4e657b',
    ],
    dark: [
      '#141518',
      '#1d1f24',
      '#292c32',
      '#353841',
      '#42464f',
      '#eae8e0',
      '#b9b8b0',
      '#fffdf5',
      '#55565a',
      '#e4c279',
      '#a8c2da',
    ],
    grid: 26,
  },
};
function generate(src, v) {
  const [l0, l1, l2, l3, l4, li, lm, ls, lb, lp, la] = v.light;
  const [d0, d1, d2, d3, d4, di, dm, ds, db, dp, da] = v.dark;
  const rgb = (h) =>
    h
      .slice(1)
      .match(/../g)
      .map((c) => parseInt(c, 16));
  const mix = (a, b, w) =>
    '#' +
    rgb(a)
      .map((x, i) =>
        Math.round(x * (1 - w) + rgb(b)[i] * w)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  const lum = (h) =>
    rgb(h)
      .map((x) => {
        x /= 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      })
      .reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) =>
    (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const ramp = (base) =>
    [0.9, 0.78, 0.58, 0.38, 0.18, 0, -0.13, -0.25, -0.38, -0.5].map((w) =>
      mix(base, w >= 0 ? '#ffffff' : '#000000', Math.abs(w)),
    );
  const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];
  const palette = {
    light: { primary: ramp(lp), accent: ramp(la) },
    dark: { primary: ramp(dp), accent: ramp(da) },
  };
  const hexMap = {
    '#e4dcc8': l0,
    '#ece5d4': l1,
    '#faf6ef': l2,
    '#fffaf2': l3,
    '#fffdf8': l4,
    '#1f1c17': li,
    '#14110d': ls,
    '#6a6254': lm,
    '#8a8275': lm,
    '#d9d2c4': lb,
    '#c87154': lp,
    '#3f7473': la,
    '#141210': d0,
    '#1a1816': d1,
    '#2f2a23': d2,
    '#3a3329': d3,
    '#473f33': d4,
    '#f3eee2': di,
    '#b6ad9c': dm,
    '#5a5043': db,
    '#f0a07c': dp,
    '#8fc7c2': da,
    '#18221f': d0,
    '#352f27': d2,
    '#443c30': d3,
    '#1f1b17': d1,
    '#f1ece0': l1,
    '#eeeeee': di,
  };
  const channels = {
    '31, 28, 23': li,
    '255, 250, 242': l3,
    '243, 238, 226': di,
    '10, 9, 8': d0,
    '20, 18, 16': d0,
    '71, 63, 51': lm,
    '200, 113, 84': lp,
    '26, 24, 22': d1,
    '240, 160, 124': dp,
  };
  let css = src
    .replace(/#[a-f\d]{6}\b/gi, (h) => hexMap[h.toLowerCase()] ?? h)
    .replace(/rgba\((\d+, \d+, \d+), /g, (all, ch) =>
      channels[ch] ? `rgba(${rgb(channels[ch]).join(', ')}, ` : all,
    )
    .replace(/--ink-on-channel: 31, 28, 23;/, `--ink-on-channel: ${rgb(li).join(', ')};`)
    .replace(
      /--ink-on-channel: 243, 238, 226;/,
      `--ink-on-channel: ${rgb(di).join(', ')};`,
    )
    .replace(
      /(--palette-(primary|accent)-(contrast-)?(50|100|200|300|400|500|600|700|800|900): )#[\da-f]{6}( !important)?;/gi,
      (_, prefix, type, contrast, shade, important) => {
        const c =
          palette[important ? 'light' : 'dark'][type][shades.indexOf(Number(shade))];
        return (
          prefix +
          (contrast
            ? ratio(c, '#111111') > ratio(c, '#ffffff')
              ? '#111111'
              : '#ffffff'
            : c) +
          (important ?? '') +
          ';'
        );
      },
    )
    .replace('--paper-grid-size: 24px;', `--paper-grid-size: ${v.grid}px;`)
    .replace(
      /^\/\*\*[\s\S]*?\*\//,
      `/**\n * Plainspace Premium — ${v.name}, light and dark.\n * Generated from plainspace.css; retains the paper grid, hand-drawn rules,\n * serif headings, and flat task layout. Do not edit generated CSS directly.\n */`,
    )
    .replace(
      /(body\.isDarkTheme \{\n  --surface-0:[\s\S]*?--ink-strong: )#[a-f\d]{6};/i,
      (_, p) => p + ds + ';',
    );
  css += `
/* Premium paper finish: opaque, readable sheets with quiet depth. */
body,
body.isDarkTheme {
  --standard-note-bg: var(--surface-2);
  --standard-note-bg-hovered: var(--surface-3);
  --standard-note-fg: var(--ink);
  --sidenav-bg: var(--surface-1);
  --sidenav-bg-mobile: var(--surface-1);
  --right-panel-bg: var(--surface-2);
  --right-panel-bg-mobile: var(--surface-2);
  --input-bg: var(--surface-2);
  --input-border-color: var(--separator);
  --focus-ring: var(--palette-primary-500);
  --system-surface: var(--surface-1);
  --sidenav-item-active-bg: color-mix(in srgb, var(--palette-primary-500) 12%, var(--surface-2));
}
body :is(.mat-mdc-card, .mat-mdc-dialog-surface, .mat-mdc-menu-panel),
body notes-vault-page :is(.editor-box, .side) {
  background-color: var(--surface-2);
  border: 1px solid var(--separator);
  box-shadow: var(--card-shadow);
}
body notes-vault-page .item:hover {
  background-color: var(--surface-3);
}
body :is(button, a, task, planner-task):focus-visible {
  outline-color: var(--focus-ring);
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  html:not(.sp-reduce-motion) body :is(.mat-mdc-card, planner-task) {
    transition: box-shadow var(--transition-duration-s) ease, background-color var(--transition-duration-s) ease;
  }
  html:not(.sp-reduce-motion) body :is(.mat-mdc-card, planner-task):hover {
    box-shadow: var(--card-shadow), 0 0 0 1px color-mix(in srgb, var(--palette-primary-500) 28%, transparent);
  }
}
`;
  return css;
}
const src = fs.readFileSync(path.join(DIR, 'plainspace.css'), 'utf8');
for (const [id, v] of Object.entries(variants))
  fs.writeFileSync(path.join(DIR, id + '.css'), generate(src, v));
