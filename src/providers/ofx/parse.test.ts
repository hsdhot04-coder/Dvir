import { describe, it, expect } from 'vitest';
import { parseOfx, parseOfxDate, decodeEntities, tokenizeOfx, decodeOfx } from './parse';
import {
  generateStream,
  toOfx1,
  toOfx2,
  toOfxMultiAccount,
  toOfxWindows1252,
} from '@/test/fixtures/generate';

function buf(s: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(s);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

const data = generateStream();

describe('parseOfxDate', () => {
  it('takes the first eight characters literally', () => {
    // The regression this exists to prevent: constructing a Date from
    // 20260315000000.000[-5:EST] and reading it back moves the day.
    expect(parseOfxDate('20260315000000.000[-5:EST]')).toBe('2026-03-15');
    expect(parseOfxDate('20260315120000.000[-5:EST]')).toBe('2026-03-15');
    expect(parseOfxDate('20260101000000.000[-11:SST]')).toBe('2026-01-01');
    expect(parseOfxDate('20261231235959.000[+14:LINT]')).toBe('2026-12-31');
  });

  it('accepts a bare date', () => {
    expect(parseOfxDate('20260315')).toBe('2026-03-15');
  });

  it('rejects nonsense', () => {
    expect(parseOfxDate('')).toBeNull();
    expect(parseOfxDate(undefined)).toBeNull();
    expect(parseOfxDate('2026')).toBeNull();
    expect(parseOfxDate('20261315')).toBeNull();
    expect(parseOfxDate('20260132')).toBeNull();
  });
});

describe('entity decoding', () => {
  it('decodes named and numeric entities', () => {
    expect(decodeEntities('AT&amp;T')).toBe('AT&T');
    expect(decodeEntities('&lt;tag&gt;')).toBe('<tag>');
    expect(decodeEntities('caf&#233;')).toBe('café');
    expect(decodeEntities('caf&#xe9;')).toBe('café');
    expect(decodeEntities('no entities')).toBe('no entities');
  });
});

describe('tokenizer', () => {
  it('handles unclosed leaf tags', () => {
    // OFX 1.x writes <TRNAMT>-12.34 with no closing tag. No XML parser accepts
    // this, which is why the parser is hand-rolled.
    const root = tokenizeOfx('<A><B>hello<C>world</A>');
    const a = root.children[0]!;
    expect(a.tag).toBe('A');
    expect(a.children.map((c) => c.tag)).toEqual(['B', 'C']);
    expect(a.children[0]!.value).toBe('hello');
    expect(a.children[1]!.value).toBe('world');
  });

  it('handles properly closed tags too', () => {
    const root = tokenizeOfx('<A><B>hello</B></A>');
    expect(root.children[0]!.children[0]!.value).toBe('hello');
  });

  it('tolerates a stray closing tag', () => {
    expect(() => tokenizeOfx('<A>text</B></A>')).not.toThrow();
  });
});

describe('OFX 1.x SGML', () => {
  const result = parseOfx(buf(toOfx1(data)));

  it('parses the statement', () => {
    expect(result.version).toBe('1.x');
    expect(result.statements).toHaveLength(1);
    expect(result.statements[0]!.accountId).toBe('1234567890');
    expect(result.statements[0]!.accountType).toBe('checking');
    expect(result.statements[0]!.currency).toBe('USD');
  });

  it('reads every transaction with its FITID', () => {
    const txns = result.statements[0]!.transactions;
    expect(txns.length).toBe(60);
    expect(txns.every((t) => t.fitId.startsWith('FIT'))).toBe(true);
    expect(new Set(txns.map((t) => t.fitId)).size).toBe(txns.length);
  });

  it('does not shift dates across the timezone suffix', () => {
    const txns = result.statements[0]!.transactions;
    const expected = data.transactions.slice(0, 60).map((t) => t.postedDate);
    expect(txns.map((t) => t.postedDate)).toEqual(expected);
  });

  it('reads signed amounts', () => {
    const txns = result.statements[0]!.transactions;
    expect(txns.some((t) => t.amountMinor < 0)).toBe(true);
    expect(txns.some((t) => t.amountMinor > 0)).toBe(true);
    const expected = data.transactions.slice(0, 60).map((t) => t.amountMinor);
    expect(txns.map((t) => t.amountMinor)).toEqual(expected);
  });

  it('reads the ledger balance', () => {
    expect(result.statements[0]!.balanceMinor).toBe(420000);
    expect(result.statements[0]!.balanceAsOf).toBe('2026-04-01');
  });

  it('reads check numbers when present', () => {
    const withCheck = parseOfx(buf(toOfx1(data, 400))).statements[0]!.transactions.find(
      (t) => t.checkNumber,
    );
    expect(withCheck?.checkNumber).toBe('1042');
  });
});

describe('OFX 2.x XML', () => {
  it('parses the same data from well-formed XML', () => {
    const result = parseOfx(buf(toOfx2(data)));
    expect(result.version).toBe('2.x');
    expect(result.statements).toHaveLength(1);
    const txns = result.statements[0]!.transactions;
    expect(txns).toHaveLength(20);
    expect(txns.map((t) => t.postedDate)).toEqual(
      data.transactions.slice(0, 20).map((t) => t.postedDate),
    );
  });
});

describe('multi-account files', () => {
  it('reads every statement block, bank and credit card alike', () => {
    // A single download can hold several accounts; stopping at the first would
    // silently drop the rest.
    const result = parseOfx(buf(toOfxMultiAccount()));
    expect(result.statements).toHaveLength(2);
    const types = result.statements.map((s) => s.accountType).sort();
    expect(types).toEqual(['checking', 'credit']);
    expect(result.statements.flatMap((s) => s.transactions)).toHaveLength(2);
  });
});

describe('character encoding', () => {
  it('decodes Windows-1252 rather than mangling it as UTF-8', () => {
    // Mojibake here would corrupt the merchant key and silently break dedup
    // between two exports of the same account.
    const bytes = toOfxWindows1252();
    const arrayBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    const { encoding } = decodeOfx(arrayBuffer);
    expect(encoding).toBe('windows-1252');

    const result = parseOfx(arrayBuffer);
    const name = result.statements[0]!.transactions[0]!.name ?? '';
    expect(name).toContain('TRADER JOE');
    expect(name).toContain('’'); // curly apostrophe, not mojibake
    expect(name).not.toContain('�');
  });
});

describe('malformed input', () => {
  it('returns errors rather than throwing on a non-OFX file', () => {
    const result = parseOfx(buf('this is not an OFX file at all'));
    expect(result.statements).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]!.message).toContain('OFX');
  });

  it('skips an unreadable transaction but keeps the rest', () => {
    const broken = `OFXHEADER:100
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><ACCTID>1<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN><DTPOSTED>garbage<TRNAMT>-1.00<FITID>A<NAME>BAD</STMTTRN>
<STMTTRN><DTPOSTED>20260315<TRNAMT>-2.00<FITID>B<NAME>GOOD</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const result = parseOfx(buf(broken));
    expect(result.statements[0]!.transactions).toHaveLength(1);
    expect(result.statements[0]!.transactions[0]!.fitId).toBe('B');
    expect(result.errors.length).toBe(1);
  });

  it('does not throw on an empty file', () => {
    expect(() => parseOfx(buf(''))).not.toThrow();
  });
});
