import { FinanceTx } from './finance.model';
import { txFingerprint } from './finance-ledger.util';

/** Uma linha de extrato bancário (OFX ou QIF), já normalizada. */
export interface StatementRow {
  /** FITID do OFX, quando existe. */
  fitId?: string;
  date: string;
  desc: string;
  amountCents: number;
  kind: 'in' | 'out';
}

export interface StatementParse {
  format: 'ofx' | 'qif' | 'unknown';
  rows: StatementRow[];
  /** Blocos que não deu para ler (sem data ou valor). */
  skipped: number;
}

const MAX_ROWS = 5000;

/** "1.234,56", "-1234.56", "1,234.56" → centavos (sinal preservado). */
export const parseStatementAmount = (raw: string): number | null => {
  let v = raw.trim().replace(/\s/g, '');
  if (!v) return null;
  const lastComma = v.lastIndexOf(',');
  const lastDot = v.lastIndexOf('.');
  if (lastComma > lastDot) {
    v = v.replace(/\./g, '').replace(',', '.');
  } else {
    v = v.replace(/,/g, '');
  }
  if (!/^[+-]?\d+(\.\d+)?$/.test(v)) return null;
  const n = Math.round(Number(v) * 100);
  return Number.isFinite(n) ? n : null;
};

const validDate = (y: number, m: number, d: number): string | null => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const ofxDate = (raw: string): string | null => {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(raw.trim());
  return m ? validDate(+m[1], +m[2], +m[3]) : null;
};

/** QIF de bancos brasileiros usa DD/MM/AAAA; aceita também DD/MM'AA e AAAA-MM-DD. */
const qifDate = (raw: string): string | null => {
  const v = raw.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.'-]\s?(\d{2,4})$/.exec(v);
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  return validDate(y, +m[2], +m[1]);
};

const clean = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    // Por último: antes, "&amp;lt;" virava "<" em vez de "&lt;".
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);

const toRow = (
  date: string | null,
  cents: number | null,
  desc: string,
  fitId?: string,
): StatementRow | null => {
  if (!date || cents === null || cents === 0) return null;
  return {
    ...(fitId ? { fitId: fitId.slice(0, 100) } : {}),
    date,
    desc: clean(desc) || 'Sem descrição',
    amountCents: Math.abs(cents),
    kind: cents > 0 ? 'in' : 'out',
  };
};

/** Lê o valor de uma tag OFX, no formato SGML (sem fechamento) ou XML. */
const ofxTag = (block: string, tag: string): string => {
  const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block);
  return m ? m[1] : '';
};

export const parseOfx = (text: string): StatementParse => {
  const rows: StatementRow[] = [];
  let skipped = 0;
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  for (const b of blocks.slice(0, MAX_ROWS)) {
    const body = b.split(/<\/STMTTRN>/i)[0];
    const name = ofxTag(body, 'NAME');
    const memo = ofxTag(body, 'MEMO');
    const desc = memo && !name.includes(memo) ? `${name} ${memo}` : name || memo;
    const row = toRow(
      ofxDate(ofxTag(body, 'DTPOSTED')),
      parseStatementAmount(ofxTag(body, 'TRNAMT')),
      desc,
      ofxTag(body, 'FITID').trim(),
    );
    if (row) rows.push(row);
    else skipped++;
  }
  return { format: 'ofx', rows, skipped };
};

export const parseQif = (text: string): StatementParse => {
  const rows: StatementRow[] = [];
  let skipped = 0;
  let cur: { d?: string; t?: string; p?: string; m?: string } = {};
  const flush = (): void => {
    if (!cur.d && !cur.t) return;
    const row = toRow(
      qifDate(cur.d ?? ''),
      parseStatementAmount(cur.t ?? ''),
      [cur.p, cur.m].filter(Boolean).join(' '),
    );
    if (row) rows.push(row);
    else skipped++;
    cur = {};
  };
  for (const line of text.split(/\r?\n/)) {
    if (rows.length >= MAX_ROWS) break;
    const code = line.charAt(0);
    const val = line.slice(1);
    if (code === '^') flush();
    else if (code === 'D') cur.d = val;
    else if (code === 'T' || code === 'U') cur.t = cur.t ?? val;
    else if (code === 'P') cur.p = val;
    else if (code === 'M') cur.m = val;
  }
  flush();
  return { format: 'qif', rows, skipped };
};

export const parseStatement = (text: string): StatementParse => {
  if (/<OFX>|OFXHEADER|<STMTTRN>/i.test(text)) return parseOfx(text);
  if (/^!Type:/im.test(text) || /^\^\s*$/m.test(text)) return parseQif(text);
  return { format: 'unknown', rows: [], skipped: 0 };
};

export interface PreviewRow extends StatementRow {
  duplicate: boolean;
  /** Repete um lançamento criado ao registrar pagamento de dívida. */
  debtPayment?: boolean;
}

/**
 * Marca como repetida a linha cujo FITID já foi importado ou que tem a mesma
 * data, tipo, valor e descrição de um lançamento existente (ou de outra linha).
 * `debtTxIds`: lançamentos criados por pagamentos de dívida, cuja descrição não
 * é a do banco; a linha com o mesmo valor em até 5 dias também vem desmarcada.
 * `accountId`: conta do extrato; o código do banco só é comparado dentro dela.
 */
export const previewStatement = (
  rows: StatementRow[],
  existing: FinanceTx[],
  debtTxIds: ReadonlySet<string> = new Set(),
  accountId?: string,
): PreviewRow[] => {
  const ids = new Set(
    existing
      .filter((t) => accountId === undefined || t.accountId === accountId)
      .map((t) => t.importId)
      .filter(Boolean),
  );
  // Quantos lançamentos iguais já existem: cada um explica uma linha só, então
  // duas compras iguais no mesmo dia não somem por parecerem repetidas.
  const same = new Map<string, number>();
  for (const t of existing) {
    const fp = txFingerprint(t);
    same.set(fp, (same.get(fp) ?? 0) + 1);
  }
  const take = (fp: string): boolean => {
    const n = same.get(fp) ?? 0;
    if (n > 0) same.set(fp, n - 1);
    return n > 0;
  };
  // Primeiro as linhas reconhecidas pelo código do banco, em qualquer ordem.
  const byCode = new Set(rows.filter((r) => r.fitId && ids.has(r.fitId)));
  for (const r of byCode) take(txFingerprint(r));
  const seen = new Set<string>();
  const fromDebt = existing.filter((t) => debtTxIds.has(t.id));
  const days = (a: string, b: string): number =>
    Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
  return rows.map((r) => {
    const fp = txFingerprint(r);
    let duplicate =
      byCode.has(r) ||
      (!!r.fitId && ids.has(r.fitId)) ||
      take(fp) ||
      // Sem código do banco, uma linha igual no próprio arquivo é repetição.
      (!r.fitId && seen.has(fp));
    if (r.fitId) ids.add(r.fitId);
    seen.add(fp);
    const i =
      !duplicate && r.kind === 'out'
        ? fromDebt.findIndex(
            (t) => t.amountCents === r.amountCents && days(t.date, r.date) <= 5,
          )
        : -1;
    if (i < 0) return { ...r, duplicate };
    fromDebt.splice(i, 1);
    duplicate = true;
    return { ...r, duplicate, debtPayment: true };
  });
};

/** Texto de um extrato ou CSV: UTF-8 ou, nos bancos mais antigos, Windows-1252. */
export const decodeBankText = (bytes: ArrayBuffer): string => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
};
