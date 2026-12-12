/**
 * Leitor mínimo de planilha XLSX (só leitura, só texto/número da primeira aba).
 * XLSX é um zip de XMLs; usamos só APIs do navegador (DecompressionStream e DOMParser).
 * Nada é executado: macros e fórmulas são ignoradas, só o valor já calculado é lido.
 */

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ENTRY_BYTES = 30 * 1024 * 1024;
const MAX_ENTRIES = 2000;
const MAX_ROWS = 5000;
const MAX_COLS = 50;

export class XlsxError extends Error {}

const u16 = (d: DataView, o: number): number => d.getUint16(o, true);
const u32 = (d: DataView, o: number): number => d.getUint32(o, true);

interface ZipEntry {
  name: string;
  method: number;
  compSize: number;
  size: number;
  offset: number;
}

const listEntries = (bytes: Uint8Array): ZipEntry[] => {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (u32(d, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new XlsxError('Arquivo não é uma planilha XLSX válida.');
  const count = u16(d, eocd + 10);
  let p = u32(d, eocd + 16);
  if (count > MAX_ENTRIES) throw new XlsxError('Planilha com arquivos demais.');
  const out: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || u32(d, p) !== 0x02014b50) {
      throw new XlsxError('Planilha XLSX danificada.');
    }
    const nameLen = u16(d, p + 28);
    const extraLen = u16(d, p + 30);
    const commentLen = u16(d, p + 32);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    out.push({
      name,
      method: u16(d, p + 10),
      compSize: u32(d, p + 20),
      size: u32(d, p + 24),
      offset: u32(d, p + 42),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
};

const readEntry = async (bytes: Uint8Array, e: ZipEntry): Promise<string> => {
  if (e.size > MAX_ENTRY_BYTES) throw new XlsxError('Planilha grande demais.');
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (e.offset + 30 > bytes.length || u32(d, e.offset) !== 0x04034b50) {
    throw new XlsxError('Planilha XLSX danificada.');
  }
  const start = e.offset + 30 + u16(d, e.offset + 26) + u16(d, e.offset + 28);
  const raw = bytes.subarray(start, start + e.compSize);
  if (e.method === 0) return new TextDecoder().decode(raw);
  if (e.method !== 8) throw new XlsxError('Compactação de planilha não suportada.');
  const stream = new Blob([raw as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_ENTRY_BYTES) {
      await reader.cancel();
      throw new XlsxError('Planilha grande demais.');
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    all.set(c, o);
    o += c.length;
  }
  return new TextDecoder().decode(all);
};

const colIndex = (ref: string): number => {
  const m = /^([A-Z]+)/.exec(ref);
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]) {
    const digit = ch.charCodeAt(0) - 64;
    n = n * 26;
    n += digit;
  }
  return n - 1;
};

const parseXml = (xml: string): Document => {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new XlsxError('Planilha XLSX danificada.');
  }
  return doc;
};

const textOf = (el: Element): string =>
  Array.from(el.getElementsByTagName('t'))
    .map((t) => t.textContent ?? '')
    .join('');

/** Número de série do Excel (dias desde 1899-12-30) → AAAA-MM-DD. */
export const excelSerialToDate = (serial: number): string => {
  const days = Math.round(serial) * 86_400_000;
  const ms = days + Date.UTC(1899, 11, 30);
  return new Date(ms).toISOString().slice(0, 10);
};

/** Lê a primeira aba como tabela de textos. Datas e valores numéricos viram o texto que o importador de CSV entende. */
export const xlsxToTable = async (buffer: ArrayBuffer): Promise<string[][]> => {
  if (buffer.byteLength > MAX_FILE_BYTES) throw new XlsxError('Planilha grande demais.');
  const bytes = new Uint8Array(buffer);
  const entries = listEntries(bytes);
  const sheets = entries
    .filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  if (!sheets.length) throw new XlsxError('Não achei nenhuma aba na planilha.');
  const sst = entries.find((e) => e.name === 'xl/sharedStrings.xml');
  const shared: string[] = [];
  if (sst) {
    const doc = parseXml(await readEntry(bytes, sst));
    for (const si of Array.from(doc.getElementsByTagName('si'))) shared.push(textOf(si));
  }
  const sheet = parseXml(await readEntry(bytes, sheets[0]));
  const table: string[][] = [];
  const rows = Array.from(sheet.getElementsByTagName('row')).slice(0, MAX_ROWS + 1);
  for (const row of rows) {
    const line: string[] = [];
    for (const c of Array.from(row.getElementsByTagName('c'))) {
      const i = colIndex(c.getAttribute('r') ?? '');
      if (i < 0 || i >= MAX_COLS) continue;
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      let value: string;
      if (t === 's') value = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') value = textOf(c);
      else value = v;
      line[i] = value;
    }
    table.push(Array.from(line, (x) => x ?? ''));
  }
  return normalizeNumbers(table);
};

/** Colunas "Data" e "Valor" vindas como número do Excel viram texto de data/dinheiro. */
const normalizeNumbers = (table: string[][]): string[][] => {
  if (!table.length) return table;
  const head = table[0].map((h) => h.trim().toLowerCase());
  const dateCol = head.indexOf('data');
  const valueCol = head.indexOf('valor');
  const isNum = (s: string): boolean => /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s.trim());
  return table.map((r, n) => {
    if (n === 0) return r;
    const out = [...r];
    if (dateCol >= 0 && isNum(out[dateCol] ?? '') && Number(out[dateCol]) > 20000) {
      out[dateCol] = excelSerialToDate(Number(out[dateCol]));
    }
    if (valueCol >= 0 && isNum(out[valueCol] ?? '')) {
      out[valueCol] = Number(out[valueCol]).toFixed(2).replace('.', ',');
    }
    return out;
  });
};
