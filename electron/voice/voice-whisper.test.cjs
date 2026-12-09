const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
require('ts-node/register/transpile-only');

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return { app: { getPath: () => '/tmp' } };
  return originalLoad.call(this, request, parent, isMain);
};
const { cleanWhisperOutput } = require('./voice-whisper.ts');
Module._load = originalLoad;

test('joins lines and collapses whitespace', () => {
  assert.equal(cleanWhisperOutput(' Ligar para o Lucas.\n amanhã  às 8 \n'), 'Ligar para o Lucas. amanhã às 8');
});

test('drops non-speech markers whisper prints for silence', () => {
  for (const t of ['[BLANK_AUDIO]', '(música)', '[Música]', '*silêncio*', '']) {
    assert.equal(cleanWhisperOutput(t), '', t);
  }
});

test('keeps real sentences that merely start with a bracket', () => {
  assert.equal(
    cleanWhisperOutput('(tarefa) comprar leite e pão no mercado hoje'),
    '(tarefa) comprar leite e pão no mercado hoje',
  );
});
