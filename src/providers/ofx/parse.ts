/**
 * OFX / QFX parser.
 *
 * Hand-rolled rather than taken from npm, for three reasons that each cause real
 * bugs if handled wrong:
 *
 *  1. OFX 1.x is SGML with UNCLOSED leaf tags — `<TRNAMT>-12.34` with no closing
 *     tag. No XML parser will accept that, and the maintained OFX packages are
 *     Node-only or stale.
 *  2. `DTPOSTED` looks like `20260315120000.000[-5:EST]`. The first eight
 *     characters are the date and must be taken LITERALLY. Building a Date and
 *     converting rolls a `000000[-5:EST]` value back a day — an off-by-one that
 *     lands transactions in the wrong month.
 *  3. OFX 1.x is frequently Windows-1252, not UTF-8. Decoding it as UTF-8 turns
 *     a curly apostrophe into mojibake, which then corrupts the merchant key and
 *     silently breaks dedup between two exports of the same account.
 */

import { parseMoney } from '@/domain/money';
import type { AccountType, IsoDate, Minor } from '@/domain/types';

export interface OfxNode {
  tag: string;
  value?: string;
  children: OfxNode[];
}

export interface OfxTransaction {
  fitId: string;
  type?: string;
  postedDate: IsoDate;
  userDate?: IsoDate;
  amountMinor: Minor;
  name?: string;
  memo?: string;
  payee?: string;
  checkNumber?: string;
}

export interface OfxStatement {
  accountId: string;
  routingId?: string;
  accountType: AccountType;
  currency: string;
  transactions: OfxTransaction[];
  balanceMinor?: Minor;
  balanceAsOf?: IsoDate;
}

export interface OfxParseResult {
  statements: OfxStatement[];
  errors: Array<{ message: string; raw?: string }>;
  version: '1.x' | '2.x';
  encoding: string;
}

// ------------------------------------------------------------- decoding ---

/**
 * Decode the file, honouring the OFX header's declared charset.
 *
 * The header itself is ASCII, so it can be sniffed from the leading bytes
 * before committing to a decoder for the body.
 */
export function decodeOfx(buffer: ArrayBuffer): { text: string; encoding: string } {
  const bytes = new Uint8Array(buffer);
  const head = new TextDecoder('ascii').decode(bytes.subarray(0, Math.min(1024, bytes.length)));

  let encoding = 'utf-8';
  const charset = /CHARSET:\s*([\w-]+)/i.exec(head)?.[1];
  const encodingHeader = /ENCODING:\s*([\w-]+)/i.exec(head)?.[1];
  const xmlEncoding = /encoding\s*=\s*"([\w-]+)"/i.exec(head)?.[1];

  if (xmlEncoding) {
    encoding = xmlEncoding.toLowerCase();
  } else if (charset) {
    // OFX 1.x writes CHARSET:1252 to mean Windows-1252.
    if (charset === '1252' || /1252/.test(charset)) encoding = 'windows-1252';
    else if (/8859-?1/.test(charset)) encoding = 'iso-8859-1';
    else if (/NONE/i.test(charset) && encodingHeader === 'USASCII') encoding = 'windows-1252';
    else encoding = 'utf-8';
  } else if (encodingHeader && /USASCII/i.test(encodingHeader)) {
    encoding = 'windows-1252';
  }

  try {
    return { text: new TextDecoder(encoding).decode(bytes), encoding };
  } catch {
    return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'utf-8' };
  }
}

// ------------------------------------------------------------ tokenizer ---

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (body.startsWith('#')) {
      const code = parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[body.toLowerCase()] ?? match;
  });
}

/**
 * Tolerant SGML/XML tokenizer.
 *
 * Three rules cover every OFX file seen in the wild:
 *   - On `<TAG>`, read forward to the next `<`.
 *   - If that next token is `</TAG>`, the text between them is the value and the
 *     element closes.
 *   - If it is another opening tag, `TAG` is a container. If it is the parent's
 *     closing tag, the leaf closes implicitly.
 */
export function tokenizeOfx(body: string): OfxNode {
  const root: OfxNode = { tag: '#root', children: [] };
  const stack: OfxNode[] = [root];

  const tagRe = /<\/?([A-Za-z0-9._]+)\s*[^>]*>/g;
  let match: RegExpExecArray | null;
  let lastIndex = 0;
  let pendingLeaf: OfxNode | null = null;

  while ((match = tagRe.exec(body)) !== null) {
    const isClosing = match[0][1] === '/';
    const tag = match[1]!.toUpperCase();

    // Text sitting between the previous tag and this one is the pending leaf's
    // value. This is where unclosed tags get resolved: a node that received
    // text is a leaf, so it closes implicitly and must come off the stack —
    // otherwise the NEXT tag would be nested inside it rather than beside it,
    // which is exactly the `<B>hello<C>world` case.
    if (pendingLeaf) {
      const text = body.slice(lastIndex, match.index).trim();
      if (text !== '') {
        pendingLeaf.value = decodeEntities(text);
        const top = stack[stack.length - 1];
        if (top === pendingLeaf) stack.pop();
      }
      pendingLeaf = null;
    }

    if (isClosing) {
      // Unwind to the matching open tag. Tolerate a stray close by ignoring it.
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i]!.tag === tag) {
          stack.length = i;
          break;
        }
      }
    } else {
      const node: OfxNode = { tag, children: [] };
      stack[stack.length - 1]!.children.push(node);
      stack.push(node);
      pendingLeaf = node;
    }

    lastIndex = tagRe.lastIndex;
  }

  // Nodes that never received text and never received children are empty leaves;
  // nodes with children are containers. Both are already represented correctly.
  return root;
}

function findAll(node: OfxNode, tag: string, out: OfxNode[] = []): OfxNode[] {
  for (const child of node.children) {
    if (child.tag === tag) out.push(child);
    findAll(child, tag, out);
  }
  return out;
}

function findFirst(node: OfxNode, tag: string): OfxNode | undefined {
  for (const child of node.children) {
    if (child.tag === tag) return child;
    const nested = findFirst(child, tag);
    if (nested) return nested;
  }
  return undefined;
}

function textOf(node: OfxNode | undefined, tag: string): string | undefined {
  if (!node) return undefined;
  const found = findFirst(node, tag);
  const value = found?.value?.trim();
  return value === '' ? undefined : value;
}

// ------------------------------------------------------------ conversion ---

/**
 * Read an OFX date.
 *
 * Takes the first eight characters literally. `20260315000000.000[-5:EST]`
 * is 2026-03-15 — constructing a Date from it and reading local or UTC parts
 * moves it to the 14th or the 16th depending on where the user is.
 */
export function parseOfxDate(raw: string | undefined): IsoDate | null {
  if (!raw) return null;
  const digits = raw.trim().replace(/^[^0-9]*/, '');
  if (digits.length < 8) return null;
  const year = Number(digits.slice(0, 4));
  const month = Number(digits.slice(4, 6));
  const day = Number(digits.slice(6, 8));
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (year < 1900 || year > 2200) return null;
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${year}-${pad(month)}-${pad(day)}`;
}

const ACCT_TYPE_MAP: Record<string, AccountType> = {
  CHECKING: 'checking',
  SAVINGS: 'savings',
  MONEYMRKT: 'savings',
  CREDITLINE: 'loan',
  CD: 'savings',
};

function statementFrom(
  node: OfxNode,
  isCreditCard: boolean,
  errors: OfxParseResult['errors'],
): OfxStatement | null {
  const acctNode = findFirst(node, isCreditCard ? 'CCACCTFROM' : 'BANKACCTFROM') ?? findFirst(node, 'CCACCTFROM') ?? findFirst(node, 'BANKACCTFROM');
  const accountId = textOf(acctNode, 'ACCTID') ?? textOf(node, 'ACCTID');
  if (!accountId) {
    errors.push({ message: 'A statement in this file has no account id and was skipped.' });
    return null;
  }

  const rawType = textOf(acctNode, 'ACCTTYPE');
  const accountType: AccountType = isCreditCard
    ? 'credit'
    : (rawType && ACCT_TYPE_MAP[rawType.toUpperCase()]) || 'checking';

  const transactions: OfxTransaction[] = [];
  for (const stmt of findAll(node, 'STMTTRN')) {
    const fitId = textOf(stmt, 'FITID');
    const postedDate = parseOfxDate(textOf(stmt, 'DTPOSTED'));
    const amountRaw = textOf(stmt, 'TRNAMT');
    const amount = amountRaw ? parseMoney(amountRaw) : { ok: false as const, reason: 'empty' as const };

    if (!postedDate) {
      errors.push({ message: `Transaction ${fitId ?? '(no id)'} has an unreadable date.` });
      continue;
    }
    if (!amount.ok) {
      errors.push({ message: `Transaction ${fitId ?? '(no id)'} has an unreadable amount.` });
      continue;
    }

    const name = textOf(stmt, 'NAME');
    const payee = textOf(findFirst(stmt, 'PAYEE'), 'NAME');

    transactions.push({
      fitId: fitId ?? `${postedDate}-${amount.value}-${transactions.length}`,
      type: textOf(stmt, 'TRNTYPE'),
      postedDate,
      userDate: parseOfxDate(textOf(stmt, 'DTUSER')) ?? undefined,
      amountMinor: amount.value,
      name: payee ?? name,
      memo: textOf(stmt, 'MEMO'),
      payee,
      checkNumber: textOf(stmt, 'CHECKNUM'),
    });
  }

  const ledger = findFirst(node, 'LEDGERBAL');
  const balanceRaw = textOf(ledger, 'BALAMT');
  const balance = balanceRaw ? parseMoney(balanceRaw) : null;

  return {
    accountId,
    routingId: textOf(acctNode, 'BANKID'),
    accountType,
    currency: textOf(node, 'CURDEF') ?? 'USD',
    transactions,
    balanceMinor: balance?.ok ? balance.value : undefined,
    balanceAsOf: parseOfxDate(textOf(ledger, 'DTASOF')) ?? undefined,
  };
}

export function parseOfx(buffer: ArrayBuffer): OfxParseResult {
  const { text, encoding } = decodeOfx(buffer);
  const errors: OfxParseResult['errors'] = [];

  const version: '1.x' | '2.x' = /<\?xml/i.test(text.slice(0, 200)) ? '2.x' : '1.x';

  // Skip past the OFX 1.x key:value header block (and the XML/OFX processing
  // instructions in 2.x) to the first real element.
  const start = text.indexOf('<OFX');
  const body = start >= 0 ? text.slice(start) : text;

  if (start < 0) {
    return {
      statements: [],
      errors: [{ message: 'This file does not contain an <OFX> section, so it is not an OFX/QFX file.' }],
      version,
      encoding,
    };
  }

  const root = tokenizeOfx(body);
  const statements: OfxStatement[] = [];

  // A single file can carry several accounts — iterate every response block.
  for (const node of findAll(root, 'STMTRS')) {
    const stmt = statementFrom(node, false, errors);
    if (stmt) statements.push(stmt);
  }
  for (const node of findAll(root, 'CCSTMTRS')) {
    const stmt = statementFrom(node, true, errors);
    if (stmt) statements.push(stmt);
  }

  if (statements.length === 0 && errors.length === 0) {
    errors.push({ message: 'No statements were found in this file.' });
  }

  return { statements, errors, version, encoding };
}
