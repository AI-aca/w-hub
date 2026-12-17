// LaTeX 수식을 한글(한컴) 수식 문법으로 바꾼다 — 기출분석 도구의 latex_hwp.py 를 옮긴 것(순수 함수, 브라우저·Deno 공용).
// 예) \frac{a}{b} -> {a} over {b}      \sqrt[3]{x} -> root {3} of {x}
// 원본과 일부러 다른 곳(원본 작성기도 뜻을 바꾸던 곳 — 시험 tests/server/hwpx_ref_test.ts 가 원본 결과와 함께 적어 둠):
//   \not 뒤 관계 기호를 '아님' 기호로(원본은 \not 을 버려 ∉·≠ 가 ∈·= 로 뒤집힘) · \overrightarrow(반직선·벡터)는 vec, \overleftrightarrow(직선)만 dyad
//   (원본은 둘 다 dyad — 반직선이 직선으로 보임) · \subsetneq 는 ⊊(원본 subset — 진부분집합 뜻이 빠짐) · \mapsto ↦ · \pmod{n} → (mod n) ·
//   \mathbb 는 ℝℕℤℚℂ 만 그 글자로, 그 밖의 \mathbb·\mathcal(원본은 글꼴을 버려 보통 글자)과 모르는 명령(원본은 이름을 그대로 내보내 글자로 찍힘)은
//   '바꾸지 못함'(convertChecked 의 bad)으로 알린다 — 작성기는 그 수식을 원래 글($…$) 그대로 남기고 문항 번호와 함께 알린다(runs.ts).

const obj = (s: string): Record<string, string> => Object.fromEntries(s.trim().split(/\s+/).map((p) => p.split(":") as [string, string]));

/** 이름만 바꾸면 되는 명령 (\이름 -> 한글 수식 낱말) */
export const WORDS: Record<string, string> = {
  // 그리스 문자
  ...obj(`alpha:alpha beta:beta gamma:gamma delta:delta epsilon:epsilon varepsilon:epsilon zeta:zeta eta:eta theta:theta
    vartheta:theta iota:iota kappa:kappa lambda:lambda mu:mu nu:nu xi:xi pi:pi rho:rho sigma:sigma tau:tau upsilon:upsilon
    phi:phi varphi:phi chi:chi psi:psi omega:omega Gamma:GAMMA Delta:DELTA Theta:THETA Lambda:LAMBDA Xi:XI Pi:PI
    Sigma:SIGMA Phi:PHI Psi:PSI Omega:OMEGA`),
  // 연산·관계
  ...obj(`times:times div:div pm:+- mp:-+ cdot:cdot ast:* le:le leq:le leqslant:le ge:ge geq:ge geqslant:ge ne:!= neq:!=
    approx:approx equiv:equiv sim:sim simeq:simeq cong:cong propto:propto lt:< gt:> ll:<< gg:>> in:in notin:notin ni:owns
    subset:subset supset:supset subseteq:subseteq supseteq:supseteq subsetneq:⊊ supsetneq:⊋ nsubseteq:⊈ nsupseteq:⊉ cup:cup cap:cap emptyset:emptyset
    varnothing:emptyset setminus:- forall:forall exists:exist neg:lnot land:wedge lor:vee wedge:wedge vee:vee
    therefore:therefore because:because to:-> rightarrow:-> leftarrow:<- Rightarrow:=> Leftarrow:<= leftrightarrow:<->
    Leftrightarrow:<=> iff:<=> implies:=> mapsto:↦ longrightarrow:-> Longrightarrow:=> longleftrightarrow:<-> Longleftrightarrow:<=> uparrow:uparrow downarrow:downarrow infty:inf partial:partial
    nabla:nabla prime:prime angle:angle measuredangle:angle triangle:triangle perp:⊥ bot:⊥ parallel:// nparallel:∦
    degree:deg circ:circ bullet:bullet cdots:cdots ldots:ldots dots:cdots vdots:vdots ddots:ddots square:square
    Box:square star:star odot:odot oplus:oplus otimes:otimes hbar:hbar ell:ell Re:Re Im:Im aleph:aleph
    nleq:≰ ngeq:≱ nless:≮ ngtr:≯ nmid:∤ mid:| vert:| Vert:DLINE colon:: lbrace:lbrace rbrace:rbrace langle:langle rangle:rangle
    lfloor:lfloor rfloor:rfloor lceil:lceil rceil:rceil varpi:pi varrho:rho varsigma:sigma`),
  // 함수
  ...obj(`sin:sin cos:cos tan:tan csc:csc sec:sec cot:cot arcsin:arcsin arccos:arccos arctan:arctan sinh:sinh cosh:cosh
    tanh:tanh log:log ln:ln exp:exp lg:log max:max min:min det:det gcd:gcd deg:deg dim:dim arg:arg mod:mod bmod:mod`),
  // 큰 연산자 (뒤의 아래/위 첨자는 from/to 로)
  ...obj(`sum:sum prod:prod int:int iint:dint iiint:tint oint:oint lim:lim bigcup:union bigcap:inter`),
};
const BIG_OPS = new Set(["sum", "prod", "int", "dint", "tint", "oint", "lim", "union", "inter"]);
/** 그냥 버리는 명령 (모양만 바꾸는 것) */
const DROP = new Set(["displaystyle", "textstyle", "scriptstyle", "limits", "nolimits", "left.", "right.",
  "big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr", "middle",
  "quad", "qquad", "!", "nonumber", "notag", "medspace", "thinspace", "thickspace",
  "negmedspace", "negthinspace", "negthickspace", "enspace", "hspace", "phantom", "hline"]);
/** 글자 위·아래 꾸밈 */
const ACCENTS = obj(`overline:overline bar:bar underline:underline vec:vec hat:hat widehat:hat tilde:tilde widetilde:tilde
  dot:dot ddot:ddot overrightarrow:vec overleftrightarrow:dyad acute:acute grave:grave check:check breve:breve`);
const FONTS: Record<string, string> = { mathrm: "rm", textrm: "rm", mathbf: "bold", textbf: "bold", boldsymbol: "bold",
  mathit: "it", textit: "it", mathsf: "rm", operatorname: "rm" };
/** \mathbb 로 쓰는 수 집합만(한글 수식에 칠판 굵은 글꼴이 없다 — 그 밖의 글자는 바꾸지 못함으로 알림) */
const BB: Record<string, string> = { R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ" };
/** \not 뒤 관계 기호 → '아님' 기호 */
const NOT: Record<string, string> = { in: "notin", "=": "!=", equiv: "≢", subset: "⊄", supset: "⊅", subseteq: "⊈", supseteq: "⊉", ni: "∌", sim: "≁",
  parallel: "∦", "<": "≮", ">": "≯", le: "≰", leq: "≰", ge: "≱", geq: "≱", exists: "∄", approx: "≉", cong: "≇", mid: "∤" };
/** 지금 바꾸는 수식에서 바꾸지 못한 것(모르는 명령 등). convertChecked 가 켜고 끈다 — 없으면(convert 만 부름) 세지 않음 */
let bad: string[] | null = null;
const miss = (what: string) => { if (bad && !bad.includes(what)) bad.push(what); };
const TEXTS = new Set(["text", "mbox", "textnormal", "hbox"]);
const has = (o: Record<string, string>, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isAlpha = (c: string) => c !== "" && /^\p{L}$/u.test(c);
const isHangulSyl = (c: string) => { const o = c.charCodeAt(0); return o >= 0xac00 && o <= 0xd7a3; };
const isJamo = (c: string) => { const o = c.charCodeAt(0); return o >= 0x3131 && o <= 0x318e; };

class P {
  i = 0;
  constructor(public s: string) {}
  peek(): string { return this.i < this.s.length ? this.s[this.i] : ""; }
  eof(): boolean { return this.i >= this.s.length; }
  skipWs(): void { while (this.i < this.s.length && " \t\r\n".includes(this.s[this.i])) this.i++; }
  /** 이미 '\' 를 읽은 뒤 */
  cmdName(): string {
    // 코드 포인트 단위(원본 파이썬과 같게) — BMP 밖 글자(𝑥 등)를 서로게이트 반쪽으로 자르지 않는다
    const at = (k: number) => String.fromCodePoint(this.s.codePointAt(k) ?? 0);
    let j = this.i;
    if (j < this.s.length && isAlpha(at(j))) { while (j < this.s.length && isAlpha(at(j))) j += at(j).length; } else j += j < this.s.length ? at(j).length : 1;
    const name = this.s.slice(this.i, j);
    this.i = j;
    return name;
  }
  /** { ... } 의 안쪽 글자를 그대로 (중괄호 짝 맞춤) */
  rawGroup(): string {
    this.skipWs();
    if (this.peek() !== "{") {
      if (this.peek() === "\\") { this.i++; return "\\" + this.cmdName(); }
      const c = this.peek();
      this.i++;
      return c;
    }
    let depth = 0;
    const start = this.i + 1;
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (c === "\\") { this.i += 2; continue; }
      if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) { this.i++; return this.s.slice(start, this.i - 1); }
      }
      this.i++;
    }
    return this.s.slice(start);
  }
  optArg(): string | null {
    this.skipWs();
    if (this.peek() !== "[") return null;
    let depth = 0;
    const start = this.i + 1;
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (c === "[") depth++;
      else if (c === "]") {
        depth--;
        if (depth === 0) { this.i++; return this.s.slice(start, this.i - 1); }
      }
      this.i++;
    }
    return this.s.slice(start);
  }
}

/** 명령 뒤 인자 하나를 한글 수식으로 */
const arg = (p: P) => convert(p.rawGroup());

function quoteText(t: string): string {
  t = t.replace(/"/g, "'");
  if (!t.trim()) return "~";
  return '"' + t + '"';
}

const DELIM_CMD: Record<string, string> = { "{": "lbrace", "}": "rbrace", "|": "DLINE", langle: "langle", rangle: "rangle",
  lfloor: "lfloor", rfloor: "rfloor", lceil: "lceil", rceil: "rceil", lvert: "LINE", rvert: "LINE", lVert: "DLINE", rVert: "DLINE" };

function delim(p: P): string {
  p.skipWs();
  const c = p.peek();
  if (c === "\\") {
    p.i++;
    const n = p.cmdName();
    return has(DELIM_CMD, n) ? DELIM_CMD[n] : "";
  }
  p.i++;
  if (c === ".") return "";
  if (c === "|") return "LINE";
  if (c === "{") return "lbrace";
  if (c === "}") return "rbrace";
  return c;
}

/** \begin{name} ... \end{name} */
function env(p: P, name: string): string {
  const endTag = "\\end{" + name + "}";
  const j = p.s.indexOf(endTag, p.i);
  const body = j < 0 ? p.s.slice(p.i) : p.s.slice(p.i, j);
  p.i = j < 0 ? p.s.length : j + endTag.length;
  const all = body.split("\\\\");
  const rows = all.filter((r) => r.trim() || all.length === 1);
  const convRows = rows.map((r) => r.split("&").map((c) => convert(c)).join(" & "));
  const base = name.replace(/\*+$/, "");
  if (base === "cases") return "cases{" + convRows.join(" # ") + "}";
  if (base === "pmatrix") return "pmatrix{" + convRows.join(" # ") + "}";
  if (base === "bmatrix") return "bmatrix{" + convRows.join(" # ") + "}";
  if (base === "vmatrix") return "dmatrix{" + convRows.join(" # ") + "}";
  if (base === "matrix" || base === "smallmatrix") return "matrix{" + convRows.join(" # ") + "}";
  if (base === "array") {
    // \begin{array}{cc} — 열 정렬 지정 버리기
    const body2 = body.replace(/^\s*\{[^}]*\}/, "");
    const rows2 = body2.split("\\\\").filter((r) => r.trim());
    return "matrix{" + rows2.map((r) => r.split("&").map((c) => convert(c)).join(" & ")).join(" # ") + "}";
  }
  // aligned, align, gathered, split, eqnarray ...
  return "pile{" + rows.map((r) => convert(r.replace(/&/g, ""))).join(" # ") + "}";
}

/** 큰 연산자 뒤의 _{..} ^{..} 를 from/to 로 */
function bigLimits(p: P, emit: (t: string) => void): void {
  for (;;) {
    p.skipWs();
    if (p.peek() === "\\" && p.s.startsWith("\\limits", p.i)) { p.i += "\\limits".length; continue; }
    if (p.peek() === "_") { p.i++; emit("from {" + arg(p) + "}"); continue; }
    if (p.peek() === "^") { p.i++; emit("to {" + arg(p) + "}"); continue; }
    break;
  }
}

/** '\' 뒤 명령 하나 */
function command(p: P, emit: (t: string) => void): void {
  const name = p.cmdName();
  if (DROP.has(name) || (DROP.has(name + ".") && p.peek() === ".")) {
    if (name === "hspace" || name === "phantom") p.rawGroup();
    return;
  }
  if (name === "left" || name === "right") {
    const d = delim(p);
    emit((name === "left" ? "left " : "right ") + (d ? d : "."));
    return;
  }
  if (["frac", "dfrac", "tfrac", "cfrac"].includes(name)) {
    const a = arg(p), b = arg(p);
    emit("{" + a + "} over {" + b + "}");
    return;
  }
  if (name === "binom") {
    const a = arg(p), b = arg(p);
    emit("left ( matrix{" + a + " # " + b + "} right )");
    return;
  }
  if (name === "sqrt") {
    const n = p.optArg();
    const a = arg(p);
    emit(n ? "root {" + convert(n) + "} of {" + a + "}" : "sqrt {" + a + "}");
    return;
  }
  if (has(ACCENTS, name)) { emit(ACCENTS[name] + " {" + arg(p) + "}"); return; }
  if (name === "mathbb" || name === "mathcal" || name === "mathfrak" || name === "mathscr") {
    const inner = p.rawGroup().trim();
    if (name === "mathbb" && has(BB, inner)) emit(BB[inner]);
    else { miss(`\\${name}{${inner}}`); emit(convert(inner)); }
    return;
  }
  if (name === "pmod") { emit("( mod {" + arg(p) + "} )"); return; }
  if (has(FONTS, name)) {
    const inner = p.rawGroup();
    if (name === "operatorname") emit(" rm " + inner + " it ");
    else if (FONTS[name]) emit(FONTS[name] + " {" + convert(inner) + "}");
    else emit(convert(inner));
    return;
  }
  if (TEXTS.has(name)) {
    const inner = p.rawGroup();
    if (/[가-힣ㄱ-ㅎ]/.test(inner)) emit(quoteText(inner)); // 한글은 따옴표 (한글 글꼴)
    // 영문 · 숫자(단위 등)는 rm 으로 바로 세운다 — 따옴표 영문은 기울어져 나온다
    else if (inner.trim()) emit("rm {" + inner.trim().replace(/ /g, "~") + "}");
    return;
  }
  if (name === "begin") { emit(env(p, p.rawGroup())); return; }
  if (name === "end") { p.rawGroup(); return; }
  if (name === "overset" || name === "stackrel") {
    const top = arg(p), base = arg(p);
    emit("{" + base + "} ^{" + top + "}");
    return;
  }
  if (name === "underset") {
    const bot = arg(p), base = arg(p);
    emit("{" + base + "} _{" + bot + "}");
    return;
  }
  if (name === "{" || name === "}") { emit(name === "{" ? "lbrace" : "rbrace"); return; }
  if (["%", "$", "&", "#", "_"].includes(name)) { emit(name); return; }
  if (name === "|") { emit("DLINE"); return; }
  if (name === "not") {
    // \not 뒤 관계 기호를 '아님' 기호로. 원본은 \not 을 버려 ∉·≠ 가 ∈·= 로 뒤집혔다(일부러 다름 — 독립 점검 Rvk98 꼭 고칠 것 10).
    // 표에 없는 관계는 바꾸지 못함으로 알린다(뜻이 뒤집힌 채 조용히 나가지 않게 — 작성기가 원래 글로 남김)
    p.skipWs();
    const at = p.i;
    const nx = p.peek() === "\\" ? (p.i++, p.cmdName()) : p.peek();
    if (nx && has(NOT, nx)) { if (p.i === at) p.i++; emit(NOT[nx]); return; }
    p.i = at;
    miss(`\\not ${nx.length === 1 ? nx : "\\" + nx}`);
    emit("not");
    return;
  }
  if (has(WORDS, name)) {
    const w = WORDS[name];
    emit(w);
    if (BIG_OPS.has(w)) bigLimits(p, emit);
    return;
  }
  // 모르는 명령: 이름 그대로 내보내되(원본과 같음) 바꾸지 못함으로 알린다 — 한글 수식이 모르는 이름은 글자로 찍혀 뜻이 달라진다
  miss("\\" + name);
  emit(name);
}

/** LaTeX 한 덩어리 -> 한글 수식 문자열 + 바꾸지 못한 것(모르는 명령 · 표에 없는 \not · 한글 수식에 없는 글꼴). bad 가 비어야 그대로 써도 된다 */
export function convertChecked(latex: string | null | undefined): { script: string; bad: string[] } {
  const was = bad;
  bad = [];
  try {
    const script = convert(latex);
    return { script, bad };
  } finally { bad = was; }
}

/** LaTeX 한 덩어리 -> 한글 수식 문자열 */
export function convert(latex: string | null | undefined): string {
  if (latex == null) return "";
  const s = String(latex).trim().replace(/(?<!\\)\\[,;: ]/g, " ");
  const p = new P(s);
  const out: string[] = [];
  const emit = (tok: string) => { out.push(tok); };
  while (!p.eof()) {
    const c = p.peek();
    if (" \t\r\n".includes(c)) { p.i++; continue; }
    if (c === "\\") { p.i++; command(p, emit); continue; }
    if (c === "^") {
      p.i++;
      const g = p.rawGroup();
      if (g.trim() === "\\circ" || g.trim() === "\\degree") { emit("DEG"); continue; }
      emit("^{" + convert(g) + "}");
      continue;
    }
    if (c === "_") { p.i++; emit("_{" + arg(p) + "}"); continue; }
    if (c === "{") { emit("{" + convert(p.rawGroup()) + "}"); continue; }
    if (c === "}") { p.i++; continue; }
    if (c === "~") { p.i++; emit("~"); continue; }
    if (c === "'") {
      // 프라임 f'(x)
      let j = p.i;
      while (j < s.length && s[j] === "'") j++;
      emit("'".repeat(j - p.i));
      p.i = j;
      continue;
    }
    if (c === "&") { p.i++; continue; }
    // 한글 같은 비라틴 글자는 따옴표로 묶어 수식 글꼴로 깨지지 않게
    if (isHangulSyl(c) || isJamo(c)) {
      let j = p.i;
      while (j < s.length && (isHangulSyl(s[j]) || isJamo(s[j]) || s[j] === " ")) j++;
      emit(quoteText(s.slice(p.i, j).trim()));
      p.i = j;
      continue;
    }
    // 일반 글자 덩어리
    let j = p.i;
    while (j < s.length && !"\\^_{}~&' \t\r\n".includes(s[j]) && !isHangulSyl(s[j])) j++;
    if (j === p.i) j++;
    emit(s.slice(p.i, j));
    p.i = j;
  }
  return out.filter((t) => t !== "").join(" ").replace(/\s+/g, " ").trim();
}

/** 한글이 열 때 다시 계산하지만, 처음 자리를 잡도록 대략의 크기(HWPUNIT)를 추정(원본에 있던 보조 함수, 작성기는 eq_measure 를 쓴다) */
export function eqSize(script: string, fontPt = 10.0): [number, number] {
  let s = script.replace(/\b(over|sqrt|root|of|from|to|left|right|rm|it|bold)\b/g, "");
  s = s.replace(/[{}\s~`]/g, "");
  s = s.replace(/\b(alpha|beta|gamma|delta|theta|pi|sigma|omega|lambda|mu|times|div|cdot|le|ge|inf|angle|triangle|sin|cos|tan|log|lim|sum|int)\b/g, "W");
  const n = Math.max(1, s.length);
  const unit = Math.trunc(fontPt * 100);
  let w = Math.trunc(n * unit * 0.55) + 200;
  let h = unit + 150;
  if (script.includes(" over ")) { h = Math.trunc(unit * 2.45); w = Math.trunc(w * 0.65) + 300; }
  if (script.includes("sum") || script.includes("int") || (script.includes("lim") && script.includes("from"))) h = Math.max(h, Math.trunc(unit * 2.6));
  if (script.includes("matrix") || script.includes("cases") || script.includes("pile")) {
    const rows = script.split("#").length;
    h = Math.max(h, Math.trunc(unit * 1.35 * rows) + 300);
  }
  return [w, h];
}
