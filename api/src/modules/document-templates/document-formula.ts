/**
 * Calculations on a form: a small, safe formula language (never eval).
 *
 *   account.balance - loan.totalOutstanding
 *   round(account.principal * account.interestRate / 100, 2)
 *   sum(transactions.credit) - sum(transactions.debit)
 *   if(account.balance > 10000, 1, 0)
 *
 * Values are the same keys the form uses in {{...}}. A table key followed by
 * a row value (transactions.credit, accounts.balance) is the list of that
 * value over every row, for sum/min/max/avg/count. Inside a table, row.x is
 * the current row; in a table's total line, sum(row.x) adds up that table.
 * Text that is not a number counts as 0; dividing by 0 gives 0.
 *
 * The portal has a copy of this file (features/document-templates/formula.ts)
 * so the designer can show the result while a formula is typed. Keep both
 * the same.
 */

export type FormulaValue = number | number[];
export interface FormulaScope {
  /** A single value by key, e.g. "account.balance". */
  value(key: string): unknown;
  /** Every row's value, when the key is "<table>.<field>" or "row.<field>" in a total line. */
  column(key: string): unknown[] | undefined;
}

type Tok =
  | { t: 'num'; v: number }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }
  | { t: '('; v: '(' }
  | { t: ')'; v: ')' }
  | { t: ','; v: ',' };

const FUNCS = ['sum', 'min', 'max', 'avg', 'count', 'round', 'abs', 'floor', 'ceil', 'if'] as const;
export const FORMULA_FUNCTIONS = FUNCS;
const MAX_LEN = 500;

export class FormulaError extends Error {}

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^\d*\.?\d+(?:[eE][-+]?\d+)?|^\d+\.?/.exec(src.slice(i))!;
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)*/.exec(src.slice(i))!;
      out.push({ t: 'id', v: m[0] });
      i += m[0].length;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['>=', '<=', '==', '!=', '&&', '||'].includes(two)) { out.push({ t: 'op', v: two }); i += 2; continue; }
    if ('+-*/%<>×÷'.includes(c)) { out.push({ t: 'op', v: c === '×' ? '*' : c === '÷' ? '/' : c }); i++; continue; }
    if (c === '(' || c === ')' || c === ',') { out.push({ t: c, v: c } as Tok); i++; continue; }
    throw new FormulaError(`Unexpected "${c}"`);
  }
  return out;
}

type Node =
  | { k: 'num'; v: number }
  | { k: 'ref'; key: string }
  | { k: 'neg'; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'call'; fn: string; args: Node[] };

const PREC: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };

/** Parses a formula; throws FormulaError with a short reason. */
export function parseFormula(src: string): Node {
  if (!src || !src.trim()) throw new FormulaError('The formula is empty');
  if (src.length > MAX_LEN) throw new FormulaError('The formula is too long');
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const expr = (minPrec: number): Node => {
    let left = unary();
    for (;;) {
      const t = peek();
      if (!t || t.t !== 'op' || PREC[t.v] === undefined || PREC[t.v] < minPrec) return left;
      p++;
      const right = expr(PREC[t.v] + 1);
      left = { k: 'bin', op: t.v, a: left, b: right };
    }
  };
  const unary = (): Node => {
    const t = peek();
    if (t?.t === 'op' && (t.v === '-' || t.v === '+')) { p++; const a = unary(); return t.v === '-' ? { k: 'neg', a } : a; }
    return primary();
  };
  const primary = (): Node => {
    const t = toks[p++];
    if (!t) throw new FormulaError('The formula ends too early');
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === '(') {
      const e = expr(1);
      if (toks[p++]?.t !== ')') throw new FormulaError('A ")" is missing');
      return e;
    }
    if (t.t === 'id') {
      if (peek()?.t === '(') {
        const fn = t.v.toLowerCase();
        if (!(FUNCS as readonly string[]).includes(fn)) throw new FormulaError(`Unknown function "${t.v}"`);
        p++;
        const args: Node[] = [];
        if (peek()?.t !== ')') {
          for (;;) {
            args.push(expr(1));
            if (peek()?.t === ',') { p++; continue; }
            break;
          }
        }
        if (toks[p++]?.t !== ')') throw new FormulaError('A ")" is missing');
        return { k: 'call', fn, args };
      }
      return { k: 'ref', key: t.v };
    }
    throw new FormulaError(`Unexpected "${t.v}"`);
  };
  const root = expr(1);
  if (p < toks.length) throw new FormulaError(`Unexpected "${toks[p].v}"`);
  return root;
}

const num = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(String(v).replace(/[,₹\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const flat = (vals: FormulaValue[]): number[] => vals.flatMap((v) => (Array.isArray(v) ? v : [v]));
const scalar = (v: FormulaValue): number => (Array.isArray(v) ? v.reduce((a, b) => a + b, 0) : v);

function evalNode(n: Node, s: FormulaScope, depth: number): FormulaValue {
  if (depth > 60) throw new FormulaError('The formula is too deep');
  switch (n.k) {
    case 'num': return n.v;
    case 'ref': {
      const col = s.column(n.key);
      if (col) return col.map(num);
      return num(s.value(n.key));
    }
    case 'neg': return -scalar(evalNode(n.a, s, depth + 1));
    case 'bin': {
      const a = scalar(evalNode(n.a, s, depth + 1));
      const b = scalar(evalNode(n.b, s, depth + 1));
      switch (n.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return b === 0 ? 0 : a / b;
        case '%': return b === 0 ? 0 : a % b;
        case '<': return a < b ? 1 : 0;
        case '>': return a > b ? 1 : 0;
        case '<=': return a <= b ? 1 : 0;
        case '>=': return a >= b ? 1 : 0;
        case '==': return Math.abs(a - b) < 1e-9 ? 1 : 0;
        case '!=': return Math.abs(a - b) >= 1e-9 ? 1 : 0;
        case '&&': return a && b ? 1 : 0;
        case '||': return a || b ? 1 : 0;
      }
      return 0;
    }
    case 'call': {
      if (n.fn === 'if') {
        if (n.args.length !== 3) throw new FormulaError('if needs 3 parts: if(test, then, else)');
        return scalar(evalNode(n.args[0], s, depth + 1)) ? evalNode(n.args[1], s, depth + 1) : evalNode(n.args[2], s, depth + 1);
      }
      const vals = n.args.map((a) => evalNode(a, s, depth + 1));
      const list = flat(vals);
      switch (n.fn) {
        case 'sum': return list.reduce((a, b) => a + b, 0);
        case 'min': return list.length ? Math.min(...list) : 0;
        case 'max': return list.length ? Math.max(...list) : 0;
        case 'avg': return list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
        case 'count': {
          // count(transactions.credit) counts rows that have a value.
          const v = vals[0];
          return Array.isArray(v) ? v.filter((x) => x !== 0).length : list.length;
        }
        case 'round': {
          const d = Math.max(0, Math.min(6, Math.round(scalar(vals[1] ?? 0))));
          const f = 10 ** d;
          return Math.round(scalar(vals[0] ?? 0) * f + Number.EPSILON) / f;
        }
        case 'abs': return Math.abs(scalar(vals[0] ?? 0));
        case 'floor': return Math.floor(scalar(vals[0] ?? 0));
        case 'ceil': return Math.ceil(scalar(vals[0] ?? 0));
      }
      return 0;
    }
  }
}

/** Works out a formula. Returns null (prints empty) when it can't be read. */
export function evaluateFormula(src: string, scope: FormulaScope): number | null {
  try {
    const v = scalar(evalNode(parseFormula(src), scope, 0));
    return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null;
  } catch {
    return null;
  }
}

/** The value keys a formula uses (for checking it in the designer). */
export function formulaRefs(src: string): string[] {
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n.k === 'ref') out.push(n.key);
    else if (n.k === 'neg') walk(n.a);
    else if (n.k === 'bin') { walk(n.a); walk(n.b); }
    else if (n.k === 'call') n.args.forEach(walk);
  };
  walk(parseFormula(src));
  return out;
}
