// Gera os ícones da bandeja do sistema (system tray) do Luc em electron/assets/icons/indicator.
// Uso: CHROMIUM_PATH=/opt/pw-browsers/chromium node tools/luc/render-tray-icons.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', '..', 'electron', 'assets', 'icons', 'indicator');

const NAVY = '#10034F';
const CREAM = '#FBF7EB';
const GREEN = '#81F7B7';

// dark = bandeja escura: ganha uma borda clara fina para o azul não sumir no fundo.
const svg = ({ dark, running, progress }) => {
  const border = dark ? `stroke="${CREAM}" stroke-opacity="0.55" stroke-width="2"` : '';
  const cross = `<rect x="21" y="9" width="6" height="31" rx="1.5" fill="${CREAM}"/>
    <rect x="14" y="16" width="20" height="6" rx="1.5" fill="${CREAM}"/>`;
  const ring =
    progress === undefined
      ? ''
      : `<path d="M24 3.5 H35 A9.5 9.5 0 0 1 44.5 13 V35 A9.5 9.5 0 0 1 35 44.5 H13 A9.5 9.5 0 0 1 3.5 35 V13 A9.5 9.5 0 0 1 13 3.5 Z"
      fill="none" stroke="${GREEN}" stroke-width="5" pathLength="100"
      stroke-dasharray="${Math.max(progress, 0.001) * 100} 100"/>`;
  const badge = running
    ? `<circle cx="36" cy="36" r="9" fill="${GREEN}" stroke="${NAVY}" stroke-width="3"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
    <rect x="2" y="2" width="44" height="44" rx="11" fill="${NAVY}" ${border}/>
    ${cross}${ring}${badge}</svg>`;
};

(async () => {
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  const jobs = [];
  for (const [suf, dark] of [['l', false], ['d', true]]) {
    for (const [name, running] of [['stopped', false], ['running', true]]) {
      jobs.push([`${name}-${suf}`, 24, svg({ dark, running })]);
    }
    for (let i = 0; i <= 15; i++) {
      jobs.push([`running-anim-${suf}/${i}`, 16, svg({ dark, progress: i / 15 })]);
    }
  }
  for (const [name, size, s] of jobs) {
    for (const [scale, tag] of [[1, ''], [2, '@2x']]) {
      const px = size * scale;
      const page = await browser.newPage({ viewport: { width: px, height: px } });
      await page.setContent(
        `<html><body style="margin:0;background:transparent"><div style="width:${px}px;height:${px}px">${s.replace('<svg ', `<svg width="${px}" height="${px}" `)}</div></body></html>`,
      );
      await page.screenshot({ path: path.join(out, name + tag + '.png'), omitBackground: true });
      await page.close();
    }
  }
  await browser.close();
  console.log('ok', jobs.length * 2, 'ícones');
})();
