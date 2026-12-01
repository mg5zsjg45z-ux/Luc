// Gera os ícones PNG do Luc a partir de tools/luc/luc-icon*.svg (usa o Chromium do Playwright).
// Uso: node tools/luc/render-icons.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const rounded = fs.readFileSync(path.join(__dirname, 'luc-icon.svg'), 'utf8');
const square = fs.readFileSync(path.join(__dirname, 'luc-icon-square.svg'), 'utf8');
const sizeOf = (f) => {
  const b = fs.readFileSync(f);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};
const targets = [
  ...fs
    .readdirSync(path.join(root, 'build/icons'))
    .filter((f) => f.endsWith('.png'))
    .map((f) => ['build/icons/' + f, f.startsWith('sq')]),
  ['build/icon.png', false],
  ['build/512x512.png', false],
  ['electron/assets/icons/icon_256x256.png', false],
  ...[
    'favicon-16x16',
    'favicon-32x32',
    'favicon-192x192',
    'icon-72x72',
    'icon-96x96',
    'icon-128x128',
    'icon-144x144',
    'icon-192x192',
    'icon-512x512',
  ].map((n) => [`src/assets/icons/${n}.png`, false]),
  ['src/assets/icons/apple-touch-icon.png', true],
  ['src/assets/icons/mstile-150x150.png', true],
];
(async () => {
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  for (const [rel, isSquare] of targets) {
    const file = path.join(root, rel);
    const [w, h] = sizeOf(file);
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const svg = (isSquare ? square : rounded).replace(
      '<svg ',
      `<svg width="${w}" height="${h}" `,
    );
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${svg}</body></html>`,
    );
    await page.screenshot({
      path: file,
      omitBackground: true,
      clip: { x: 0, y: 0, width: w, height: h },
    });
    await page.close();
    console.log('ok', rel, w + 'x' + h);
  }
  await browser.close();
})();
