// LaTeX 수식을 한글(한컴) 수식 문법으로 바꾼다 — 기출분석 도구의 latex_hwp.py 를 옮긴 것(순수 함수, 브라우저·Deno 공용).
// 예) \frac{a}{b} -> {a} over {b}      \sqrt[3]{x} -> root {3} of {x}
// 원본과 일부러 다른 곳(원본 작성기도 뜻을 바꾸던 곳 — 시험 tests/server/hwpx_ref_test.ts 가 원본 결과와 함께 적어 둠):
//   \not 뒤 관계 기호를 '아님' 기호로(원본은 \not 을 버려 ∉·≠ 가 ∈·= 로 뒤집힘) · \overrightarrow(반직선·벡터)는 vec, \overleftrightarrow(직선)만 dyad
//   (원본은 둘 다 dyad — 반직선이 직선으로 보임) · \subsetneq 는 ⊊(원본 subset — 진부분집합 뜻이 빠짐) · \mapsto ↦ · \pmod{n} → (mod n) ·
//   \mathbb 는 ℝℕℤℚℂ 만 그 글자로, 그 밖의 \mathbb·\mathcal(원본은 글꼴을 버려 보통 글자)과 모르는 명령(원본은 이름을 그대로 내보내 글자로 찍힘)은
//   '바꾸지 못함'(convertChecked 의 bad)으로 알린다 — 작성기는 그 수식을 원래 글($…$) 그대로 남기고 문항 번호와 함께 알린다(runs.ts).
// 다룰 수 있는 것(검수 Hx7Q 꼭 5 — 이 목록 밖은 모두 '바꾸지 못함'): WORDS · DROP · ACCENTS(빈 인자는 못함) · FONTS · \mathbb{R N Z Q C} · TEXTS ·
//   frac·dfrac·tfrac·cfrac · binom · sqrt · overset·stackrel·underset · pmod · \not+NOT 표 · \{ \} \| \% \$ ·
//   \left·\right + DELIM_CMD 의 괄호(짝 없는 \left. · \right. 는 못함. 단 \left\{ 환경 \right. 은 cases 로) ·
//   환경 ENVS(cases·pmatrix·bmatrix·vmatrix·matrix·smallmatrix·array·aligned·align·gathered·gather·split·eqnarray). \_ \# \& 는 못함(한글 수식에서 아래첨자·줄 나눔·칸 맞춤).
//   중·고등 시험지에 흔한 것(검수 Hx7Q N2): ≒ ≦ ≧ ⇌ 는 글자로 · \textcircled{1}·{ㄱ}·{가}·{a} → ①·㉠·㉮·ⓐ · 빈 \boxed{} → □ ·
//   호 \overset{\frown}{AB}·\wideparen{AB}·\overarc{AB} → arch {AB}(한글 수식 호 꾸밈 — 보이는 모습은 확인용 hwpx 로 본다) ·
//   \xrightarrow[아래]{위}·\xleftarrow·\xrightleftharpoons → 화살표 위·아래 글 · \ce{…} 쉬운 화학식(원소·아래 숫자·전하·화살표·상태 (s)(aq)) → rm 글자. 그 밖은 바꾸지 못함.
//   글자 덩어리 안의 한글 수식 낱말(PI·in·to·le·over 등)은 글자마다 띄워 낱말로 읽히지 않게 한다(LaTeX 에서 PI 는 P·I 두 글자).

import { ACCENTS, BB, BIG_OPS, chemOf, circledOf, DELIM_CMD, DROP, ENVS, FONTS, FUNCS, NOT, TEXTS, WORDS } from "./latex_tables.ts";
export { WORDS } from "./latex_tables.ts";
/** 지금 바꾸는 수식에서 바꾸지 못한 것(모르는 명령 등). convertChecked 가 켜고 끈다 — 없으면(convert 만 부름) 세지 않음 */
let bad: string[] | null = null;
const miss = (what: string) => { if (bad && !bad.includes(what)) bad.push(what); };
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


function delim(p: P, side: string): string {
  p.skipWs();
  const c = p.peek();
  if (c === "\\") {
    p.i++;
    const n = p.cmdName();
    if (has(DELIM_CMD, n)) return DELIM_CMD[n];
    miss(`\\${side}\\${n}`);
    return "";
  }
  p.i++;
  if (c === ".") { miss(`\\${side}.`); return ""; }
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
  if (!ENVS.has(base)) miss(`\\begin{${name}}`);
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
  if (name === "left" && /^\s*\\\{/.test(p.s.slice(p.i))) {
    // \left\{ 환경 \right. (연립방정식·조각 함수) → cases. 꼴이 다르면 아래 일반 길로
    const m = p.s.slice(p.i).match(/^\s*\\\{\s*\\begin\{(array|aligned|gathered|matrix|split)\}/);
    if (m) {
      const at = p.i;
      p.i += m[0].length;
      const endTag = `\\end{${m[1]}}`, j = p.s.indexOf(endTag, p.i);
      const after = j < 0 ? "" : p.s.slice(j + endTag.length).match(/^\s*\\right\s*\./)?.[0];
      if (j >= 0 && after) {
        let body = p.s.slice(p.i, j);
        if (m[1] === "array") body = body.replace(/^\s*\{[^}]*\}/, "");
        const rows = body.split("\\\\").filter((r) => r.trim()).map((r) => r.split("&").map((c) => convert(c)).join(m[1] === "array" ? " & " : " "));
        p.i = j + endTag.length + after.length;
        emit("cases{" + rows.join(" # ") + "}");
        return;
      }
      p.i = at;
    }
  }
  if (name === "left" || name === "right") {
    const d = delim(p, name);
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
  if (has(ACCENTS, name)) {
    const a = arg(p);
    if (!a.trim() || a.trim() === "~") miss(`\\${name}{}`); // 빈 밑줄 칸(\underline{\qquad}) 등 — 한글 수식에서 꾸밀 글자가 없어 빈칸이 사라짐
    emit(ACCENTS[name] + " {" + a + "}");
    return;
  }
  if (name === "mathbb" || name === "mathcal" || name === "mathfrak" || name === "mathscr") {
    const inner = p.rawGroup().trim();
    if (name === "mathbb" && has(BB, inner)) emit(BB[inner]);
    else { miss(`\\${name}{${inner}}`); emit(convert(inner)); }
    return;
  }
  if (name === "textcircled" || name === "circled") {
    const inner = p.rawGroup().trim(), c = circledOf(inner);
    if (c) emit(c); else { miss(`\\${name}{${inner}}`); emit(convert(inner)); }
    return;
  }
  if (name === "boxed" || name === "fbox") {
    const inner = p.rawGroup().replace(/\\(?:phantom|hphantom|vphantom)\s*\{[^}]*\}|\\(?:quad|qquad|,|;|:| )|~/g, "").trim();
    if (!inner) { emit("□"); return; } // 빈 상자(빈칸)
    miss("\\" + name);
    emit(convert(inner));
    return;
  }
  if (name === "wideparen" || name === "overarc" || name === "arc") { emit("arch {" + arg(p) + "}"); return; }
  if (name === "xrightarrow" || name === "xleftarrow" || name === "xrightleftharpoons" || name === "xLeftrightarrow") {
    const bot = p.optArg(), top = arg(p);
    const base = { xrightarrow: "->", xleftarrow: "<-", xrightleftharpoons: "⇌", xLeftrightarrow: "<=>" }[name];
    emit("{" + base + "}" + (top ? " ^{" + top + "}" : "") + (bot ? " _{" + convert(bot) + "}" : ""));
    return;
  }
  if (name === "ce") {
    const inner = p.rawGroup(), c = chemOf(inner);
    if (c) emit(c); else { miss(`\\ce{${inner.slice(0, 30)}}`); emit(quoteText(inner)); }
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
  if ((name === "overset" || name === "stackrel") && /^\s*\{\s*\\frown\s*\}/.test(p.s.slice(p.i))) {
    p.rawGroup();
    emit("arch {" + arg(p) + "}"); // 호 AB
    return;
  }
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
  if (name === "%" || name === "$") { emit(name); return; }
  if (["&", "#", "_"].includes(name)) { miss("\\" + name); emit(name); return; } // 한글 수식에서 칸 맞춤·줄 나눔·아래첨자 — 글자로 쓸 방법 미확인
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
    emit(s.slice(p.i, j).replace(/[A-Za-z]+/g, (w) => (RESERVED().has(w) ? [...w].join(" ") : w)));
    p.i = j;
  }
  return out.filter((t) => t !== "").join(" ").replace(/\s+/g, " ").trim();
}

let reserved: Set<string> | null = null;
/** 한글 수식 낱말(바꾼 결과에 쓰는 낱말 + 구조 낱말) — FUNCS 는 뺀다 */
function RESERVED(): Set<string> {
  if (reserved) return reserved;
  const ws = [...Object.values(WORDS), ...Object.values(ACCENTS), ...Object.values(DELIM_CMD), ...Object.values(FONTS),
    ..."over atop root of sqrt from to left right matrix pmatrix bmatrix dmatrix cases pile lpile rpile choose binom under not LINE DLINE DEG inf it rm bold".split(" ")];
  reserved = new Set(ws.filter((w) => /^[A-Za-z]{2,}$/.test(w) && !FUNCS.has(w)));
  return reserved;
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
