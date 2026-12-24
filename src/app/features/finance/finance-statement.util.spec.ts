import {
  decodeBankText,
  parseOfx,
  parseStatement,
  parseStatementAmount,
  previewStatement,
  StatementRow,
} from './finance-statement.util';
import { FinanceTx } from './finance.model';

const OFX_SGML = `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261202120000[-3:BRT]
<TRNAMT>-32,50
<FITID>A1
<MEMO>COMPRA PADARIA &amp; CIA
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261205
<TRNAMT>3500.00
<FITID>A2
<NAME>SALARIO
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261399
<TRNAMT>-10.00
<FITID>A3
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

const OFX_XML = [
  '<?xml version="1.0"?><OFX><STMTTRN><TRNTYPE>DEBIT</TRNTYPE>',
  '<DTPOSTED>20261210</DTPOSTED><TRNAMT>-1.234,56</TRNAMT>',
  '<FITID>X9</FITID><NAME>ALUGUEL</NAME></STMTTRN></OFX>',
].join('');

const QIF = `!Type:Bank
D03/12/2026
T-45,90
PFarmacia
^
D04/12/26
T1.000,00
PPix recebido
MJoao
^
DX
T-1
^`;

describe('finance-statement.util', () => {
  it('lê valores em formato brasileiro e americano', () => {
    expect(parseStatementAmount('-1.234,56')).toBe(-123456);
    expect(parseStatementAmount('1,234.56')).toBe(123456);
    expect(parseStatementAmount('32,5')).toBe(3250);
    expect(parseStatementAmount('abc')).toBeNull();
    expect(parseStatementAmount('')).toBeNull();
  });

  it('lê OFX SGML (sem tags de fechamento), pula data inválida', () => {
    const r = parseOfx(OFX_SGML);
    expect(r.rows.length).toBe(2);
    expect(r.skipped).toBe(1);
    expect(r.rows[0]).toEqual({
      fitId: 'A1',
      date: '2026-12-02',
      desc: 'COMPRA PADARIA & CIA',
      amountCents: 3250,
      kind: 'out',
    });
    expect(r.rows[1].kind).toBe('in');
    expect(r.rows[1].amountCents).toBe(350000);
  });

  it('decodifica os símbolos da descrição uma única vez', () => {
    const r = parseOfx(OFX_SGML.replace('PADARIA &amp; CIA', 'A &amp;lt; B &lt; C'));
    expect(r.rows[0].desc).toBe('COMPRA A &lt; B < C');
  });

  it('lê OFX em XML', () => {
    const r = parseStatement(OFX_XML);
    expect(r.format).toBe('ofx');
    expect(r.rows[0]).toEqual(
      jasmine.objectContaining({ fitId: 'X9', amountCents: 123456, desc: 'ALUGUEL' }),
    );
  });

  it('lê QIF com data DD/MM e ano de 2 dígitos', () => {
    const r = parseStatement(QIF);
    expect(r.format).toBe('qif');
    expect(r.rows.length).toBe(2);
    expect(r.skipped).toBe(1);
    expect(r.rows[0]).toEqual(
      jasmine.objectContaining({ date: '2026-12-03', amountCents: 4590, kind: 'out' }),
    );
    expect(r.rows[1].desc).toBe('Pix recebido Joao');
    expect(r.rows[1].date).toBe('2026-12-04');
  });

  it('arquivo desconhecido não gera linhas', () => {
    expect(parseStatement('data;valor\n1;2').format).toBe('unknown');
  });

  it('prévia marca repetidos por FITID, por conteúdo e dentro do arquivo', () => {
    const existing = [
      {
        id: 't1',
        importId: 'A1',
        date: '2020-01-01',
        desc: 'x',
        amountCents: 1,
        kind: 'out',
      },
      { id: 't2', date: '2026-12-05', desc: 'SALARIO', amountCents: 350000, kind: 'in' },
    ] as FinanceTx[];
    const rows = parseOfx(OFX_SGML).rows;
    const p = previewStatement([...rows, { ...rows[0], fitId: undefined }], existing);
    expect(p.map((r) => r.duplicate)).toEqual([true, true, true]);
    const fresh = previewStatement(rows, []);
    expect(fresh.map((r) => r.duplicate)).toEqual([false, false]);
  });

  const row = (fitId?: string): StatementRow =>
    ({
      date: '2026-12-02',
      desc: 'Ônibus',
      amountCents: 500,
      kind: 'out',
      fitId,
    }) as StatementRow;
  const saved = (o: Partial<FinanceTx>): FinanceTx =>
    ({
      id: 'x',
      date: '2026-12-02',
      desc: 'Ônibus',
      amountCents: 500,
      kind: 'out',
      ...o,
    }) as FinanceTx;

  it('duas compras iguais com códigos diferentes não são repetidas', () => {
    const p = previewStatement([row('B1'), row('B2')], []);
    expect(p.map((r) => r.duplicate)).toEqual([false, false]);
    // Uma já lançada à mão explica só uma das linhas.
    const q = previewStatement([row('B1'), row('B2')], [saved({})]);
    expect(q.map((r) => r.duplicate)).toEqual([true, false]);
  });

  it('o código do banco só é comparado na mesma conta', () => {
    const other = saved({
      importId: 'B1',
      accountId: 'a',
      desc: 'outra',
      date: '2020-01-01',
    });
    expect(
      previewStatement([row('B1')], [other], new Set(), 'b')[0].duplicate,
    ).toBeFalse();
    expect(
      previewStatement([row('B1')], [other], new Set(), 'a')[0].duplicate,
    ).toBeTrue();
  });

  it('lê arquivos em UTF-8 e em Windows-1252', () => {
    const utf8 = new TextEncoder().encode('Pão');
    expect(decodeBankText(utf8.buffer as ArrayBuffer)).toBe('Pão');
    expect(decodeBankText(new Uint8Array([0x50, 0xe3, 0x6f]).buffer)).toBe('Pão');
  });
});
