// 한글 수식(HancomEQN, 10pt) 크기 재기 — 기출분석 도구의 eq_measure.py 를 그대로 옮긴 것(순수 함수, 브라우저·Deno 공용).
// 한글은 HWPX 를 열 때 수식 크기를 다시 계산하지 않고 파일에 적힌 크기를 그대로 쓴다.
// 그래서 한글이 실제로 계산한 값(시험 수식 292개 · 시험지 수식 187개 실측)에 맞춘 작은 조판 계산기로 폭 · 높이 · 기준선을 미리 구한다.
// 값은 10pt 기준 HWPUNIT 이고, 다른 크기는 비례로 바꾼다.

const zip = (keys: string, vals: number[]): Record<string, number> => Object.fromEntries([...keys].map((k, i) => [k, vals[i]]));
const LOWER = "abcdefghijklmnopqrstuvwxyz", UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
// ---- 글자 폭 (실측) ----
const IT: Record<string, number> = {
  ...zip(LOWER, [525, 450, 450, 600, 450, 600, 450, 525, 375, 450, 525, 300, 825, 600, 450, 525, 450, 450, 450, 375, 600, 450, 750, 600, 525, 450]),
  ...zip(UPPER, [825, 750, 675, 750, 675, 675, 750, 825, 375, 450, 825, 675, 975, 825, 750, 675, 750, 750, 600, 825, 750, 825, 1050, 750, 750, 600]),
};
const RM: Record<string, number> = {
  ...zip(UPPER, [825, 750, 675, 750, 750, 675, 750, 825, 375, 450, 825, 675, 975, 825, 750, 675, 750, 750, 600, 825, 825, 825, 1050, 825, 825, 675]),
  ...zip(LOWER, [525, 600, 525, 600, 525, 450, 600, 600, 300, 225, 600, 300, 900, 600, 525, 600, 600, 450, 450, 375, 600, 600, 825, 675, 600, 525]),
};
const SYM: Record<string, number> = { "+": 825, "-": 825, "=": 825, "<": 900, ">": 900, "(": 375, ")": 375, "[": 300, "]": 300, ",": 300,
  ".": 300, ":": 300, ";": 300, "!": 300, "/": 525, "|": 225, "'": 300, "*": 525, "%": 825, "°": 450, "~": 500, "`": 125 };
const words = (n: number, s: string) => s.trim().split(/\s+/).map((k) => [k, n] as [string, number]);
const WORD: Record<string, number> = Object.fromEntries([
  ...words(825, "times div +- -+ DEG deg"),
  ...words(1050, `cdot le ge != approx equiv sim simeq cong angle triangle circ // in notin owns subset supset subseteq supseteq
    cup cap therefore because -> <- <-> inf cdots ldots vdots ddots DLINE lnot wedge vee forall exist emptyset perp bot square
    star bullet odot oplus otimes uparrow downarrow`),
  ...words(1725, "=> <= <=>"),
  ["partial", 525], ["prime", 300],
  ["alpha", 600], ["beta", 600], ["gamma", 525], ["delta", 525], ["epsilon", 450], ["zeta", 450], ["eta", 525],
  ["theta", 525], ["iota", 375], ["kappa", 525], ["lambda", 525], ["mu", 600], ["nu", 525], ["xi", 450], ["pi", 600],
  ["rho", 525], ["sigma", 525], ["tau", 450], ["upsilon", 525], ["phi", 600], ["chi", 600], ["psi", 675], ["omega", 675],
  ["GAMMA", 675], ["DELTA", 825], ["THETA", 750], ["LAMBDA", 750], ["XI", 750], ["PI", 825], ["SIGMA", 750],
  ["PHI", 750], ["PSI", 825], ["OMEGA", 825],
  ["sin", 1350], ["cos", 1500], ["tan", 1500], ["csc", 1425], ["sec", 1425], ["cot", 1500], ["log", 1425], ["ln", 900],
  ["exp", 1650], ["max", 1650], ["min", 1350], ["det", 1350], ["gcd", 1575], ["mod", 1500], ["lbrace", 600],
  ["rbrace", 600], ["LINE", 225], ["hbar", 600], ["ell", 450],
  ["langle", 450], ["rangle", 450], ["lfloor", 450], ["rfloor", 450], ["lceil", 450], ["rceil", 450],
]);
const BIN = new Set(["+", "-", "times", "div", "+-", "-+"]); // 양옆 140
const REL = new Set(["=", "<", ">", "le", "ge", "!=", ":", "approx", "sim", "simeq", "cong"]); // 양옆 210
const REL_EQUIV = new Set(["equiv"]); // 양옆 140
const BIG: Record<string, [number, number, number]> = { sum: [1275, 1350, 76], prod: [1275, 1350, 76], union: [1275, 1350, 76],
  inter: [1275, 1350, 76], int: [1110, 1911, 66], dint: [1650, 1911, 66], tint: [2200, 1911, 66], oint: [1110, 1911, 66], lim: [1800, 1200, 80] };
const ACCENT: Record<string, number> = { overline: 105, underline: 105, dyad: 105, vec: 105, bar: 105, hat: 75, tilde: 105,
  dot: 75, ddot: 75, acute: 75, grave: 75, check: 75, breve: 75 };
const MATRIX = new Set(["matrix", "pmatrix", "bmatrix", "dmatrix", "cases", "pile", "lpile", "rpile", "eqalign"]);

const SCRIPT = 0.72; // 첨자 크기
const ASC = 838, DESC = 137; // 보통 글자 (975 · 86%)
const ASC_RM = 860; // rm · 따옴표 · 빈칸이 섞이면 높이 1000
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const int = Math.trunc;

class Box {
  constructor(public w = 0, public a = ASC, public d = DESC, public kind = "ord") {}
}
type Tok = [string | null, string | null];

function tokens(src: string): Tok[] {
  const s = Array.from(src); // 파이썬처럼 글자(코드 포인트) 단위
  const toks: Tok[] = [];
  const n = s.length;
  const multi = ["<=>", "<->", "->", "<-", "=>", "<=", "+-", "-+", "!=", "//"];
  const isAsciiAlpha = (c: string) => /^[A-Za-z]$/.test(c);
  let i = 0;
  while (i < n) {
    const c = s[i];
    if (/^\s$/u.test(c)) { i++; continue; }
    if (c === '"') {
      let j = s.indexOf('"', i + 1);
      j = j < 0 ? n : j;
      toks.push(["Q", s.slice(i + 1, j).join("")]);
      i = j + 1;
      continue;
    }
    const m = multi.find((mo) => s.slice(i, i + mo.length).join("") === mo);
    if (m) { toks.push(["W", m]); i += m.length; continue; }
    if (isAsciiAlpha(c)) {
      let j = i;
      while (j < n && isAsciiAlpha(s[j])) j++;
      toks.push(["A", s.slice(i, j).join("")]);
      i = j;
      continue;
    }
    if ("0123456789".includes(c)) {
      let j = i;
      while (j < n && "0123456789".includes(s[j])) j++;
      toks.push(["N", s.slice(i, j).join("")]);
      i = j;
      continue;
    }
    toks.push(["C", c]);
    i++;
  }
  return toks;
}

function kindOf(v: string): string {
  if (BIN.has(v)) return "bin";
  if (REL.has(v)) return "rel";
  if (REL_EQUIV.has(v)) return "rel2";
  if (v === ",") return "punct";
  if (v === "(" || v === ")") return "paren";
  return "ord";
}

function frac(num: Box, den: Box): Box {
  const w = Math.max(num.w, den.w) + 500;
  const a = 1485 + Math.max(0, num.a + num.d - 975);
  const d = 765 + Math.max(0, den.a + den.d - 975);
  return new Box(w, a, d, "tight");
}

function scripts(base: Box, sup: Box | null, sub: Box | null): Box {
  let a = base.a, d = base.d, ext = 0;
  if (sup) {
    ext = Math.max(ext, int(sup.w * SCRIPT));
    a = Math.max(a, 1035, int(base.a * 0.45 + (sup.a + sup.d) * SCRIPT));
  }
  if (sub) {
    ext = Math.max(ext, int(sub.w * SCRIPT));
    d = Math.max(d, 330);
  }
  return new Box(base.w + ext, a, d);
}

function hjoin(items: Box[]): Box {
  if (!items.length) return new Box(0);
  if (items.length === 1) {
    const b = items[0];
    return new Box(b.w, b.a, b.d, b.kind === "tight" ? "tight" : "ord");
  }
  let w = 0;
  const a = Math.max(...items.map((b) => b.a));
  const d = Math.max(...items.map((b) => b.d));
  items.forEach((b, k) => {
    w += b.w;
    const prev = k ? items[k - 1] : null;
    const nxt = k + 1 < items.length ? items[k + 1] : null;
    const left = prev !== null && prev.kind !== "tight"; // 윗줄 · 분수 바로 뒤에는 왼쪽 간격이 없다
    if (b.kind === "bin") {
      if (prev !== null && !["bin", "rel", "rel2"].includes(prev.kind)) w += (left ? 140 : 0) + (nxt !== null ? 140 : 0);
      else if (nxt !== null) w += 140; // 앞에 아무것도 없으면 부호(-a)
    } else if (b.kind === "rel") w += (left ? 210 : 0) + (nxt !== null ? 210 : 0);
    else if (b.kind === "rel2") w += (left ? 140 : 0) + (nxt !== null ? 140 : 0);
    else if (b.kind === "punct") w += 70;
    else if (b.kind === "paren") w += 35;
  });
  return new Box(w, a, d);
}

class M {
  i = 0;
  constructor(private t: Tok[]) {}
  peek(k = 0): Tok { return this.i + k < this.t.length ? this.t[this.i + k] : [null, null]; }
  is(typ: string, v: string): boolean { const [a, b] = this.peek(); return a === typ && b === v; }
  take(): Tok { const tok = this.peek(); this.i++; return tok; }

  /** 그룹 하나(또는 원자 하나) 재기 */
  operand(roman: boolean): Box {
    const [typ, v] = this.peek();
    if (typ === "C" && v === "{") {
      this.take();
      const b = this.seq(roman, "}");
      this.take();
      return b;
    }
    if (typ === null) return new Box(0);
    return hjoin(this.atom(roman));
  }

  seq(roman = false, until: string | null = null, stopWords: string[] = []): Box {
    const items: Box[] = [];
    for (;;) {
      const [typ, v] = this.peek() as [string | null, string];
      if (typ === null) break;
      if (until && typ === "C" && v === until) break;
      if (typ === "A" && stopWords.includes(v)) break;
      if (typ === "C" && "#&".includes(v) && until !== "}") break;
      if (typ === "A" && v === "rm") {
        this.take();
        if (this.is("C", "{")) items.push(this.operand(true));
        else roman = true;
        continue;
      }
      if (typ === "A" && (v === "it" || v === "bold")) {
        this.take();
        if (v === "it") roman = false;
        if (this.is("C", "{")) items.push(this.operand(v === "bold" ? roman : false));
        continue;
      }
      if (typ === "A" && v === "over" && items.length) {
        this.take();
        const num = items.pop() as Box;
        items.push(frac(num, this.operand(roman)));
        continue;
      }
      if (typ === "C" && (v === "^" || v === "_")) {
        this.take();
        let sup: Box | null = null, sub: Box | null = null;
        const a1 = this.operand(roman);
        if (v === "^") sup = a1; else sub = a1;
        if (this.is("C", v === "^" ? "_" : "^")) {
          this.take();
          const a2 = this.operand(roman);
          if (v === "^") sub = a2; else sup = a2;
        }
        const base = items.length ? items.pop() as Box : new Box(0);
        items.push(scripts(base, sup, sub));
        continue;
      }
      items.push(...this.atom(roman));
    }
    return hjoin(items);
  }

  private big(v: string, roman: boolean): Box[] {
    const [w, h, base] = BIG[v];
    const a = int(h * base / 100);
    const op = new Box(w, a, h - a, "big");
    let frm: Box | null = null, to: Box | null = null;
    if (this.is("A", "from")) { this.take(); frm = this.operand(roman); }
    if (this.is("A", "to")) { this.take(); to = this.operand(roman); }
    if (v === "lim") {
      if (frm) {
        op.w = Math.max(op.w, int(frm.w * SCRIPT));
        op.d += int((frm.a + frm.d) * SCRIPT) - 120;
      }
      return [op];
    }
    if (["int", "dint", "tint", "oint"].includes(v)) {
      op.w += Math.max(frm ? int(frm.w * SCRIPT) : 0, to ? int(to.w * SCRIPT) : 0);
      if (frm || to) { op.a += 300; op.d += 375; }
      return [op];
    }
    op.w = Math.max(op.w, frm ? int(frm.w * SCRIPT) : 0, to ? int(to.w * SCRIPT) : 0);
    if (frm) op.d += int((frm.a + frm.d) * SCRIPT);
    if (to) op.a += int((to.a + to.d) * SCRIPT) - 200;
    return [op];
  }

  atom(roman: boolean): Box[] {
    const [typ, v] = this.take() as [string | null, string];
    if (typ === "Q") {
      let w = 0, hangul = false;
      for (const ch of v) {
        if ((ch.codePointAt(0) ?? 0) >= 0x1100) { w += 1050; hangul = true; }
        else if (ch === " ") w += 125;
        else w += has(IT, ch) ? IT[ch] : has(SYM, ch) ? SYM[ch] : 525;
      }
      return [new Box(w, hangul ? ASC : ASC_RM, hangul ? DESC : DESC + 25)];
    }
    if (typ === "N") return [new Box(525 * v.length)];
    if (typ === "W") return [new Box(has(WORD, v) ? WORD[v] : 1050, ASC, DESC, kindOf(v))];
    if (typ === "C") {
      if (v === "{") { this.i--; return [this.operand(roman)]; }
      if ("}#&".includes(v)) return [];
      if (has(SYM, v)) {
        const b = new Box(SYM[v], ASC, DESC, kindOf(v));
        if (v === "~" || v === "`") b.a = ASC_RM;
        return [b];
      }
      return [new Box((v.codePointAt(0) ?? 0) > 127 ? 1050 : 525)];
    }
    if (typ === "A") {
      if (has(BIG, v)) return this.big(v, roman);
      if (v === "sqrt" || v === "root") {
        if (v === "root") {
          this.operand(roman);
          if (this.is("A", "of")) this.take();
        }
        const inner = this.operand(roman);
        return [new Box(inner.w + 845, Math.max(inner.a, ASC) + 150, Math.max(inner.d, DESC))];
      }
      if (has(ACCENT, v)) {
        const inner = this.operand(roman);
        return [new Box(inner.w + ACCENT[v], Math.max(inner.a, ASC) + 200, Math.max(inner.d, DESC) - 8, "tight")];
      }
      if (v === "left") {
        this.take();
        const inner = this.seq(roman, null, ["right"]);
        if (this.is("A", "right")) { this.take(); this.take(); }
        const scale = Math.max(1.0, (inner.a + inner.d) / 975.0);
        return [new Box(inner.w + int(750 * Math.min(scale, 1.0)), inner.a, inner.d)];
      }
      if (MATRIX.has(v)) return [this.matrix(v, roman)];
      if (has(WORD, v)) return [new Box(WORD[v], ASC, DESC, kindOf(v))];
      if (["from", "to", "of", "right"].includes(v)) return [];
      // 낱자들 (예: ABC, ax)
      const tbl = roman ? RM : IT;
      const out = new Box([...v].reduce((s, ch) => s + (has(tbl, ch) ? tbl[ch] : 525), 0));
      if (roman) out.a = ASC_RM;
      return [out];
    }
    return [];
  }

  matrix(name: string, roman: boolean): Box {
    if (!this.is("C", "{")) return new Box(0);
    this.take();
    let depth = 0;
    // 줄(#) · 칸(&)으로 나눠 따로 잰다
    const cells: Tok[][][] = [[]];
    let buf: Tok[] = [];
    for (;;) {
      const [typ, v] = this.peek();
      if (typ === null) break;
      if (typ === "C" && v === "{") depth++;
      if (typ === "C" && v === "}") {
        if (depth === 0) { this.take(); break; }
        depth--;
      }
      if (depth === 0 && typ === "C" && (v === "#" || v === "&")) {
        cells[cells.length - 1].push(buf);
        buf = [];
        if (v === "#") cells.push([]);
        this.take();
        continue;
      }
      buf.push(this.take());
    }
    cells[cells.length - 1].push(buf);
    const ncol = Math.max(...cells.map((r) => r.length));
    const colW = new Array<number>(ncol).fill(0);
    for (const r of cells) r.forEach((toks, ci) => { colW[ci] = Math.max(colW[ci], new M(toks).seq(roman).w); });
    let w = colW.reduce((s, x) => s + x, 0) + 200 * (ncol - 1);
    const h = 1050 * cells.length;
    if (name === "cases") w += 525;
    else if (["pmatrix", "bmatrix", "dmatrix"].includes(name)) w += 750;
    const a = int(h * 0.67);
    return new Box(w, a, h - a);
  }
}

/** 파이썬 round() 와 같게(딱 반이면 짝수 쪽) */
function roundHalfEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : r;
}

/** 한글 수식 문자열 -> [폭, 높이, 기준선%] HWPUNIT */
export function measure(script: string, fontPt = 10.0): [number, number, number] {
  let b: Box;
  try {
    b = new M(tokens(script)).seq();
  } catch {
    b = new Box(Array.from(script).length * 450);
  }
  const k = fontPt / 10.0;
  const w = Math.max(1, int(b.w * k));
  const h = Math.max(1, int((b.a + b.d) * k));
  const base = roundHalfEven(100 * b.a / Math.max(1, b.a + b.d));
  return [w, h, base];
}
