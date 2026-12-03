const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

require('ts-node/register/transpile-only');

const { parseFeed, mergeNews } = require(path.resolve(__dirname, 'luc-news.ts'));

test('lê RSS 2.0 com CDATA e entidades', () => {
  const xml = `<rss><channel><item><title><![CDATA[Câmara aprova projeto &amp; segue ao Senado]]></title>
    <link>https://exemplo.com/a</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;
  const [i] = parseFeed(xml, 'Fonte');
  assert.equal(i.title, 'Câmara aprova projeto & segue ao Senado');
  assert.equal(i.link, 'https://exemplo.com/a');
  assert.ok(i.time > 0);
});

test('lê RDF e descarta títulos curtos e links não http', () => {
  const xml = `<rdf><item rdf:about="x"><title>JAMA</title><link>https://a.com/1</link></item>
    <item rdf:about="y"><title>Um estudo grande sobre cardiologia</title><link>https://a.com/2</link></item>
    <item><title>Título longo o bastante aqui</title><link>javascript:alert(1)</link></item></rdf>`;
  const items = parseFeed(xml, 'F');
  assert.equal(items.length, 1);
  assert.equal(items[0].link, 'https://a.com/2');
});

test('intercala as fontes e respeita o limite', () => {
  const mk = (s, n) =>
    Array.from({ length: n }, (_, k) => ({
      title: `${s}${k}`,
      link: 'https://x',
      source: s,
      time: 100 - k,
    }));
  const out = mergeNews([mk('A', 5), mk('B', 5)], 4);
  assert.deepEqual(
    out.map((x) => x.title),
    ['A0', 'B0', 'A1', 'B1'],
  );
});
