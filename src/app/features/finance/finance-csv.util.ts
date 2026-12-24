import { FinanceCfg, FinanceTx } from './finance.model';
import { normalizeWord, parseMoneyToCents } from './finance-calc.util';

/**
 * Planilha compatível com o Numbers (e Excel): CSV em UTF-8 com BOM,
 * separado por ponto e vírgula, valor com vírgula decimal e data AAAA-MM-DD.
 * A coluna "Código" evita duplicar lançamentos ao importar de volta.
 */
export const CSV_HEADER = [
  'Data',
  'Descrição',
  'Valor',
  'Tipo',
  'Categoria',
  'Forma de pagamento',
  'Pessoa',
  'Tags',
  'Parcela',
  'Código',
];

/**
 * Texto que começa com = + - @ (ou tab/CR) viraria fórmula no Numbers/Excel.
 * Prefixamos com apóstrofo; na importação o apóstrofo é removido de volta.
 */
export const neutralizeFormula = (v: string): string =>
  /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
export const restoreFormula = (v: string): string =>
  /^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v;

const esc = (v: string): string => {
  const safe = neutralizeFormula(v);
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const centsToCsv = (cents: number): string => (cents / 100).toFixed(2).replace('.', ',');

export const txsToCsv = (txs: FinanceTx[], cfg: FinanceCfg): string => {
  const name = (list: { id: string; name: string }[], id?: string): string =>
    list.find((x) => x.id === id)?.name ?? '';
  const rows = [...txs]
    .filter((t) => t.kind !== 'transfer')
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) =>
      [
        t.date,
        t.desc,
        centsToCsv(t.amountCents),
        t.kind === 'in' ? 'Entrada' : 'Saída',
        name(cfg.categories, t.categoryId),
        name(cfg.accounts, t.accountId),
        name(cfg.people, t.personId),
        (t.tagIds ?? [])
          .map((id) => name(cfg.tags, id))
          .filter(Boolean)
          .join(', '),
        t.installment ? `${t.installment.n}/${t.installment.total}` : '',
        t.id,
      ]
        .map(esc)
        .join(';'),
    );
  return `﻿${[CSV_HEADER.join(';'), ...rows].join('\r\n')}\r\n`;
};

/** Lê CSV com ; , ou tab (o Numbers pode exportar qualquer um). */
export const parseCsv = (text: string): string[][] => {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', '\t', ','].reduce((best, s) =>
    firstLine.split(s).length > firstLine.split(best).length ? s : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
};

export interface CsvImportRow {
  id?: string;
  date: string;
  desc: string;
  amountCents: number;
  kind: 'in' | 'out';
  category: string;
  account: string;
  person: string;
  tags: string[];
}

/** false para dias que não existem, como 31/02. */
const isRealDate = (date: string): boolean => {
  const t = Date.parse(`${date}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === date;
};

/** Aceita data AAAA-MM-DD ou DD/MM/AAAA. */
const parseDate = (raw: string): string | null => {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return isRealDate(s) ? s : null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  const date = `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return isRealDate(date) ? date : null;
};

export const csvToRows = (text: string): { rows: CsvImportRow[]; skipped: number } =>
  tableToRows(parseCsv(text));

/** Tabela de textos (CSV ou XLSX; primeira linha = cabeçalho) → lançamentos a importar. */
export const tableToRows = (
  table: string[][],
): { rows: CsvImportRow[]; skipped: number } => {
  if (!table.length) return { rows: [], skipped: 0 };
  const head = table[0].map(normalizeWord);
  const col = (name: string): number => head.indexOf(normalizeWord(name));
  const ix = {
    date: col('Data'),
    desc: col('Descrição'),
    value: col('Valor'),
    kind: col('Tipo'),
    cat: col('Categoria'),
    acc: col('Forma de pagamento'),
    person: col('Pessoa'),
    tags: col('Tags'),
    id: col('Código'),
  };
  const rows: CsvImportRow[] = [];
  let skipped = 0;
  for (const r of table.slice(1)) {
    const get = (i: number): string =>
      i >= 0 ? restoreFormula((r[i] ?? '').trim()) : '';
    const date = parseDate(get(ix.date));
    const cents = parseMoneyToCents(get(ix.value));
    if (!date || cents === null || cents === 0) {
      skipped++;
      continue;
    }
    const kindRaw = normalizeWord(get(ix.kind));
    const kind: 'in' | 'out' =
      kindRaw.startsWith('entr') || kindRaw.startsWith('rece') ? 'in' : 'out';
    rows.push({
      id: get(ix.id) || undefined,
      date,
      desc: get(ix.desc),
      amountCents: Math.abs(cents),
      kind,
      category: get(ix.cat),
      account: get(ix.acc),
      person: get(ix.person),
      tags: get(ix.tags)
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    });
  }
  return { rows, skipped };
};
