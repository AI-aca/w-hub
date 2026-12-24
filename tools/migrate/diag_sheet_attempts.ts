// 온라인 진단 옛 자료: 시험지 폴더 하나의 학생DB(첫 탭, 32열) → 응시 줄 · 문항별상세 · 코멘트. 대조표 55 7-2, 설계 Dg8 4-5 ①9~11·⑤.
// 줄 key 는 학생ID(시트 줄 번호가 아님) — 옛 시트에서 줄을 지운 뒤 다시 돌려도 같은 학생을 찾는다.
// 순수 함수. 점수 원본값(영역 5·난이도 5·총점·만점·정답률)은 다시 계산하지 않고 그대로 옮긴다.
// 원본 안에서 이미 안 맞는 줄(문항 점수 합 ≠ 총점, 영역 합 ≠ 영역 점수, 만점 합 ≠ 만점)은 원본 불일치로 보고만 한다.
// 문항별상세는 원문 JSON 글자를 그대로(raw) 두고 글자 수(len)와 읽은 문항 목록(items)을 함께 둔다 — 대조는 원문 지문과 다시 만든 목록 둘 다.
import type { ReadSheet } from "../../web/src/shared/core/xlsx_read.ts";
import { type Cell, cellText, type Ctx, hash16, headCols, keyPart, num, type Records, s, strangers } from "./diag_sheet.ts";

export const SECTIONS = ["Grammar", "Writing", "Reading", "Listening", "Vocabulary"] as const;
export const LEVELS = ["최상", "상", "중", "하", "기초"] as const;
const BASE = {
  date: ["응시일"], sid: ["학생ID"], name: ["학생명"], grade: ["학년"], detail: ["문항별상세(JSON)", "문항별상세"],
  total: ["총점"], max: ["만점"], rate: ["정답률(%)", "정답률"], cls: ["등록학급"],
  c_overall: ["AI_종합코멘트"], c_section: ["AI_영역코멘트(JSON)", "AI_영역코멘트"], c_note: ["기타사항"], input_mode: ["입력방식"],
};
type Col = keyof typeof BASE | `${(typeof SECTIONS)[number] | (typeof LEVELS)[number]}_${"점수" | "만점"}`;
const HEAD: Record<Col, string[]> = { ...BASE } as Record<Col, string[]>;
for (const x of [...SECTIONS, ...LEVELS]) for (const y of ["점수", "만점"] as const) HEAD[`${x}_${y}`] = [`${x}_${y}`];
const OPTIONAL: Col[] = ["c_overall", "c_section", "c_note", "input_mode"];

/** 엑셀 날짜 숫자(1899-12-30 부터 날 수) → 'YYYY-MM-DD HH:MM:SS'(시간대 없음, 시트에 보이던 값) */
export function excelDate(n: number): string {
  const ms = Math.round((n - 25569) * 86400) * 1000;
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
}

/** 응시 줄마다 key 조각: 학생ID. 학생ID 가 비었거나 시험지 안에서 겹친 줄만 이름·응시일·학년 지문을 붙여 가르고, 그것까지 같으면 나온 차례를 붙인다.
 *  (겹친 둘 가운데 하나를 옛 시트에서 지우면 남은 줄은 지문이 빠진 새 key 가 된다 — 그 줄을 새 사이트에서 이미 고쳤다면 한 줄이 더 생길 수 있지만 빠지지는 않는다) */
function attemptIds(rows: { sid: string; who: string }[]): string[] {
  const n = new Map<string, number>(), seen = new Map<string, number>();
  for (const r of rows) n.set(r.sid, (n.get(r.sid) ?? 0) + 1);
  return rows.map((r) => {
    if (r.sid !== "" && n.get(r.sid) === 1) return keyPart(r.sid);
    const k = `${r.sid === "" ? "" : keyPart(r.sid)}~${hash16(r.who)}`, i = (seen.get(k) ?? 0) + 1;
    seen.set(k, i);
    return i === 1 ? k : `${k}.${i}`;
  });
}

const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** 문항별상세 한 칸의 문항 하나 → 정해진 칸만(옛 키 이름 → 새 이름) */
function detailItem(o: Record<string, unknown>) {
  // 공백뿐인 글자는 0 이 아니라 null, 'TRUE'·'True' 도 참(원문은 raw 에 그대로 남는다)
  const n = (v: unknown) => (typeof v === "number" ? v : v == null || String(v).trim() === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  const b = (v: unknown) => (v == null ? null : v === true || (typeof v === "string" && v.trim().toLowerCase() === "true"));
  return {
    no: s(o.no as Cell), id: s(o.id as Cell), type: s(o.type as Cell), section: s(o.section as Cell), difficulty: s(o.difficulty as Cell),
    answer: o.studentAnswer ?? null, correct_answer: o.correctAnswer ?? null, score: n(o.score), max: n(o.maxScore),
    graded: b(o._graded), correct: b(o.correct), ai_graded: b(o._aiGraded), verified: b(o._verified), feedback: o.feedback == null ? null : s(o.feedback as Cell),
  };
}
export type DetailItem = ReturnType<typeof detailItem>;

/** 학생DB 첫 탭 → 응시 줄·문항별상세·코멘트 */
export function parseStudents(paper: string, sh: ReadSheet, qs: Map<string, { section: string; score: number | null }>, ctx: Ctx, out: Records) {
  const rows = sh.rows;
  const { row: hr, col } = headCols(rows, HEAD, OPTIONAL, "학생DB");
  strangers(rows[hr], col, "학생DB", ctx);
  const ids = new Map<string, number>();
  const val = (r: number, k: Col) => s(col[k] < 0 ? undefined : rows[r][col[k]]);
  const live = rows.map((_, r) => r).filter((r) => r > hr && (val(r, "sid") !== "" || val(r, "name") !== ""));
  const idAt = new Map(attemptIds(live.map((r) => ({ sid: val(r, "sid"), who: JSON.stringify([val(r, "name"), val(r, "date"), val(r, "grade")]) }))).map((k, i) => [live[i], k]));
  for (let r = hr + 1; r < rows.length; r++) {
    const row = rows[r], at = (k: Col): Cell | undefined => (col[k] < 0 ? undefined : row[col[k]]);
    const where = `학생DB ${r + 1}행`, rowKey = `${paper}:${idAt.get(r)}`, key = `att:${rowKey}`;
    const sid = s(at("sid"));
    if (sid === "" && s(at("name")) === "") { if (row.some((x) => s(x) !== "")) ctx.note("학생ID·학생명 빈 줄(건너뜀)"); continue; }
    if (sid === "") ctx.note("학생ID 빈 응시 줄(이름·응시일·학년으로 가름)");
    else ids.set(sid, (ids.get(sid) ?? 0) + 1);
    const d = at("date");
    let date = s(d);
    if (typeof d === "number") { date = excelDate(d); ctx.diff("attempts", "응시일 엑셀 날짜 숫자 → 글자", key); }
    const rateRaw = s(at("rate"));
    if (rateRaw.endsWith("%")) ctx.diff("attempts", "정답률 '%' 글자 뗌", key);
    const pair = (x: string) => [num(at(`${x}_점수` as Col), `${where} ${x}_점수`), num(at(`${x}_만점` as Col), `${where} ${x}_만점`)];
    const sections = Object.fromEntries(SECTIONS.map((x) => [x, pair(x)]));
    const levels = Object.fromEntries(LEVELS.map((x) => [x, pair(x)]));
    const total = num(at("total"), `${where} 총점`), max = num(at("max"), `${where} 만점`);
    const data: Record<string, unknown> = {
      paper, legacy_ref: sid, legacy_row: r + 1, test_date: date, name: s(at("name")), grade: s(at("grade")), class_name: s(at("cls")),
      total, max, rate: num(at("rate"), `${where} 정답률`), breakdown: { section: sections, difficulty: levels },
    };
    if (col.input_mode >= 0) data.input_mode = s(at("input_mode"));
    out.attempts.push({ key, data });
    const items = parseDetail(paper, r + 1, `det:${rowKey}`, at("detail"), ctx, out);
    if (items) checkSums(key, items, total, max, sections, ctx);
    if (items) for (const it of items) if (it.no !== "" && !qs.has(it.no)) { ctx.bad("item_details", "문항별상세가 지금 문항 목록에 없는 문항번호를 가짐(시험지 시점 값 보존)", `det:${rowKey}`); break; }
    parseComments(`c:${rowKey}`, at, ctx, out);
  }
  const dup = [...ids.values()].filter((n) => n > 1).reduce((a, n) => a + n - 1, 0);
  if (dup) ctx.dupIds[paper] = dup;
}

function parseDetail(paper: string, row: number, key: string, cell: Cell | undefined, ctx: Ctx, out: Records): DetailItem[] | null {
  const raw = cellText(cell);
  if (raw.trim() === "") { ctx.note("문항별상세 빈칸(수동 입력 등)"); return null; }
  let items: DetailItem[] | null = null;
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) throw new Error("not array");
    items = v.map((o) => detailItem((o ?? {}) as Record<string, unknown>));
  } catch { ctx.bad("item_details", "문항별상세 JSON 을 읽지 못함(원문만 보관)", key); }
  out.item_details.push({ key, data: { paper, legacy_row: row, raw, len: raw.length, items } });
  return items;
}

function checkSums(key: string, items: DetailItem[], total: number | null, max: number | null, sections: Record<string, (number | null)[]>, ctx: Ctx) {
  const sum = (f: (x: DetailItem) => number | null, pick: (x: DetailItem) => boolean = () => true) => items.filter(pick).reduce((a, x) => a + (f(x) ?? 0), 0);
  if (total != null && !close(sum((x) => x.score), total)) ctx.bad("attempts", "문항 점수 합 ≠ 총점(원본값 그대로)", key);
  if (max != null && !close(sum((x) => x.max), max)) ctx.bad("attempts", "문항 만점 합 ≠ 만점(원본값 그대로)", key);
  for (const sec of SECTIONS) {
    const v = sections[sec][0], has = items.some((x) => x.section.toLowerCase() === sec.toLowerCase());
    if (v != null && has && !close(sum((x) => x.score, (x) => x.section.toLowerCase() === sec.toLowerCase()), v)) {
      ctx.bad("attempts", `${sec} 문항 점수 합 ≠ ${sec}_점수(원본값 그대로)`, key);
    }
  }
}

/** 30~32열 → 코멘트 줄(종합 1 · 영역마다 1 · 기타사항 1). 글자는 그대로(앞뒤 공백도) */
function parseComments(base: string, at: (k: Col) => Cell | undefined, ctx: Ctx, out: Records) {
  const text = cellText;
  const ov = text(at("c_overall"));
  if (ov.trim() !== "") out.comments.push({ key: `${base}:overall`, data: { kind: "overall", section: "", body: ov } });
  const sec = text(at("c_section"));
  if (sec.trim() !== "") {
    let obj: Record<string, unknown> | null = null;
    try { const v = JSON.parse(sec); if (v && typeof v === "object" && !Array.isArray(v)) obj = v; } catch { /* 아래에서 원문으로 */ }
    if (obj) {
      ctx.diff("comments", "영역 코멘트 JSON 한 칸 → 영역마다 한 줄", `${base}:section`);
      for (const [k, v] of Object.entries(obj)) {
        if (v == null) continue; // 값 없는 영역(null)은 글자 'null' 로 옮기지 않는다
        const body = typeof v === "string" ? v : JSON.stringify(v);
        if (body.trim() !== "") out.comments.push({ key: `${base}:section:${k}`, data: { kind: "section", section: k, body } });
      }
    } else {
      ctx.bad("comments", "영역 코멘트 JSON 을 읽지 못함(원문 한 줄로)", `${base}:section`);
      out.comments.push({ key: `${base}:section_raw`, data: { kind: "section", section: "", body: sec } });
    }
  }
  const note = text(at("c_note"));
  if (note.trim() !== "") out.comments.push({ key: `${base}:note`, data: { kind: "note", section: "", body: note } });
}
