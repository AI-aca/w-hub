// 원본 HTML 글자와 W-HUB 화면을 같은 규칙으로 잘라 비교하는 도구(대조 시험 전용).
//   ser(템플릿): lit-html 템플릿을 HTML 글자로 펼친다(글자는 원본 esc 와 같게 바꿈, @이벤트·.속성 묶기는 뺌, ?불리언 속성은 참이면 이름만).
//   tokens(HTML): 주석·그래프(canvas·svg)를 빼고, 여는 태그마다 '<태그.class…[cs=][rs=][checked][disabled]', 닫는 태그마다 '</태그',
//                 글자 조각마다 공백을 한 칸으로 줄인 글자. 성적표 바깥 상자 class(원본 rp, W-HUB mrp)는 같은 것으로 본다.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
type TR = { strings: readonly string[]; values: readonly unknown[] };
const isTR = (v: unknown): v is TR => !!v && typeof v === "object" && "strings" in v && "values" in v;

export function ser(v: unknown): string {
  if (v == null || v === false || typeof v === "symbol" || typeof v === "function") return "";
  if (Array.isArray(v)) return v.map(ser).join("");
  if (!isTR(v)) return esc(String(v));
  let out = v.strings[0];
  v.values.forEach((x, i) => {
    const m = out.match(/\s([?.@])([\w-]+)=$/);
    const inTag = out.lastIndexOf("<") > out.lastIndexOf(">");
    if (m) { out = out.slice(0, -m[0].length); if (m[1] === "?" && x) out += ` ${m[2]}`; }
    else if (inTag && /=$/.test(out)) out += `"${esc(String(x ?? ""))}"`;
    else if (inTag) out += esc(String(x ?? ""));
    else out += ser(x);
    out += v.strings[i + 1];
  });
  return out;
}

const dec = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, n: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " }[n]!));
export function tokens(src: string, orig = false): string[] {
  const h = src.replace(/<!--[\s\S]*?-->/g, "").replace(/<canvas\b[\s\S]*?<\/canvas>/g, "").replace(/<svg\b[\s\S]*?<\/svg>/g, "");
  const out: string[] = [];
  for (const m of h.matchAll(/<(\/?)([a-zA-Z0-9]+)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g)) {
    if (m[4] != null) { const t = dec(m[4]).replace(/\s+/g, " ").trim(); if (t) out.push(t); continue; }
    if (m[1]) { out.push(`</${m[2].toLowerCase()}`); continue; }
    const attrs = new Map<string, string>();
    for (const a of m[3].matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attrs.set(a[1].toLowerCase(), dec(a[2] ?? a[3] ?? a[4] ?? ""));
    const cls = (attrs.get("class") ?? "").split(/\s+/).filter(Boolean).map((c) => (orig && c === "rp" ? "mrp" : c));
    let t = `<${m[2].toLowerCase()}${cls.map((c) => "." + c).join("")}`;
    if (attrs.has("colspan")) t += `[cs=${attrs.get("colspan")}]`;
    if (attrs.has("rowspan")) t += `[rs=${attrs.get("rowspan")}]`;
    if (attrs.has("checked")) t += "[checked]";
    if (attrs.has("disabled")) t += "[disabled]";
    out.push(t);
  }
  return out;
}
