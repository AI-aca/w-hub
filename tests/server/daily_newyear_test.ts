// 일일보고서 서버 — 해가 바뀌는 때(12월 → 1월): 손으로 센 장부와 하루 · 주 · 달 · 홈의 답이 같은지, 12월 마감과 1월 마감 전이 갈리는지.
//   ① 하루 · 주(12/28~1/3) · 달 둘의 숫자 ② 12월만 마감 ③ 1월만 마감(차례가 거꾸로) ④ 두 사람이 이어 고침 ⑤ 빈 값 · 긴 글 · 같은 날 두 번 ⑥ 홈 카드 = 하루 보기 = 달 보기
// 아래 숫자는 모두 손으로 센 것이다(계산기를 다시 만들지 않는다). 이름은 지어낸 것. 로컬 Postgres(db_reset 뒤).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침
import { deepStrictEqual } from "node:assert";
import { add, closeAll, dayView, type J, no, ok200, opts, row, setupAccounts, sql, todayKst, W, WS } from "./daily_world.ts";

let n = 0;
/** 손으로 센 값과 견주기(견준 수를 셈) */
const eq = (got: unknown, want: unknown, what: string) => { n++; deepStrictEqual(got, want, what); };
const c4 = (c: J | null) => (c ? [c.regular, c.special, c.separate, c.total] : null);
const month = async (day: string, o: J = {}) => ok200(await W("vw", "dailyMonth", { day, ...o }), `달 ${day}`);
const week = async (day: string) => ok200(await W("vw", "dailyWeek", { day }), `주 ${day}`);
/** 보고 하나 → [전일, 들어옴, 나감, 변화, 끝, 진단, 진단비, 가등록, 비용] */
const rep = (r: J) => [c4(r.prev), c4(r.inc), c4(r.dec), c4(r.change), c4(r.cur), r.diag, r.diagFee, r.pre, r.expense];
const fee = (r: J) => [c4(r.feeIn), c4(r.feeOut), c4(r.feeNet)];
const fromOf = (r: J) => ({ day: r.day, type: r.type, course: r.course, student_name: r.student_name, student_id: r.student_id, school_name: r.school_name, grade: r.grade, class_name: r.class_name, amount: r.amount, memo: r.memo });
const exp = async (day: string, amount: number, note = "") => ok200(await W("ed", "dailyExpenseSave", { day, values: { method: "법인카드", amount, note } })).row as J;
const S: Record<string, J> = {};
const LAST = "2026-12-31", FIRST = "2027-01-01", TODAY = todayKst();
/** 달 보고에서 마감 여부처럼 바뀌는 것을 뺀 숫자 · 줄(가등록 줄이 가리키는 등록 줄 번호는 다시 등록하면 바뀌므로 뺌) */
const nums = (m: J) => JSON.stringify([m.report, m.days, m.rows.map((r: J) => ({ ...r, linked_id: 0 })), m.group_counts, m.expenses]);

Deno.test({ name: "준비: 계정 · 11/30 기준값 100 · 10 · 5 · 12월과 1월 1일 줄", ...opts, fn: async () => {
  await setupAccounts();
  ok200(await W("ad", "dailyBaselineSave", { day: "2026-11-30", regular: 100, special: 10, separate: 5, memo: "가상 시작" }));
  await add("ed", "2026-12-01", row("new", "regular", "가상가", { amount: 300000 }));
  await add("ed", "2026-12-15", row("quit", "special", "가상나", { amount: 200000 }));
  await add("ed", "2026-12-15", row("new", "separate", "가상다", { amount: 150000 }));
  await add("ed", "2026-12-15", row("diag", null, "가상라")); // 금액 빈칸 → 진단비 기본 20,000
  await add("ed", "2026-12-28", row("re", "regular", "가상마", { amount: 310000 }));
  await add("ed", "2026-12-28", row("pause", "regular", "가상바", { amount: 290000 }));
  S.pre = await add("ed", "2026-12-30", row("pre", "regular", "가상사"));
  await exp("2026-12-30", 12000);
  S.dec = await add("ed", LAST, row("new", "regular", "가상아", { amount: 320000 }));
  await add("ed", LAST, row("new", "special", "가상자", { amount: 180000 }));
  await add("ed", LAST, row("quit", "regular", "가상차", { amount: 300000 }));
  await add("ed", LAST, row("diag", null, "가상카", { amount: 0 }));
  S.decExp = await exp(LAST, 5500, "가상 비품");
  S.conv = ok200(await W("ed", "dailyPreConvert", { id: S.pre.id, ver: S.pre.ver, day: FIRST })).row;
  await add("ed", FIRST, row("new", "special", "가상타", { amount: 170000 }));
  S.twice = await add("ed", FIRST, row("new", "special", "가상타", { amount: 170000 })); // 같은 날 같은 학생 두 번 = 두 줄로 셈(시트와 같음)
  await add("ed", FIRST, row("quit", "separate", "가상파", { amount: 150000 }));
  await add("ed", FIRST, row("diag", null, "가상하", { amount: 15000 }));
  await exp(FIRST, 7000);
}});

Deno.test({ name: "① 하루 · 주 · 달: 12/31 끝 = 1/1 전일 = 1월 전월 말일, 해를 걸친 주는 자르지 않음", ...opts, fn: async () => {
  eq(rep((await dayView(LAST)).report), [[101, 9, 6, 116], [1, 1, 0, 2], [1, 0, 0, 1], [0, 1, 0, 1], [101, 10, 6, 117], 1, 0, 0, 5500], "12/31");
  eq(rep((await dayView(FIRST)).report), [[101, 10, 6, 117], [1, 2, 0, 3], [0, 0, 1, 1], [1, 2, -1, 2], [102, 12, 5, 119], 1, 15000, 0, 7000], "1/1");
  eq([(await dayView(LAST)).weekday_ko, (await dayView(FIRST)).weekday_ko], ["목", "금"], "요일");
  const d = await month(LAST), j = await month(FIRST);
  eq([d.month, d.to, j.month, j.to], ["2026-12-01", LAST, "2027-01-01", "2027-01-31"], "달의 처음 · 끝");
  eq(rep(d.report), [[100, 10, 5, 115], [3, 1, 1, 5], [2, 1, 0, 3], [1, 0, 1, 2], [101, 10, 6, 117], 2, 20000, 1, 17500], "12월");
  eq(fee(d.report), [[930000, 180000, 150000, 1260000], [590000, 200000, 0, 790000], [340000, -20000, 150000, 470000]], "12월 수강료");
  eq(rep(j.report), [[101, 10, 6, 117], [1, 2, 0, 3], [0, 0, 1, 1], [1, 2, -1, 2], [102, 12, 5, 119], 1, 15000, 0, 7000], "1월");
  eq(fee(j.report), [[0, 340000, 0, 340000], [0, 0, 150000, 150000], [0, 340000, -150000, 190000]], "1월 수강료");
  eq(d.group_counts, { all: 11, in: 5, out: 3, diag: 2, pre: 1 }, "12월 구분별 줄 수");
  eq(j.group_counts, { all: 5, in: 3, out: 1, diag: 1, pre: 0 }, "1월 구분별 줄 수");
  eq(d.days.map((x: J) => [x.day, x.cur.total]), [["2026-12-01", 116], ["2026-12-15", 116], ["2026-12-28", 116], ["2026-12-30", 116], [LAST, 117]], "12월 날짜별");
  eq(j.days.map((x: J) => [x.day, x.cur.total]), [[FIRST, 119]], "1월 날짜별");
  for (const day of ["2026-12-28", LAST, FIRST]) {
    const w = await week(day);
    eq([w.from, w.to], ["2026-12-28", "2027-01-03"], `주의 처음 · 끝(${day})`);
    eq(rep(w.report), [[101, 9, 6, 116], [3, 3, 0, 6], [2, 0, 1, 3], [1, 3, -1, 3], [102, 12, 5, 119], 2, 15000, 1, 24500], `주(${day})`);
    eq(w.days.map((x: J) => x.cur.total), [116, 116, 116, 117, 119, 119, 119], `요일별(${day})`);
  }
  eq((await week("2026-12-27")).to, "2026-12-27", "앞 주는 일요일에서 끝남");
}});

Deno.test({ name: "② 12월만 마감: 12월 쓰기는 모두 409, 1월 쓰기는 됨 · 12월 숫자는 그대로", ...opts, fn: async () => {
  ok200(await W("ad", "dailyMonthClose", { month: "2026-12" }));
  const before = nums(await month(LAST)), dv = await dayView(LAST, "ed"), jv = await dayView(FIRST, "ed");
  eq([dv.closed, dv.can.edit, jv.closed, jv.can.edit, jv.later_closed], [true, false, false, true, []], "12/31 잠김 · 1/1 열림");
  eq([(await month(LAST)).closed, (await month(FIRST)).closed], [true, false], "달 보기의 마감");
  const dec: [string, J][] = [
    ["dailyEntrySave", { day: LAST, values: row("new", "regular", "가상막힘") }], ["dailyEntrySave", { day: "2026-12-01", values: row("diag", null, "가상막힘") }],
    ["dailyEntrySave", { id: S.dec.id, ver: S.dec.ver, values: { memo: "가상" }, from: fromOf(S.dec) }], ["dailyEntrySave", { id: S.dec.id, ver: S.dec.ver, values: { day: FIRST }, from: fromOf(S.dec) }],
    ["dailyEntrySave", { id: S.twice.id, ver: S.twice.ver, values: { day: LAST }, from: fromOf(S.twice) }], ["dailyEntryDelete", { id: S.dec.id, ver: S.dec.ver }],
    ["dailyEntryPaste", { day: LAST, rows: [row("pre", "regular", "가상막힘")] }],
    ["dailyExpenseSave", { day: LAST, values: { method: "법인카드", amount: 1 } }], ["dailyExpenseSave", { id: S.decExp.id, ver: S.decExp.ver, values: { amount: 1 } }], ["dailyExpenseDelete", { id: S.decExp.id, ver: S.decExp.ver }],
  ];
  for (const [a, b] of dec) eq(no(await W("ed", a, b), 409, a).code, "month_closed", `${a} ${JSON.stringify(b).slice(0, 60)}`);
  eq(no(await W("ad", "dailyBaselineSave", { day: LAST, regular: 1, special: 1, separate: 1 }), 409).code, "month_closed", "기준값");
  eq(no(await W("ed", "dailyEntrySave", { day: "2026-11-30", values: row("new", "regular", "가상막힘") }), 409).code, "later_closed", "11월 줄은 12월 숫자를 바꾸므로");
  eq(no(await W("ed", "dailyMonthOpen", { month: "2026-12" }), 403).ok, false, "입력 권한은 마감을 못 풂");
  // 1월 쓰기 · 12월 가등록에서 온 등록 줄 되돌리기 · 다시 등록
  const a = await add("ed", FIRST, row("new", "regular", "가상열림"));
  ok200(await W("ed", "dailyEntryDelete", { id: a.id, ver: a.ver }));
  ok200(await W("ed", "dailyEntryDelete", { id: S.conv.id, ver: S.conv.ver }));
  eq((await dayView(FIRST)).pending.rows.map((r: J) => r.student_name), ["가상사"], "등록 줄을 지우면 12월 가등록이 다시 대기");
  const p = (await dayView(FIRST)).pending.rows[0];
  S.conv = ok200(await W("ed", "dailyPreConvert", { id: p.id, ver: p.ver, day: FIRST })).row;
  eq(c4((await dayView(FIRST)).report.cur), [102, 12, 5, 119], "1/1 끝");
  eq(nums(await month(LAST)) === before, true, "마감한 12월은 한 글자도 그대로");
  ok200(await W("ad", "dailyMonthOpen", { month: "2026-12" }));
  eq([(await dayView(FIRST)).reopened_months, (await dayView(LAST)).reopened], [["2026-12-01"], true], "푼 달을 1월 화면에서도 알림");
}});

Deno.test({ name: "③ 1월만 마감(12월은 엶): 12월의 학생수 줄은 409, 기록 · 비용은 됨 · 1월 숫자는 그대로", ...opts, fn: async () => {
  ok200(await W("ad", "dailyMonthClose", { month: "2027-01" }));
  const before = nums(await month(FIRST));
  eq(no(await W("ed", "dailyEntrySave", { day: LAST, values: row("quit", "regular", "가상막힘") }), 409).code, "later_closed", "12월 퇴원");
  eq(no(await W("ed", "dailyEntrySave", { day: FIRST, values: row("diag", null, "가상막힘") }), 409).code, "month_closed", "1월 진단");
  eq(no(await W("ed", "dailyEntryDelete", { id: S.dec.id, ver: S.dec.ver }), 409).code, "later_closed", "12월 신규 삭제");
  S.dec = ok200(await W("ed", "dailyEntrySave", { id: S.dec.id, ver: S.dec.ver, values: { memo: "가상 기록" }, from: fromOf(S.dec) })).row;
  const x = await exp(LAST, 900);
  ok200(await W("ed", "dailyExpenseDelete", { id: x.id, ver: x.ver }));
  eq([S.dec.memo, (await month(LAST)).report.expense], ["가상 기록", 17500], "12월 기록 · 비용");
  eq(nums(await month(FIRST)) === before, true, "마감한 1월은 그대로");
  eq(no(await W("ad", "dailyMonthClose", { month: "2027-01" }), 409).code, "already", "두 번 마감");
  ok200(await W("ad", "dailyMonthOpen", { month: "2027-01" }));
}});

Deno.test({ name: "④ 두 사람이 이어 고침: 다른 칸은 둘 다, 같은 칸 · 지운 줄은 묻고 덮지 않음", ...opts, fn: async () => {
  const day = "2026-12-29", r = await add("ed", day, row("new", "regular", "가상둘", { amount: 100000 })), from = fromOf(r);
  const a = ok200(await W("ed2", "dailyEntrySave", { id: r.id, ver: r.ver, values: { amount: 110000 }, from })).row;
  const b = ok200(await W("ed", "dailyEntrySave", { id: r.id, ver: r.ver, values: { memo: "가상 내 글" }, from }));
  eq([b.conflict ?? false, b.row.amount, b.row.memo], [false, 110000, "가상 내 글"], "다른 칸은 둘 다");
  const c = ok200(await W("ed", "dailyEntrySave", { id: r.id, ver: r.ver, values: { amount: 120000 }, from }));
  eq([c.conflict, c.row.amount], [true, 110000], "같은 칸은 묻고 그대로");
  eq(ok200(await W("ed", "dailyEntryDelete", { id: r.id, ver: a.ver })).conflict, true, "옛 판으로 지우기는 묻기");
  const g = ok200(await W("ed2", "dailyEntryDelete", { id: r.id, ver: b.row.ver })).row;
  const e = ok200(await W("ed", "dailyEntrySave", { id: r.id, ver: b.row.ver, values: { memo: "가상 늦은 글" }, from: fromOf(b.row) }));
  eq([e.conflict, e.row.deleted, e.row.memo], [true, true, "가상 내 글"], "지운 줄에 이어 쓰기");
  ok200(await W("ed", "dailyEntryRestore", { id: r.id, ver: g.ver }));
  eq((await month(day)).report.cur.total, 118, "되살린 줄까지(117 + 1)");
  ok200(await W("ed", "dailyEntryDelete", { id: r.id, ver: g.ver + 1 }));
  const x = await exp(day, 1000), x1 = ok200(await W("ed2", "dailyExpenseSave", { id: x.id, ver: x.ver, values: { amount: 2000 }, from: { day, method: x.method, amount: 1000, note: "" } })).row;
  const x2 = ok200(await W("ed", "dailyExpenseSave", { id: x.id, ver: x.ver, values: { amount: 3000 }, from: { day, method: x.method, amount: 1000, note: "" } }));
  eq([x2.conflict, x2.row.amount], [true, 2000], "비용 같은 칸");
  ok200(await W("ed", "dailyExpenseDelete", { id: x.id, ver: x1.ver }));
  const s = ok200(await W("ad", "dailySettingsGet")), base = s.baselines[0];
  ok200(await W("owner", "dailyBaselineSave", { id: base.id, ver: base.ver, day: base.day, regular: 100, special: 10, separate: 5, memo: "가상 고친 까닭" }));
  eq(ok200(await W("ad", "dailyBaselineSave", { id: base.id, ver: base.ver, day: base.day, regular: 1, special: 1, separate: 1, memo: "" })).conflict, true, "기준값 옛 판");
  eq((await month(LAST)).report.cur.total, 117, "기준값은 그대로");
}});

Deno.test({ name: "⑤ 빈 값 · 한도의 앞뒤 · 같은 날 두 번: 틀리면 하나도 들어가지 않음", ...opts, fn: async () => {
  const count = async () => (await sql`select (select count(*) from daily.entries)::int + (select count(*) from daily.expenses)::int + (select count(*) from daily.baselines)::int as n`)[0].n;
  const c0 = await count(), e = (o: J) => ({ day: LAST, values: { ...row("new", "regular", "가상칸"), ...o } }), x = (o: J) => ({ day: LAST, values: { method: "법인카드", amount: 1000, ...o } });
  const bad: [string, J][] = [
    ["dailyEntrySave", e({ student_name: "" })], ["dailyEntrySave", e({ student_name: " \t " })], ["dailyEntrySave", e({ student_name: "가".repeat(41) })], ["dailyEntrySave", e({ school_name: "가".repeat(41) })],
    ["dailyEntrySave", e({ class_name: "가".repeat(61) })], ["dailyEntrySave", e({ memo: "가".repeat(301) })], ["dailyEntrySave", e({ amount: 10_000_001 })], ["dailyEntrySave", e({ amount: -1 })], ["dailyEntrySave", e({ amount: "삼십만" })],
    ["dailyEntrySave", e({ course: "" })], ["dailyEntrySave", e({ type: "" })], ["dailyEntrySave", e({ grade: 7 })], ["dailyEntrySave", { ...e({}), day: "" }], ["dailyEntrySave", { ...e({}), day: "2027-02-29" }], ["dailyEntrySave", { ...e({}), day: "2100-01-01" }],
    ["dailyExpenseSave", x({ amount: "" })], ["dailyExpenseSave", x({ method: "" })], ["dailyExpenseSave", x({ method: "없는구분" })], ["dailyExpenseSave", x({ note: "가".repeat(2001) })],
    ["dailyEntryPaste", { day: LAST, rows: [] }],
  ];
  for (const [a, b] of bad) no(await W("ed", a, b), 400, `${a} ${JSON.stringify(b).slice(0, 90)}`), n++;
  eq(ok200(await W("ed", "dailyEntryPaste", { day: LAST, rows: [row("new", "regular", "가상붙임"), row("new", "", "가상붙임")] })).added, 0, "한 줄이 틀리면 0줄");
  eq(await count(), c0, "막힌 뒤 줄 수 그대로");
  const long = await add("ed", LAST, { ...row("new", "regular", "가".repeat(40)), school_name: "나".repeat(40), class_name: "다".repeat(60), memo: "라".repeat(299) + "😀", amount: "10,000,000원" });
  eq([[...long.student_name].length, [...long.school_name].length, [...long.class_name].length, [...long.memo].length, long.amount], [40, 40, 60, 300, 10_000_000], "한도 끝까지 자르지 않음");
  eq((await month(LAST)).rows.find((r: J) => r.id === long.id).memo, long.memo, "달 보기에도 같은 글");
  ok200(await W("ed", "dailyEntryDelete", { id: long.id, ver: long.ver }));
  eq(no(await W("ad", "dailyBaselineSave", { day: "2026-11-30", regular: 1, special: 1, separate: 1 }), 409).code, "exists", "같은 날 기준값 두 번");
  const paste = { day: LAST, rows: [row("diag", null, "가상붙임"), row("diag", null, "가상붙임")] };
  const p1 = await W("ed", "dailyEntryPaste", { ...paste, client_key: crypto.randomUUID() });
  const key = crypto.randomUUID(), q1 = ok200(await W("ed", "dailyEntryPaste", { ...paste, client_key: key })), q2 = ok200(await W("ed", "dailyEntryPaste", { ...paste, client_key: key }));
  eq([ok200(p1).added, q1.added, q2.again, q2.ids], [2, 2, true, q1.ids], "같은 열쇠로 두 번 = 한 번");
  eq((await dayView(LAST)).report.diag, 1 + 4, "12/31 진단 = 1 + 붙인 4");
  for (const r of (await dayView(LAST)).rows.filter((r: J) => r.student_name === "가상붙임")) ok200(await W("ed", "dailyEntryDelete", { id: r.id, ver: r.ver }));
  // 아직 번호를 모르는 새 줄을 열쇠로 지우기: 열람 · 다른 작업공간은 못 지움
  const ck = crypto.randomUUID(), k = ok200(await W("ed", "dailyEntrySave", { ...e({}), client_key: ck })).row;
  no(await W("vw", "dailyEntryDelete", { client_key: ck }), 403); no(await W("wz", "dailyEntryDelete", { client_key: ck }), 403); n += 2;
  eq((await dayView(LAST)).rows.some((r: J) => r.id === k.id), true, "막힌 뒤 그대로");
  eq(ok200(await W("ed", "dailyEntryDelete", { client_key: ck })).row.deleted, true, "열쇠로 지움");
  eq(rep((await month(LAST)).report), [[100, 10, 5, 115], [3, 1, 1, 5], [2, 1, 0, 3], [1, 0, 1, 2], [101, 10, 6, 117], 2, 20000, 1, 17500], "모두 지운 뒤 12월은 ①과 같음");
}});

Deno.test({ name: "⑤-2 설정이 옛 목록으로 한 일: 삭제된 기준값 고치기 · 삭제 404, 이미 있는 날 · 이미 푼 달 409 → 다시 받은 설정에 지금 것이 다 있고 바뀐 것은 없음", ...opts, fn: async () => {
  const D = "2026-12-10", v = { day: D, regular: 90, special: 9, separate: 3, memo: "가상 보정" };
  const get = async () => { const r = ok200(await W("ad", "dailySettingsGet")); return { base: r.baselines.map((b: J) => [b.day, b.total, b.memo]), closed: r.closed.map((c: J) => c.month) }; };
  const g0 = await get(), one = ok200(await W("ad", "dailyBaselineSave", v)), b = one.baselines.find((x: J) => x.id === one.id);
  eq(no(await W("ad", "dailyBaselineSave", { ...v, regular: 1 }), 409).code, "exists", "같은 날 다시 넣기(답만 잃은 뒤 · 다른 분이 먼저)");
  eq((await get()).base.filter((x: J) => x[0] === D), [[D, 102, "가상 보정"]], "한 줄 · 먼저 넣은 값 그대로");
  ok200(await W("ad", "dailyBaselineDelete", { id: b.id, ver: b.ver }));
  eq(no(await W("ad", "dailyBaselineSave", { ...v, id: b.id, ver: b.ver, memo: "늦게 고침" }), 404).code, "not_found", "삭제된 줄 고치기");
  eq(no(await W("ad", "dailyBaselineDelete", { id: b.id, ver: b.ver }), 404).code, "not_found", "삭제된 줄 다시 삭제");
  ok200(await W("ad", "dailyMonthClose", { month: "2026-12" })); eq((await get()).closed, ["2026-12-01", ...g0.closed], "마감한 달");
  ok200(await W("ad", "dailyMonthOpen", { month: "2026-12" })); eq(no(await W("ad", "dailyMonthOpen", { month: "2026-12" }), 409).code, "not_closed", "이미 푼 달 다시 풀기");
  eq(await get(), g0, "다시 받은 설정 = 처음과 같음");
}});

Deno.test({ name: "⑥ 홈의 오늘 일일보고 = 하루 보기 = 달 보기 · 마감 글은 이번 달 것", ...opts, fn: async () => {
  const base = TODAY === FIRST ? 5 : 0; // 오늘이 1월 1일이면 위에서 넣은 다섯 줄이 이미 있음
  const card = async (who = "ed") => ok200(await W(who, "homeData")).cards.find((c: J) => c.key === "daily") as J;
  const mon = `${Number(TODAY.slice(5, 7))}월`;
  const a = await add("ed", TODAY, row("new", "regular", "가상오늘")), b = await add("ed", TODAY, row("pre", "special", "가상오늘"));
  for (const who of ["vw", "ed", "ad"]) eq((await card(who)).value, base + 2, `홈 줄 수(${who})`);
  eq((await dayView(TODAY)).rows.length, base + 2, "하루 보기 줄 수");
  eq((await month(TODAY)).rows.filter((r: J) => r.day === TODAY).length, base + 2, "달 보기의 오늘 줄 수");
  eq([ok200(await W("vw", "dailyDay")).day, ok200(await W("vw", "dailyMonth")).month, (await card()).go.params.d], [TODAY, TODAY.slice(0, 8) + "01", TODAY], "날짜를 안 주면 오늘 · 이 달");
  ok200(await W("ad", "dailyMonthClose", { month: "2026-12" }));
  eq((await card()).note, `${mon} 마감 전`, "12월을 마감해도 홈은 이번 달 것");
  ok200(await W("ad", "dailyMonthClose", { month: TODAY.slice(0, 7) }));
  eq((await card()).note, `${mon} 마감함`, "이번 달을 마감하면");
  ok200(await W("ad", "dailyMonthOpen", { month: TODAY.slice(0, 7) })); ok200(await W("ad", "dailyMonthOpen", { month: "2026-12" }));
  for (const r of [a, b]) ok200(await W("ed", "dailyEntryDelete", { id: r.id, ver: r.ver }));
  eq((await card()).value, base, "지우면 홈에서도 빠짐");
  console.log(`손으로 센 값과 견준 수: ${n}`);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await closeAll(); } });
