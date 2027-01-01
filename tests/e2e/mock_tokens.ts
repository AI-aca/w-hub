// 원본 HTML 글자와 W-HUB 화면을 같은 규칙으로 잘라 비교하는 도구(대조 시험 전용).
//   ser(템플릿): lit-html 템플릿을 HTML 글자로 펼친다(글자는 원본 esc 와 같게 바꿈, @이벤트·.속성 묶기는 뺌, ?불리언 속성은 참이면 이름만).
//   tokens(HTML): 주석·그래프(canvas·svg)를 빼고, 여는 태그마다 '<태그.class…[cs=][rs=][checked][disabled]', 닫는 태그마다 '</태그',
//                 글자 조각마다 공백을 한 칸으로 줄인 글자. 성적표 바깥 상자 class(원본 rp, W-HUB mrp)는 같은 것으로 보고,
//                 W-HUB 표 상자(.tbox — 좁은 화면 옆 밀림 전용 껍질)는 원본에 없으므로 대조에서 뺀다.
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

/** 일부러 다름(총괄 결정 12-25): 추이의 석차 뒤 인원 · 석차 눈금은 응시 줄 수(N)가 아니라 그 값이 있는 학생 수(cols[g].n).
 *  원본 추이 함수는 늘 k.cols[g] 를 읽은 바로 뒤에 k.N 을 읽으므로, N 이 방금 읽은 열의 인원을 돌려주게 감싸 원본 함수를 그대로 쓴다 */
// deno-lint-ignore no-explicit-any
export function perSubject(k: any): any {
  let last = "tot";
  const cols = new Proxy(k.cols, { get: (t, g) => { last = String(g); return t[g]; } });
  return { ...k, cols, get N() { return k.cols[last].n; } };
}

const dec = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, n: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " }[n]!));
/** 일부러 다름(낱말, 2026-12-29): 수학 + 과학 합의 이름을 '총점' 하나로, 작을수록 잘한 백분위는 '상위 %' 로 보인다(값은 원본과 같음) */
const NOW = new Map([["종합", "총점"], ["종합 점수", "총점"], ["백분위", "상위 %"], ["환산 백분위", "환산 상위 %"], ["환산 점수", "환산 총점"]]);
const word = (t: string): string => NOW.get(t) ?? t.replace("종합 점수는 수학·과학", "총점은 수학·과학");
export function tokens(src: string, orig = false): string[] {
  const h = src.replace(/<!--[\s\S]*?-->/g, "").replace(/<canvas\b[\s\S]*?<\/canvas>/g, "").replace(/<svg\b[\s\S]*?<\/svg>/g, "");
  const out: string[] = [];
  const skipDiv: boolean[] = []; // 순수 표 상자 래퍼 <div class="tbox"> 의 짝 </div> 건너뛰기
  for (const m of h.matchAll(/<(\/?)([a-zA-Z0-9]+)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g)) {
    if (m[4] != null) { const t = dec(m[4]).replace(/\s+/g, " ").trim(); if (t) out.push(word(t)); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      if (tag === "div" && skipDiv.pop()) continue;
      out.push(`</${tag}`);
      continue;
    }
    const attrs = new Map<string, string>();
    for (const a of m[3].matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attrs.set(a[1].toLowerCase(), dec(a[2] ?? a[3] ?? a[4] ?? ""));
    const rawCls = (attrs.get("class") ?? "").split(/\s+/).filter(Boolean);
    const isTboxWrap = !orig && tag === "div" && rawCls.length === 1 && rawCls[0] === "tbox";
    if (tag === "div") skipDiv.push(isTboxWrap);
    if (isTboxWrap) continue;
    const cls = rawCls.filter((c) => orig || c !== "tbox").map((c) => (orig && c === "rp" ? "mrp" : c));
    let t = `<${tag}${cls.map((c) => "." + c).join("")}`;
    if (attrs.has("colspan")) t += `[cs=${attrs.get("colspan")}]`;
    if (attrs.has("rowspan")) t += `[rs=${attrs.get("rowspan")}]`;
    if (attrs.has("checked")) t += "[checked]";
    if (attrs.has("disabled")) t += "[disabled]";
    out.push(t);
  }
  return out;
}

/** 일부러 다름(성적표 머리·꼬리의 기관 이름): 원본은 기관 로고 그림과 꼬리 왼쪽에 기관 이름을 박아 두었고, W-HUB 는 관리 설정 로고(없으면 글자 표시 W 상자)와
 *  작업공간 이름(서버가 주는 값)을 쓴다. 대조에서 머리 그림 자리는 '머리 그림' 하나로, 꼬리 왼쪽 칸(첫 span)은 통째로 같은 표시로 바꾼다 — 시험 이름·차수는 머리(t2)에서 그대로 대조된다 */
export function orgFree(t: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "<img") { out.push("(머리 그림)"); continue; }
    if (t[i] === "<div.wmark" && t[i + 1] === "W" && t[i + 2] === "</div") { out.push("(머리 그림)"); i += 2; continue; }
    out.push(t[i]);
    if (t[i] === "<div.foot" && t[i + 1] === "<span") { i++; out.push("<span", "(꼬리 왼쪽 — 작업공간 이름)"); while (i + 1 < t.length && t[i + 1] !== "</span") i++; }
  }
  return out;
}

// deno-lint-ignore no-explicit-any
type Cfg = any;
/** 문항이 하나도 없는 과목인지(시험 쪽에서 따로 셈 — 화면 코드의 hasItems 를 쓰지 않음) */
const noItem = (c: Cfg, key: string): boolean => {
  const n = (x: Cfg, areas: string[]) => x.items.filter((q: { area: string }) => areas.includes(q.area)).length;
  const m = key[0] === "m" || key === "tot" || key === "conv", s = key[0] === "s" || key === "tot" || key === "conv", at = /\d/.test(key) ? Number(key.slice(1)) : -1;
  return (m ? n(c.math, at < 0 ? c.math.areas : [c.math.areas[at]]) : 0) + (s ? n(c.sci, at < 0 ? c.sci.areas : [c.sci.areas[at]]) : 0) === 0;
};
/** 바꾼 자리(off) · 그대로 둔 미응시(kept)의 수 — 둘 다 견주어졌는지 시험이 확인한다 */
export const SEEN = { off: 0, kept: 0 };
/** 일부러 다름(총괄 결정 01-01, 대조표 51번 16-4 의 23): 문항이 하나도 없는 과목의 '미응시' 자리만 '-' 로 읽는다. 있는 과목을 안 본 '미응시'는 그대로 두어 원본과 같아야 한다.
 *  원본 성적표(t = tokens 결과)에서 상위 % 줄의 칸 차례: 첫 표 = 영역 · 과목 계 · 총점, 둘째(환산 표) = 수학 · 과학 · 환산. 맨 위 '환산 상위 %' 칸도 */
export function reportOff(t: string[], c: Cfg): string[] {
  const all = [...c.math.areas.map((_: string, i: number) => "m" + i), "mt", ...c.sci.areas.map((_: string, i: number) => "s" + i), "st", "tot"], rows = [all, ["mt", "st", "conv"]], out = [...t];
  const put = (i: number, key: string) => { if (out[i] !== "미응시") return; if (noItem(c, key)) { out[i] = "-"; SEEN.off++; } else SEEN.kept++; };
  let row = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "환산 상위 %") { let j = i + 1; while (j < t.length && !/^<div\.v/.test(t[j])) j++; put(j + 1, "conv"); }
    if (t[i] !== "상위 %" || t[i - 1] !== "<th.rh" || row >= rows.length) continue;
    const keys = rows[row++]; let n = -1;
    for (let j = i + 1; t[j] !== "</tr"; j++) { if (t[j].startsWith("<td")) n++; else put(j, keys[n]); }
  }
  return out;
}
/** 원본 추이 표(t = tableTokens 결과)도 같게. cfgs = 줄마다 그 시험의 설정(칸 차례 = 환산 · 총점 · 수학 · 과학, 세 칸씩) */
export function trendOff(t: string[], cfgs: Cfg[]): string[] {
  const out = [...t]; let row = -1, n = 0;
  for (let i = t.indexOf("<tbody"); i >= 0 && i < t.length; i++) {
    if (t[i] === "<tr") { row++; n = -1; } else if (t[i].startsWith("<td")) n++;
    else if (t[i] === "미응시") { const key = ["conv", "tot", "mt", "st"][Math.floor(n / 3)]; if (noItem(cfgs[row], key)) { out[i] = "-"; SEEN.off++; } else SEEN.kept++; }
  }
  return out;
}

/** 표 대조(성적 추이 표 전용): 글자·칸 합치기(cs·rs)·글 속 태그(b·span.muted)만 본다. W-HUB 는 결과 표를 목록 표(table.t, 화면_기준 4-3)로 바꿔
 *  표·줄·칸의 class 와 바깥 상자(div.card)가 원본(div.tw > table.v)과 다르다 — 일부러 다름(모양만, 숫자·글자·칸 짜임은 같음). */
export const tableTokens = (src: string, orig = false): string[] =>
  tokens(src, orig).filter((t) => !/^<\/?div\b/.test(t)).map((t) => (/^<(table|thead|tbody|tr|th|td)\b/.test(t) ? t.replace(/\.[^.[\]]+/g, "") : t));
