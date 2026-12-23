// 문항·지문·보기·묶음 글의 서식(HTML) 거름 — 서버 저장(문제은행)·응시 화면으로 보낼 때·화면에 그릴 때 모두 이 한 파일을 쓴다(화면은 web/src/shared/ui/rich.ts).
//   원본(옛 온라인 진단 script.js sanitizePastedHtml L14026)은 붙여넣을 때 굵게·밑줄·기울임·줄바꿈만 남기고, 글자 모양(style)의 굵게·밑줄을 태그로 바꿨다.
//   응시 화면은 저장된 글을 그대로 innerHTML 로 그렸다(renderSubQuestion L15013 · renderChoices L15071 — 질문의 줄바꿈은 <br>).
//   W-HUB: 남기는 태그는 아래 KEEP 뿐이고 속성은 하나도 내보내지 않는다(스크립트·이벤트·주소가 들어갈 자리가 없음).
//     script·style 같은 태그는 안의 글까지 버리고, 그 밖의 태그는 껍데기만 벗긴다(글은 남김). 문단(p·div 등)은 줄바꿈으로.
//     원본과 일부러 다름: 원본 저장본에 남아 있던 다른 글자 모양(색·크기·가운데 정렬)은 버린다 — 굵게·기울임·밑줄만 태그로 살린다.
//   화면은 이 결과를 다시 richTree 로 나무로 풀어 정해진 태그만 그린다(innerHTML 을 쓰지 않음 — 거름이 둘).
//   알 수 없는 꺾쇠는 글자로 남긴다(검수 Rv279 낮음 2): 예전에 날글로 저장한 "<A>와 <B>" "<Note>" 같은 글(옮겨 온 옛 문항 포함)이
//     태그로 읽혀 사라지지 않게 — HTML 태그 이름이 아니거나, 속성 없는 대문자 한 글자(<A> <B> <I> <P>)는 태그가 아니라 글자다.
//     대문자 한 글자라도 속성이 있거나(<B CLASS=x>) 그 태그를 닫는 짝(</B>)이면 태그로 본다. 글자로 남긴 꺾쇠는 &lt; &gt; 로 바뀌어 실행될 자리가 없다.

/** 남기는 태그(원본 이름 → 내보내는 이름) */
const KEEP: Record<string, RichTag> = {
  b: "b", strong: "b", i: "i", em: "i", u: "u", ins: "u", s: "s", strike: "s", del: "s", sub: "sub", sup: "sup", ul: "ul", ol: "ol", li: "li",
};
export type RichTag = "b" | "i" | "u" | "s" | "sub" | "sup" | "ul" | "ol" | "li";
/** 줄바꿈으로 바꾸는 문단 태그 */
const BLOCK = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "tr", "table", "section", "article", "header", "footer", "pre", "hr"]);
/** 안의 글까지 버리는 태그 */
const DROP = new Set(["script", "style", "iframe", "object", "noscript", "template", "svg", "math", "textarea", "select", "head", "title", "xml", "frameset", "noembed"]);
/** 껍데기만 벗기는 HTML 태그 이름(이 밖의 이름은 글자 — 이름에 : 나 - 가 든 워드(o:p)·사용자 태그는 태그로 본다) */
const KNOWN = new Set([...Object.keys(KEEP), ...BLOCK, ...DROP, "br", "span", "a", "font", "img", "input", "button", "label", "details", "summary", "mark", "small", "big",
  "code", "kbd", "samp", "var", "cite", "q", "dfn", "abbr", "time", "data", "tt", "center", "nav", "main", "aside", "figure", "figcaption", "picture", "source",
  "video", "audio", "track", "embed", "canvas", "map", "area", "form", "fieldset", "legend", "option", "optgroup", "datalist", "output", "progress", "meter", "dialog",
  "menu", "dl", "dt", "dd", "thead", "tbody", "tfoot", "td", "th", "caption", "col", "colgroup", "wbr", "bdi", "bdo", "ruby", "rt", "rp", "link", "meta", "base",
  "body", "html", "frame", "marquee", "blink", "image", "xmp", "plaintext", "listing", "slot", "search", "hgroup", "address", "param", "applet", "basefont",
  "noframes", "isindex", "keygen", "nobr", "acronym", "u", "s"]);
/** 글자로 남길 꺾쇠 덩어리 → 문자 참조(이미 있는 참조는 그대로) */
const asText = (t: string) => t.replace(/&(?!(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const TOKEN = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*>?|<\?[^>]*>?|<\/?([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<|>|&(?:#[0-9]{1,7};|#[xX][0-9a-fA-F]{1,6};|[a-zA-Z][a-zA-Z0-9]{1,31};)?|[^<>&]+/g;

/** style 속성의 굵게·기울임·밑줄 → 태그(원본 sanitizePastedHtml 의 fontWeight ≥ 600 · textDecoration underline 과 같은 판단 + 기울임) */
function styleTags(attrs: string): RichTag[] {
  const m = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
  if (!m) return [];
  const st = (m[1] ?? m[2] ?? m[3] ?? "").toLowerCase();
  const out: RichTag[] = [];
  const fw = /font-weight\s*:\s*([a-z0-9]+)/.exec(st)?.[1] ?? "";
  if (fw === "bold" || fw === "bolder" || Number(fw) >= 600) out.push("b");
  if (/font-style\s*:\s*(italic|oblique)/.test(st)) out.push("i");
  if (/text-decoration(?:-line)?\s*:[^;]*underline/.test(st)) out.push("u");
  return out;
}

/** 서식 글 거르기: 결과에는 KEEP 태그(속성 없음)·<br>·글·문자 참조만 남는다. 짝이 안 맞는 태그는 닫아 준다 */
export function cleanRich(raw: unknown): string {
  const src = String(raw ?? "");
  if (!src) return "";
  const out: string[] = [];
  const stack: { name: string; closes: RichTag[] }[] = [];
  let lineStart = true; // 지금 줄에 아직 글이 없음 — 문단 경계가 겹쳐도 줄은 한 번만 바꾼다
  const brk = () => { if (!lineStart) { out.push("<br>"); lineStart = true; } };
  const closeTo = (i: number) => { while (stack.length > i) for (const t of stack.pop()!.closes.reverse()) out.push(`</${t}>`); };
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(src); m; m = TOKEN.exec(src)) {
    const tok = m[0];
    if (m[1]) {
      const name = m[1].toLowerCase(), end = tok[1] === "/", attrs = m[2] ?? "", self = /\/\s*$/.test(attrs);
      const letter = /^[A-Z]$/.test(m[1]) && !attrs.trim() && !(end && stack.some((x) => x.name === name)); // <A> <B> 같은 옛 글(닫는 짝이면 태그)
      if (!DROP.has(name) && (letter || !(KNOWN.has(name) || /[:-]/.test(name)))) { lineStart = false; out.push(asText(tok)); continue; }
      if (DROP.has(name)) {
        if (!end && !self) { // 닫는 태그까지 통째로 버림(없으면 끝까지)
          const close = new RegExp(`</${name}\\s*>`, "ig");
          close.lastIndex = TOKEN.lastIndex;
          const c = close.exec(src);
          TOKEN.lastIndex = c ? close.lastIndex : src.length;
        }
        continue;
      }
      if (name === "br") { out.push("<br>"); lineStart = true; continue; }
      if (BLOCK.has(name)) { brk(); continue; }
      if (end) {
        for (let i = stack.length - 1; i >= 0; i--) if (stack[i].name === name) { closeTo(i); break; }
        continue;
      }
      if (self) continue;
      // 구글 문서는 글 전체를 <b style="font-weight:normal"> 로 감싸 보낸다 — 굵기를 보통으로 적은 b 는 굵게로 치지 않는다
      const keep = KEEP[name] === "b" && /font-weight\s*:\s*(?:normal|[1-5]00)\b/i.test(attrs) ? undefined : KEEP[name];
      const closes: RichTag[] = keep ? [keep] : styleTags(attrs);
      for (const t of closes) out.push(`<${t}>`);
      stack.push({ name, closes }); // 껍데기만 벗기는 태그도 쌓아 둔다(닫는 태그가 바깥의 같은 이름을 잘못 닫지 않게)
      continue;
    }
    if (tok.startsWith("<!") || tok.startsWith("<?")) continue; // 주석·선언
    if (lineStart && !tok.trim()) continue; // 문단 사이의 빈칸·줄바꿈 글자
    lineStart = false;
    if (tok === "<") out.push("&lt;");
    else if (tok === ">") out.push("&gt;");
    else if (tok === "&") out.push("&amp;");
    else out.push(tok);
  }
  closeTo(0);
  let r = out.join("");
  for (let prev = ""; prev !== r;) { prev = r; r = r.replace(/<(b|i|u|s|sub|sup|ul|ol|li)><\/\1>/g, ""); } // 빈 태그(겹쳐 있어도)
  return r.replace(/(?:<br>\s*){3,}/g, "<br><br>").replace(/^(?:\s*<br>)+/, "").replace(/(?:<br>\s*)+$/, "").trim();
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: "\u00a0", middot: "·", hellip: "…", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’",
  ndash: "–", mdash: "—", times: "×", divide: "÷", deg: "°", rarr: "→", larr: "←", uarr: "↑", darr: "↓", bull: "•", laquo: "«", raquo: "»", plusmn: "±",
};
/** 문자 참조 풀기(모르는 이름은 글자 그대로) */
export function unEntity(s: string): string {
  return s.replace(/&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/g, (all, e: string) => {
    if (e[0] !== "#") return NAMED[e] ?? all;
    const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
  });
}

/** 화면이 그리는 나무: 글자 또는 { t: 태그, k: 아이들 } · 줄바꿈은 "\n" 글자 */
export type RichNode = string | { t: RichTag; k: RichNode[] };
/** 거른 뒤 나무로(저장된 글의 맨 줄바꿈 글자도 줄바꿈 — 원본 질문의 \n → <br>, W-HUB 글 칸에서 넣은 줄) */
export function richTree(raw: unknown): RichNode[] {
  const clean = cleanRich(raw);
  const root: RichNode[] = [];
  const stack: { t: RichTag; k: RichNode[] }[] = [];
  const here = () => (stack.length ? stack[stack.length - 1].k : root);
  const text = (s: string) => { if (!s) return; const k = here(), last = k[k.length - 1]; if (typeof last === "string") k[k.length - 1] = last + s; else k.push(s); };
  for (const m of clean.matchAll(/<(\/?)(b|i|u|s|sub|sup|ul|ol|li|br)>|[^<]+|</g)) {
    if (m[2] === "br") { text("\n"); continue; }
    if (m[2]) {
      const t = m[2] as RichTag;
      if (m[1]) { const i = stack.map((x) => x.t).lastIndexOf(t); if (i >= 0) stack.length = i; continue; }
      const node = { t, k: [] as RichNode[] };
      here().push(node);
      stack.push(node);
      continue;
    }
    text(unEntity(m[0]));
  }
  return root;
}

/** 글자만(목록 한 줄·AI 자료·찾기): 줄바꿈은 빈칸 하나 */
export function richPlain(raw: unknown): string {
  const walk = (ns: RichNode[]): string => ns.map((n) => (typeof n === "string" ? n : walk(n.k) + (n.t === "li" ? " " : ""))).join("");
  return walk(richTree(raw)).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}
