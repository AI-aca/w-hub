// LaTeX → 한글 수식 바꾸기의 표(이름 바꾸기·버리기·꾸밈·글꼴·괄호·환경)와 동그라미 글자·쉬운 화학식 — latex_hwp.ts 가 쓴다(400줄 넘지 않게 나눔).

export const obj = (s: string): Record<string, string> => Object.fromEntries(s.trim().split(/\s+/).map((p) => p.split(":") as [string, string]));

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
    lfloor:lfloor rfloor:rfloor lceil:lceil rceil:rceil varpi:pi varrho:rho varsigma:sigma
    fallingdotseq:≒ risingdotseq:≓ doteq:≐ leqq:≦ geqq:≧ lneqq:≨ gneqq:≩ rightleftharpoons:⇌ leftrightharpoons:⇋ rightharpoonup:⇀ leftharpoondown:↽
    nexists:∄ blacksquare:■ bigcirc:○ diamond:◇ lozenge:◊ checkmark:✓ dagger:† cdotp:cdot`),
  // 함수
  ...obj(`sin:sin cos:cos tan:tan csc:csc sec:sec cot:cot arcsin:arcsin arccos:arccos arctan:arctan sinh:sinh cosh:cosh
    tanh:tanh log:log ln:ln exp:exp lg:log max:max min:min det:det gcd:gcd deg:deg dim:dim arg:arg mod:mod bmod:mod`),
  // 큰 연산자 (뒤의 아래/위 첨자는 from/to 로)
  ...obj(`sum:sum prod:prod int:int iint:dint iiint:tint oint:oint lim:lim bigcup:union bigcap:inter`),
};
export const BIG_OPS = new Set(["sum", "prod", "int", "dint", "tint", "oint", "lim", "union", "inter"]);
/** 그냥 버리는 명령 (모양만 바꾸는 것) */
export const DROP = new Set(["displaystyle", "textstyle", "scriptstyle", "limits", "nolimits",
  "big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr", "middle",
  "quad", "qquad", "!", "nonumber", "notag", "medspace", "thinspace", "thickspace",
  "negmedspace", "negthinspace", "negthickspace", "enspace", "hspace", "phantom", "hline"]);
/** 글자 위·아래 꾸밈 */
export const ACCENTS = obj(`overline:overline bar:bar underline:underline vec:vec hat:hat widehat:hat tilde:tilde widetilde:tilde
  dot:dot ddot:ddot overrightarrow:vec overleftrightarrow:dyad acute:acute grave:grave check:check breve:breve`);
export const FONTS: Record<string, string> = { mathrm: "rm", textrm: "rm", mathbf: "bold", textbf: "bold", boldsymbol: "bold",
  mathit: "it", textit: "it", mathsf: "rm", operatorname: "rm" };
/** \mathbb 로 쓰는 수 집합만(한글 수식에 칠판 굵은 글꼴이 없다 — 그 밖의 글자는 바꾸지 못함으로 알림) */
export const BB: Record<string, string> = { R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ" };
/** \not 뒤 관계 기호 → '아님' 기호 */
export const NOT: Record<string, string> = { in: "notin", "=": "!=", equiv: "≢", subset: "⊄", supset: "⊅", subseteq: "⊈", supseteq: "⊉", ni: "∌", sim: "≁",
  parallel: "∦", "<": "≮", ">": "≯", le: "≰", leq: "≰", ge: "≱", geq: "≱", exists: "∄", approx: "≉", cong: "≇", mid: "∤" };
export const TEXTS = new Set(["text", "mbox", "textnormal", "hbox"]);

export const DELIM_CMD: Record<string, string> = { "{": "lbrace", "}": "rbrace", "|": "DLINE", langle: "langle", rangle: "rangle",
  lfloor: "lfloor", rfloor: "rfloor", lceil: "lceil", rceil: "rceil", lvert: "LINE", rvert: "LINE", lVert: "DLINE", rVert: "DLINE",
  vert: "LINE", Vert: "DLINE", lbrace: "lbrace", rbrace: "rbrace", lbrack: "[", rbrack: "]" };
/** 다루는 환경 */
export const ENVS = new Set(["cases", "pmatrix", "bmatrix", "vmatrix", "matrix", "smallmatrix", "array", "aligned", "align", "gathered", "gather", "split", "eqnarray"]);
/** 글자 덩어리로 나가면 한글 수식이 낱말(기호·구조)로 읽는 것 — 글자마다 띄운다. 함수 이름(sin·log 등)은 뜻대로 두려고 넣지 않음 */
export const FUNCS = new Set(["sin", "cos", "tan", "csc", "sec", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "log", "ln", "exp", "max", "min", "det", "gcd", "deg", "dim", "arg", "mod", "lim"]);

/** \textcircled 의 안 글자 → 동그라미 글자(숫자 1~20 · 영문 · 한글 자음 ㄱ~ㅎ · 가~하). 없으면 "" */
export function circledOf(x: string): string {
  if (/^\d+$/.test(x) && +x >= 1 && +x <= 20) return String.fromCodePoint(0x2460 + +x - 1);
  if (/^[a-z]$/.test(x)) return String.fromCodePoint(0x24d0 + x.charCodeAt(0) - 97);
  if (/^[A-Z]$/.test(x)) return String.fromCodePoint(0x24b6 + x.charCodeAt(0) - 65);
  const j = "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ".indexOf(x);
  if (x.length === 1 && j >= 0) return String.fromCodePoint(0x3260 + j);
  const k = "가나다라마바사아자차카타파하".indexOf(x);
  if (x.length === 1 && k >= 0) return String.fromCodePoint(0x326e + k);
  return "";
}
/** \ce{…} 쉬운 화학식 → 한글 수식(세운 글자). 원소·괄호·계수, 원소 뒤 숫자는 아래 첨자, ^ 뒤 또는 끝의 +·- 전하는 위 첨자,
 *  -> <- <=> <-> 화살표 · + · 상태 (s)(l)(g)(aq) · 띄어쓰기. 그 밖의 글자(\ 명령 · 중괄호 · 한글 등)가 있으면 "" (바꾸지 못함) */
export function chemOf(x: string): string {
  const s = x.trim();
  if (!s || /[\\{}$&#%]/.test(s) || /[^\x20-\x7e]/.test(s)) return "";
  const out: string[] = [];
  const re = /\s+|<=>|<->|->|<-|\^\s*\d*[+-]|\((?:s|l|g|aq)\)|[A-Z][a-z]?|[()[\]]|\d+|[+-]|\.|=|[a-z]+/g;
  let pos = 0, prev = "";
  for (const m of s.matchAll(re)) {
    if (m.index !== pos) return "";
    const t = m[0];
    pos += t.length;
    if (/^\s+$/.test(t)) { prev = " "; continue; }
    if (t === "->" || t === "<-" || t === "<=>" || t === "<->") { out.push(t === "<=>" ? "⇌" : t); prev = t; continue; }
    if (t.startsWith("^")) { out.push("^{" + t.slice(1).trim() + "}"); prev = t; continue; }
    if (/^\d+$/.test(t) && /^[A-Za-z)\]]$/.test(prev.slice(-1))) { out.push("_{" + t + "}"); prev = t; continue; }
    if (/^[+-]$/.test(t) && /^[A-Za-z)\]\d]$/.test(prev.slice(-1)) && (pos === s.length || /^\s/.test(s.slice(pos)))) { out.push("^{" + t + "}"); prev = t; continue; }
    out.push(t === "(" || t === ")" || t === "[" || t === "]" || t === "+" || t === "-" || t === "=" ? t : t.startsWith("(") ? t : t);
    prev = t;
  }
  if (pos !== s.length) return "";
  return "rm {" + out.join(" ") + "}";
}

