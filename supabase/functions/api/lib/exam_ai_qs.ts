// 시험지 AI 분석(항목 150) — 쪽 원문(② 결과) → 시험 문항 목록. 원장님 지시문 '앱 연결 시 확인할 동작'을 앱이 맡는 곳(AI 에 맡기지 않음).
//   문항 id: 앱이 쪽 열쇠와 쪽 안 차례로 매긴다('f1p2#3' — 다시 읽어도 같은 쪽·같은 자리면 같은 id). 객관식 1번과 서답형 1번은 번호 글자가 달라 따로 남는다.
//   이어진 문항: continued 이거나 번호가 비었거나 바로 앞 문항과 번호가 같으면 앞 문항에 잇는다(원본 작성기 merge_pages 와 같음). 블록마다 출처 쪽(page)을 붙여 둔다(그림 자르기).
//   쪽 종류(kind)가 표지·정답해설·빈쪽인 쪽의 문항·공통 자료는 시험 문항이 아니라 뺀다(원장님 지시문 2단계 — 정답표의 1·2·3 이 문항으로 들어가 번호가 겹치지 않게).
//   공통 지문·그림(shared): applies_to(인쇄된 범위 '1~3' · '[서답형 1~2]' · '3, 4')의 첫 문항 앞에 한 번만. 범위를 못 읽으면 그 쪽의 첫 문항 앞.
//   배점 합계: 원문 points 의 숫자만 더한다. 숫자가 없는 문항은 '배점 미확인'으로 따로 세고 100점을 가정하지 않는다.
//   원문 검사: kind 허용 값 · 선지 기호와 항목 수 · 그림 위치(0~1000, 넓이 있음). 고치지 않고 검수 화면에 보여 준다.
//   분석 대조: ③ 결과가 입력 문항마다 하나인지(빠짐 · 겹침 · 목록에 없는 문항)를 id(없으면 번호)로 맞춘다.
import type { DocBlock } from "./hwpx/source.ts";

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
const numKey = (v: unknown) => String(v ?? "").replace(/\s+/g, "");
const str = (v: unknown, n = 200) => (typeof v === "string" ? v : v == null ? "" : String(v)).slice(0, n);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const withPage = (bs: unknown, page: string) => arr(bs).filter((b) => b && typeof b === "object" && !Array.isArray(b)).map((b) => ({ ...(b as Blk), page }));

/** applies_to → 문항 번호 열쇠들('1~3' → 1,2,3 · '서답형 1~2' → 서답형1, 서답형2 · '3, 4' → 3, 4). 범위는 60개까지 */
export function appliesKeys(v: unknown): string[] {
  const out: string[] = [];
  for (const part0 of str(v, 200).replace(/[[\]()<>{}]/g, " ").split(/[,·、]|및/)) {
    const part = part0.replace(/번/g, "").trim();
    if (!part) continue;
    const m = part.match(/^(.*?)(\d+)\s*[~\-–～]\s*(\d+)$/);
    if (m) {
      const a = Number(m[2]), b = Number(m[3]), pre = numKey(m[1]);
      if (b >= a && b - a < 60) for (let n = a; n <= b; n++) out.push(`${pre}${n}`);
    } else out.push(numKey(part));
  }
  return [...new Set(out.filter(Boolean))];
}

/** 쪽 원문들(쪽 차례) → 문항 목록(앱 id · 이어진 문항 합침 · 공통 자료 붙임) */
export function transcriptItems(pages: { page_key: string; t: unknown }[]): TItem[] {
  const out: (TItem & { at: number })[] = [];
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
      const number = str(q.number, 40).trim(), blocks = withPage(q.blocks, p.page_key), last = out.at(-1);
      const cont = q.continued === true || !number || numKey(last?.number) === numKey(number);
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
    const later = out.filter((q) => q.at >= s.at);
    const to = later.find((q) => keys.includes(numKey(q.number))) ?? out.find((q) => keys.includes(numKey(q.number))) ?? later[0];
    // 같은 공통 자료를 쪽마다 다시 적은 것은 한 번만(블록 내용이 같으면)
    const same = (a: (Blk & { page: string })[]) => JSON.stringify(a.map(({ page: _p, ...b }) => b));
    if (to && !to.shared.some((x) => same(x.blocks) === same(s.blocks))) to.shared.push({ applies_to: s.applies_to, page: s.page, blocks: s.blocks });
  }
  return out.map(({ at: _at, ...q }) => q);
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
export function readChecks(t0: unknown): { number: string; reason: string; review?: boolean }[] {
  const t = (t0 && typeof t0 === "object" ? t0 : {}) as Record<string, unknown>, out: { number: string; reason: string; review?: boolean }[] = [];
  const kind = str(t.kind, 20);
  if (kind && !KINDS.includes(kind)) out.push({ number: "", reason: `쪽 종류 '${kind}' 은 정해진 값이 아님` });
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
  for (const q0 of arr(t.questions)) { const q = (q0 ?? {}) as Record<string, unknown>; look(str(q.number, 40), q.blocks); }
  for (const s0 of arr(t.shared)) { const s = (s0 ?? {}) as Record<string, unknown>; look(`공통 ${str(s.applies_to, 40)}`, s.blocks); }
  // AI 가 확인해 달라고 남긴 것(원문 2단계 review[] · 글 안의 〔판독 확인〕) — review = true 로 표시(검수 화면이 확정 전 확인 거리로 묻는다)
  for (const r0 of arr(t.review)) {
    const r = (r0 ?? {}) as Record<string, unknown>;
    out.push({ number: str(r.number, 40), reason: `AI 확인 요청: ${[str(r.location, 80), str(r.reason, 200)].filter(Boolean).join(" — ") || "까닭 없음"}`, review: true });
  }
  const marks = (JSON.stringify(t).match(/〔판독 확인〕/g) ?? []).length;
  if (marks && !arr(t.review).length) out.push({ number: "", reason: `〔판독 확인〕 ${marks}곳 — 원문에서 확인해 주세요`, review: true });
  return out.slice(0, 50);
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
 *  AI 가 자주 하는 실수 바로잡기(원본 작성기 tidy_blocks 와 같음): 끝 선지가 비고 그 내용이 바로 뒤 글 블록으로 떨어졌으면 합친다(가운데 빈 선지는 그대로 — 원문 확인용) */
export function docBlocks(bs: (Blk & { page: string })[], fig: (f: ItemFig) => number): DocBlock[] {
  const out: DocBlock[] = [];
  const list = [...bs];
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b.type === "choices" && Array.isArray(b.items)) {
      const items = [...b.items];
      while (items.length && String(items.at(-1) ?? "").trim() === "" && list[i + 1]?.type === "text") items[items.length - 1] = String(list.splice(i + 1, 1)[0].text ?? "").trim();
      list[i] = { ...b, items };
    }
  }
  for (const b of list) {
    if (b.type === "text") out.push({ type: "text", text: sOf(b.text, 20000) });
    else if (b.type === "box") out.push({ type: "box", title: sOf(b.title, 100), lines: strs(b.lines, 4000, 100) });
    else if (b.type === "table") out.push({ type: "table", rows: (Array.isArray(b.rows) ? b.rows : []).slice(0, 60).map((r) => strs(r, 2000, 30)) });
    else if (b.type === "choices") out.push({ type: "choices", labels: strs(b.labels, 20, 20), items: strs(b.items, 4000, 20) });
    else if (b.type === "figure") { const box = boxOf(b.box); if (box) out.push({ type: "figure", f: fig({ page: b.page, box }), label: sOf(b.choice_label, 20) }); }
  }
  return out;
}
