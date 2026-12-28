// 시험지 AI 분석(항목 150) — 쪽 원문(② 결과) → 시험 문항 목록. 원장님 지시문 '앱 연결 시 확인할 동작'을 앱이 맡는 곳(AI 에 맡기지 않음).
//   문항 id: 앱이 쪽 열쇠와 쪽 안 차례로 매긴다('f1p2#3' — 다시 읽어도 같은 쪽·같은 자리면 같은 id). 객관식 1번과 서답형 1번은 번호 글자가 달라 따로 남는다.
//   이어진 문항: continued 이거나, 번호가 있고 바로 앞 문항과 같으면 앞 문항에 잇는다. 블록마다 출처 쪽(page)을 붙여 둔다(그림 자르기).
//     번호가 비었는데 continued 가 아니면 잇지 않고 따로 둔다(검수 Hx7Q 꼭 2 — 원본 merge_pages 는 이었으나 다른 문항 본문이 붙을 수 있어 일부러 다름). 검수 화면에 '번호 없음'.
//   쪽 종류(kind)가 표지·정답해설·빈쪽인 쪽의 문항·공통 자료는 시험 문항이 아니라 뺀다(원장님 지시문 2단계 — 정답표의 1·2·3 이 문항으로 들어가 번호가 겹치지 않게). 뺀 문항이 있으면 검수 화면에 알린다.
//   공통 지문·그림(shared): applies_to 에서 범위('1~3' · '[서답형 1~2]' · '3, 4' · '다음 글을 읽고 … [18~20]')를 칸 안 어디서든 찾아, 그 범위의 첫 문항 앞에 한 번만.
//     찾는 곳: 같은 쪽(그 자료 뒤) → 다음 쪽들. 앞 쪽은 보지 않는다. 같은 쪽에서 번호 숫자만 맞는 문항이 하나면 그 문항('1~2' ↔ '서답형 1').
//     그래도 못 찾으면 짐작해 붙이지 않고 빼 두며(한글 파일에 안 들어감) 검수 화면·내려받기 전에 알린다 — 선생님이 원문 편집에서 적용 문항을 고친다(검수 Hx7Q 꼭 3).
//   배점 합계: 원문 points 의 숫자만 더한다. 숫자가 없는 문항은 '배점 미확인'으로 따로 세고 100점을 가정하지 않는다.
//   원문 검사: kind 허용 값 · 선지 기호와 항목 수 · 그림 위치(0~1000, 넓이 있음). 고치지 않고 검수 화면에 보여 준다.
//   분석 대조: ③ 결과가 입력 문항마다 하나인지(빠짐 · 겹침 · 목록에 없는 문항)를 id(없으면 번호)로 맞춘다.
import type { DocBlock } from "./hwpx/source.ts";
import { cleanNo } from "./hwpx/tidy.ts";
import { josa } from "./josa.ts";

export type Box = [number, number, number, number];
/** 그림 위치: [위, 왼쪽, 아래, 오른쪽] 0~1000, 넓이·높이 5 이상(0.5%) */
export function boxOf(v: unknown): Box | null {
  if (!Array.isArray(v) || v.length !== 4 || !v.every((x) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1000)) return null;
  const [t, l, b, r] = v as number[];
  return b - t >= 5 && r - l >= 5 ? [t, l, b, r] : null;
}

export type Blk = Record<string, unknown> & { type?: unknown };
/** 그림 자리(쪽 열쇠 · box) */
export type ItemFig = { page: string; box: Box };
export interface TItem {
  id: string; number: string; pages: string[]; points: string; continued: boolean;
  blocks: (Blk & { page: string })[]; shared: { applies_to: string; page: string; blocks: (Blk & { page: string })[] }[];
}
export const KINDS = ["표지", "시험문항", "정답해설", "혼합", "빈쪽", "기타"];
/** 문항을 꺼내지 않는 쪽 종류 */
export const NOT_EXAM = ["표지", "정답해설", "빈쪽"];
/** 번호 견주기 열쇠: 끝 마침표·띄어쓰기·괄호를 뺌('[서답형 1]' = '서답형1' — 검수 Hx7Q N3 · '7.' = '7') */
export const numKey = (v: unknown) => cleanNo(v).replace(/[\s[\]()<>{}〔〕［］【】]/g, "");
const str = (v: unknown, n = 200) => (typeof v === "string" ? v : v == null ? "" : String(v)).slice(0, n);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const withPage = (bs: unknown, page: string) => arr(bs).filter((b) => b && typeof b === "object" && !Array.isArray(b)).map((b) => ({ ...(b as Blk), page }));

/** applies_to → 문항 번호 열쇠들. 범위·번호를 칸 안 어디서든 찾는다('1~3' → 1,2,3 · '서답형 1~2' → 서답형1, 서답형2, 1, 2 · '3, 4' → 3, 4 ·
 *  '다음 글을 읽고 물음에 답하시오. [18~20]' → 18,19,20). 숫자 바로 앞 낱말(한글·영문)이 있으면 그것을 붙인 열쇠를 먼저 둔다. 범위는 60개까지 */
export function appliesKeys(v: unknown): string[] {
  const pre: string[] = [], plain: string[] = [];
  const s = str(v, 200).replace(/[[\]()<>{}〔〕［］【】]/g, " ").replace(/번/g, " ");
  const add = (w: string | undefined, n: number) => { if (w) pre.push(`${w}${n}`); plain.push(String(n)); };
  const rest = s.replace(/(?:([가-힣A-Za-z]+)\s*)?(\d+)\s*[~\-–～]\s*(\d+)/g, (_m, w: string | undefined, a0: string, b0: string) => {
    const a = Number(a0), b = Number(b0);
    if (b >= a && b - a < 60) for (let n = a; n <= b; n++) add(w, n);
    return " ";
  });
  // 범위를 찾았으면 낱개 숫자는 쓰지 않는다('2023학년도 18~20' · '3개 지역 … [18~19]' 의 2023·3 — 검수 Hx7Q N4)
  if (!plain.length) for (const m of rest.matchAll(/(?:([가-힣A-Za-z]+)\s*)?(\d+)/g)) add(m[1], Number(m[2]));
  return [...new Set([...pre, ...plain])];
}
const digitsOf = (v: unknown) => numKey(v).replace(/^\D+/, "");

/** 쪽 원문들(쪽 차례) → 문항 목록(앱 id · 이어진 문항 합침 · 공통 자료 붙임) */
export function transcriptItems(pages: { page_key: string; t: unknown }[]): TItem[] {
  return merged(pages).items;
}
/** 쪽을 넘나드는 원문 점검(검수 화면·내려받기 전 알림): 붙일 문항을 찾지 못한 공통 자료 */
export function transcriptLoose(pages: { page_key: string; t: unknown }[]): { page: string; number: string; reason: string; loose: true }[] {
  return merged(pages).loose;
}
function merged(pages: { page_key: string; t: unknown }[]): { items: TItem[]; loose: { page: string; number: string; reason: string; loose: true }[] } {
  const out: (TItem & { at: number })[] = [], loose: { page: string; number: string; reason: string; loose: true }[] = [];
  const shared: { at: number; page: string; applies_to: string; blocks: (Blk & { page: string })[] }[] = [];
  pages.forEach((p, at) => {
    const t = (p.t && typeof p.t === "object" ? p.t : {}) as Record<string, unknown>;
    if (NOT_EXAM.includes(str(t.kind, 20).trim())) return;
    for (const s0 of arr(t.shared)) {
      const s = (s0 ?? {}) as Record<string, unknown>;
      const blocks = withPage(s.blocks, p.page_key);
      if (blocks.length) shared.push({ at, page: p.page_key, applies_to: str(s.applies_to, 80), blocks });
    }
    arr(t.questions).forEach((q0, i) => {
      const q = (q0 ?? {}) as Record<string, unknown>;
      const number = cleanNo(str(q.number, 40)), blocks = withPage(q.blocks, p.page_key), last = out.at(-1);
      const cont = q.continued === true || (!!number && numKey(last?.number) === numKey(number));
      if (cont && last) {
        last.blocks.push(...blocks);
        if (!last.pages.includes(p.page_key)) last.pages.push(p.page_key);
        if (!last.points) last.points = str(q.points, 40).trim();
        last.continued = true;
        return;
      }
      out.push({ at, id: `${p.page_key}#${i + 1}`, number, pages: [p.page_key], points: str(q.points, 40).trim(), continued: false, blocks, shared: [] });
    });
  });
  for (const s of shared) {
    const keys = appliesKeys(s.applies_to);
    const here = out.filter((q) => q.at === s.at), next = out.filter((q) => q.at > s.at);
    const hit = (qs: typeof out) => { for (const k of keys) { const q = qs.find((x) => numKey(x.number) === k); if (q) return q; } };
    const byDigits = (() => {
      const ds = keys.filter((k) => /^\d+$/.test(k)), qs = here.filter((q) => ds.includes(digitsOf(q.number)));
      return qs.length && new Set(qs.map((q) => digitsOf(q.number))).size === qs.length ? qs.sort((a, b) => ds.indexOf(digitsOf(a.number)) - ds.indexOf(digitsOf(b.number)))[0] : undefined;
    })();
    const to = keys.length ? hit(here) ?? hit(next) ?? byDigits : undefined;
    if (!to) {
      loose.push({ page: s.page, number: `공통 ${s.applies_to || "(적용 문항 없음)"}`, reason: "공통 자료가 어느 문항의 것인지 찾지 못해 어느 문항에도 붙이지 않았습니다(한글 파일에 안 들어감). [원문 보기·고치기]에서 적용 문항을 고쳐 주세요", loose: true });
      continue;
    }
    // 같은 공통 자료를 쪽마다 다시 적은 것은 한 번만(블록 내용이 같으면)
    const same = (a: (Blk & { page: string })[]) => JSON.stringify(a.map(({ page: _p, ...b }) => b));
    if (to && !to.shared.some((x) => same(x.blocks) === same(s.blocks))) to.shared.push({ applies_to: s.applies_to, page: s.page, blocks: s.blocks });
  }
  return { items: out.map(({ at: _at, ...q }) => q), loose };
}

/** 배점: 숫자(3 · 4.5 · '3점')만 더한다. 숫자가 없으면 미확인 */
export function pointsOf(v: unknown): number | null {
  const m = str(v, 40).match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}
export function pointsSummary(items: TItem[]): { n: number; sum: number; known: number; missing: string[] } {
  let sum = 0, known = 0;
  const missing: string[] = [];
  for (const q of items) {
    const p = pointsOf(q.points);
    if (p === null) missing.push(q.number || q.id); else { sum += p; known++; }
  }
  return { n: items.length, sum: Math.round(sum * 100) / 100, known, missing };
}

/** 원문 한 쪽 검사(고치지 않음): 걸린 것마다 { number(문항 번호, 쪽 전체면 ''), reason } */
export function readChecks(t0: unknown): { number: string; reason: string; review?: boolean; loose?: boolean }[] {
  const t = (t0 && typeof t0 === "object" ? t0 : {}) as Record<string, unknown>, out: { number: string; reason: string; review?: boolean; loose?: boolean }[] = [];
  const kind = str(t.kind, 20);
  if (kind && !KINDS.includes(kind)) out.push({ number: "", reason: `쪽 종류 '${kind}' 은 정해진 값이 아님` });
  // 키·자료형(원장님 프롬프트 94줄): 쪽 종류·목록 칸 · 문항마다 number 글자·continued 참거짓·blocks 목록 · 블록 종류
  if (!kind) out.push({ number: "", reason: "쪽 종류(kind)가 없음" });
  for (const k of ["questions", "shared", "review"]) if (t[k] !== undefined && !Array.isArray(t[k])) out.push({ number: "", reason: `${k} 가 목록이 아님` });
  const BLOCKS = ["text", "choices", "box", "table", "figure"];
  for (const q0 of arr(t.questions)) {
    const q = (q0 ?? {}) as Record<string, unknown>, n = cleanNo(str(q.number, 40));
    if (q.number !== undefined && typeof q.number !== "string") out.push({ number: n, reason: "number 가 글자가 아님" });
    if (q.continued !== undefined && typeof q.continued !== "boolean") out.push({ number: n, reason: "continued 가 참·거짓이 아님" });
    if (!Array.isArray(q.blocks)) out.push({ number: n, reason: "blocks 가 목록이 아님" });
    const bad = arr(q.blocks).filter((b) => !b || typeof b !== "object" || !BLOCKS.includes(String((b as Blk).type))).length;
    if (bad) out.push({ number: n, reason: `정해진 종류(text·choices·box·table·figure)가 아닌 블록 ${bad}개 — 한글 파일에서 빠짐` });
  }
  if (NOT_EXAM.includes(kind.trim()) && (arr(t.questions).length || arr(t.shared).length)) {
    out.push({ number: "", reason: `쪽 종류를 ${josa(`'${kind.trim()}'`, "으로")} 읽어 이 쪽의 문항 ${arr(t.questions).length}개·공통 자료 ${arr(t.shared).length}개를 시험 문항에서 뺐습니다. 시험 문항이 맞으면 쪽 종류를 고쳐 주세요` });
  }
  for (const q0 of arr(t.questions)) {
    const q = (q0 ?? {}) as Record<string, unknown>;
    if (!str(q.number, 40).trim() && q.continued !== true) out.push({ number: "", reason: "번호를 읽지 못한 문항 — 앞 문항에 잇지 않고 따로 두었습니다. 원문에서 번호(또는 이어진 문항 표시)를 확인해 주세요", loose: true });
  }
  const look = (number: string, bs: unknown) => {
    for (const b0 of arr(bs)) {
      const b = (b0 ?? {}) as Record<string, unknown>;
      if (b.type === "choices") {
        const labels = arr(b.labels), items = arr(b.items);
        if (!items.length) out.push({ number, reason: "선지 항목이 비어 있음" });
        else if (labels.length && labels.length !== items.length) out.push({ number, reason: `선지 기호 ${labels.length}개와 항목 ${items.length}개가 다름` });
      } else if (b.type === "figure" && !boxOf(b.box)) out.push({ number, reason: "그림 위치가 0~1000 범위 밖이거나 넓이가 없음" });
      else if (b.type === "table" && !arr(b.rows).length) out.push({ number, reason: "표에 줄이 없음" });
    }
  };
  for (const q0 of arr(t.questions)) { const q = (q0 ?? {}) as Record<string, unknown>; look(cleanNo(str(q.number, 40)), q.blocks); }
  for (const s0 of arr(t.shared)) { const s = (s0 ?? {}) as Record<string, unknown>; look(`공통 ${str(s.applies_to, 40)}`, s.blocks); }
  // AI 가 확인해 달라고 남긴 것(원문 2단계 review[] · 글 안의 〔판독 확인〕) — review = true 로 표시(검수 화면이 확정 전 확인 거리로 묻는다)
  for (const r0 of arr(t.review)) {
    const r = (r0 ?? {}) as Record<string, unknown>;
    out.push({ number: str(r.number, 40), reason: `AI 확인 요청: ${[str(r.location, 80), str(r.reason, 200)].filter(Boolean).join(" — ") || "까닭 없음"}`, review: true });
  }
  const marks = (JSON.stringify(t).match(/〔판독 확인〕/g) ?? []).length;
  if (marks && !arr(t.review).length) out.push({ number: "", reason: `〔판독 확인〕 ${marks}곳 — 원문에서 확인해 주세요`, review: true });
  // 쪽마다 보통 점검은 50개까지. 확인 거리가 되는 것(잇지 못한 원문 loose · AI 확인 요청 review)은 자르지 않는다(검수 Rv286 꼭 2 — 잘리면 확정 관문을 건너뜀)
  let plain = 0;
  return out.filter((x) => x.loose || x.review || plain++ < 50);
}

/** ③ 분석 결과 대조: 입력 문항(id·번호)과 결과(id·번호, 차례)를 맞춘다. 돌려줌 = 빠진 문항 · 겹친 문항 · 목록에 없는 결과(번호 글자) */
export function analysisIssues(items: { id: string; number: string }[], got: { id: string; no: string }[]): { missing: string[]; dup: string[]; extra: string[] } {
  const ids = new Set(items.map((q) => q.id)), byNo = new Map<string, string[]>();
  for (const q of items) byNo.set(numKey(q.number), [...(byNo.get(numKey(q.number)) ?? []), q.id]);
  const seen = new Map<string, number>(), extra: string[] = [];
  for (const g of got) {
    const id = ids.has(g.id) ? g.id : (byNo.get(numKey(g.no)) ?? []).find((x) => !seen.has(x)) ?? (byNo.get(numKey(g.no)) ?? [])[0];
    if (!id) { extra.push(g.no || g.id || "?"); continue; }
    seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  const label = (id: string) => items.find((q) => q.id === id)?.number || id;
  return {
    missing: items.filter((q) => !seen.has(q.id)).map((q) => label(q.id)),
    dup: [...seen].filter(([, n]) => n > 1).map(([id]) => label(id)),
    extra,
  };
}

/** 답 번호가 지문 속에 있는 문항인지(영어: '밑줄 친 ①~⑤ 중 틀린 것' · '주어진 문장이 들어갈 곳 ( ① )' · '흐름과 관계 없는 문장') — 선지 블록이 따로 없는 것이 맞다.
 *  묻는 말이 그런 꼴이고, 줄 첫머리가 아닌 자리에 서로 다른 ①~ 가 셋 넘게 있을 때만(선지를 글로 옮긴 것과 가림) */
export function inlineChoices(bs: Blk[]): boolean {
  const own = bs.filter((b) => b.type === "text" || b.type === "box").flatMap((b) => b.type === "text" ? [str(b.text, 20000)] : arr(b.lines).map((x) => str(x, 4000)));
  const t = own.join("\n").replace(/<\/?u>/g, "");
  if (!/밑줄\s*친|들어가기|들어갈\s*(위치|곳)|(관계|상관|관련)\s*(가\s*)?없는\s*문장/.test(t)) return false;
  const at = [...t.replace(/[①-⑩]\s*[~∼～\-–]\s*[①-⑩]/g, "").matchAll(/(^|\n)?[ \t]*([①-⑩])/g)].filter((m) => m[1] === undefined && m.index > 0);
  return new Set(at.map((m) => m[2])).size > 3;
}
/** 기호만 있고 글이 하나도 없는 선지 블록(글 자리에 ① 을 되풀이해 적은 것도) */
export const emptyChoices = (b: Blk): boolean => b.type === "choices" && arr(b.items).every((x) => !str(x).replace(/^\s*[①-⑩]\s*$/, "").trim());

/** ③ 에 보내는 문항(정답은 빼고) · 공통 자료 */
export function analyzeInput(items: TItem[]) {
  const strip = (b: Blk & { page: string }) => { const { answer: _a, ...x } = b as Blk & { answer?: unknown }; return x; };
  return {
    questions: items.map((q) => ({ id: q.id, number: q.number, points: q.points, blocks: q.blocks.map(strip) })),
    shared: items.flatMap((q) => q.shared.map((s) => ({ applies_to: s.applies_to, first: q.id, blocks: s.blocks.map(strip) }))),
  };
}

const sOf = (v: unknown, n: number) => (typeof v === "string" ? v : v == null ? "" : String(v)).slice(0, n);
const strs = (v: unknown, n: number, m: number) => (Array.isArray(v) ? v.slice(0, m).map((x) => sOf(x, n)) : []);
/** 원문 블록 → 한글 파일 블록(정답·모르는 종류는 뺌). 그림은 fig(page, box) 를 불러 차례 번호를 받는다(위치가 틀리면 뺌).
 *  빈 선지는 빈 채로 둔다(검수 Hx7Q 꼭 4 — 원본 tidy_blocks 는 끝 빈 선지에 뒤 글을 넣었으나 발문·조건 글을 선지로 바꿀 수 있어 일부러 다름).
 *  note: 알릴 것(자른 것 · 선지 기호 수와 항목 수가 달라 ①… 로 바꾼 것) — 내려받기 전 알림에 문항 번호와 함께 */
export function docBlocks(bs: (Blk & { page: string })[], fig: (f: ItemFig) => number, note: (why: string) => void = () => {}): DocBlock[] {
  const out: DocBlock[] = [];
  const cut = (what: string, v: unknown, n: number) => { if (Array.isArray(v) ? v.length > n : typeof v === "string" && v.length > n) note(`${what} ${n}${Array.isArray(v) ? "개" : "자"}까지만 넣음`); };
  const inline = inlineChoices(bs);
  for (const b of bs) {
    if (inline && emptyChoices(b)) continue; // 답 번호가 지문 속에 있는데 AI 가 더 적은 빈 ①~⑤ 줄 — 시험지에 없는 줄이라 넣지 않는다
    if (b.type === "text") { cut("글", b.text, 20000); out.push({ type: "text", text: sOf(b.text, 20000) }); }
    else if (b.type === "box") { cut("보기 줄", b.lines, 100); arr(b.lines).forEach((x) => cut("보기 줄 글", x, 4000)); out.push({ type: "box", title: sOf(b.title, 100), lines: strs(b.lines, 4000, 100) }); }
    else if (b.type === "table") {
      const rows = arr(b.rows);
      cut("표 줄", rows, 60);
      if (rows.slice(0, 60).some((r) => arr(r).length > 30)) note("표 칸 30개까지만 넣음");
      if (rows.slice(0, 60).some((r) => arr(r).some((c) => typeof c === "string" && c.length > 2000))) note("표 칸 글 2000자까지만 넣음");
      out.push({ type: "table", rows: rows.slice(0, 60).map((r) => strs(r, 2000, 30)) });
    } else if (b.type === "choices") {
      cut("선지", b.items, 20);
      arr(b.items).forEach((x) => cut("선지 글", x, 4000));
      const labels = strs(b.labels, 20, 20), items = strs(b.items, 4000, 20);
      if (labels.length && labels.length !== items.length) note(`선지 기호 ${labels.length}개와 항목 ${items.length}개가 달라 ①… 로 넣음`);
      else if (labels.length && labels.some((l) => !l.trim())) note("선지 기호 일부가 비어 ①… 로 넣음");
      out.push({ type: "choices", labels, items });
    }
    else if (b.type === "figure") { const box = boxOf(b.box); if (box) out.push({ type: "figure", f: fig({ page: b.page, box }), label: sOf(b.choice_label, 20) }); }
  }
  return out;
}
