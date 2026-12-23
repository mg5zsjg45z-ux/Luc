'use strict';
// Confere se um PNG é o ícone do Luc (fundo azul-marinho, cruz creme, halter verde)
// e não o desenho antigo. Usado no teste do projeto e na conferência do .deb.
const assert = require('node:assert/strict');
const { decodePng } = require('../verify-mac-icon');

const NAVY = [16, 3, 79];
const CREAM = [251, 247, 235];
const GREEN = [129, 247, 183];

// Coordenadas no desenho de tools/luc/luc-icon.svg (512x512).
const asPng = (x, y) => [x / 512, y / 512];
// build/icon-mac.svg: mesmo desenho dentro da margem padrão do macOS.
const asMac = (x, y) => [(73.6 + x * 1.7125) / 1024, (73.6 + y * 1.7125) / 1024];

const assertLucIcon = (buffer, size, source, map = asPng) => {
  const { pixels } = decodePng(buffer, size, source, false);
  const check = (x, y, expected, part) => {
    const [fx, fy] = map(x, y);
    const offset = (Math.floor(fy * size) * size + Math.floor(fx * size)) * 4;
    const actual = [...pixels.subarray(offset, offset + 4)];
    assert.ok(
      actual[3] > 240 && expected.every((v, i) => Math.abs(actual[i] - v) <= 16),
      `${source}: não é o ícone do Luc (${part}: rgba ${actual}, esperado ${expected})`,
    );
  };
  // O fundo vale para todos os tamanhos (o antigo era azul claro).
  check(60, 256, NAVY, 'fundo');
  // Abaixo de 64px os detalhes se misturam com o fundo.
  if (size >= 64) {
    check(256, 180, CREAM, 'cruz');
    check(360, 381, GREEN, 'halter');
    check(112, 390, CREAM, 'família');
  }
};

module.exports = { assertLucIcon, asMac };
