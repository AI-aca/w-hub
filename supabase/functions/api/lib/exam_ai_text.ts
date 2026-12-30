// 시험지 AI 분석(항목 150) — AI 가 문항 내용·메모·총평에 쓴 수식($...$ LaTeX)을 읽을 수 있는 글로 바꾼다(총괄 결정 — 원장님 지시문은 그대로 두고 앱이 처리).
//   문항 입력 표·문항 리포트·홈페이지 보내기는 저장된 글을 그대로 보이므로, AI 결과를 초안·시험에 넣기 전에 한 번 바꾼다.
//   한글 파일(HWPX)의 본문은 ② 원문(blocks)을 한글 수식으로 바꾸는 길(lib/hwpx)이라 이 파일과 상관없다.
//   예: '$x^{2}-4x+3=0$' → 'x²-4x+3=0' · '$\frac{8}{3}xy$' → '8/3xy' · '$\sqrt{4x^2-4x+1}$' → '√(4x²-4x+1)' · '$\overline{AB}$' → 'AB̅'.
//   모르는 명령은 이름을 떼고 안의 글만 남긴다(글이 사라지지 않게). $ 가 짝이 맞지 않으면 그 자리는 그대로 둔다.

const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "n": "ⁿ", "(": "⁽", ")": "⁾", "°": "°", "'": "′" };
const SUB: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "(": "₍", ")": "₎" };
const SYM: Record<string, string> = {
  neq: "≠", ne: "≠", leq: "≤", le: "≤", geq: "≥", ge: "≥", times: "×", div: "÷", pm: "±", mp: "∓", cdot: "·", angle: "∠", triangle: "△", square: "□",
  pi: "π", alpha: "α", beta: "β", gamma: "γ", theta: "θ", circ: "°", degree: "°", infty: "∞", therefore: "∴", because: "∵", perp: "⊥", parallel: "∥",
  sim: "∽", equiv: "≡", approx: "≈", rightarrow: "→", to: "→", leftarrow: "←", Rightarrow: "⇒", cdots: "⋯", ldots: "…", dots: "…", in: "∈", subset: "⊂", cup: "∪", cap: "∩",
  "{": "{", "}": "}", "%": "%", ",": " ", ";": " ", ":": " ", "!": "", quad: " ", qquad: " ", " ": " ", left: "", right: "", displaystyle: "",
};
/** 뒤 이름에 붙여 쓰는 기호(∠ABC · △ABC · □ABCD) */
const PREFIX = new Set(["angle", "triangle", "square"]);
/** 같은 자리의 위·아래 첨자 글자로(모두 바꿀 수 있을 때만), 아니면 ^(…)·_(…) */
const script = (t: string, map: Record<string, string>, mark: string) => ([...t].every((c) => map[c]) ? [...t].map((c) => map[c]).join("") : `${mark}(${t})`);
const wrap = (t: string) => (/^[\w.]+$/u.test(t) ? t : `(${t})`);

/** 중괄호 한 묶음을 읽는다: s[i] 가 '{' 이면 짝 '}' 까지, 아니면 글자(또는 \명령) 하나 */
function group(s: string, i: number): [string, number] {
  while (s[i] === " ") i++;
  if (s[i] === "{") {
    let d = 0;
    for (let j = i; j < s.length; j++) {
      if (s[j] === "{") d++;
      else if (s[j] === "}" && --d === 0) return [s.slice(i + 1, j), j + 1];
    }
    return [s.slice(i + 1), s.length];
  }
  if (s[i] === "\\") { const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i)); return m ? [m[0], i + m[0].length] : ["", i + 1]; }
  return [s[i] ?? "", i + 1];
}

/** LaTeX 수식 하나(달러 없이) → 글 */
export function mathText(s: string): string {
  let out = "", i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\") {
      const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i));
      const name = m ? m[1] : "";
      i += m ? m[0].length : 1;
      if (name === "frac" || name === "dfrac" || name === "tfrac") {
        const [a, j] = group(s, i), [b, k] = group(s, j);
        out += `${wrap(mathText(a))}/${wrap(mathText(b))}`; i = k;
      } else if (name === "sqrt") {
        let n = "";
        if (s[i] === "[") { const e = s.indexOf("]", i); n = s.slice(i + 1, e < 0 ? s.length : e); i = e < 0 ? s.length : e + 1; }
        const [a, j] = group(s, i);
        out += `${n ? script(mathText(n), SUP, "^") : ""}√${wrap(mathText(a))}`; i = j;
      } else if (["overline", "bar", "overrightarrow", "vec", "overleftrightarrow", "widehat", "hat", "underline"].includes(name)) {
        const [a, j] = group(s, i), t = mathText(a);
        out += name === "underline" ? t : name === "widehat" ? `⌒${t}` : name === "hat" ? t : [...t].map((x) => x + (name === "overline" || name === "bar" ? "\u0305" : "\u20D7")).join("");
        i = j;
      } else if (["mathrm", "text", "textrm", "mathbf", "mathit", "operatorname", "boldsymbol", "mbox"].includes(name)) {
        const [a, j] = group(s, i); out += mathText(a); i = j;
      } else if (name in SYM) {
        out += SYM[name];
        if (PREFIX.has(name)) while (s[i] === " ") i++; // '\angle ABC' → '∠ABC'(뒤 이름에 붙는 기호)
      }
      else if (/^[A-Za-z]+$/.test(name)) out += /^(sin|cos|tan|log|ln|lim|max|min)$/.test(name) ? name : "";
      else out += name;
    } else if (c === "^" || c === "_") {
      const [a, j] = group(s, i + 1);
      out += script(mathText(a), c === "^" ? SUP : SUB, c); i = j;
    } else if (c === "{" || c === "}") i++;
    else if (c === "~") { out += " "; i++; }
    else { out += c; i++; }
  }
  return out.replace(/ {2,}/g, " ");
}

/** 글 안의 $...$(또는 $$...$$) 수식을 모두 글로. 수식이 없으면 그대로 */
export function latexText(v: string): string {
  if (!v || !v.includes("$")) return v;
  return v.replace(/\$\$([^$]+)\$\$|\$([^$]+)\$/g, (_m, a: string | undefined, b: string | undefined) => mathText((a ?? b ?? "").trim()));
}

/** '~입니다 · ~합니다 · ~요'로 끝나지 않는 문장들(원장님 12-29 — 기출 분석 글의 말투). 끝의 문장 부호 · 괄호 설명은 떼고 본다.
 *  headings = 제목 줄이 있는 글(총평): 문장 부호 없이 '~다 · ~함 · ~임 · ~음 · ~됨'으로도 끝나지 않는 줄은 제목으로 보고 세지 않는다 */
export function plainEnds(text: string, headings = false): string[] {
  return String(text ?? "").split(/\n+|(?<=[가-힣)\]"'][.!?])\s+/).map((s) => s.trim()).filter((s) => {
    const t = s.replace(/[\s.!?…"'”’]+$/, "").replace(/\s*[([][^()[\]]*[)\]]$/, "").replace(/[\s.!?…"'”’]+$/, "");
    if (!/[가-힣]/.test(t) || /(니다|니까|요)$/.test(t)) return false;
    return !headings || /[.!?]$/.test(s) || /[다함임음됨]$/.test(t);
  });
}
