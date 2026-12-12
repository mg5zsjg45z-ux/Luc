import { tableToRows } from './finance-csv.util';
import { excelSerialToDate, XlsxError, xlsxToTable } from './finance-xlsx.util';

const enc = new TextEncoder();

/** Monta um zip mínimo (método 0 = sem compactação, ou 8 = deflate) só para teste. */
const makeZip = async (
  files: Record<string, string>,
  deflate = false,
): Promise<ArrayBuffer> => {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameB = enc.encode(name);
    const raw = enc.encode(text);
    let data = raw;
    if (deflate) {
      data = new Uint8Array(
        await new Response(
          new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw')),
        ).arrayBuffer(),
      );
    }
    const method = deflate ? 8 : 0;
    const local = new Uint8Array(30 + nameB.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameB.length, true);
    local.set(nameB, 30);
    const cen = new Uint8Array(46 + nameB.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameB.length, true);
    cv.setUint32(42, offset, true);
    cen.set(nameB, 46);
    parts.push(local, data);
    central.push(cen);
    offset += local.length + data.length;
  }
  const cenSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(10, central.length, true);
  ev.setUint32(12, cenSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of all) {
    out.set(p, o);
    o += p.length;
  }
  return out.buffer;
};

const str = (ref: string, idx: number): string => `<c r="${ref}" t="s"><v>${idx}</v></c>`;
const num = (ref: string, v: number): string => `<c r="${ref}"><v>${v}</v></c>`;
const inl = (ref: string, v: string): string =>
  `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
const SHEET = [
  '<?xml version="1.0"?><worksheet><sheetData>',
  `<row r="1">${str('A1', 0)}${str('B1', 1)}${str('C1', 2)}${str('D1', 3)}</row>`,
  `<row r="2">${num('A2', 46000)}${str('B2', 4)}${num('C2', 85.9)}${str('D2', 5)}</row>`,
  `<row r="3">${inl('A3', '05/12/2026')}${inl('B3', 'Salário')}${num('C3', 3500)}${str('D3', 6)}</row>`,
  '</sheetData></worksheet>',
].join('');
const SST = [
  '<?xml version="1.0"?><sst>',
  ...['Data', 'Descrição', 'Valor', 'Tipo', 'Mercado', 'Saída', 'Entrada'].map(
    (t) => `<si><t>${t}</t></si>`,
  ),
  '</sst>',
].join('');
const files: Record<string, string> = {};
files['xl/worksheets/sheet1.xml'] = SHEET;
files['xl/sharedStrings.xml'] = SST;

describe('finance-xlsx.util', () => {
  it('serial do Excel vira data', () => {
    expect(excelSerialToDate(46000)).toBe('2025-12-09');
  });

  for (const deflate of [false, true]) {
    it(`lê a primeira aba e alimenta o importador (${deflate ? 'deflate' : 'sem compactar'})`, async () => {
      const table = await xlsxToTable(await makeZip(files, deflate));
      expect(table[0]).toEqual(['Data', 'Descrição', 'Valor', 'Tipo']);
      expect(table[1]).toEqual(['2025-12-09', 'Mercado', '85,90', 'Saída']);
      const { rows, skipped } = tableToRows(table);
      expect(skipped).toBe(0);
      expect(rows.length).toBe(2);
      expect(rows[0].amountCents).toBe(8590);
      expect(rows[0].kind).toBe('out');
      expect(rows[1].kind).toBe('in');
      expect(rows[1].date).toBe('2026-12-05');
    });
  }

  it('arquivo que não é XLSX dá erro claro', async () => {
    let err: unknown;
    try {
      await xlsxToTable(
        enc.encode('isto não é um zip, é só texto comprido o bastante')
          .buffer as ArrayBuffer,
      );
    } catch (e) {
      err = e;
    }
    expect(err instanceof XlsxError).toBe(true);
  });

  it('zip sem aba dá erro', async () => {
    let err: unknown;
    try {
      await xlsxToTable(await makeZip(Object.fromEntries([['a.txt', 'x']])));
    } catch (e) {
      err = e;
    }
    expect(err instanceof XlsxError).toBe(true);
  });
});
