// 실전특강 다시 짜기 — 화면 상태·서버 부르기(web/src/areas/class/model/) 단위 시험. DB·브라우저가 필요 없다(가상 자료만).
//   부르기 묶음(calls) · 고른 것(pick) · 칸 저장 장부(cells: 저장·충돌·되돌리기) · 주간 기록(weekly) · 반편성 창 검사(board) · 시간표·진도(views).
//   날짜별 반(classAt·pausedAt)을 서버 lib/class_on.ts 와 무작위로 견주는 시험은 class_rebuild_test.ts 에 있다(서버 lib 은 DB 모양을 가져와 시험 DB 지킴이를 거쳐야 함).
import { deepStrictEqual as eq, ok, strictEqual } from "node:assert";
import { classCalls } from "../../web/src/areas/class/model/calls.ts";
import { fixPick, latest, parsePick, pickQuery, stepWeek, weekFor, weekTitle } from "../../web/src/areas/class/model/pick.ts";
import { CellBook, outcome, type Req } from "../../web/src/areas/class/model/cells.ts";
import {
  fillText, itemBody, itemEntries, itemLook, mineOf, parseRec, parseReview, recordBody, reviewBody, reviewEntries, reviewText, rowLook, sheetEntries,
  sheetReviewEntries, sheetRows, statusTable, weekChips,
} from "../../web/src/areas/class/model/weekly.ts";
import { byClass, checkMove, checkPause, classHead, moveText, nextCheck, nextStart } from "../../web/src/areas/class/model/board.ts";
import { briefCell, colPair, detailCell, detailHead, importantCount, monthFor, months, nowRow, periodTitle, planBody, planEntries, slotText, todoText } from "../../web/src/areas/class/model/views.ts";
import type { BoardNext, BoardNow, BoardRow, ItemGrid, Move, PlanGrid, RecValue, ReviewGrid, SheetRow, Student, TimetableDetail, Week, WeekSheet, WeekStatus } from "../../web/src/areas/class/model/types.ts";

const stu = (id: string, name: string, name_no = 0): Student => ({ id, name, name_no, center_id: 1, school_name: "가상중" });
const wk = (id: number, no: number, from: string | null, to: string | null): Week => ({ id, no, label: `${no}주차`, from, to });
const W = [wk(11, 1, "2026-09-05", "2026-09-06"), wk(12, 2, "2026-09-12", "2026-09-13"), wk(13, 3, null, null), wk(14, 4, "2026-09-26", "2026-09-27")];

Deno.test("부르기 묶음: 동작 이름 · 보기 값을 붙임 · 빈 값(undefined)은 보내지 않음", async () => {
  const sent: [string, Record<string, unknown>][] = [];
  const C = classCalls(<T>(a: string, b: Record<string, unknown>) => { sent.push([a, b]); return Promise.resolve({ ok: true } as T); });
  await C.weekReviewGrid({ term_id: 1, class_id: 2, subject_id: 3 });
  await C.classBoard({ course_id: 5 });
  await C.classBoardNext({ course_id: 5, next_term_id: 9 });
  await C.timetableBrief({ term_id: 1, week_id: undefined });
  await C.planClass({ term_id: 1, class_id: 2 });
  await C.reviewSave({ term_id: 1, subject_id: 3, student_id: "s", no: 1, state: "빼기", from: { score: null, state: "응시" } });
  await C.weekAdd({ term_id: 1 });
  eq(sent, [
    ["weekItemGrid", { term_id: 1, class_id: 2, subject_id: 3, item: "review" }],
    ["classBoard", { course_id: 5, view: "now" }],
    ["classBoard", { course_id: 5, next_term_id: 9, view: "next" }],
    ["timetableView", { term_id: 1, view: "brief" }],
    ["planGrid", { term_id: 1, class_id: 2, view: "class" }],
    ["reviewSave", { term_id: 1, subject_id: 3, student_id: "s", no: 1, state: "빼기", from: { score: null, state: "응시" } }],
    ["weekSave", { term_id: 1, category: "수학" }],
  ]);
});

Deno.test("고른 것: 이번 주 · 내 반·과목 기본 · 숨긴 반·없는 주 바로잡기 · 주 넘기기 · 주소 글 · 늦은 응답", () => {
  eq([weekFor(W, "2026-09-12"), weekFor(W, "2026-09-09"), weekFor(W, "2026-08-01"), weekFor(W, "2026-12-01"), weekFor([], "2026-09-01")], [12, 11, 11, 14, null],
    "주 안 · 주 사이는 막 지난 주 · 학기 전은 첫 주 · 학기 뒤는 마지막 주 · 주차 없음");
  eq(weekFor([wk(1, 1, null, null)], "2026-09-01"), 1, "수업 없는 주차뿐이면 첫 주");
  const src = { classes: [{ id: 1 }, { id: 2 }, { id: 3, active: false }], subjects: [{ id: 7 }, { id: 8 }], weeks: W, mine: [{ class_id: 3, subject_id: 8 }, { class_id: 2, subject_id: 8 }] };
  eq(fixPick({}, src, "2026-09-12", 9), { termId: 9, classId: 2, subjectId: 8, weekId: 12 }, "숨긴 반의 내 칸은 건너뛰고 다음 내 칸");
  eq(fixPick({ classId: 1, subjectId: 7, weekId: 14 }, src, "2026-09-12", 9), { termId: 9, classId: 1, subjectId: 7, weekId: 14 }, "맞는 값은 그대로");
  eq(fixPick({ classId: 3, subjectId: 7, weekId: 99 }, src, "2026-09-12", 9), { termId: 9, classId: 1, subjectId: 7, weekId: 12 }, "숨긴 반 · 없는 주 → 기본(과목 7 인 내 칸 없음 → 첫 반)");
  eq(fixPick({}, { classes: [], subjects: [], weeks: [] }, "2026-09-12", 9), { termId: 9, classId: 0, subjectId: 0, weekId: 0 });
  eq([stepWeek(W, 11, -1), stepWeek(W, 11, 1), stepWeek(W, 14, 1), stepWeek(W, 99, 1)], [null, 12, null, null]);
  eq([weekTitle(W[1]), weekTitle(W[1], "2026-09-13"), weekTitle(W[2])], ["2주차 09-12 (토)", "2주차 09-13 (일)", "3주차"]);
  const p = { termId: 9, classId: 2, subjectId: 8, weekId: 12 };
  eq(parsePick("?" + pickQuery(p)), p);
  eq(parsePick("t=abc&c=-1&s=2.5&w=3"), { weekId: 3 }, "숫자가 아니거나 0 이하·소수는 버림");
  const L = latest(), a = L.start(), b = L.start();
  eq([a.still(), b.still()], [false, true], "먼저 시작한 받기는 버림");
});

Deno.test("칸 장부: 보낼 값(from = 본 서버 값) · 같은 값은 안 보냄 · 저장 중 또 고치면 뒤에 한 번", () => {
  const B = new CellBook<string | null>(null);
  B.load([["a", "B", 3]]);
  eq(B.edit("a", "B"), null, "서버 값과 같으면 보내지 않음");
  const q1 = B.edit("a", "C")!;
  eq(q1, { key: "a", value: "C", from: "B" });
  eq(B.edit("a", "D"), null, "저장 중 → 기다림");
  eq(B.edit("a", "A"), null, "마지막 값만 남김");
  strictEqual(B.get("a").shown, "A");
  const q2 = B.settle(q1, { kind: "ok", value: "C", ver: 4 })!;
  eq(q2, { key: "a", value: "A", from: "C" }, "앞 저장 값이 다음 from");
  eq(B.settle(q2, { kind: "ok", value: "A", ver: 5 }), null);
  eq([B.get("a").server, B.get("a").ver, B.get("a").pending, B.busy], ["A", 5, false, 0]);
  eq(B.edit("new", ""), null, "줄 없는 칸에 빈 값 = null 과 같음");
});

Deno.test("칸 장부: 충돌 — 지금 값을 받으면 고르기(내 값으로 덮기 · 다른 분 값 두기), 값이 없으면(409) 다시 받기", () => {
  const B = new CellBook<string | null>(null);
  B.load([["a", "B", 1]]);
  const q = B.edit("a", "C")!;
  eq(B.settle(q, { kind: "conflict", theirs: "D", ver: 2 }), null);
  eq(B.get("a").conflict, { mine: "C", theirs: "D" });
  eq([B.get("a").server, B.get("a").shown], ["D", "C"]);
  eq(B.resolve("a", "mine"), { key: "a", value: "C", from: "D" }, "덮을 때 from = 다른 분 값");
  const B2 = new CellBook<string | null>(null);
  B2.load([["a", "B", 1]]);
  B2.settle(B2.edit("a", "C")!, { kind: "conflict", theirs: "D", ver: 2 });
  eq(B2.resolve("a", "theirs"), null);
  eq([B2.get("a").shown, B2.get("a").conflict], ["D", null]);
  const B3 = new CellBook<string | null>(null);
  B3.load([["a", "B", 1]]);
  B3.settle(B3.edit("a", "C")!, { kind: "conflict" });
  eq([B3.get("a").conflict, B3.resolve("a", "mine")], [{ mine: "C" }, null], "주간 기록 409: 지금 값을 모름 → 표를 다시 받아야 함");
  B3.load([["a", "E", 2]]);
  eq([B3.get("a").conflict, B3.get("a").shown], [null, "E"], "다시 받으면 충돌이 풀리고 서버 값");
});

Deno.test("칸 장부: 연결 끊김은 값을 남겨 다시 보내기 · 틀린 값은 서버 값으로 · 다시 받아도 저장 중 칸은 그대로", () => {
  const B = new CellBook<string | null>(null);
  B.load([["a", "B", 1], ["b", "B", 1]]);
  const q = B.edit("a", "C")!;
  B.settle(q, { kind: "fail", msg: "연결 끊김", offline: true });
  eq([B.get("a").shown, B.get("a").held, B.busy], ["C", true, 1]);
  B.load([["a", "B", 1]]);
  strictEqual(B.get("a").shown, "C", "못 보낸 값은 새로 받아도 남김");
  eq(B.retry("a"), { key: "a", value: "C", from: "B" });
  eq(B.retry("a"), null, "보내는 중엔 또 보내지 않음");
  B.settle({ key: "a", value: "C", from: "B" }, { kind: "ok", value: "C", ver: 2 });
  eq([B.get("a").held, B.busy], [false, 0]);
  const q2 = B.edit("b", "Z")!;
  B.settle(q2, { kind: "fail", msg: "과제는 A~D 입니다.", offline: false });
  eq([B.get("b").shown, B.get("b").err, B.get("b").held], ["B", "과제는 A~D 입니다.", false]);
  const q3 = B.edit("b", "D")!;
  B.load([["b", "A", 5]]);
  eq([B.get("b").shown, B.get("b").server, B.get("b").pending], ["D", "A", true]);
  void q3;
});

Deno.test("칸 장부: 되돌리기 — 마지막 저장부터 앞 값으로, 그사이 남이 바꿨거나 저장 중이면 하지 않음", () => {
  const B = new CellBook<string | null>(null);
  B.load([["a", null, 0], ["b", "B", 1]]);
  B.settle(B.edit("a", "A")!, { kind: "ok", value: "A", ver: 1 });
  B.settle(B.edit("b", "C")!, { kind: "ok", value: "C", ver: 2 });
  strictEqual(B.canUndo, true);
  const u = B.undo()!;
  eq(u, { key: "b", value: "B", from: "C", undo: true });
  B.settle(u, { kind: "ok", value: "B", ver: 3 });
  B.load([["a", "X", 4]]);
  eq([B.undo(), B.why], [null, "그사이 다른 분이 그 칸을 바꿔 되돌리지 않았습니다."]);
  eq([B.canUndo, B.undo(), B.why], [false, null, "되돌릴 저장이 없습니다."], "되돌리기 저장은 되돌리기 목록에 쌓지 않음");
  const C = new CellBook<number | null>(null);
  C.load([["n", 1, 1]]);
  C.settle(C.edit("n", 0)!, { kind: "ok", value: 0, ver: 2 });
  C.edit("n", 1);
  eq([C.undo(), C.canUndo], [null, true], "저장 중이면 미룸(목록은 남김)");
});

Deno.test("결과 바꾸기(outcome): 저장됨 · 충돌 응답 · 409 · 연결 끊김 · 그 밖의 오류", async () => {
  const pick = (r: { value: string }) => r.value;
  eq(await outcome(Promise.resolve({ ok: true, ver: 2, value: "A" }), pick), { kind: "ok", value: "A", ver: 2 });
  eq(await outcome(Promise.resolve({ ok: true, ver: 3, value: "D", conflict: true as const }), pick), { kind: "conflict", theirs: "D", ver: 3 });
  const err = (code: string, status: number, message = "x") => Promise.reject(Object.assign(new Error(message), { code, status }));
  eq(await outcome(err("cell_conflict", 409), pick), { kind: "conflict" });
  eq(await outcome(err("conflict", 409), pick), { kind: "conflict" });
  eq(await outcome(err("network", 0, "연결 끊김"), pick), { kind: "fail", msg: "연결 끊김", offline: true });
  eq(await outcome(err("class_full", 400, "정원"), pick), { kind: "fail", msg: "정원", offline: false });
});

const sheetRow = (s: Student, o: Partial<SheetRow> = {}): SheetRow =>
  ({ student: s, member: true, from_week: null, paused: false, att: null, book: null, beh: null, nt: null, hw: null, act_g: null, ver: 0, ...o });

Deno.test("주간 기록: 칸 값 검사(서버와 같은 규칙) · 복습 칸 글", () => {
  eq([parseRec("att", "결"), parseRec("att", "지각"), parseRec("att", ""), parseRec("att", "조퇴")],
    [{ value: "결석" }, { value: "지각" }, { value: null }, { msg: "출결은 출석·지각·결석 중 하나입니다." }]);
  eq([parseRec("hw", "d"), parseRec("hw", "E"), parseRec("act_g", "D"), parseRec("act_g", "a")],
    [{ value: "D" }, { msg: "과제는 A~D 입니다." }, { msg: "적극성은 A~C 입니다." }, { value: "A" }]);
  eq([parseRec("beh", "1"), parseRec("beh", "2"), parseRec("nt", "3"), parseRec("nt", "1.5"), parseRec("nt", "-1"), parseRec("nt", "51")],
    [{ value: 1 }, { msg: "태도 지적은 한 주 한 과목 1회까지입니다(0 또는 1)." }, { value: 3 }, { msg: "횟수는 0~50 입니다." }, { msg: "0 이상의 숫자를 넣으세요." }, { msg: "횟수는 0~50 입니다." }]);
  eq([parseRec("book", true), parseRec("book", false), parseRec("book", null)], [{ value: true }, { value: false }, { value: null }]);
  eq([parseReview("85.26"), parseReview("미"), parseReview("-"), parseReview(""), parseReview("101")],
    [{ value: { score: 85.3, state: "응시" } }, { value: { score: null, state: "미응시" } }, { value: { score: null, state: "빼기" } }, { value: { score: null, state: "응시" } }, { msg: "점수는 0~100 입니다." }]);
  eq([reviewText({ score: 80, state: "응시" }), reviewText({ score: null, state: "빼기" }), reviewText({ score: null, state: "응시" })], ["80", "빼기", ""]);
});

Deno.test("주간 기록 이번 주: 칸 열쇠 · 저장 요청 · 줄 잠금/흐림/표 · 줄 차례 · 복습 차수", () => {
  const a = stu("a", "나학생"), b = stu("b", "가학생"), c = stu("c", "다학생");
  const sh: WeekSheet = {
    ok: true, week: W[1], cell: { session_id: 50, class_id: 2, subject_id: 7, staff_id: "t1", on_date: "2026-09-12", start_t: "18:00" }, others: 0,
    rows: [sheetRow(a, { hw: "A", ver: 2 }), sheetRow(b, { from_week: 2 }), sheetRow(c, { member: false, att: "출석", ver: 1 })],
    review: [{ no: 2, rows: [{ student_id: "a", score: 90, state: "응시", ver: 1 }] }], fill: { done: 1, total: 2 }, mine: true, can_edit: true,
  };
  const en = sheetEntries(sh);
  eq(en.length, 18);
  eq(en.find((x) => x[0] === "a|hw"), ["a|hw", "A", 2]);
  const B = new CellBook<RecValue>(null);
  B.load(en);
  eq(recordBody(sh, B.edit("a|hw", "B")!), { session_id: 50, class_id: 2, student_id: "a", field: "hw", value: "B", from: "A" });
  eq(recordBody({ ...sh, cell: null }, { key: "a|hw", value: "B", from: "A" }), null, "그 주 수업이 없으면 보내지 않음");
  eq(sheetRows(sh).map((r) => r.student.id), ["b", "a", "c"], "이 반 학생 이름순 → 옮겨 간 학생");
  eq([rowLook(sh, sh.rows[0]), rowLook(sh, sh.rows[1]), rowLook(sh, sh.rows[2])],
    [{ lock: "", dim: false, tag: "" }, { lock: "", dim: false, tag: "2주차부터" }, { lock: "moved_out", dim: true, tag: "다른 반" }]);
  eq(rowLook({ ...sh, can_edit: false }, sh.rows[0]).lock, "read_only");
  eq(rowLook(sh, { ...sh.rows[0], paused: true }), { lock: "", dim: true, tag: "휴회" });
  eq(fillText(sh), "이번 주 1/2명");
  eq(sheetReviewEntries(sh), [["a|2", { score: 90, state: "응시" }, 1], ["b|2", { score: null, state: "응시" }, 0], ["c|2", { score: null, state: "응시" }, 0]]);
});

Deno.test("주간 기록 항목별·복습·입력 현황: 잠긴 칸 · 저장 요청 · 내 칸만 · 반·과목 단추 숫자", () => {
  const a = stu("a", "가학생");
  const g: ItemGrid = { ok: true, item: "hw", cols: [{ week: W[0], session_id: 50 }, { week: W[1], session_id: null }, { week: W[3], session_id: 52 }],
    rows: [{ student: a, member: [true, true, false], paused: [false, true, false], values: ["A", null, "C"], vers: [1, 0, 2], score: 100 }] };
  eq(itemEntries(g), [["a|50", "A", 1], ["a|52", "C", 2]], "수업 없는 주는 칸 없음");
  eq([0, 1, 2].map((i) => itemLook(g, g.rows[0], i)), [{ lock: "", dim: false }, { lock: "no_class", dim: true }, { lock: "not_member", dim: false }]);
  eq(itemBody(g, 2, { key: "a|52", value: "B", from: "C" }), { session_id: 52, class_id: 2, student_id: "a", field: "hw", value: "B", from: "C" });
  const rg: ReviewGrid = { ok: true, item: "review", review_n: 2, cols: [{ no: 1 }, { no: 2 }], rows: [{ student: a, values: [80, null], states: ["응시", "빼기"], vers: [1, 1], score: 80 }] };
  eq(reviewEntries(rg), [["a|1", { score: 80, state: "응시" }, 1], ["a|2", { score: null, state: "빼기" }, 1]]);
  const R = new CellBook<{ score: number | null; state: "응시" | "미응시" | "빼기" }>({ score: null, state: "응시" });
  R.load(reviewEntries(rg));
  eq(R.edit("a|2", { score: null, state: "빼기" }), null, "같은 값");
  const q = R.edit("a|2", { score: 70, state: "응시" })!;
  eq(reviewBody({ term_id: 1, subject_id: 7, session_id: 50 }, q),
    { term_id: 1, subject_id: 7, session_id: 50, student_id: "a", no: 2, score: 70, state: "응시", from: { score: null, state: "빼기" } });
  const st: WeekStatus = { ok: true, weeks: [W[0], W[1]], me_staff: "t1",
    cols: [{ class_id: 1, subject_id: 7, staff_id: "t1" }, { class_id: 2, subject_id: 7, staff_id: "t2" }],
    cells: [{ week_id: 11, class_id: 1, subject_id: 7, session_id: 50, staff_id: "t1", done: 3, total: 3 }, { week_id: 11, class_id: 2, subject_id: 7, session_id: 50, staff_id: "t2", done: 1, total: 4 },
      { week_id: 12, class_id: 1, subject_id: 7, session_id: 51, staff_id: "t1", done: 0, total: 3 }, { week_id: 12, class_id: 1, subject_id: 7, session_id: 53, staff_id: "t1", done: 2, total: 3 }] };
  const all = statusTable(st, false), mine = statusTable(st, true);
  eq(all.rows.map((r) => r.cells.map((c) => c && c.text)), [["3/3", "1/4"], ["2/6", null]], "한 주에 수업 둘이면 더함 · 수업 없으면 빈 칸");
  eq([all.rows[0].cells[0]!.full, all.rows[0].cells[1]!.full], [true, false]);
  eq([mine.cols.map((c) => c.class_id), mine.rows[0].cells.length], [[1], 1]);
  eq([...weekChips(st, 11)], [["1:7", "3/3"], ["2:7", "1/4"]]);
  eq(mineOf(st), [{ class_id: 1, subject_id: 7 }]);
});

// ── 반편성
const mv = (id: number, on_date: string, from_class: number | null, to_class: number | null, kind: Move["kind"]): Move =>
  ({ id, student_id: "x", on_date, from_class, to_class, kind, note: "", by: "", at: "", ver: 1 });
const brow = (s: Student, class_id: number | null, moves: Move[] = [], o: Partial<BoardRow> = {}): BoardRow =>
  ({ student: s, class_id, status: "active", note: "", rank: null, final: null, entry: { alg: null, geo: null, com: null, total: null }, ver: 3, moves, ...o });

Deno.test("반 옮기기 창: 빈 반 · 같은 반 · 뒤 날짜 이력 · 숨긴 반 · 정원 · 그만둠 · 날짜·종류 · 맞으면 보낼 값", () => {
  const A = stu("a", "가"), B = stu("b", "나"), C = stu("c", "다");
  const board: BoardNow = { ok: true, on_date: "2026-10-01", classes: [
    { id: 1, name: "가반", cap: null, rank_grp: "", active: true, count: 2 }, { id: 2, name: "나반", cap: 1, rank_grp: "", active: true, count: 1 },
    { id: 3, name: "숨김반", cap: null, rank_grp: "", active: false, count: 0 }],
  rows: [brow(A, 1), brow(B, 2, [mv(1, "2026-09-20", 1, 2, "승급")]), brow(C, 1, [mv(2, "2026-10-10", 1, 1, "휴회")])] };
  const f = { to_class: 2 as number | null, on_date: "2026-10-01", kind: "승급", note: "" };
  const msgs = (r: { errors: { msg: string }[] }) => r.errors.map((e) => e.msg);
  eq(msgs(checkMove(board, 9, board.rows[0], f)), ["나반 정원(1명)이 찼습니다."]);
  eq(msgs(checkMove(board, 9, board.rows[0], { ...f, on_date: "2026-09-15" })), [], "9-15 에는 나학생이 아직 가반 — 나반 0명");
  eq(checkMove(board, 9, board.rows[0], { ...f, on_date: "2026-09-15" }).req,
    { course_id: 9, student_id: "a", to_class: 2, on_date: "2026-09-15", kind: "승급", note: "", from_ver: 3 });
  eq(msgs(checkMove(board, 9, board.rows[0], { ...f, to_class: null })), ["옮길 반을 고르세요."]);
  eq(msgs(checkMove(board, 9, board.rows[0], { ...f, to_class: 1 })), ["이미 그 반입니다."]);
  eq(msgs(checkMove(board, 9, board.rows[0], { ...f, to_class: 3 })), ["숨긴 반으로는 옮길 수 없습니다."]);
  eq(msgs(checkMove(board, 9, board.rows[1], { ...f, on_date: "2026-09-10" })),
    ["이 학생은 2026-09-20에 반이 바뀐 기록이 있습니다. 그 뒤 날짜로 옮기거나 그 기록을 먼저 지우세요."]);
  eq(checkMove(board, 9, board.rows[1], { ...f, to_class: 1, kind: "하락" }).from, 2);
  eq(msgs(checkMove(board, 9, board.rows[2], { ...f, to_class: 1, on_date: "2026-10-20" })), ["이미 그 반입니다."], "휴회 줄은 반을 바꾸지 않음");
  eq(msgs(checkMove(board, 9, { ...board.rows[0], status: "left" }, { ...f, on_date: "2026-09-15" })), ["그만둔 학생은 옮길 수 없습니다. 먼저 다시 수강으로 바꾸세요."]);
  eq(msgs(checkMove(board, 9, board.rows[0], { ...f, on_date: "2026-02-30", kind: "입반", note: "x".repeat(301) })),
    ["날짜를 고르세요.", "종류는 승급·하락·기타 중 하나입니다.", "메모는 300자까지입니다."]);
  // 휴회·복귀
  eq(msgs(checkPause(9, board.rows[2], { paused: true, on_date: "2026-10-12", note: "" })), ["그날 이미 휴회입니다."]);
  eq(msgs(checkPause(9, board.rows[2], { paused: false, on_date: "2026-10-05", note: "" })), ["그날 휴회가 아닙니다."]);
  eq(checkPause(9, board.rows[2], { paused: false, on_date: "2026-10-20", note: "복귀" }).req,
    { course_id: 9, student_id: "c", paused: false, on_date: "2026-10-20", note: "복귀", from_ver: 3 });
  eq(msgs(checkPause(9, { ...board.rows[0], status: "left" }, { paused: true, on_date: "2026-10-01", note: "" })), ["그만둔 학생입니다."]);
  // 반 칸
  eq([classHead(board.classes[0]), classHead({ name: "나반", cap: 1, count: 2 })], [{ text: "가반 · 2명", over: false }, { text: "나반 · 2명 / 정원 1", over: true }]);
  eq([...byClass(board, "2026-09-15")].map(([k, rs]) => [k, rs.map((r) => r.student.id)]), [[1, ["a", "b", "c"]], [2, []], [3, []]]);
  const name = (id: number | null) => board.classes.find((c) => c.id === id)?.name ?? "";
  eq([moveText({ ...mv(1, "2026-09-20", 1, 2, "승급"), note: "월말", by: "강사1" }, name), moveText(mv(2, "2026-10-10", 1, 1, "휴회"), name), moveText(mv(3, "2026-09-01", null, 1, "입반"), name)],
    ["2026-09-20 승급 가반 → 나반 · 월말 (강사1)", "2026-10-10 휴회", "2026-09-01 입반 없음 → 가반"]);
});

Deno.test("새학기 반 나누기: 인원(다른 학생 포함) · 정원 넘침 · 바뀐 줄만 · 지문(서버 nextPlace 와 같은 셈)", () => {
  const b: BoardNext = { ok: true, on_date: "2026-12-01",
    target: { course_id: 9, term_id: 21, on_date: "2027-03-01", classes: [{ id: 31, name: "W1", cap: 2, count: 1 }, { id: 32, name: "W2", cap: null, count: 0 }] },
    rows: ["s3", "s1", "s2"].map((id, i) => ({ student: stu(id, `가상${i}`), now_class: 1, rank: null, sub: {}, sci100: null, final: null, paused: false, next_class: id === "s3" ? 31 : null })) };
  const want = nextStart(b);
  eq([...want], [["s3", 31], ["s1", null], ["s2", null]]);
  const ids = { course_id: 9, next_course_id: 9, next_term_id: 21 };
  eq(nextCheck(b, want, ids).req, null, "바뀐 것 없음 → 보내지 않음");
  want.set("s1", 31); want.set("s2", 31);
  const x = nextCheck(b, want, ids);
  eq([[...x.counts], x.errors], [[[31, 3], [32, 0]], ["W1 정원(2명)을 넘습니다(3명)."]]);
  eq(x.req, null);
  want.set("s3", 32);
  const y = nextCheck(b, want, ids);
  eq([[...y.counts], y.errors, y.changed], [[[31, 2], [32, 1]], [], ["s3", "s1", "s2"]]);
  eq(y.req, { ...ids, rows: [{ student_id: "s3", class_id: 32 }, { student_id: "s1", class_id: 31 }, { student_id: "s2", class_id: 31 }],
    from: JSON.stringify([["s1", null], ["s2", null], ["s3", 31]]) }, "지문 = 보낸 학생 번호를 차례로, 받은 때의 다음 반");
  want.set("zz", 31);
  eq(nextCheck(b, want, ids).errors, ["이 과정의 수강생이 아닌 학생이 있습니다."]);
});

// ── 시간표·진도
Deno.test("시간표: 기간 머리 · 시간 · 칸 글 · 할 일 · 달 고르기 · 상세 줄 머리와 n차", () => {
  eq([periodTitle({ weeks: [1, 4], from: "2026-09-05", holidays: 2, rows: [] }), periodTitle({ weeks: [5, 5], from: "2026-10-03", holidays: 0, rows: [] }),
    periodTitle({ weeks: [null, null], from: "2026-10-04", holidays: 0, rows: [] })], ["1~4주차 · 휴강 2", "5주차", "10-04 주부터"]);
  eq(slotText({ dow: 6, start_t: "18:00:00", end_t: "20:30:00" }), "토 18:00~20:30");
  eq([briefCell({ subject: "대수", staff: "강사1" }), briefCell({ subject: "대수", staff: null }), briefCell({ subject: null, staff: null })], ["대수 · 강사1", "대수", ""]);
  eq(todoText({ exams: [{ round_no: 1, on_date: "2026-10-10" }], holidays: [{ on_date: "2026-10-03", note: "" }], no_staff: 3 }), ["시험 1회 10-10", "휴강 1일", "강사 빈 칸 3"]);
  eq(todoText({ exams: [], holidays: [], no_staff: 0 }), []);
  const d: TimetableDetail = { ok: true, view: "detail", classes: [{ id: 1, name: "가반" }], subjects: [{ id: 7, name: "대수", category: "수학" }], staff: [{ id: "t1", name: "강사1" }], can_edit: true,
    rows: [
      { session_id: 1, on_date: "2026-09-05", dow: 6, week: W[0], start_t: "18:00:00", end_t: "20:00:00", kind: "class", note: "", ver: 1, exam: null, cells: [{ class_id: 1, subject_id: 7, nth: 1, staff_id: "t1" }] },
      { session_id: 2, on_date: "2026-10-03", dow: 6, week: null, start_t: "18:00:00", end_t: "20:00:00", kind: "holiday", note: "개천절", ver: 1, exam: null, cells: [] },
      { session_id: 3, on_date: "2026-10-10", dow: 6, week: W[3], start_t: "18:00:00", end_t: "20:00:00", kind: "class", note: "", ver: 1, exam: { round_no: 1 }, cells: [{ class_id: 1, subject_id: 7, nth: 2, staff_id: null }] },
    ] };
  eq(months(d), ["2026-09", "2026-10"]);
  eq([monthFor(months(d), "2026-10-15"), monthFor(months(d), "2026-08-01"), monthFor(months(d), "2027-01-01"), monthFor([], "2026-01-01")], ["2026-10", "2026-09", "2026-10", null]);
  eq(d.rows.map(detailHead), ["09-05 (토) 18:00~20:00 · 1주차", "10-03 (토) 18:00~20:00 · 휴강 · 개천절", "10-10 (토) 18:00~20:00 · 4주차 · 1회 시험"]);
  eq(d.rows.map((r) => detailCell(d, r, 1)), ["대수 1차 · 강사1", "", "대수 2차"]);
});

Deno.test("진도: 열의 반·과목(견주기·내 반) · 칸 열쇠 → currSave 요청 · 중요 수 · 이번 주 줄", () => {
  const g: PlanGrid = { ok: true, view: "compare", can_edit: true, weeks: [{ ...W[0], now: false }, { ...W[1], now: true }],
    cols: [{ class_id: 1, label: "가반" }, { class_id: 2, label: "나반" }],
    cells: [{ week_id: 12, class_id: 2, subject_id: 7, text: "2단원", important: true, ver: 4, by: "강사1", at: "" }] };
  eq(colPair(g, g.cols[1], { subject_id: 7 }), { class_id: 2, subject_id: 7 });
  eq(colPair({ ...g, view: "class", cols: [{ subject_id: 8, label: "기하" }] }, { subject_id: 8, label: "기하" }, { class_id: 1 }), { class_id: 1, subject_id: 8 });
  const { text, imp } = planEntries(g, { subject_id: 7 });
  eq([text.length, text[3], imp[3]], [4, ["12|2|7|content", "2단원", 4], ["12|2|7|important", true, 4]]);
  const T = new CellBook<string>("");
  T.load(text);
  const q = T.edit("12|2|7|content", "3단원")! as Req<string>;
  eq(planBody(q), { week_id: 12, class_id: 2, subject_id: 7, field: "content", value: "3단원", from: "2단원" });
  eq(planBody({ key: "11|1|7|important", value: true, from: false }), { week_id: 11, class_id: 1, subject_id: 7, field: "important", value: true, from: false });
  eq([importantCount(g), nowRow(g), nowRow({ ...g, weeks: [] })], [1, 1, -1]);
});

// ── 주간 기록 움직임(model/week_ctl.ts) — 가짜 서버로
import { weekCtl } from "../../web/src/areas/class/model/week_ctl.ts";

type H = (b: Record<string, unknown>) => unknown;
function fakeServer(h: Record<string, H>) {
  const log: [string, Record<string, unknown>][] = [];
  const call = <T>(a: string, b: Record<string, unknown>): Promise<T> => {
    log.push([a, b]);
    try { return Promise.resolve(h[a](b) as T); } catch (e) { return Promise.reject(e); }
  };
  return { log, calls: classCalls(call) };
}
const ST: WeekStatus = { ok: true, weeks: [W[0], W[1]], me_staff: "t1",
  cols: [{ class_id: 1, subject_id: 7, staff_id: "t2" }, { class_id: 2, subject_id: 7, staff_id: "t1" }],
  cells: [{ week_id: 12, class_id: 2, subject_id: 7, session_id: 50, staff_id: "t1", done: 0, total: 1 }] };
const SHEET = (hw: string | null, ver = 1): WeekSheet => ({ ok: true, week: W[1], cell: { session_id: 50, class_id: 2, subject_id: 7, staff_id: "t1", on_date: "2026-09-12", start_t: "18:00" },
  others: 0, rows: [sheetRow(stu("a", "가학생"), { hw: hw as SheetRow["hw"], ver })], review: [{ no: 1, rows: [] }], fill: { done: 0, total: 1 }, mine: true, can_edit: true });
const META = { classes: [{ id: 1 }, { id: 2 }], subjects: [{ id: 7 }] };
const deps = (calls: ReturnType<typeof classCalls>, picks: unknown[] = []) =>
  ({ calls, redraw: () => {}, today: () => "2026-09-12", clock: () => "10:30", onPick: (p: unknown, v: unknown) => { picks.push([p, v]); } });

Deno.test("주간 기록 움직임: 열기(입력 현황 → 내 반·과목·이번 주 → 이번 주 표) · 틀린 값은 안 보냄 · 저장됨 · 되돌리기", async () => {
  let hw: string | null = "A", ver = 1;
  const S = fakeServer({
    weekStatus: () => ST, weekSheet: () => SHEET(hw, ver),
    recordSave: (b) => { hw = b.value as string | null; ver++; return { ok: true, ver, value: b.value }; },
  });
  const picks: unknown[] = [];
  const c = weekCtl(deps(S.calls, picks));
  await c.open(9, META);
  eq(S.log.map((x) => x[0]), ["weekStatus", "weekSheet"]);
  eq(S.log[1][1], { term_id: 9, class_id: 2, subject_id: 7, week_id: 12 }, "내가 맡은 반(2)·이번 주(2주차)");
  eq(picks, [[{ termId: 9, classId: 2, subjectId: 7, weekId: 12 }, "week"]]);
  await c.editRec("a|hw", "E");
  eq([c.st.bad.get("a|hw"), S.log.length], ["과제는 A~D 입니다.", 2], "틀린 값은 보내지 않고 까닭");
  await c.editRec("a|hw", "b");
  eq(S.log[2], ["recordSave", { session_id: 50, class_id: 2, student_id: "a", field: "hw", value: "B", from: "A" }]);
  eq([c.st.bad.has("a|hw"), c.st.saved, c.st.savedAt, c.canUndo], [false, "saved", "10:30", true]);
  await c.undo();
  eq(S.log[3], ["recordSave", { session_id: 50, class_id: 2, student_id: "a", field: "hw", value: "A", from: "B" }]);
  eq([hw, c.canUndo], ["A", false]);
  await c.undo();
  eq(c.st.note, "되돌릴 저장이 없습니다.");
});

Deno.test("주간 기록 움직임: 409 충돌이면 표를 다시 받음 · 연결 끊김은 보관 후 다시 보내기 · 늦게 온 앞 반 응답은 버림", async () => {
  let mode = "conflict";
  const S = fakeServer({
    weekStatus: () => ST, weekSheet: (b) => ({ ...SHEET("C", 5), cell: { ...SHEET("C").cell!, class_id: b.class_id as number } }),
    recordSave: (b) => {
      if (mode === "conflict") throw Object.assign(new Error("이 칸을 그사이 다른 분이 C(으)로 바꿨습니다."), { code: "cell_conflict", status: 409 });
      if (mode === "offline") throw Object.assign(new Error("연결 끊김"), { code: "network", status: 0 });
      return { ok: true, ver: 9, value: b.value };
    },
  });
  const c = weekCtl(deps(S.calls));
  await c.open(9, META);
  await c.editRec("a|hw", "B");
  eq(S.log.slice(2).map((x) => x[0]), ["recordSave", "weekSheet"], "충돌 → 다시 받기");
  eq([c.st.rec.get("a|hw").shown, c.st.rec.get("a|hw").conflict, c.st.saved], ["C", null, "failed"]);
  ok(c.st.note.includes("그사이 다른 분이"));
  mode = "offline";
  await c.editRec("a|hw", "D");
  eq([c.st.rec.get("a|hw").shown, c.st.rec.get("a|hw").held, c.st.saved], ["D", true, "failed"]);
  mode = "ok";
  await c.retryAll();
  eq([S.log.at(-1)![1].value, S.log.at(-1)![1].from, c.st.rec.get("a|hw").held, c.st.saved], ["D", "C", false, "saved"]);
  // 늦게 온 응답: 반 1 응답이 반 2 응답보다 늦게 와도 반 2 표가 남는다
  const slow: { cls: number; r: (v: unknown) => void }[] = [];
  const S2 = fakeServer({ weekStatus: () => ST, weekSheet: (b) => new Promise((r) => slow.push({ cls: b.class_id as number, r })) });
  const c2 = weekCtl(deps(S2.calls));
  const o = c2.open(9, META);
  await new Promise((r) => setTimeout(r, 0));
  const p1 = c2.setClass(1);
  const p2 = c2.setClass(2);
  const sheetOf = (cls: number) => ({ ...SHEET(cls === 1 ? "B" : "A"), cell: { ...SHEET("A").cell!, class_id: cls } });
  eq(slow.map((x) => x.cls), [2, 1, 2], "여는 받기(반 2) · 반 1 · 반 2");
  slow[2].r(sheetOf(2)); await p2;
  slow[1].r(sheetOf(1)); slow[0].r(sheetOf(2)); await p1; await o;
  eq(c2.st.sheet?.cell?.class_id, 2);
});

Deno.test("주간 기록 움직임: 복습 충돌 고르기 · 항목별 · 입력 현황 칸 누르면 그 반·주의 이번 주", async () => {
  let rv = { score: 60 as number | null, state: "응시" };
  const S = fakeServer({
    weekStatus: () => ST, weekSheet: () => SHEET("A"),
    reviewSave: (b) => {
      const f = b.from as { score: number | null; state: string };
      if (f.score !== rv.score || f.state !== rv.state) return { ok: true, conflict: true, ver: 3, ...rv };
      rv = { score: (b.score ?? null) as number | null, state: b.state as string }; return { ok: true, ver: 4, ...rv };
    },
    weekItemGrid: () => ({ ok: true, item: "hw", cols: [{ week: W[1], session_id: 50 }], rows: [{ student: stu("a", "가학생"), member: [true], paused: [false], values: ["A"], vers: [1], score: 100 }] }),
  });
  const c = weekCtl(deps(S.calls));
  await c.open(9, META);
  await c.editReview("a|1", "85");
  eq(S.log.at(-1), ["reviewSave", { term_id: 9, subject_id: 7, class_id: 2, session_id: 50, student_id: "a", no: 1, score: 85, state: "응시", from: { score: null, state: "응시" } }]);
  eq(c.st.rev.get("a|1").conflict, { mine: { score: 85, state: "응시" }, theirs: { score: 60, state: "응시" } });
  await c.resolveReview("a|1", "mine");
  eq([S.log.at(-1)![1].from, rv], [{ score: 60, state: "응시" }, { score: 85, state: "응시" }]);
  await c.editReview("a|1", "101");
  eq(c.st.bad.get("a|1"), "점수는 0~100 입니다.");
  await c.setItem("hw");
  eq([S.log.at(-1)![0], S.log.at(-1)![1].item, c.st.view], ["weekItemGrid", "hw", "item"]);
  await c.setView("status");
  eq(S.log.at(-1)![0], "weekStatus");
  await c.openCell(1, 7, 11);
  eq([c.st.view, c.st.pick, S.log.at(-1)], ["week", { termId: 9, classId: 1, subjectId: 7, weekId: 11 }, ["weekSheet", { term_id: 9, class_id: 1, subject_id: 7, week_id: 11 }]]);
});

// ── 반편성 움직임(model/board_ctl.ts) — 가짜 서버로
import { boardCtl } from "../../web/src/areas/class/model/board_ctl.ts";

Deno.test("반편성 움직임: 끌어 놓기 → 옮기기 창 · 검사 글은 누른 뒤 · 저장되면 닫고 다시 받기 · 409 는 닫고 알림 · 정원(서버) 까닭은 창에", async () => {
  const A = stu("a", "가"), B2 = stu("b", "나");
  let mode = "ok";
  const BOARD = (): BoardNow => ({ ok: true, on_date: "2026-10-01", classes: [
    { id: 1, name: "가반", cap: null, rank_grp: "", active: true, count: 1 }, { id: 2, name: "나반", cap: 5, rank_grp: "", active: true, count: 1 }],
    rows: [brow(A, 1), brow(B2, 2, [], { status: "paused" })] });
  const S = fakeServer({
    classBoard: () => BOARD(),
    classMove: () => {
      if (mode === "conflict") throw Object.assign(new Error("다른 분이 먼저 이 학생을 고쳤습니다. 새로 불러온 뒤 다시 하세요."), { code: "conflict", status: 409 });
      if (mode === "full") throw Object.assign(new Error("나반 정원(5명)이 찼습니다."), { code: "class_full", status: 400 });
      return { ok: true };
    },
    classPause: () => ({ ok: true }),
  });
  const c = boardCtl({ calls: S.calls, redraw: () => {}, today: () => "2026-10-01" });
  await c.open(9);
  const mv = () => c.st.move; // 단언(eq) 뒤 좁혀진 타입을 피해 늘 지금 값을 읽음
  eq(S.log.map((x) => x[0]), ["classBoard"]);
  c.drop("a", 1);
  eq(mv(), null, "같은 반에 놓으면 창 없음");
  c.drop("a", 2);
  eq([mv()?.form, mv()?.tried], [{ to_class: 2, on_date: "2026-10-01", kind: "", note: "" }, false]);
  eq(await c.submitMove(), false);
  eq([mv()?.tried, c.moveCheck()!.errors.map((e) => e.msg)], [true, ["종류는 승급·하락·기타 중 하나입니다."]], "종류를 고르지 않음 → 보내지 않음");
  c.setMove({ kind: "승급" });
  mode = "full";
  eq(await c.submitMove(), false);
  eq([mv()?.err, S.log.at(-1)![0]], ["나반 정원(5명)이 찼습니다.", "classMove"]);
  mode = "conflict";
  await c.submitMove();
  eq([mv(), S.log.at(-1)![0]], [null, "classBoard"], "409 → 창 닫고 다시 받기");
  ok(c.st.note.includes("다른 분이 먼저"));
  mode = "ok";
  c.openMove("a"); c.setMove({ to_class: 2, kind: "승급", note: "월말" });
  eq(await c.submitMove(), true);
  eq(S.log.slice(-2), [["classMove", { course_id: 9, student_id: "a", to_class: 2, on_date: "2026-10-01", kind: "승급", note: "월말", from_ver: 3 }], ["classBoard", { course_id: 9, view: "now" }]]);
  eq(mv(), null);
  c.openPause("b");
  eq(c.st.pause?.form.paused, false, "휴회 중인 학생 → 복귀 창");
  eq(await c.submitPause(), true);
  eq(S.log.at(-2), ["classPause", { course_id: 9, student_id: "b", paused: false, on_date: "2026-10-01", note: "", from_ver: 3 }]);
  c.toggleHist("a"); eq(c.st.hist, "a"); c.toggleHist("a"); eq(c.st.hist, "");
});

Deno.test("반편성 움직임: 새학기 — 다음 학기 받기 · 배정 · 저장 · 지문 충돌이면 다시 받기", async () => {
  let conflict = false;
  const NEXT = (): BoardNext => ({ ok: true, on_date: "2026-12-01", target: { course_id: 9, term_id: 21, on_date: "2027-03-01", classes: [{ id: 31, name: "W1", cap: 1, count: 0 }] },
    rows: [{ student: stu("s1", "가"), now_class: 1, rank: 1, sub: {}, sci100: null, final: null, paused: false, next_class: null },
      { student: stu("s2", "나"), now_class: 1, rank: 2, sub: {}, sci100: null, final: null, paused: false, next_class: null }] });
  const S = fakeServer({ classBoard: () => NEXT(), nextPlace: () => (conflict ? { ok: true, conflict: true, from: "[]" } : { ok: true, made: 0, moved: 1 }) });
  const c = boardCtl({ calls: S.calls, redraw: () => {}, today: () => "2026-12-01" });
  c.st.courseId = 9;
  await c.pickNext({ next_course_id: 9, next_term_id: 21 });
  eq(S.log[0], ["classBoard", { course_id: 9, next_course_id: 9, next_term_id: 21, view: "next" }]);
  c.place("s1", 31); c.place("s2", 31);
  eq([c.nextNow()!.errors, await c.saveNext()], [["W1 정원(1명)을 넘습니다(2명)."], false], "넘치면 보내지 않음");
  c.place("s2", null);
  conflict = true;
  eq(await c.saveNext(), false);
  eq([S.log.at(-2)![0], S.log.at(-1)![0], c.st.want.get("s1")], ["nextPlace", "classBoard", null], "충돌 → 새로 받고 배정을 처음대로");
  conflict = false;
  c.place("s1", 31);
  eq(await c.saveNext(), true);
  eq(S.log.at(-2)![1], { course_id: 9, next_course_id: 9, next_term_id: 21, rows: [{ student_id: "s1", class_id: 31 }], from: JSON.stringify([["s1", null]]) });
  eq(c.st.note, "다음 학기 반을 저장했습니다(새로 등록 0명 · 반 정함 1명).");
});

// ── 시간표·진도 움직임(model/views_ctl.ts) — 가짜 서버로
import { planCtl, ttCtl, ttKey } from "../../web/src/areas/class/model/views_ctl.ts";

Deno.test("시간표 움직임: 간략(학기 전체·한 주) · 상세(오늘이 든 달 · 반 고름) · 칸 고치기 from · 충돌 고르기", async () => {
  let subj: number | null = 7, conflict = false;
  const DET = (): TimetableDetail => ({ ok: true, view: "detail", classes: [{ id: 1, name: "가반" }], subjects: [{ id: 7, name: "대수", category: "수학" }, { id: 8, name: "기하", category: "수학" }], staff: [], can_edit: true,
    rows: [{ session_id: 1, on_date: "2026-09-05", dow: 6, week: W[0], start_t: "18:00", end_t: "20:00", kind: "class", note: "", ver: 1, exam: null, cells: [{ class_id: 1, subject_id: 7, nth: 1, staff_id: null }] },
      { session_id: 2, on_date: "2026-10-10", dow: 6, week: W[3], start_t: "18:00", end_t: "20:00", kind: "class", note: "", ver: 1, exam: null, cells: [{ class_id: 1, subject_id: subj, nth: 2, staff_id: null }] }] });
  const S = fakeServer({
    timetableView: (b) => (b.view === "brief" ? { ok: true, view: "brief", classes: [], periods: [], todo: { exams: [], holidays: [], no_staff: 0 } } : DET()),
    sessionCellSave: (b) => {
      if (conflict) return { ok: true, conflict: true, ver: 3, cell: { subject_id: 8, staff_id: null, note: "" } };
      if (b.from !== subj) throw new Error("from 틀림");
      subj = b.value as number | null; return { ok: true, ver: 2, cell: { subject_id: subj, staff_id: null, note: "" } };
    },
  });
  const c = ttCtl({ calls: S.calls, redraw: () => {}, today: () => "2026-10-15", clock: () => "11:00" });
  await c.open(9);
  await c.setWeek(12);
  eq(S.log.map((x) => x[1]), [{ term_id: 9, view: "brief" }, { term_id: 9, week_id: 12, view: "brief" }]);
  await c.setView("detail");
  await c.setClass(1);
  eq(S.log.at(-1)![1], { term_id: 9, class_id: 1, view: "detail" });
  eq([c.st.month, c.rows().map((r) => r.session_id)], ["2026-10", [2]], "오늘이 든 달");
  c.setMonth("2026-09");
  eq(c.rows().map((r) => r.session_id), [1]);
  const k = ttKey(2, 1, "subject_id");
  await c.edit(k, 8);
  eq([S.log.at(-1), subj, c.st.saved, c.st.savedAt], [["sessionCellSave", { term_id: 9, session_id: 2, class_id: 1, field: "subject_id", value: 8, from: 7 }], 8, "saved", "11:00"]);
  conflict = true;
  await c.edit(k, 7);
  eq(c.st.cells.get(k).conflict, { mine: 7, theirs: 8 });
  conflict = false;
  await c.resolve(k, "mine");
  eq([S.log.at(-1)![1].from, subj], [8, 7]);
});

Deno.test("진도 움직임: 견주기·내 반 부르기 · 글/중요 저장 · 1000자 넘음 · 충돌 고르기 · 되돌리기 · 주차 추가", async () => {
  const cur = new Map<string, { content: string; important: boolean }>();
  let theirs = "";
  const S = fakeServer({
    planGrid: (b) => ({ ok: true, view: b.view, can_edit: true, weeks: [{ ...W[0], now: true }], cols: b.view === "compare" ? [{ class_id: 1, label: "가반" }] : [{ subject_id: 7, label: "대수" }],
      cells: [...cur].map(([k, v]) => { const [w, c2, s] = k.split("|").map(Number); return { week_id: w, class_id: c2, subject_id: s, text: v.content, important: v.important, ver: 1, by: "", at: "" }; }) }),
    currSave: (b) => {
      const k = `${b.week_id}|${b.class_id}|${b.subject_id}`, now = cur.get(k) ?? { content: "", important: false };
      const f = b.field as "content" | "important";
      if (theirs && f === "content") { now.content = theirs; theirs = ""; cur.set(k, now); return { ok: true, conflict: true, ver: 5, value: now.content }; }
      if (now[f] !== b.from) return { ok: true, conflict: true, ver: 5, value: now[f] };
      cur.set(k, { ...now, [f]: b.value }); return { ok: true, ver: 6, value: b.value };
    },
    weekSave: () => ({ weeks: [] }),
  });
  const c = planCtl({ calls: S.calls, redraw: () => {}, today: () => "2026-09-06", clock: () => "12:00" });
  await c.open(9, 7, 1);
  eq(S.log[0], ["planGrid", { term_id: 9, subject_id: 7, view: "compare" }]);
  const tk = "11|1|7|content", ik = "11|1|7|important";
  await c.editText(tk, "1단원");
  await c.editImp(ik, true);
  eq([cur.get("11|1|7"), c.st.saved, c.canUndo], [{ content: "1단원", important: true }, "saved", true]);
  await c.editText(tk, "x".repeat(1001));
  eq(c.st.bad.get(tk), "진도는 1000자까지입니다.");
  await c.undo();
  eq(S.log.at(-1), ["currSave", { week_id: 11, class_id: 1, subject_id: 7, field: "important", value: false, from: true }], "마지막 저장(중요)부터");
  theirs = "다른 글";
  await c.editText(tk, "2단원");
  eq(c.st.text.get(tk).conflict, { mine: "2단원", theirs: "다른 글" });
  await c.resolveText(tk, "theirs");
  eq([c.st.text.get(tk).shown, cur.get("11|1|7")!.content], ["다른 글", "다른 글"]);
  await c.setView("class");
  eq(S.log.at(-1), ["planGrid", { term_id: 9, class_id: 1, view: "class" }]);
  await c.addWeek();
  eq(S.log.slice(-2).map((x) => x[0]), ["weekSave", "planGrid"]);
});
