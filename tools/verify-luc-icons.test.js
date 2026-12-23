'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join, basename } = require('node:path');
const { getConfig } = require('app-builder-lib/out/util/config/config');
const { convertIcon } = require('app-builder-lib/out/util/iconConverter');
const { assertLucIcon, asMac } = require('./luc/check-luc-icon');

// getConfig loga no stdout, que o `node --test` usa (ver verify-appx-config.test.js).
const builderUtilLog = require.resolve('builder-util/out/log', {
  paths: [require.resolve('app-builder-lib')],
});
require(builderUtilLog).log.stream = process.stderr;

const ROOT = join(__dirname, '..');

test('o instalador Linux usa o ícone do Luc', async () => {
  const config = await getConfig(ROOT, null, null);
  // Sem linux.icon o electron-builder cai no mac.icon (.icns).
  assert.equal(config.linux.icon, 'build/icons');
  // Mesma escolha de arquivos que o electron-builder faz para o .deb.
  const { icons } = await convertIcon({
    sources: [config.linux.icon],
    fallbackSources: [],
    roots: [join(ROOT, 'build'), ROOT],
    format: 'set',
    outDir: join(ROOT, '.tmp', 'icon-set'),
  });
  assert.ok(icons.length >= 8, 'faltam tamanhos de ícone');
  for (const { file, size } of icons) {
    assertLucIcon(readFileSync(file), size, basename(file));
  }
});

test('o build/icon.icns tem o ícone do Luc', () => {
  const icns = readFileSync(join(ROOT, 'build', 'icon.icns'));
  let checked = 0;
  for (let offset = 8; offset < icns.length; ) {
    const length = icns.readUInt32BE(offset + 4);
    assert.ok(length >= 8, 'icns corrompido');
    const data = icns.subarray(offset + 8, offset + length);
    // Os menores podem ser ARGB quando o iconutil recompila; os PNG bastam.
    if (data.toString('hex', 0, 4) === '89504e47') {
      assertLucIcon(data, data.readUInt32BE(16), `icns@${offset}`, asMac);
      checked++;
    }
    offset += length;
  }
  assert.ok(checked >= 6, `poucas imagens no icns: ${checked}`);
});
