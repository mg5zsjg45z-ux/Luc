const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
require('ts-node/register/transpile-only');

const {
  readRequestBody,
  writeJsonResponse,
  writeEmptyResponse,
} = require('./http-utils.ts');

const fakeRes = () => {
  const res = { status: null, headers: null, body: undefined };
  res.writeHead = (status, headers) => {
    res.status = status;
    res.headers = headers;
  };
  res.end = (body) => {
    res.body = body;
  };
  return res;
};

test('readRequestBody: junta os pedaços do corpo', async () => {
  const req = Readable.from([Buffer.from('ab'), 'cd']);
  const body = await readRequestBody(req, 100);
  assert.equal(body.toString(), 'abcd');
});

test('readRequestBody: corpo no limite passa e acima do limite é recusado', async () => {
  assert.equal(
    (await readRequestBody(Readable.from([Buffer.from('abcd')]), 4)).length,
    4,
  );
  assert.equal(
    await readRequestBody(Readable.from([Buffer.from('abc'), Buffer.from('de')]), 4),
    'TOO_LARGE',
  );
});

test('readRequestBody: corpo vazio devolve buffer vazio', async () => {
  assert.equal((await readRequestBody(Readable.from([]), 10)).length, 0);
});

test('writeJsonResponse: tamanho em bytes correto com acentos e cabeçalhos extras', () => {
  const res = fakeRes();
  writeJsonResponse(res, 201, { msg: 'ação' }, { 'X-Teste': '1' });
  assert.equal(res.status, 201);
  assert.equal(res.headers['Content-Type'], 'application/json; charset=utf-8');
  assert.equal(res.headers['Content-Length'], String(Buffer.byteLength(res.body)));
  assert.equal(res.headers['X-Teste'], '1');
  assert.deepEqual(JSON.parse(res.body), { msg: 'ação' });
});

test('writeEmptyResponse: só status e cabeçalhos', () => {
  const res = fakeRes();
  writeEmptyResponse(res, 401, { 'WWW-Authenticate': 'Bearer' });
  assert.equal(res.status, 401);
  assert.deepEqual(res.headers, { 'WWW-Authenticate': 'Bearer' });
  assert.equal(res.body, undefined);
});
