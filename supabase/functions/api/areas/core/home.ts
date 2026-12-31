// 첫 화면(홈) 조회 하나(homeData): ① 오늘 챙길 숫자 카드(최대 4개) ② 지금 바로 할 일 ③ 이어서 하기(최근 내가 고친 것 최대 12건 — 화면이 할 일 칸 높이에 들어가는 만큼만 보임, 항목 117 총괄 12-19).
// 규칙(총괄 확정, docs/홈화면_조회.md):
//   - 사용자 유형을 따로 두지 않는다. 카드·할 일마다 '어느 영역 권한이 있어야 보이는가'가 정해져 있고(아래 CARDS 의 area),
//     볼 수 있는 것 가운데 정해진 차례대로 앞에서 4개를 카드로 준다. 0 도 준다.
//   - 권한·열림은 lib/area_open.ts menuAreas 한 곳(영역마다 권한 + 열림, 원장도 닫힌 영역은 없음 — 왼쪽 메뉴와 같음).
//   - 숫자 = 그 카드를 눌러 간 화면이 처음 보여 주는 숫자(총괄 결정, 문서 3절 표). 그 화면의 계산 함수를 그대로 불러 센다.
//   - 화면이 처음 고르는 기본값(학기·학년도·시험·연도·과목)은 화면 코드(web)의 규칙을 그대로 옮겨 적었다(함수마다 출처를 적음).
//   - 사람 이름은 계정 이름만(이메일은 주지 않음). 학생 이름은 그 화면이 보여 주는 것과 같은 범위에서만.
//   - 이어서 하기는 lib/home_recent.ts(허용 목록 + 대상마다 지금 다시 확인).
import type { Tx } from "../../lib/db.ts";
import type { Me } from "../../lib/auth.ts";
import { type AreaAccess, ROLE_RANK } from "../../lib/perm.ts";
import { defineAction } from "../../lib/registry.ts";
import { menuAreas } from "../../lib/area_open.ts";
import { fail, str } from "../../lib/util.ts";
import { naesinCenters } from "../../lib/naesin_scope.ts";
import { thisSchoolYear } from "../../lib/naesin_calc.ts";
import { type NaesinCount, naesinCount } from "../../lib/naesin_blank.ts";
import { naesinYearOf, paperYears } from "../../lib/naesin_year.ts";
import { mockSchoolYear, pickYear } from "../../lib/year_pick.ts";
import { type Go, recent } from "../../lib/home_recent.ts";
import { board, classTodo, type Term, weeklyTerm } from "../../lib/home_board.ts";
import { aiFails } from "../../lib/home_aifail.ts";
import { begun, fillRows, onGrid } from "../../lib/week_fill.ts";
import { alertsCalc, assignOf, focusLight, followsOf, meStaff, mineOf } from "../weekly/focus.ts";
import { termPre } from "../weekly/dashboard.ts";
import { termWeeks } from "../weekly/week.ts";
import { mockRows } from "../mock/exams.ts";
import { paperList } from "../analysis/papers.ts";
import { admRows } from "../admission/students.ts";
import { ADM_WS_SET, isForeign } from "../../lib/admission_scope.ts";
import { essayReviewWait, essaySchools, overallStatus, UNASSIGNED } from "../../lib/admission_essaysave.ts";
import { passOpen, type PassRow, resultDone } from "../../lib/admission_sci.ts";
import { iqReviewWait } from "../admission/interview.ts";
import { nameShown } from "../../lib/same_tag.ts";
import { classText } from "../../lib/class_sci.ts";
import { sameNames, tagged } from "../../lib/same_name.ts";

export type { Go };
/** value null + defer = 이 카드 숫자는 따로 받는다(실전특강 세 칸 — homeWeekly). 자리·이름·단위는 그대로 */
interface Card { key: string; label: string; value: number | null; unit: string; note: string; basis?: string; go: Go; note_go?: Go; defer?: "homeWeekly" } // note_go = 덧글만 따로 가는 곳(더하기만 — 옛 화면은 모름)
interface Item { text: string; sub: string; go: Go }
interface Todo { key: string; title: string; total: number; items: Item[]; more: Go; view?: true; word?: string } // word = 묶음 앞 말을 바꿀 때만(이번 주에 수업이 없으면 '밀린 입력')
/** 진행 판(항목 117 홈 — 총괄 결정): 어떻게 되어 가는가. done/total 이 있으면 가는 진행 막대, parts 는 센터별 나눔. 할 일과 같은 수는 두지 않는다 */
/** 진행 판 덧글의 'n 남음': 시작 전(0)이면 '아직 없음', 다 끝나면 '모두 끝' — 큰 수 '0 / n' 과 같은 수를 두 번 쓰지 않게(항목 117 B) */
const left = (done: number, total: number, unit: string, none: string) => (total <= 0 ? "" : done <= 0 ? none : done >= total ? "모두 끝" : `${total - done}${unit} 남음`);
/** basis = 덧글 가운데 할 일 묶음과 세는 것이 다른 까닭만(좁은 화면은 덧글 대신 이것만 보임 — 총괄 051252 결정 나)) */
interface Prog { key: string; label: string; done: number; total: number | null; unit: string; note: string; basis?: string; parts?: { name: string; n: number }[]; go: Go; open?: true } // open = 누르면 go 로 가는 판(내신 점수 — 원장님 12-29: 점수 안 넣은 줄을 바로 보게)

const AREAS = ["scores_weekly", "scores_mock", "scores_naesin", "analysis", "students", "admission", "class", "daily", "scores_diag"];
// 할 일 묶음 줄: 화면은 처음 5줄, 칸 높이를 맞춰 상자에 줄 높이 넘는 빈 곳이 생기면 8줄까지 채움(총괄 051252 새1 — 빈 곳이 있는데 줄을 숨기지 않게)
// '실패한 AI 작업'은 여러 화면의 것이라 '모두 보기'로 갈 목록이 하나로 없다 → 줄을 넉넉히 주고 화면이 그 자리에서 펼친다
const MAX_AI = 50;
const MAX_ITEMS = 8, MAX_CARDS = 4, MAX_RECENT = 12;
/** 할 일 묶음으로 옮겨 그리는 카드(화면 view.ts TODO_CARD 와 같음) — 4장 자르기 셈에서 뺌 */
const TODO_CARDS = new Set(["pending", "weekly_missing", "weekly_alerts", "weekly_focus", "admission"]);
const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const WDAY = ["일", "월", "화", "수", "목", "금", "토"];
/** 'YYYY-MM-DD' → '12-26 (토)' — web shared/ui/ui.ts mdw 와 같은 꼴(주간 기록 주 고르기 '5주 · 12-26 (토)') */
const mdw = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(5)} (${WDAY[new Date(`${d}T00:00:00Z`).getUTCDay()]})` : d);

/** 실전특강 세 숫자(미입력·과목 경보·집중관리)와 할 일. 한 번만 계산해 카드·할 일이 같이 쓴다.
 *  내 담당(mineOf: 계정이 강사로 연결되어 있고 그 학기에 맡은 칸이 있음) — 카드마다 '눌러 간 화면이 처음 보여 주는 숫자'(총괄 결정, 문서 3절):
 *    과목 경보 = 화면 왼쪽 메뉴 숫자(alertBadge)와 같게 누구든 내 담당이면 내 것만.
 *    입력 현황·집중관리 = 원장·실전특강 관리자는 강사로 연결되어 있어도 전체(입력 현황 전체 반 · 집중관리 반별 기본 보기),
 *    편집까지만인 담당 강사는 내 칸·내 과목만(총괄 결정: 담당 강사는 '내 칸' 유지).
 *  학기 자료(기록·회차·만점 등)는 termPre 로 한 번만 읽어 경보·집중관리가 같이 쓴다(검수 낮음-1, 계산은 화면과 같음). */
async function weekly(tx: Tx, me: Me, ws: string, acc: AreaAccess, today: string, t: Term | null) {
  if (!t) return null;
  // 서로 기대지 않는 읽기는 한꺼번에 보낸다(같은 연결에 차례로 쌓임 — 결과 같음, 왕복 기다림만 줄임)
  //   맡은 칸(assign) · 조치 기록(follows)은 여기서 한 번만 읽어 경보(alertsCalc) · 집중관리(focusLight)에 넘긴다(각자 다시 읽던 2번 — 같은 거래 · 같은 질의라 값이 같다)
  const [assign, staffId, pre, clsRows, stRows, weeks, follows, same] = await Promise.all([assignOf(tx, t.id), meStaff(tx, ws, me.email), termPre(tx, t),
    tx`select id::int as id, name from class.classes where course_id = ${t.course_id}`, fillRows(tx, t), termWeeks(tx, t.id), followsOf(tx, t.id), sameNames(tx, t.course_id)]); // same = 이름이 같은 학생을 가른 글(평가 · 명단 화면과 같은 글)
  // 미입력 줄의 주 = 주간 기록 주 고르기와 같은 글('5주 · 12-26 (토)' — 주차 이름 · 그 반 · 과목의 수업 날, web class/week.ts lab).
  //   그 주에 같은 반 · 과목 수업이 둘 이상이면 주 고르기 옆 회차 고르기처럼 시작 시각을 붙인다(sLab)
  const wkOf = new Map(weeks.map((w) => [w.id, w]));
  const perWeek = new Map<string, number>();
  for (const r of stRows) { const k = `${r.week_id}|${r.class_id}|${r.subject_id}`; perWeek.set(k, (perWeek.get(k) ?? 0) + 1); }
  const weekText = (r: (typeof stRows)[number]) => {
    const w = r.week_id != null ? wkOf.get(r.week_id) : undefined;
    const lab = [w ? w.label : r.week_label, mdw(r.on_date)].filter(Boolean).join(" · "); // 날 = 그 반 · 과목의 그 수업 날(주간 기록 주 고르기와 같은 날 — 모든 반을 합친 그 주 첫날이 아님)
    const many = w && (perWeek.get(`${r.week_id}|${r.class_id}|${r.subject_id}`) ?? 0) > 1;
    return many && r.start_t ? `${lab} ${r.start_t}` : lab;
  };
  const mineA = mineOf(assign, staffId);
  const mine = me.is_owner || ROLE_RANK[acc.role] >= ROLE_RANK.admin ? null : mineA;
  const cls = new Map(clsRows.map((r) => [r.id as number, String(r.name)]));
  const sub = new Map(pre.subjects.map((r) => [r.id as number, String(r.name)]));
  const P = { term_id: t.id };
  // 홈에서 연 길은 그 창이 기억한 고름(다른 교사·상태 거름·내 칸만·리포트 구간)보다 앞선다 — 센 범위를 주소에 싣는다(항목 117 누름 점검 #10, 총괄 결정):
  //   과목 경보: 강사로 연결·담당이면 교사별 + 그 교사 + 처리할 경보, 아니면 전체 현황(실전특강 경보를 볼 수 있는 계정 모두 — web class/alerts.ts)
  const AV = mineA ? { ...P, view: "teacher", t: mineA, f: "open" } : { ...P, view: "all" };
  //   입력 현황: 내 칸만 여부(only 1·0 — 화면의 처음 보기 규칙 weeklyStatus mine 과 같음)
  const SV = { ...P, only: mine ? "1" : "0" };
  // ① 입력 현황 화면의 셈 그대로(lib/week_fill.ts fillRows 하나) — 시작한 수업 칸 중 그날 학생이 있고 아무도 입력하지 않은 칸을 수업마다 센다(한 주 2회면 둘 — 선생님이 넣을 곳이 수업 단위)
  //   입력 현황 표에 있는 칸만(onGrid — 주차 · 과목이 정해지고 숨기지 않은 반). 정하지 않은 수업은 따로 '정할 것이 남은 수업'(classTodo, 총괄 결정 12-26)
  const allRows = stRows.filter((r) => onGrid(r) && (!mine || r.staff_id === mine) && r.total > 0);
  const rows = allRows.filter((r) => begun(r.on_date, r.start_t));
  // 이번 주(월~일, 오늘이 든 주) 수업 칸 중 한 명이라도 입력한 칸 — 진행 판(입력 현황 화면과 같은 칸·같은 범위)
  const d0 = new Date(`${today}T00:00:00Z`), mon = new Date(d0.getTime() - ((d0.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
  const sun = new Date(new Date(`${mon}T00:00:00Z`).getTime() + 6 * 864e5).toISOString().slice(0, 10);
  const wk = allRows.filter((r) => r.on_date >= mon && r.on_date <= sun);
  const none = rows.filter((r) => r.filled === 0).sort((a, b) => `${b.on_date}${b.start_t}`.localeCompare(`${a.on_date}${a.start_t}`));
  const part = rows.filter((r) => r.filled > 0 && r.filled < r.total).length;
  // ② 과목 경보: 처리할 경보(조치 전). 순서는 전체 현황 화면과 같게(기한 지난 것 먼저, 기한 빠른 것 먼저)
  const al = (await alertsCalc(tx, t, pre, { assign, follows })).alerts.filter((a) => (a.st === "wait" || a.st === "over") && (!mineA || a.staff_id === mineA))
    .sort((a, b) => (a.st === "over" ? 0 : 1) - (b.st === "over" ? 0 : 1) || a.due.localeCompare(b.due));
  // ③ 집중관리(가장 최근 리포트 구간): 내 담당이면 교사별(맡은 반·과목의 과목 하위 3명), 아니면 반별(반마다 최종 하위 5명). 조치 기록이 없으면 조치 전
  const f = await focusLight(tx, t, pre, { assign, follows }); // 홈은 가벼운 길(반마다 지원 가능 판단까지 세지 않음 — 고르는 학생은 focusCalc 와 같음)
  const fo = mine
    ? f.classes.flatMap((c) => c.subjects.filter((s) => s.staff_id === mine).flatMap((s) => s.items.map((i) => ({
      student_id: String(i.student_id), name: String(i.name), cls: c.name as string, sub: sub.get(s.subject_id) ?? "",
      done: f.follows.some((x) => x.student_id === i.student_id && x.subject_id === s.subject_id) }))))
    : f.classes.flatMap((c) => c.focus.map((i) => ({
      student_id: String(i.student_id), name: String(i.name), cls: classText(c.name as string, i.sci_class_id != null ? cls.get(i.sci_class_id) : null), sub: "",
      done: f.follows.some((x) => x.student_id === i.student_id) })));
  const pend = fo.filter((x) => !x.done);
  //   집중관리(같은 꼴 2): 화면 처음 보기는 반별이라, 내 담당(편집까지만인 담당 강사)은 교사별 + 그 교사로. 둘 다 센 리포트 구간(k)으로
  const FV = mine ? { ...P, view: "teacher", t: mine, k: String(f.w.k) } : { ...P, view: "class", k: String(f.w.k) };
  return {
    t, mine: !!mine, mineA: !!mineA,
    week: { done: wk.filter((r) => r.filled > 0).length, total: wk.length, mon, sun },
    missing: { n: none.length, part, items: none.slice(0, MAX_ITEMS).map((r): Item => ({
      text: `${cls.get(r.class_id) ?? ""} ${sub.get(r.subject_id!) ?? ""}`.trim(), sub: `${t.course} · ${weekText(r)}`,
      go: { menu: "class", screen: "input", params: { ...P, session_id: r.session_id, class_id: r.class_id } } })) },
    alerts: { n: al.length, over: al.filter((a) => a.st === "over").length, items: al.slice(0, MAX_ITEMS).map((a): Item => ({
      text: `${tagged(same, a.student_id, a.name)} · ${sub.get(a.subject_id) ?? ""}`, sub: `${cls.get(a.class_id) ?? ""} · 조치 전 · ${(a.left ?? 0) > 0 ? `${a.left}일 남음` : a.left === 0 ? "오늘까지" : `${-(a.left ?? 0)}일 지남`}`,
      go: { menu: "class", screen: "alerts", params: { ...AV, s: a.student_id } } })) }, // s = 그 학생 줄만
    focus: { n: fo.length, pend: pend.length, items: pend.slice(0, MAX_ITEMS).map((x): Item => ({
      text: [tagged(same, x.student_id, x.name), x.sub].filter(Boolean).join(" · "), sub: `${x.cls} · 조치 전`, go: { menu: "class", screen: "focus", params: { ...FV, s: x.student_id } } })) },
    go: (screen: string): Go => ({ menu: "class", screen, params: screen === "alerts" ? AV : screen === "focus" ? FV : screen === "status" ? SV : P }),
  };
}

type WeeklyW = Awaited<ReturnType<typeof weekly>>;
const WEEKLY_CARDS = [["weekly_missing", "주간 기록 안 쓴 수업", "건"], ["weekly_alerts", "처리할 경보", "건"], ["weekly_focus", "관리 대상 학생", "명"]] as const;
/** 실전특강 세 카드(미입력·과목 경보·집중관리) — homeData(늦추지 않을 때)·homeWeekly 가 같은 함수로 만든다 */
function weeklyCards(W: WeeklyW): Card[] {
  const wk = (key: string, lab: string, v: number, note: string, screen: string, mine: boolean): Card =>
    ({ key, label: lab, value: v, unit: "건", note: W ? `${W.t.course} ${W.t.name}${mine ? " · 내 담당" : ""}${note}` : "학기 없음", go: W ? W.go(screen) : { menu: "class" } });
  return [
    wk("weekly_missing", "주간 기록 안 쓴 수업", W?.missing.n ?? 0, W ? ` · 일부만 ${W.missing.part}` : "", "status", !!W?.mine),
    wk("weekly_alerts", "처리할 경보", W?.alerts.n ?? 0, W ? ` · 기한 지남 ${W.alerts.over}` : "", "alerts", !!W?.mineA),
    { ...wk("weekly_focus", "관리 대상 학생", W?.focus.n ?? 0, W ? ` · 조치 전 ${W.focus.pend}` : "", "focus", !!W?.mine), unit: "명" },
  ];
}
/** 진행 판의 실전특강 이번 주 입력 한 칸 — homeData(늦추지 않을 때)·homeWeekly 가 같은 함수로 만든다.
 *  판 '남은'은 이번 주 수업 칸 전체(시작 전 포함), 할 일 '미입력'은 시작한 수업 — 덧글에 '시작 전 수업 포함'(총괄 12-19 H5) */
function weeklyProg(W: NonNullable<WeeklyW>): Prog {
  return { key: "weekly", label: "이번 주 주간 기록 쓴 수업", done: W.week.done, total: W.week.total, unit: "개", basis: [W.mine ? "" : ALL_CENTERS, W.week.total > 0 ? "시작 전 수업 포함" : ""].filter(Boolean).join(" · ") || undefined,
    note: [`${W.week.mon.slice(5)}~${W.week.sun.slice(5)}`, left(W.week.done, W.week.total, "개", "아직 쓴 수업 없음") || "이번 주 수업 없음", W.week.total > 0 ? "시작 전 수업 포함" : ""].filter(Boolean).join(" · "), go: W.go("status") };
}
/** 실전특강 할 일(미입력·경보·관리 대상 조치 전). view = 입력 권한이 없으면 보기만(homeData 의 규칙과 같음) */
function weeklyTodos(W: WeeklyW, canEdit: boolean): Todo[] {
  const out: Todo[] = [];
  if (W?.missing.n) out.push({ key: "weekly_missing", title: "주간 기록 안 쓴 수업", total: W.missing.n, items: W.missing.items, more: W.go("status"), ...(W.week.total === 0 ? { word: "밀린 입력" } : {}) });
  if (W?.alerts.n) out.push({ key: "weekly_alerts", title: "처리할 경보", total: W.alerts.n, items: W.alerts.items, more: W.go("alerts") });
  if (W?.focus.pend) out.push({ key: "weekly_focus", title: "관리 대상 조치 전", total: W.focus.pend, items: W.focus.items, more: W.go("focus") });
  if (!canEdit) for (const t of out) t.view = true;
  return out;
}

/** 센터로 나뉘지 않는 수(센터를 골라도 · 센터 하나만 맡아도 그대로)라는 덧글 — 고른 센터의 수로 읽히지 않게(총괄 결정 12-25) */
const ALL_CENTERS = "전체 센터";
/** 모의고사: 화면이 처음 여는 시험 — web scores/view.ts 와 같은 규칙(학년도 = lib/year_pick.ts: 지금 모의고사 학년도에 시험이 있으면 그것, 없으면 그보다 앞의 가장 가까운 학년도 · 그 학년도의 가장 큰 차수). 숫자 = 시험 목록의 응시 인원 */
async function mockCard(tx: Tx, ws: string): Promise<Card> {
  const rows = await mockRows(tx, ws);
  const year = pickYear(mockSchoolYear(), rows.map((e) => Number(e.school_year)));
  const ex = rows.filter((e) => Number(e.school_year) === year).sort((a, b) => b.round - a.round)[0];
  return { key: "mock", label: "최근 모의고사에 넣은 학생", value: ex ? Number(ex.takers) : 0, unit: "명",
    basis: ALL_CENTERS, note: `${ALL_CENTERS} · ${year}학년도 ${ex ? `${ex.round}차 · ${ex.title}` : "시험 없음"}`,
    go: ex ? { menu: "mock", screen: "input", params: { id: ex.id } } : { menu: "mock" } };
}

/** 센터마다 사용 중인 과목 이름(exam_analysis.subjects.active). 내신·기출 화면은 사용 중인 과목만 고를 수 있다
 *  (web scores/naesin/state.ts subjectsOf · analysis/state.ts activeSubjects). 총괄 결정: 카드 숫자는 화면에서 고를 수 있는 것의 합(검수 중간-2) */
async function activeSubjects(tx: Tx, ws: string, ids: number[]): Promise<Map<number, string[]>> {
  const m = new Map<number, string[]>(ids.map((c) => [c, []]));
  for (const s of await tx`select center_id::int as c, name from exam_analysis.subjects where workspace_id = ${ws} and active and center_id = any(${ids}::bigint[]) order by sort, id`)
    m.get(s.c as number)?.push(String(s.name));
  return m;
}

/** 내신: 학년도 = 화면 기본값(web scores/naesin/view.ts · lib/naesin_year.ts: 올해 성적 줄이 있으면 올해, 없으면 성적 줄이 있는 가장 최근 해). 숫자 = 볼 수 있는 센터 모두의 시험 목록 응시 줄 합(화면 시험 칸 옆 'n명'의 합), 사용 중인 과목 시험만 */
function naesinCard(c: NaesinCount): Card {
  return { key: "naesin", label: "내신 성적 입력", value: c.n, unit: "건", note: `${c.year}학년도 · 점수 넣은 줄 ${c.scored}건`,
    go: { menu: "naesin", screen: "input", params: { school_year: c.year } } };
}
/** 내신 카드·진행 판이 같이 쓰는 셈(lib/naesin_blank.ts): 화면 기본 학년도의 것 */
const naesinOf = async (tx: Tx, ws: string, ids: number[]) => await naesinCount(tx, ws, ids, await naesinYearOf(tx, ws, ids));
/** 내신 판을 누르면: 점수 빈 줄이 가장 많은 시험의 성적 입력을 빈 줄만 보이게(blank = 홈에서 고른 센터, 0 = 볼 수 있는 센터 모두 — 표 위 띠가 같은 범위의 나머지 시험을 보인다). 빈 줄이 없으면 전처럼 성적 입력 첫 화면 */
const naesinGo = (c: NaesinCount, center: number): Go => { const x = c.exams[0];
  return { menu: "naesin", screen: "input", params: x ? { center_id: x.center_id, school_year: c.year, subject: x.subject, exam: `${x.semester}-${x.period}`, blank: center } : { school_year: c.year } }; };

/** 재원 학생(진행 판): 볼 수 있는 센터마다 재원(status active) 학생 수 — 학생 화면과 같은 범위(studentsCard 와 같은 조건) */
async function studentsByCenter(tx: Tx, ws: string, acc: AreaAccess): Promise<Prog> {
  const cids = acc.center_ids;
  const rows = await tx`select c.name, count(s.id)::int as n from org.centers c
      left join people.students s on s.center_id = c.id and s.workspace_id = ${ws} and s.status = 'active'
      where c.workspace_id = ${ws} and (${cids === null} or c.id = any(${cids ?? []}::bigint[]))
      group by c.id, c.name, c.sort order by c.sort, c.id`;
  const parts = rows.map((r) => ({ name: String(r.name), n: Number(r.n) }));
  // 센터를 정하지 않은 학생도 학생 명단에는 있다 — 전체 센터일 때만 한 줄 더(없으면 줄 없음)
  for (const z of cids ? [] : await tx`select count(*)::int as n from people.students where workspace_id = ${ws} and status = 'active' and center_id is null`) if (z.n) parts.push({ name: "센터 없음", n: Number(z.n) });
  return { key: "students", label: "재원 학생", done: parts.reduce((a, x) => a + x.n, 0), total: null, unit: "명",
    note: parts.filter((x) => x.n > 0).map((x) => `${x.name} ${x.n}명`).join(" · ") || "재원 학생 없음", parts, go: { menu: "students" } };
}

/** 기출 분석: 학년도 = 화면 기본값(web analysis/view.ts · lib/naesin_year.ts paperYears: 성적 줄이나 문항 분석이 있는 해 기준 — 올해 있으면 올해, 없으면 가장 최근 해). 숫자 = 볼 수 있는 센터 × 사용 중인 과목마다 화면 시험 목록(anaList) 수의 합 */
async function analysisCard(tx: Tx, ws: string, ids: number[]): Promise<Card> {
  const year = pickYear(thisSchoolYear(), await paperYears(tx, ws, ids));
  let n = 0;
  for (const [cid, names] of await activeSubjects(tx, ws, ids)) for (const s of names) n += (await paperList(tx, ws, cid, year, s)).length;
  return { key: "analysis", label: "기출 시험", value: n, unit: "개", note: `${year}학년도`, go: { menu: "naesin", screen: "papers", params: { school_year: year } } };
}

/** 학생: 화면이 처음 보이는 연도 = 전체(web students/tracks.ts FIRST_YEAR, 총괄 결정 12-23 — 올해로 두면 연도 자료가 없는 학생이 가려짐). 보관한 학생 빼고 */
async function studentsCard(tx: Tx, ws: string, acc: AreaAccess): Promise<Card> {
  const cids = acc.center_ids;
  const [{ all }] = await tx`select count(*)::int as all from people.students
    where workspace_id = ${ws} and status = 'active' and (${cids === null} or center_id = any(${cids ?? []}::bigint[]))`;
  return { key: "students", label: "학생", value: Number(all), unit: "명", note: "전체 연도", go: { menu: "students", params: { year: "all" } } };
}

/** 일일보고(작업공간 B — 위 띠에서 A 의 실전특강 자리): 오늘(한국 시각) 일별 보고에 넣은 줄 수(지운 줄 빼고) · 이 달 마감 여부. 누르면 오늘 일별 보고.
 *  '마감 전 / 마감함' 글은 마감하는 곳(그 달 월별 보고)으로 따로 눌린다(note_go — 찾기 시험 아홉째: 마감 글을 눌러도 일별 보고가 열리던 것).
 *  일일보고는 센터 범위가 없는 작업공간 하나의 장부라(areas/daily) 권한·열림만 본다. 화면 일별 보고가 처음 보여 주는 날 = 오늘(web daily/view.ts) */
async function dailyCard(tx: Tx, ws: string, today: string): Promise<Card> {
  const [{ n }] = await tx`select count(*)::int as n from daily.entries where workspace_id = ${ws} and day = ${today}::date and deleted_at is null`;
  const closed = (await tx`select 1 from daily.month_close where workspace_id = ${ws} and month = date_trunc('month', ${today}::date)::date`).length > 0;
  return { key: "daily", label: "오늘 일일보고", value: Number(n), unit: "줄", note: `${Number(today.slice(5, 7))}월 ${closed ? "마감함" : "마감 전"}`,
    note_go: { menu: "daily", screen: "month", params: { d: today } }, go: { menu: "daily", screen: "day", params: { d: today } } };
}

type AdmRow = Awaited<ReturnType<typeof admRows>>[number];
/** 학생마다 한 줄(목록 화면 base 와 같이 앞 줄 = 가장 큰 입시 학년도 — admRows 차례) */
const oneEach = (rs: AdmRow[]): AdmRow[] => { const seen = new Set<string>(); return rs.filter((r) => !seen.has(r.student_id) && !!seen.add(r.student_id)); };

/** 입시(작업공간 A 영재학교·과학고 · B 외고·국제고): 학생 목록 화면 처음(관리 중 전체, 학생마다 한 줄)의 '진단 전' 칸과 같은 조건 +
 *  할 일 세 묶음(항목 117 뼈대 5): 자소서 · 첨삭 대기 / 면접 · 답 확인 대기 / 지원·합격 · 합불 미입력.
 *  세 묶음은 그 목록(자소서·면접·지원·합격)과 같은 줄 — 입시 관리 학생만(생기부 진단만 빼고) 학생마다 가장 최근 등록 줄 한 줄(web admission/view.ts base: inWork 뒤 중복 빼기) —
 *  에 그 목록 칩의 조건(자소서 '첨삭 대기' · 면접 '답 확인 대기' · 지원·합격 '합불 미입력')을 건다 — 대기 = 글(자소서)·묶음(면접)마다 학생 마지막 저장 뒤 그 글·묶음에 선생님 손이 없음(총괄 결정 1, lib essayReviewWait · admission/interview iqReviewWait). 자소서 상태·대기는 목록 동작과 같은 계산을 학생 모두 한 번에 읽는다(학생마다 묻지 않음) */
async function admission(tx: Tx, ws: string, acc: AreaAccess) {
  const fo = isForeign(ws);
  const all = await admRows(tx, ws, acc.center_ids, false, null);
  const work = oneEach(all.filter((r) => r.work_manage !== false));
  const named: [Item, AdmRow][] = []; // 보이는 줄(이름 글은 맨 끝에 한 번)
  const item = (r: AdmRow, what: string, go: Go): Item => { const x = { text: r.name, sub: `입시 ${r.school_year}학년도 · ${what}`, go }; named.push([x, r]); return x; };
  // 처음 줄들(MAX_ITEMS) = 목록 화면과 같은 차례(web admission/view.ts: 자소서·면접·지원·합격 목록은 참고용 학생을 맨 뒤로 — 같은 자리는 admRows 차례 그대로, #179 검수 낮음 4)
  const listOrder = (rs: AdmRow[]) => [...rs].sort((a, b) => Number(!!a.is_reference) - Number(!!b.is_reference));
  const group = (rs: AdmRow[], what: string, go: (r: AdmRow) => Go) => ({ n: rs.length, items: listOrder(rs).slice(0, MAX_ITEMS).map((r) => item(r, what, go(r))) });
  const tgt = (r: AdmRow) => (r.target === UNASSIGNED ? "" : String(r.target));
  // 최종 결과가 정해진 학생은 할 일이 아님(총괄 결정 12-25 — 목록 칩도 같은 resultDone). 끝낸 등록은 admRows 가 이미 뺌
  const refOff = (r: AdmRow) => !!r.is_reference; // 참고용 학생이 쓰지 않는 일은 할 일이 아님(web admission/work.ts refOff)
  const over = (r: AdmRow) => resultDone(r as PassRow, tgt(r), fo), live = work.filter((r) => !over(r));
  const tids = live.map((r) => r.track_id as number);
  // 자소서 상태: admEssayList 와 같은 칸·같은 학교 규칙(lib essaySchools → overallStatus)
  const ess = new Map((tids.length ? await tx`select p.track_id::int as track_id, coalesce(p.essay_status, '작성전') as s, coalesce(p.gifted_essay_status, '작성전') as g
      from admission.profiles p where p.track_id = any(${tids}::bigint[])` : []).map((p) => [p.track_id as number, p]));
  const essay = (r: AdmRow) => {
    const p = ess.get(r.track_id), s = String(p?.s ?? "작성전");
    return overallStatus(essaySchools(ws, String(r.target), String(r.gifted_school), s, String(p?.g ?? "작성전")).map((x) => x.status), s);
  };
  // 첨삭 대기(총괄 결정 1): 글마다 학생 마지막 저장 뒤 그 글에 선생님 손(선생님 글·피드백·첨삭)이 없음 — admEssayList 의 review_wait 와 같은 함수
  const rv = await essayReviewWait(tx, tids);
  // 답 확인 대기: 묶음마다 마지막 답 뒤 그 묶음에 선생님 첨삭 없음 — admIqList 의 review_wait 와 같은 함수(홈은 대상 등록 줄만 넘김, #179 검수 중간 2)
  const ans = await iqReviewWait(tx, tids);
  const stu = (page: string) => (r: AdmRow): Go => ({ menu: "admission", screen: "student", params: { student_id: r.student_id, page, track_id: r.track_id } });
  // 진단 전 = 생기부 파일을 올렸는데 진단이 없는 학생(검수 높음 1 — 파일도 없는 학생은 세지 않음). 작업공간 B 는 예전 그대로(진단 없는 학생 모두)
  //   생기부 목록에서 숨긴 줄(0030 · 항목 116 71번)은 생기부 목록처럼 빼고 센다(관리 중 N명도 생기부 목록과 같은 수)
  const diag = oneEach(all.filter((r) => !r.diag_hidden_at));
  const rest = diag.filter((r) => !r.diag_id), none = rest.filter((r) => !over(r) && (fo || r.files > 0));
  const out = {
    n: none.length, noFile: fo ? 0 : rest.filter((r) => !r.files).length, over: rest.filter((r) => over(r) && (fo || r.files > 0)).length, all: diag.length, done: diag.filter((r) => !!r.diag_id).length, items: none.slice(0, MAX_ITEMS).map((r) => item(r, "진단 전", { menu: "admission", screen: "student", params: { student_id: r.student_id } })),
    // 참고용 학생은 자소서 목록 칩(essaylist.ts — 자소서 칸 '-', 칩에 세지 않음)처럼 빼고 셈(PR #195 검수 2). 면접 답 확인 대기도 뺌 · 합불 미입력은 작업공간 B 만 뺌(A 는 합불을 적음) · 진단 전은 그대로
    essay: group(live.filter((r) => !r.is_reference && essay(r) === "최종제출" && rv.has(r.track_id)), "자소서 첨삭 대기", stu("essay")),
    iq: group(live.filter((r) => !refOff(r) && ans.has(r.track_id)), "면접 내가 볼 답이 있는 학생", stu("interview")),
    pass: group(work.filter((r) => !(fo && refOff(r)) && passOpen(r, tgt(r), fo)), "최종 결과 안 넣은 학생", stu("apply")),
  };
  await nameShown(tx, named, all); // 입시 목록과 같은 명단에서 가른 글
  return out;
}
/** 입시 할 일 세 묶음 → 홈 할 일(0명이면 묶음 없음). 제목 앞 = 위 띠 메뉴 이름. more = 그 목록 + 같은 조건의 칩(주소 값 f — web home/go.ts) */
const ADM_TODO = [
  { key: "adm_essay", part: "essay", title: "자소서 · 첨삭 대기", page: "essay", f: "rw" },
  { key: "adm_iq", part: "iq", title: "면접 · 내가 볼 답이 있는 학생", page: "interview", f: "rw" },
  { key: "adm_pass", part: "pass", title: "지원·합격 · 결과 안 넣은 학생", page: "apply", f: "nr" },
] as const;

export default [
  defineAction({
    // 첫 화면 조회. 한 번 부르면 카드·할 일·이어서 하기를 다 준다. 권한이 하나도 없는 승인 계정이면 모두 빈 목록.
    name: "homeData", who: "user",
    run: async ({ tx, me, body }) => {
      const ws = str(body.ws, 20);
      if (!ws || !(await tx`select 1 from core.workspaces where id = ${ws}`).length) fail("없는 작업공간입니다.", 404, "not_found");
      const today = todayKST();
      const A = await menuAreas(tx, me, ws, AREAS); // 권한·열림을 한 번에(검수 낮음-2)
      if (!ADM_WS_SET.has(ws)) delete A.admission; // 입시가 있는 작업공간(A 영재학교·과학고, B 외고·국제고 — 7단계)만(lib/admission_scope.ts admWs)
      // 센터 고르기(항목 117 — 홈 제목 옆): 센터로 나뉘는 영역(학생·내신·기출·입시)의 범위를 그 센터 하나로 좁힌다(권한 밖 센터면 그 영역은 빈 범위).
      //   실전특강·모의고사·일일보고는 센터로 나뉘지 않아 그대로
      const cid = Number(body.center) || 0;
      if (cid) {
        if (!(await tx`select 1 from org.centers where id = ${cid} and workspace_id = ${ws}`).length) fail("없는 센터입니다.", 404, "not_found");
        for (const k of ["students", "scores_naesin", "analysis", "admission"]) {
          const a = A[k];
          if (a) A[k] = { ...a, center_ids: a.center_ids === null || a.center_ids.includes(cid) ? [cid] : [] };
        }
      }
      const [nIds, aIds] = await Promise.all([A.scores_naesin ? naesinCenters(tx, ws, A.scores_naesin) : [], A.analysis ? naesinCenters(tx, ws, A.analysis) : []]);
      // weekly: "defer" = 실전특강 세 칸은 비워 두고(자리만) homeWeekly 로 따로 받는다(첫 화면을 빨리 — 실전특강 셈이 가장 무거움). 없으면 전처럼 다 센다
      const defer = body.weekly === "defer";
      // 서로 기대지 않는 셈은 한꺼번에 보낸다(같은 연결에 차례로 쌓여 결과는 같고, 왕복 기다림과 계산이 겹침 — 홈 0.5초, 총괄 msg_43f83b5418a0)
      const boardAdmin = !!A.class && (me.is_owner || ROLE_RANK[A.class.role] >= ROLE_RANK.admin);
      const classEd = !!A.class && ROLE_RANK[A.class.role] >= ROLE_RANK.editor; // 시간표를 고칠 수 있는가
      const term = (A.scores_weekly && !defer) || classEd ? await weeklyTerm(tx, ws, today) : null;
      const [W, adm, pending, roster, nc, bd, ai, ct] = await Promise.all([
        A.scores_weekly && !defer ? weekly(tx, me, ws, A.scores_weekly, today, term) : null,
        A.admission ? admission(tx, ws, A.admission) : null,
        me.is_owner ? tx`select name, created_at from core.users where status = 'pending' order by created_at, name` : [],
        A.students ? studentsByCenter(tx, ws, A.students) : null,
        A.scores_naesin ? naesinOf(tx, ws, nIds) : null, // 내신 카드·진행 판이 같이 씀(한 번만 셈)
        boardAdmin ? board(tx, ws, today) : null,
        aiFails(tx, ws, A, aIds),
        classEd && term ? classTodo(tx, term) : null,
      ]);
      const wcards = A.scores_weekly ? (defer ? WEEKLY_CARDS.map(([key, label, unit]): Card => ({ key, label, value: null, unit, note: "불러오는 중", go: { menu: "class" }, defer: "homeWeekly" })) : weeklyCards(W)) : [];
      // 카드 차례(작업공간 A). 작업공간 B는 영역이 없는 것이 빠져 원장 1 · 일일보고 · 내신 · 기출 · 학생 차례가 된다
      //   (일일보고는 B 의 주된 일이라 원장 다음 — 4장을 자를 때 빠지지 않게. 작업공간 A 는 일일보고가 열려 있지 않아 그대로).
      const CARDS: { key: string; show: boolean; make: () => Promise<Card> | Card }[] = [
        { key: "pending", show: me.is_owner, make: () => ({ key: "pending", label: "승인 대기 계정", value: pending.length, unit: "개", note: "눌러서 승인", go: { menu: "admin", screen: "users" } }) },
        ...wcards.map((c) => ({ key: c.key, show: true, make: () => c })), // 실전특강 세 칸(첫 화면은 defer 로 비워 두고 homeWeekly 가 채움 — PR 310)
        { key: "daily", show: !!A.daily, make: () => dailyCard(tx, ws, today) },
        { key: "mock", show: !!A.scores_mock, make: () => mockCard(tx, ws) },
        { key: "naesin", show: !!nc, make: () => naesinCard(nc!) },
        { key: "analysis", show: !!A.analysis, make: () => analysisCard(tx, ws, aIds) },
        { key: "students", show: !!A.students, make: () => studentsCard(tx, ws, A.students) },
        { key: "admission", show: !!adm, make: () => ({ key: "admission", label: "진단 전 입시 학생", value: adm!.n, unit: "명", note: `관리 중 ${adm!.all}명`, go: { menu: "admission", screen: "list" } }) },
      ];
      // 진행 판(총괄 결정, 할 일 위 한 줄): 내신 점수 입력 · 생기부 진단 · 실전특강 이번 주 기록. 권한 있는 것만.
      //   재원 학생은 진행(끝낸 것/전체)이 아니라 진행 판에 두지 않고 제목 줄 덧글(roster)로(항목 117 18번)
      const progress: Prog[] = [];
      if (nc) {
        const c = nc;
        progress.push({ key: "naesin", label: "내신 점수 입력", done: c.need - c.blank, total: c.need, unit: "과목", open: !!c.exams.length || undefined,
          note: [`${c.year}학년도`, c.exams.length ? `점수 안 넣은 학생 ${c.kids}명 · ${c.blank}과목` : c.need ? "모두 끝" : ""].filter(Boolean).join(" · "), go: naesinGo(c, cid) });
      }
      // 판과 할 일의 수가 다르게 읽히던 것(총괄 12-19 H5): 판 '남은'은 생기부 파일이 없는 학생도 세고 할 일 '진단 전'은 파일을 올린 학생만 — 덧글에 '생기부 없는 학생 n명 포함'(남음 = 할 일 '진단 전' + 덧글의 수. 둘 다에 드는 학생은 생기부 없는 쪽에만 센다).
      //   실전특강 판은 이번 주 수업 칸 전체(시작 전 포함), 할 일 '미입력'은 시작한 수업 — 덧글에 '시작 전 수업 포함'
      //   최종 결과가 정해진 학생도 할 일에서 빠지므로(총괄 결정 12-25) 진단이 없으면 같은 덧글에
      const aWhy = adm ? [adm.noFile ? `생기부 없는 학생 ${adm.noFile}명` : "", adm.over ? `결과가 정해진 학생 ${adm.over}명` : ""].filter(Boolean).join(", ") : "", aBasis = aWhy && `${aWhy} 포함`;
      if (adm) progress.push({ key: "admission", label: "생기부 진단 끝난 학생", done: adm.done, total: adm.all, unit: "명", basis: aBasis || undefined,
        note: [left(adm.done, adm.all, "명", "아직 진단 없음") || "관리 중인 학생 없음", aBasis].filter(Boolean).join(" · "), go: { menu: "admission", screen: "list" } });
      if (W) progress.push(weeklyProg(W)); // 늦춘 홈(defer)은 homeWeekly 가 이 칸을 준다(진행 판 맨 뒤)
      // 4장 자르기는 할 일로 옮겨 그리는 카드(승인 대기 · 실전특강 셋 · 입시 — 화면 view.ts TODO_CARD)를 빼고 센다(항목 117 총괄 결정 msg_b381a217f346 — 전에는
      //   원장만 승인 대기가 한 자리를 먹어 모의고사 카드가 잘렸다: 계정에 따라 남는 카드가 달라짐). 할 일 카드는 자르지 않고 그대로 둔다
      let kept = 0;
      const make = CARDS.filter((x) => x.show).filter((c) => TODO_CARDS.has(c.key) || kept++ < MAX_CARDS);
      // 카드 셈과 이어서 하기도 한꺼번에(차례는 CARDS 그대로)
      const [cards, rc] = await Promise.all([Promise.all(make.map((c) => c.make())), recent(tx, ws, me.email, { A, naesin: nIds, analysis: aIds }, MAX_RECENT)]);
      const todos: Todo[] = [];
      if (pending.length) todos.push({ key: "pending", title: "승인 대기 계정", total: pending.length, more: { menu: "admin", screen: "users" },
        items: pending.slice(0, MAX_ITEMS).map((u) => ({ text: String(u.name || "이름 없음"), sub: `신청 ${new Date(new Date(u.created_at).getTime() + 9 * 3600e3).toISOString().slice(0, 10)}`, go: { menu: "admin", screen: "users", params: { at: new Date(u.created_at).getTime() } } })) }); // at = 신청 시각(그 계정의 승인 창을 바로 엶 — 주소에 이메일을 싣지 않음)
      todos.push(...weeklyTodos(W, true)); // 보기만 표시는 아래에서 다른 할 일과 같이 정한다
      if (ct) todos.push({ key: "class_todo", title: "과목이나 주차가 비어 있는 수업", total: ct.n, items: ct.items, more: ct.more }); // 시간표 입력 권한만
      if (adm?.n) todos.push({ key: "admission", title: "진단 전 입시 학생", total: adm.n, items: adm.items, more: { menu: "admission", screen: "list" } });
      for (const t of ADM_TODO) {
        const g = adm?.[t.part];
        if (g?.n) todos.push({ key: t.key, title: t.title, total: g.n, items: g.items, more: { menu: "admission", screen: "list", params: { page: t.page, f: t.f } } });
      }
      // 특이사항·요청은 답할 권한이 있는 계정에만 세므로 늘 할 일(보기만 없음)
      if (bd) todos.push({ key: "board", title: "답하지 않은 특이사항·요청", total: bd.n, items: bd.items, more: bd.more });
      // 실패한 AI 작업(lib/home_aifail.ts): 줄마다 다시 돌리는 권한이 달라(진단·예상질문 관리, 자소서·분석 입력) 할 수 있는 줄은 할 일, 아니면 현황(보기만)으로 나눠 준다
      for (const mine of [true, false]) {
        const rows = ai.filter((x) => x.can === mine);
        if (rows.length) todos.push({ key: "ai_fail", title: "AI가 못 끝낸 일", total: rows.length, items: rows.slice(0, MAX_AI).map(({ text, sub, go }) => ({ text, sub, go })), more: { menu: "home" }, ...(mine ? {} : { view: true as const }) });
      }
      // 할 일은 그 일을 하는 화면의 입력 권한이 있을 때만(H3 총괄 결정). 보기만이면 view — 홈 '현황(보기만)' 묶음으로 내린다(숫자·갈 곳 그대로).
      //   그 일의 저장은 editor: recordSave · followupSave(경보·집중관리 조치) · admEssaySave · admIqAnnotSave · admPassSave. 승인 대기는 원장만 받음
      //   '진단 전 입시 학생'의 진단(admDiagStart diagnose · admForeignSave)은 입시 admin — editor 에게는 보기만(3차 점검 C-1)
      const doer = (area: string, need: "editor" | "admin") => !!A[area] && ROLE_RANK[A[area].role] >= ROLE_RANK[need];
      for (const t of todos) if (t.key !== "pending" && t.key !== "board" && t.key !== "ai_fail" && t.key !== "class_todo" && !doer(t.key.startsWith("weekly_") ? "scores_weekly" : "admission", t.key === "admission" ? "admin" : "editor")) t.view = true;
      return { ok: true, ws, today, cards, progress, roster: roster && { n: roster.done, parts: roster.parts }, todos, recent: rc };
    },
  }),
  defineAction({
    // 첫 화면의 실전특강 세 칸(homeData { weekly: "defer" } 로 비워 둔 자리)과 그 할 일. 계산은 homeData 와 같은 함수(weekly) — 숫자 같음.
    // 실전특강 성적 권한이 없으면 빈 목록. 할 일 차례는 homeData 와 같게 '승인 대기' 다음 · 입시 할 일 앞에 넣는다(화면이 할 일).
    name: "homeWeekly", who: "user",
    run: async ({ tx, me, body }) => {
      const ws = str(body.ws, 20);
      if (!ws || !(await tx`select 1 from core.workspaces where id = ${ws}`).length) fail("없는 작업공간입니다.", 404, "not_found");
      const A = await menuAreas(tx, me, ws, ["scores_weekly"]);
      if (!A.scores_weekly) return { ok: true, ws, cards: [], todos: [], progress: [] };
      const W = await weekly(tx, me, ws, A.scores_weekly, todayKST(), await weeklyTerm(tx, ws, todayKST()));
      return { ok: true, ws, cards: weeklyCards(W), todos: weeklyTodos(W, ROLE_RANK[A.scores_weekly.role] >= ROLE_RANK.editor), progress: W ? [weeklyProg(W)] : [] };
    },
  }),
];
