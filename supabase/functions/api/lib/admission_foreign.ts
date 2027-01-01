// 외고·국제고 입시(작업공간 B) — 순수 계산(DB·AI·화면 없음). PR 7-A-1.
// 옛 외고 사이트(옛 외고 저장소 bb17e28)의 계산을 W-HUB 타입으로 옮겼다. 원본 출처:
//   backend_logic.js calculateRecordScore(160점·누락 학기 채우기·동점자 8칸·🚨) · generateScoreCardsData(점수 근거 카드 4장)
//   script.js 생기부 점수 정렬(동점자 비교) · 반별 인원 한 줄 · hasCommonAssignmentForYear · 체크리스트 배제 사항(새/옛 형식)
//   mock_iv.js toMin·fromMin·slotTimes·dayLabel·parseMD·computeWarnings·autoRound(모의면접 일정)
// 원본 함수는 tests/server/admission_foreign_calc_test.ts 에 그대로 떼어 두고 무작위 자료로 비교한다(차이 0).
// 학교 이름·문자 머리말 같은 기관 고유 글자는 여기에 적지 않는다(모두 매개변수·DB 값으로 받는다).
// 일부러 다름(원본이 오류를 내는 입력만): 성적 칸에 글자가 아닌 값(숫자·참거짓)이 오면 원본은 멈추고 여기서는 글자로 바꿔 읽는다.

import { NO_PT } from "./adm_pt.ts";
type Obj = Record<string, unknown>;
/** 원본의 `x || {}` 뒤 칸 읽기와 같은 결과(글자·숫자에서 칸을 읽으면 undefined) */
const rec = (x: unknown): Obj => (x && typeof x === "object" ? x as Obj : {});

// ── 160점 채점 ───────────────────────────────────────────────────────────────
export const SEMS = ["2-1", "2-2", "3-1", "3-2"] as const;
export type Sem = typeof SEMS[number];
export type Grade = "A" | "B" | "C" | "D" | "E";
export type TbGrade = Grade | "미정";
export type TbItem = { sem: Sem; type: "국어" | "사회"; g: TbGrade };
export type ForeignRecord = { englishGrades?: unknown; koreanGrades?: unknown; socialGrades?: unknown; attendance?: unknown; schoolViolence?: unknown };
const VALID: string[] = ["A", "B", "C", "D", "E"];
const POINTS: Record<Grade, number> = { A: 40, B: 36, C: 32, D: 28, E: 24 };

/** 빈 학기 채우기: 같은 학년 다른 학기 → 다른 학년 같은 학기 → 그래도 없으면 A (원본 fillMissingGrades) */
export function fillMissingGrades(grades: unknown): Record<Sem, Grade> {
  const o = rec(grades);
  const getG = (s: Sem): Grade | null => {
    const v = String(o[s] || "").toUpperCase();
    return VALID.includes(v) ? v as Grade : null;
  };
  let g21 = getG("2-1"), g22 = getG("2-2"), g31 = getG("3-1"), g32 = getG("3-2");
  if (!g21 && g22) g21 = g22;
  if (!g22 && g21) g22 = g21;
  if (!g31 && g32) g31 = g32;
  if (!g32 && g31) g32 = g31;
  if (!g21 && !g22 && g31 && g32) { g21 = g31; g22 = g32; }
  if (!g31 && !g32 && g21 && g22) { g31 = g21; g32 = g22; }
  return { "2-1": g21 || "A", "2-2": g22 || "A", "3-1": g31 || "A", "3-2": g32 || "A" };
}

/** 동점자 칸: 실제로 있는 성적만, 없으면 '미정'(다른 학기로 채우지 않음) */
const tbRaw = (obj: unknown, s: Sem): TbGrade => {
  const v = String(rec(obj)[s] || "").toUpperCase();
  return VALID.includes(v) ? v as Grade : "미정";
};
const TB_ORDER: [Sem, "국어" | "사회"][] = [["3-2", "국어"], ["3-2", "사회"], ["3-1", "국어"], ["3-1", "사회"], ["2-2", "국어"], ["2-2", "사회"], ["2-1", "국어"], ["2-1", "사회"]];

/** 성적 누락(원본 backend_logic.js 642~649 보고서 머리 경고): 영어·국어·사회 성적의 칸 이름에 2-1·2-2·3-1 중 하나라도 없으면 참.
 *  원본과 같게 칸 이름만 본다(값이 비었거나 A~E 밖이어도 칸 이름이 있으면 "있음"). 점수는 빈 학기를 채워 계산된다. 저장은 diagnoses.missing_terms.
 *  쓰는 곳: 새 AI 채점(admission_foai.ts foScore — AI 응답) · 옛 채점 옮기기(tools/migrate/jobs/ysie_derive.ts basisOf — 옛 근거 JSON) */
export function missingTerms(raw: unknown): boolean {
  const o = rec(raw), keys = ["englishGrades", "koreanGrades", "socialGrades"].map((k) => Object.keys(rec(o[k])));
  return ["2-1", "2-2", "3-1"].some((t) => keys.some((ks) => !ks.includes(t)));
}

/** 저장된 근거에서 성적이 없는 학기(목록 표시 — 총괄 2027-01-01): 2-1·2-2·3-1 가운데 영어·국어·사회가 모두 없으면 "2-1", 몇 과목만 없으면 "2-1 영어·국어".
 *  위 missingTerms 는 원본처럼 칸 이름만 보고 손으로 넣은 줄은 세지 않지만, 이것은 값으로 본다(손으로 넣은 줄도). none = 어느 학기 어느 과목도 성적이 하나도 없음 */
export function noTermsFo(raw: unknown): { terms: string[]; none: boolean } {
  const o = rec(raw), subs = ([["englishGrades", "영어"], ["koreanGrades", "국어"], ["socialGrades", "사회"]] as const).map(([k, ko]) => ({ ko, g: rec(o[k]) }));
  const has = (g: Obj, t: Sem) => VALID.includes(String(g[t] || "").toUpperCase());
  const terms = (["2-1", "2-2", "3-1"] as const).flatMap((t) => {
    const no = subs.filter((s) => !has(s.g, t));
    return !no.length ? [] : [no.length === subs.length ? t : `${t} ${no.map((s) => s.ko).join("·")}`];
  });
  return { terms, none: !subs.some((s) => SEMS.some((t) => has(s.g, t))) };
}

export type ForeignScore = { final: number; englishScore: number; deduction: number; tbSequence: TbItem[]; alert: boolean };

/** 160점 = 영어 4학기(A40·B36·C32·D28·E24, 빈 학기 채움) - 출결 감점 min(4, (결석 + ⌊(지각+조퇴+결과)/3⌋) × 0.4) */
export function scoreForeign(data: ForeignRecord): ForeignScore {
  const d = rec(data);
  const eGrades = fillMissingGrades(d.englishGrades || {});
  let englishScore = 160, alert = false;
  for (const sem of SEMS) {
    const g = eGrades[sem];
    englishScore -= 40 - POINTS[g];
    if (g !== "A") alert = true;
  }
  const att = rec(d.attendance || {});
  const n = (k: string) => parseInt(String(att[k])) || 0;
  const totalAbsences = n("unexcusedAbsences") + Math.floor((n("unexcusedLates") + n("unexcusedEarlyLeaves") + n("unexcusedResults")) / 3);
  const deduction = Math.min(4.0, totalAbsences * 0.4);
  const kRaw = d.koreanGrades || {}, sRaw = d.socialGrades || {};
  const tbSequence = TB_ORDER.map(([sem, type]): TbItem => ({ sem, type, g: tbRaw(type === "국어" ? kRaw : sRaw, sem) }));
  for (const tb of tbSequence) if (tb.g !== "A" && tb.g !== "미정") alert = true;
  return { final: englishScore - deduction, englishScore, deduction, tbSequence, alert };
}

/** DB 칸(admission.diagnoses total·tb_string·alert, engine 'foreign'): total 은 화면 글자와 같게 소수 한 자리 */
export function foreignColumns(s: ForeignScore): { total: number; tb_string: string; alert: boolean } {
  return { total: Number(s.final.toFixed(1)), tb_string: s.tbSequence.map((t) => t.g).join("-"), alert: s.alert };
}

/** 목록 글자 '158.8 점 (A-B-미정-A) 🚨' — 원본 totalScore 와 같은 모양(동점자는 앞 4칸) */
export function scoreText(total: number | null, tbString: string, alert: boolean): string {
  if (total == null) return NO_PT; // 옮겨 온 기록은 점수가 빌 수 있다(근거가 비었거나 깨진 것 — tools/migrate/jobs/ysie_derive.ts basisOf)
  const s = `${total.toFixed(1).replace(".0", "")} 점 (${tbString.split("-").slice(0, 4).join("-")})`;
  return alert ? s + " 🚨" : s;
}

/** 160점 글자('158.8점') · 점수가 같을 때 견주는 성적 네 개(3학년 2학기 국어 · 사회, 3학년 1학기 국어 · 사회) — 한 칸에 둘을 묶지 않고 따로 적는다 */
export const foPt = (total: number | null): string => total == null ? NO_PT : `${total.toFixed(1).replace(".0", "")}점`;
export const foTie = (tb: string): string => tb.split("-").slice(0, 4).join("-");
export const TIE = "동점일 때 보는 성적";
/** 알림 글('생기부 점수 158.8점 · 동점일 때 보는 성적 A-B-미정-A') — 화면의 두 칸 이름과 같은 말. scoreText 는 원본과 견주는 글이라 그대로 둔다 */
export const scoreSay = (total: number | null, tb: string, alert: boolean): string => total == null ? `생기부 ${NO_PT}` : `생기부 점수 ${foPt(total)} · ${TIE} ${foTie(tb)}${alert ? " · 주의(영어 또는 국어 · 사회에 B 이하)" : ""}`;

/** 원본 calculateRecordScore 와 같은 모양의 결과(진단 기록 scores_json 에 그대로 둔다) */
export function calculateRecordScore(data: ForeignRecord) {
  const s = scoreForeign(data);
  const tb = s.tbSequence.map((t) => t.g).join("-");
  const head = `${s.final.toFixed(1).replace(".0", "")} 점 (${tb.split("-").slice(0, 4).join("-")})`;
  return {
    totalScore: s.alert ? head + " 🚨" : head, deduction: s.deduction, englishScore: s.englishScore, tbSequence: s.tbSequence,
    area1: s.englishScore, area2: 0, area3: 0,
  };
}

// ── 점수 근거 카드 4장 ───────────────────────────────────────────────────────
export type ScoreCard = { key: string; range: string; title: string; max: number; desc: string; score: number; quote: string[] };
type CardScores = { englishScore?: number; deduction?: number; tbSequence?: TbItem[] };

/** 원본 `(a || 0) + (b || 0)` 의 JS 더하기(글자가 섞이면 이어 붙임)를 그대로 */
const jsAdd = (a: unknown, b: unknown): unknown => {
  const pa = a !== null && typeof a === "object" ? String(a) : a, pb = b !== null && typeof b === "object" ? String(b) : b;
  return typeof pa === "string" || typeof pb === "string" ? String(pa) + String(pb) : Number(pa) + Number(pb);
};

/** 카드 4장: 영어 내신 · 출결 감점 · 동점자 우선순위(컷오프 위험) · 학폭 특기사항(점수 무관). 원본 generateScoreCardsData */
export function generateScoreCardsData(data: ForeignRecord, scores: CardScores): ScoreCard[] {
  const d = rec(data), eg = d.englishGrades ? rec(d.englishGrades) : null, at = d.attendance ? rec(d.attendance) : null;
  const egOf = (s: Sem) => (eg && eg[s]) || "미정";
  const atOf = (k: string) => (at && at[k]) || 0;
  const cards: ScoreCard[] = [];
  cards.push({
    key: "english_grades", range: "🔍 2-1 ~ 3-2 영어 성취도", title: "1. 영어 내신 성적", max: 160,
    desc: "4개 학기 성취도 수준별 점수 합산 (A=40, B=36, C=32, D=28, E=24)", score: scores.englishScore as number,
    quote: [`2학년 1학기: ${egOf("2-1")}`, `2학년 2학기: ${egOf("2-2")}`, `3학년 1학기: ${egOf("3-1")}`, `3학년 2학기: ${egOf("3-2")}`],
  });
  cards.push({
    key: "attendance_deduction", range: "🔍 미인정 결석, 지각, 조퇴, 결과", title: "2. 출결 감점", max: 0,
    desc: "미인정 결석 1일당 0.4점 감점 (지각/조퇴/결과 3회당 결석 1일 산정, 최대 4점 감점)", score: -(scores.deduction || 0),
    quote: [`미인정 결석: ${atOf("unexcusedAbsences")}회`,
      `미인정 지각/조퇴/결과 합산: ${jsAdd(jsAdd(atOf("unexcusedLates"), atOf("unexcusedEarlyLeaves")), atOf("unexcusedResults"))}회`],
  });
  let tbWarning = false, tbWarningIdx = -1;
  const tbQuotes = scores.tbSequence ? scores.tbSequence.map((tb, i) => {
    let text = `${i + 1}순위 (${tb.sem} ${tb.type}): ${tb.g}`;
    if (tb.g !== "A" && tb.g !== "미정") {
      tbWarning = true;
      if (tbWarningIdx === -1) tbWarningIdx = i + 1;
      text += " 🚨 (컷오프 감점 요인)";
    }
    return text;
  }) : [];
  cards.push({
    key: "tie_breaker", range: "🔍 국어 및 사회(역사) 성취도",
    title: tbWarning ? "3. 동점자 사정 우선순위 ⚠️ [컷오프 위험]" : "3. 동점자 사정 우선순위 (안정)", max: 0,
    desc: tbWarning ? `점수 경합 시 컷오프 위험이 존재합니다. (발목 잡는 1순위: ${tbWarningIdx}순위)`
      : "점수 경합 시 아래 순서대로 컷오프 처리됩니다. (전 과목 A로 동점자 경합 시 최상위권 유리)",
    score: 0, quote: tbQuotes,
  });
  const sv = d.schoolViolence || "";
  cards.push({
    key: "school_violence", range: "🔍 행동특성 및 종합의견, 출결 특기사항 등", title: "4. 기타 학폭 등 특기사항 (점수 무관)", max: 0,
    desc: "학교폭력 가해 기록 등 결격 사유 탐지 (160점 산출에는 미반영되나 서류 평가 시 치명적 타격)", score: 0,
    quote: sv && sv !== "없음" ? [`⚠️ 학폭 기록 발견: ${sv}`] : ["✅ 학폭 관련 특이사항 발견되지 않음"],
  });
  return cards;
}

/** 국어·사회 성적이 한 칸도 없으면 동점자 카드를 (안정)이 아니라 [성적 없음]으로(원본과 일부러 다름 — 총괄 12-25, 대조표 54 의 4-4). 점수·근거 줄은 그대로 */
export function tieBlank(cards: ScoreCard[], seq: TbItem[]): ScoreCard[] {
  if (seq.some((t) => t.g !== "미정")) return cards;
  return cards.map((c) => (c.key === "tie_breaker" ? { ...c, title: "3. 동점자 사정 우선순위 [성적 없음]", desc: "국어·사회 성적이 없어 동점자 순서를 판단할 수 없습니다. 생기부에 성적이 있는지 확인해 주세요." } : c));
}

/** 동점자 카드의 '컷오프' 를 쉬운 말로(글만 — 점수 · 차례 · 경고가 붙는 까닭은 그대로). 위 generateScoreCardsData 는 원본과 견주는 함수라 글도 그대로 두고 여기서 바꾼다 */
export function plainTie(cards: ScoreCard[]): ScoreCard[] {
  const say = (t: string) => t.replace("[컷오프 위험]", "[동점이면 밀릴 수 있음]").replace("(컷오프 감점 요인)", "(동점일 때 불리한 요인)")
    .replace(/^점수 경합 시 컷오프 위험이 존재합니다\. \(발목 잡는 1순위: (\d+)순위\)$/, "점수가 같은 학생이 있으면 밀릴 수 있습니다. (가장 먼저 불리해지는 순서: $1순위)")
    .replace("점수 경합 시 아래 순서대로 컷오프 처리됩니다. (전 과목 A로 동점자 경합 시 최상위권 유리)", "점수가 같으면 아래 순서대로 견줍니다. (전 과목 A 라 점수가 같은 학생 가운데 유리함)");
  return cards.map((c) => (c.key === "tie_breaker" ? { ...c, title: say(c.title), desc: say(c.desc), quote: c.quote.map(say) } : c));
}

// ── 목록 정렬(생기부 점수) ──────────────────────────────────────────────────
/** 동점자 비교 글자: 앞 4칸, '미정'은 짝 학기(3-2↔3-1 같은 과목) 값, 둘 다 미정이면 0. A5·B4·C3·D2·E1 */
function tbKey(four: string): string {
  let parts = four.split("-");
  if (parts.length === 4) parts = parts.map((p, i) => (p === "미정" && parts[i ^ 2] !== "미정") ? parts[i ^ 2] : p);
  return parts.join("-").replace(/미정/g, "0").replace(/A/g, "5").replace(/B/g, "4").replace(/C/g, "3").replace(/D/g, "2").replace(/E/g, "1");
}
/** 원본 목록 정렬과 같은 비교(점수 글자 두 개). dir 1 = 오름, -1 = 내림 */
export function compareScoreText(a: string, b: string, dir: 1 | -1): number {
  const baseA = parseFloat(a) || 0, baseB = parseFloat(b) || 0;
  if (baseA !== baseB) return (baseA - baseB) * dir;
  const getTb = (s: string) => { const m = String(s).match(/\((.*?)\)/); return m ? tbKey(m[1]) : ""; };
  const ta = getTb(a), tb = getTb(b);
  return ta > tb ? dir : (ta < tb ? -dir : 0);
}
/** DB 칸으로 비교(채점 안 한 학생 = total 빈 값 = 0점, 동점자 빈 글자) — compareScoreText 와 같은 순서 */
export function compareForeign(a: { total: number | null; tb_string: string }, b: { total: number | null; tb_string: string }, dir: 1 | -1): number {
  const baseA = a.total || 0, baseB = b.total || 0;
  if (baseA !== baseB) return (baseA - baseB) * dir;
  const key = (r: { total: number | null; tb_string: string }) => (r.total === null ? "" : tbKey(r.tb_string.split("-").slice(0, 4).join("-")));
  const ta = key(a), tb = key(b);
  return ta > tb ? dir : (ta < tb ? -dir : 0);
}

// ── 반별 인원 한 줄 ─────────────────────────────────────────────────────────
export const NO_CLASS = "학급 미정";
export type ClassRow = { class_group: string; hidden: boolean; school_year: number | string };
/** '전체 N명, A반 N명, …, 학급 미정 N명' — 숨긴 학생 빼기(hideHidden)·학년도('전체' = 모두) 기준. 원본 renderDashboardSummary */
export function classCounts(rows: ClassRow[], hideHidden: boolean, year: string) {
  const list = rows.filter((s) => !(hideHidden && s.hidden) && (year === "전체" || String(s.school_year) === year));
  const counts: Record<string, number> = {};
  for (const s of list) {
    const key = String(s.class_group || "").trim() || NO_CLASS;
    counts[key] = (counts[key] || 0) + 1;
  }
  const keys = Object.keys(counts).sort((a, b) => (a === NO_CLASS ? 1 : b === NO_CLASS ? -1 : a.localeCompare(b, "ko")));
  const groups = keys.map((k): [string, number] => [k, counts[k]]);
  return { total: list.length, groups, text: [`전체 ${list.length}명`, ...groups.map(([k, n]) => `${k} ${n}명`)].join(", ") };
}

// ── 공통과제 ────────────────────────────────────────────────────────────────
/** 옛 설정 글(학년도별 과제 묶음 JSON 배열)에 그 학년도 과제가 있는지. 원본 hasCommonAssignmentForYear(옛 단일형 호환, 오류는 false) */
export function hasCommonAssignmentForYear(list: unknown, admissionYear: unknown): boolean {
  try {
    const arr = Array.isArray(list) ? list : [];
    if (arr.length === 0) return false;
    const yearStr = String(admissionYear || "");
    const match = arr.find((a) => a && rec(a).year === yearStr);
    if (!match) return false;
    if (arr[0] && typeof rec(arr[0]).content === "string") return !!rec(match).content;
    const q = rec(match).questions;
    return Array.isArray(q) && q.length > 0;
  } catch {
    return false;
  }
}
/** W-HUB 표(admission.assignments) 기준: 그 학년도 과제가 한 줄이라도 있으면 생성됨 */
export const hasAssignmentRows = (rows: { school_year: number }[], year: number): boolean => rows.some((r) => r.school_year === year);

// ── 체크리스트 배제 사항(새 형식 items[] · 옛 형식 found/detail) ─────────────
export type ExItem = { level?: unknown; sentence?: unknown; reason?: unknown };
export type ExVerdict =
  | { kind: "none" } | { kind: "items"; zero: ExItem[]; minus: ExItem[] } | { kind: "legacy"; detail: unknown }
  | { kind: "clean" } | { kind: "clean_legacy" };
/** AI 체크리스트 글(```json 울타리 허용)을 읽는다. 잘못된 글이면 원본처럼 오류를 낸다 */
export const parseChecklist = (s: string): unknown => JSON.parse(s.replace(/^```(json)?\n?/i, "").replace(/```$/i, "").trim());
/** 배제 사항 판정: 0점 위험(level 에 '0점') 먼저, 감점 위험 다음. 새 형식에 문장이 없으면 clean, 옛 형식이면 clean_legacy(다시 생성 권유) */
export function exclusionVerdict(data: unknown): ExVerdict {
  const raw = rec(data).exclusions;
  if (!raw) return { kind: "none" };
  const ex = rec(raw);
  const items = Array.isArray(ex.items) ? (ex.items as unknown[]).filter((it) => it && (rec(it).sentence || rec(it).reason)) as ExItem[] : null;
  if (ex.found || (items && items.length > 0)) {
    if (items && items.length > 0) {
      const isZero = (it: ExItem) => String(it.level || "").indexOf("0점") >= 0;
      return { kind: "items", zero: items.filter(isZero), minus: items.filter((it) => !isZero(it)) };
    }
    return { kind: "legacy", detail: ex.detail };
  }
  return items ? { kind: "clean" } : { kind: "clean_legacy" };
}

// ── 모의면접 일정 ───────────────────────────────────────────────────────────
export type MockDay = { id: number | string; day_date: string; start_time: string; end_time: string; slot_minutes: number | string };
export type MockSlot = { id: number | string; day_id: number | string; slot_time: string; student_id: string; round: number | string };
export type MockStudent = { name: string; target_school: string };
const WD = ["일", "월", "화", "수", "목", "금", "토"];

export function toMin(t: unknown): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || "").trim());
  return m ? (+m[1]) * 60 + (+m[2]) : NaN;
}
export function fromMin(n: number): string {
  const h = Math.floor(n / 60), m = n % 60;
  return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m;
}
/** 칸 시각들: 시작부터 칸 길이(기본 30분)씩, 끝 시각을 넘는 칸은 만들지 않음, 최대 60칸 */
export function slotTimes(d: { start_time: unknown; end_time: unknown; slot_minutes: unknown }): string[] {
  const a = toMin(d.start_time), b = toMin(d.end_time), step = +(d.slot_minutes as number) || 30, out: string[] = [];
  if (isNaN(a) || isNaN(b)) return out;
  for (let t = a; t + step <= b && out.length < 60; t += step) out.push(fromMin(t));
  return out;
}
/** '2027-10-05' → '10/5(화)' */
export function dayLabel(ds: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ds || "");
  if (!m) return ds || "";
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return (+m[2]) + "/" + (+m[3]) + "(" + WD[d.getDay()] + ")";
}
/** 실제 면접일 글자('10/18', '10.18', '10월 18일 …')의 월·일 → 그 해 날짜. 못 읽으면 null */
export function parseMD(text: unknown, yearHint: number): Date | null {
  const m = /(\d{1,2})\s*[\/.월]\s*(\d{1,2})/.exec(String(text || ""));
  return m ? new Date(yearHint, +m[1] - 1, +m[2]) : null;
}
/** 확인 필요: 같은 시각 두 번 · 1차/2차 두 번 이상 · 2차가 1차보다 먼저 · 실제 면접일 당일이거나 뒤. cells = 노란 테두리 칸 */
export function computeWarnings(days: MockDay[], slots: MockSlot[], studentOf: (id: string) => MockStudent | null, actualDate: (school: string) => string) {
  const dayById = (id: number | string) => days.find((d) => d.id === id) ?? null;
  type X = { s: MockSlot; d: MockDay; when: string };
  const bySt: Record<string, X[]> = {}, warns: string[] = [], cellWarn: Record<string, 1> = {};
  for (const s of slots) {
    const d = dayById(s.day_id);
    if (d) (bySt[s.student_id] = bySt[s.student_id] || []).push({ s, d, when: d.day_date + " " + s.slot_time });
  }
  for (const id of Object.keys(bySt)) {
    const arr = bySt[id], stu = studentOf(id), nm = stu ? stu.name : "(알 수 없는 학생)";
    const seen: Record<string, number | string> = {};
    for (const x of arr) {
      const k = x.d.day_date + " " + x.s.slot_time;
      if (seen[k]) { warns.push(nm + " · " + dayLabel(x.d.day_date) + " " + x.s.slot_time + "에 두 번 들어가 있음"); cellWarn[x.s.id] = 1; cellWarn[seen[k]] = 1; }
      else seen[k] = x.s.id;
    }
    const r1 = arr.filter((x) => +x.s.round === 1), r2 = arr.filter((x) => +x.s.round === 2);
    if (r1.length > 1) { warns.push(nm + " · 1차가 " + r1.length + "번 잡혀 있음"); r1.forEach((x) => { cellWarn[x.s.id] = 1; }); }
    if (r2.length > 1) { warns.push(nm + " · 2차가 " + r2.length + "번 잡혀 있음"); r2.forEach((x) => { cellWarn[x.s.id] = 1; }); }
    if (r1.length === 1 && r2.length === 1 && r2[0].when < r1[0].when) {
      warns.push(nm + " · 2차(" + dayLabel(r2[0].d.day_date) + " " + r2[0].s.slot_time + ")가 1차(" + dayLabel(r1[0].d.day_date) + " " + r1[0].s.slot_time + ")보다 먼저");
      cellWarn[r1[0].s.id] = 1; cellWarn[r2[0].s.id] = 1;
    }
    if (stu) {
      const school = String(stu.target_school || "").trim(), ad = actualDate(school);
      for (const x of arr) {
        const act = parseMD(ad, +String(x.d.day_date).slice(0, 4));
        if (act && new Date(x.d.day_date + "T00:00:00") >= act) {
          warns.push(nm + " · " + dayLabel(x.d.day_date) + " 모의면접이 " + school + " 실제 면접일(" + ad + ") 당일이거나 뒤");
          cellWarn[x.s.id] = 1;
        }
      }
    }
  }
  return { list: warns, cells: cellWarn };
}
/** 학생을 칸에 넣을 때 차수 자동: 다른 칸에 1차만 있으면 2차, 아니면 1차(바꾸는 칸 curId 는 빼고 본다) */
export function autoRound(slots: MockSlot[], studentId: string, curId?: number | string | null): 1 | 2 {
  const others = slots.filter((s) => s.student_id === studentId && (curId == null || s.id !== curId));
  const has1 = others.some((s) => +s.round === 1), has2 = others.some((s) => +s.round === 2);
  return (has1 && !has2) ? 2 : 1;
}
