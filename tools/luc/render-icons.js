// Gera TODOS os ícones do Luc a partir de tools/luc/luc-icon*.svg e src/assets/icons/sp.svg
// (silhueta de uma cor): PNGs, macOS (icns/iconset), Windows Store, Android e iOS.
// Usa o Chromium do Playwright; o .icns usa o sharp que generate-mac-icon.js baixa em .tmp.
// Uso: CHROMIUM_PATH=/opt/pw-browsers/chromium node tools/luc/render-icons.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { generateMacIcon } = require('../generate-mac-icon');
const root = path.join(__dirname, '..', '..');
const rounded = fs.readFileSync(path.join(__dirname, 'luc-icon.svg'), 'utf8');
const square = fs.readFileSync(path.join(__dirname, 'luc-icon-square.svg'), 'utf8');
const mono = fs.readFileSync(path.join(root, 'src/assets/icons/sp.svg'), 'utf8');
const NAVY = '#10034F';
// Web/iPhone usam vinho de propósito, para não confundir com o app instalado (#140).
const WINE = '#4F031C';
const white = mono.replace('fill="currentColor"', 'fill="#FFFFFF"');
const inner = (svg) => svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
// Ícone redondo (Android): círculo com o desenho um pouco menor para não cortar.
const circle = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <circle cx="256" cy="256" r="256" fill="${NAVY}"/>
  <g transform="translate(256 256) scale(0.86) translate(-263 -254)">${inner(rounded).replace(/<rect x="16"[^>]*\/>/, '')}</g>
</svg>`;

const sizeOf = (f) => {
  const b = fs.readFileSync(f);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};
const list = (dir, filter) =>
  fs
    .readdirSync(path.join(root, dir))
    .filter(filter)
    .map((f) => `${dir}/${f}`);

// { rel, svg, scale: lado do desenho / menor lado da imagem, bg: cor de fundo opaca }
const targets = [];
const add = (rel, svg, scale = 1, bg) => targets.push({ rel, svg, scale, bg });
// Fração do menor lado ocupada pelo quadrado arredondado (ele tem 480 de 512).
const tile = (fraction) => (fraction * 512) / 480;

for (const rel of list('build/icons', (f) => f.endsWith('.png'))) {
  add(rel, path.basename(rel).startsWith('sq') ? square : rounded);
}
add('build/icon.png', rounded);
add('build/512x512.png', rounded);
add('electron/assets/icons/icon_256x256.png', rounded);

for (const n of [
  'favicon-16x16',
  'favicon-32x32',
  'favicon-192x192',
  'icon-72x72',
  'icon-96x96',
  'icon-128x128',
  'icon-144x144',
  'icon-192x192',
  'icon-512x512',
]) {
  add(`src/assets/icons/${n}.png`, rounded.replaceAll(NAVY, WINE));
}
add('src/assets/icons/apple-touch-icon.png', square.replaceAll(NAVY, WINE));
add('src/assets/icons/mstile-150x150.png', square.replaceAll(NAVY, WINE));

// Microsoft Store
for (const rel of list('build/appx', (f) => f.endsWith('.png'))) {
  const f = path.basename(rel);
  if (f.startsWith('BadgeLogo')) add(rel, white);
  else if (f.startsWith('LargeTile')) add(rel, rounded, tile(0.3));
  else if (f.startsWith('SmallTile')) add(rel, rounded, tile(0.55));
  else if (f.startsWith('SplashScreen')) add(rel, rounded, tile(0.36));
  else if (f.startsWith('Wide')) add(rel, rounded, tile(0.35));
  else if (f.startsWith('Square44') || f.startsWith('StoreLogo')) add(rel, rounded);
  else add(rel, square);
}

// Android
const RES = 'android/app/src/main/res';
for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
  add(`${RES}/mipmap-${d}/ic_launcher.png`, rounded, tile(0.8));
  add(`${RES}/mipmap-${d}/ic_launcher_round.png`, circle, 0.92);
}
for (const d of ['mdpi', 'xhdpi', 'xxhdpi']) {
  add(`${RES}/drawable-${d}/ic_stat_sp.png`, white, 0.72);
}
add('android/app/src/main/ic_launcher-playstore.png', square);

// iOS
const XCA = 'ios/App/App/Assets.xcassets';
add(`${XCA}/AppIcon.appiconset/AppIcon-512@2x.png`, square);
for (const rel of list(`${XCA}/Splash.imageset`, (f) => f.endsWith('.png'))) {
  add(rel, rounded, tile(0.12), rel.includes('dark') ? '#131314' : '#FFFFFF');
}

// Vetores do Android: converte os <rect>/<circle> do SVG em caminhos.
const attrs = (tag) =>
  Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const pathData = (name, a) => {
  if (name === 'circle') {
    const [cx, cy, r] = [a.cx, a.cy, a.r].map(Number);
    return `M${cx - r},${cy} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0 Z`;
  }
  const [x, y, w, h] = [a.x, a.y, a.width, a.height].map(Number);
  const r = Math.min(Number(a.rx || 0), w / 2, h / 2);
  return `M${x + r},${y} h${w - 2 * r} a${r},${r} 0 0,1 ${r},${r} v${h - 2 * r} a${r},${r} 0 0,1 ${-r},${r} h${-(w - 2 * r)} a${r},${r} 0 0,1 ${-r},${-r} v${-(h - 2 * r)} a${r},${r} 0 0,1 ${r},${-r} Z`;
};
const vectorPaths = (svg, color) => {
  let group = {};
  const out = [];
  for (const [, close, name, tag] of svg.matchAll(/<(\/?)(g|rect|circle)\b([^>]*)>/g)) {
    if (name === 'g') group = close ? {} : attrs(tag);
    else {
      const a = { ...group, ...attrs(tag) };
      if (name === 'rect' && a.width === '480') continue; // o fundo é outra camada
      const stroke =
        !color && a.stroke
          ? `\n        android:strokeColor="${a.stroke}"\n        android:strokeWidth="${a['stroke-width']}"`
          : '';
      out.push(
        `    <path\n        android:fillColor="${color || a.fill}"${stroke}\n        android:pathData="${pathData(name, a)}" />`,
      );
    }
  }
  return out.join('\n');
};
// size = tamanho do viewport/dp; scale/center colocam o desenho no meio.
const vector = (svg, { size, scale, color, tint }) =>
  `<?xml version="1.0" encoding="utf-8"?>
<!-- Gerado por tools/luc/render-icons.js. Não editar à mão. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${size}dp"
    android:height="${size}dp"
    android:viewportWidth="${size}"
    android:viewportHeight="${size}"${tint ? `\n    android:tint="${tint}"` : ''}>
  <group
      android:scaleX="${scale}"
      android:scaleY="${scale}"
      android:translateX="${+(size / 2 - 263 * scale).toFixed(3)}"
      android:translateY="${+(size / 2 - 254 * scale).toFixed(3)}">
${vectorPaths(svg, color)}
  </group>
</vector>
`;
const texts = {
  [`${RES}/drawable/ic_launcher_foreground.xml`]: vector(rounded, {
    size: 108,
    scale: 0.129,
  }),
  [`${RES}/drawable/ic_launcher_monochrome.xml`]: vector(mono, {
    size: 108,
    scale: 0.129,
    color: '#FFFFFF',
  }),
  // Mesmo tamanho do logo da tela de abertura web (112px, src/index.html).
  [`${RES}/drawable/ic_splash.xml`]: vector(mono, {
    size: 288,
    scale: 0.2857,
    color: '@color/splash_icon',
  }),
  [`${RES}/drawable-anydpi-v24/ic_stat_sp.xml`]: vector(mono, {
    size: 24,
    scale: 0.052,
    color: '#FFFFFF',
    tint: '#FFFFFF',
  }),
  'src/assets/icons/safari-pinned-tab.svg': mono.replace(
    'fill="currentColor"',
    'fill="#000000"',
  ),
  // macOS: mesmo desenho, com a margem e a sombra do padrão da Apple.
  'build/icon-mac.svg': `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#000000" flood-opacity="0.24"/>
    </filter>
  </defs>
  <rect x="101" y="101" width="822" height="822" rx="183" fill="${NAVY}" filter="url(#shadow)"/>
  <g transform="translate(73.6 73.6) scale(1.7125)">${inner(rounded).replace(/<rect x="16"[^>]*\/>/, '')}</g>
</svg>
`,
};

(async () => {
  for (const [rel, text] of Object.entries(texts)) {
    // git diff --check (CI) recusa espaço sobrando no fim das linhas.
    fs.writeFileSync(path.join(root, rel), text.replace(/[ \t]+$/gm, ''));
  }
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  for (const { rel, svg, scale, bg } of targets) {
    const file = path.join(root, rel);
    const [w, h] = sizeOf(file);
    const side = Math.min(w, h) * scale;
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const sized = svg.replace('<svg ', `<svg width="${side}" height="${side}" `);
    await page.setContent(
      `<html><body style="margin:0;width:${w}px;height:${h}px;display:flex;align-items:center;justify-content:center;background:${bg || 'transparent'}">${sized}</body></html>`,
    );
    await page.screenshot({
      path: file,
      omitBackground: !bg,
      clip: { x: 0, y: 0, width: w, height: h },
    });
    await page.close();
    console.log('ok', rel, w + 'x' + h);
  }
  await browser.close();
  await generateMacIcon();
})();
