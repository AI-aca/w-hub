// 화면에 보이는 글자만 뽑기(ui-check 의 낱말 규칙 · guide-names-check 가 같이 쓴다).
//   TS 원본 → 토막 [{ line, k, t }]. 토막 = 글자 한 덩이(따옴표 글 하나, 또는 html`…` 안에서 태그와 태그 사이 글 하나).
//   k  : btn·th·h1~h3·label·option·a·td·summary(그 태그 안의 글) · @title·@aria-label·@placeholder 등(칸 이름) · text(그 밖의 화면 글) · str(따옴표 글)
//   t  : 빈칸을 하나로 줄인 글. ${…} 자리는 ◇
//   빼는 것: 주석 · 정규식 · import · 견주는 값(=== "…"·case "…") · 보이지 않는 속성(class·data-… 등) · <style>. 한글이 없는 글도 뺀다.
// 한계: 서버가 보낸 글 · 여러 조각을 코드로 이어 붙인 글은 모른다. 따옴표 글에는 화면에 안 나오는 값(저장 값 등)이 섞인다.
const KO = /[가-힣]/;
const CMP = new Set(["===", "!==", "==", "!=", "case", "from", "import"]);
const REGEX_AFTER = /^(?:[(,=:[!&|?{};+\-*%<>~^]|=>|===|!==|==|!=|&&|\|\||\?\?|return|typeof|case|in|of)$/;
const SHOWN_ATTR = /^(?:title|aria-label|placeholder|alt|label|aria-description)$/;
const VOID_TAG = /^(?:br|input|img|hr|col|meta|link|path|rect|circle|line)$/;
const KIND_TAG = new Set(["th", "h1", "h2", "h3", "option", "label", "a", "summary", "td"]);

/** 소스 → 글자열 토큰([{ p, t, cmp }] 따옴표 글 · [{ p, t, map, html }] 템플릿) */
function strings(src) {
  const out = [], n = src.length;
  let i = 0, prev = "(";
  const quoted = (q) => {
    const p = i++; let t = "";
    while (i < n && src[i] !== q && src[i] !== "\n") {
      if (src[i] === "\\") { t += src[i + 1] === "n" ? "\n" : src[i + 1]; i += 2; } else t += src[i++];
    }
    i++;
    return { p, t };
  };
  const regex = () => {
    let cls = false; i++;
    while (i < n && src[i] !== "\n") {
      const c = src[i];
      if (c === "\\") { i += 2; continue; }
      if (c === "[") cls = true; else if (c === "]") cls = false; else if (c === "/" && !cls) { i++; break; }
      i++;
    }
    while (/[a-z]/.test(src[i] ?? "")) i++;
  };
  const template = (tag) => {
    const p = i++, map = []; let t = "";
    const push = (c, at) => { t += c; map.push(at); };
    while (i < n && src[i] !== "`") {
      if (src[i] === "\\") { push(src[i + 1] === "n" ? "\n" : src[i + 1], i); i += 2; }
      else if (src[i] === "$" && src[i + 1] === "{") { push("◇", i); i += 2; code(true); i++; }
      else { push(src[i], i); i++; }
    }
    i++;
    out.push({ p, t, map, html: tag === "html" || tag === "svg" || /<\/?[a-z][^>]*>/.test(t) });
  };
  /** inner = ${…} 안(닫는 } 에서 멈춤) */
  function code(inner) {
    let depth = 0; prev = "(";
    while (i < n) {
      const c = src[i], two = src.slice(i, i + 2), three = src.slice(i, i + 3);
      if (/\s/.test(c)) i++;
      else if (two === "//") { while (i < n && src[i] !== "\n") i++; }
      else if (two === "/*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; }
      else if (c === '"' || c === "'") {
        const before = prev, s = quoted(c);
        out.push({ ...s, cmp: CMP.has(before) || /^\s*[!=]==/.test(src.slice(i, i + 12)) });
        prev = "글";
      } else if (c === "`") { template(prev); prev = "글"; }
      else if (c === "/" && REGEX_AFTER.test(prev)) { regex(); prev = "글"; }
      else if (/[\w$가-힣]/.test(c)) { let w = ""; while (i < n && /[\w$가-힣]/.test(src[i])) w += src[i++]; prev = w; }
      else {
        if (inner && c === "{") depth++;
        if (inner && c === "}" && depth-- === 0) return;
        prev = three === "===" || three === "!==" ? three : ["==", "!=", "=>", "&&", "||", "??"].includes(two) ? two : c;
        i += prev.length;
      }
    }
  }
  code(false);
  return out;
}

/** 화면에 보이는 글자 토막들 */
export function shownText(src) {
  const starts = [0], seg = [];
  for (let k = 0; k < src.length; k++) if (src[k] === "\n") starts.push(k + 1);
  const lineAt = (p) => { let a = 0, b = starts.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (starts[m] <= p) a = m; else b = m - 1; } return a + 1; };
  const add = (p, k, raw) => { const t = raw.replace(/\s+/g, " ").trim(); if (KO.test(t)) seg.push({ line: lineAt(p), k, t }); };
  for (const o of strings(src)) {
    if (!KO.test(o.t)) continue;
    if (!o.html) { if (!o.cmp) add(o.p, "str", o.t); continue; }
    const t = o.t.replace(/<!--[\s\S]*?-->/g, (m) => " ".repeat(m.length)), stack = [];
    for (const m of t.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)|</g)) {
      if (m[4] !== undefined) {
        const last = stack.at(-1);
        if (last !== "style" && last !== "script") add(o.map[m.index], stack.includes("button") ? "btn" : KIND_TAG.has(last) ? last : "text", m[4]);
      } else if (m[2] && m[1]) { const k = stack.lastIndexOf(m[2]); if (k >= 0) stack.length = k; }
      else if (m[2]) {
        for (const a of m[3].matchAll(/([\w.@?:-]+)=(?:"([^"]*)"|'([^']*)')/g)) {
          const nm = a[1].replace(/^\./, "");
          if (SHOWN_ATTR.test(nm)) add(o.map[m.index + m[0].indexOf(a[0])], `@${nm}`, a[2] ?? a[3]);
        }
        if (!VOID_TAG.test(m[2]) && !m[3].endsWith("/")) stack.push(m[2]);
      }
    }
  }
  return seg;
}
/** 이름(단추·제목·표 머리·칸 이름·짧은 글)인가, 문장인가 */
export const isLabel = (x) => /^(btn|th|h[1-3]|label|option|a|summary|@)/.test(x.k)
  || (x.t.length <= 24 && !/니다|세요|까요|시오/.test(x.t) && !/[.?]$/.test(x.t));
