// 일일보고서 서버 — 메뉴의 하는 일마다 손으로 센 값과 견줌: 줄 넣기 · 고치기 · 지우기 · 붙여넣기 · 지출 · 가등록 · 바뀐 내역 · 주 · 달 · 마감 · 기준값 · 설정, 역할마다.
//   해를 넘는 때 · 마감한 달의 막힘 · 두 사람 · 빈 값은 daily_newyear_test, 동작 × 계정의 막힘은 daily_access_test, 무작위 견줌은 daily_calc_test 가 본다(여기서 다시 하지 않음).
// 아래 숫자는 모두 손으로 센 것이다. 이름은 지어낸 것. 로컬 Postgres(db_reset 뒤).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침
import { deepStrictEqual } from "node:assert";
import { add, closeAll, dayView, type J, no, ok200, opts, row, setupAccounts, sql, W } from "./daily_world.ts";

const N: Record<string, number> = {};
let part = "";
/** 손으로 센 값과 견주기(메뉴의 하는 일마다 수를 셈) */
const eq = (got: unknown, want: unknown, what: string) => { N[part] = (N[part] ?? 0) + 1; deepStrictEqual(got, want, `${part} — ${what}`); };
const step = (name: string, f: () => Promise<void>) => Deno.test({ name, ...opts, fn: async () => { part = name; await f(); } });
const c4 = (c: J | null) => (c ? [c.regular, c.special, c.separate, c.total] : null);
const month = async (day: string, o: J = {}, who = "vw") => ok200(await W(who, "dailyMonth", { day, ...o }), `달 ${day}`);
const week = async (day: string, who = "vw") => ok200(await W(who, "dailyWeek", { day }), `주 ${day}`);
/** [전일, 들어옴, 나감, 끝, 진단, 진단비, 가등록, 비용] */
const rep = (r: J) => [c4(r.prev), c4(r.inc), c4(r.dec), c4(r.cur), r.diag, r.diagFee, r.pre, r.expense];
const day = async (d: string) => rep((await dayView(d)).report);
const fee = (r: J) => [c4(r.feeIn), c4(r.feeOut), c4(r.feeNet)];
const fromOf = (r: J) => ({ day: r.day, type: r.type, course: r.course, student_name: r.student_name, student_id: r.student_id, school_name: r.school_name, grade: r.grade, class_name: r.class_name, amount: r.amount, memo: r.memo });
const edit = async (r: J, values: J, who = "ed") => ok200(await W(who, "dailyEntrySave", { id: r.id, ver: r.ver, values, from: fromOf(r) }), JSON.stringify(values)).row as J;
const del = async (r: J, who = "ed") => ok200(await W(who, "dailyEntryDelete", { id: r.id, ver: r.ver })).row as J;
const exp = async (d: string, amount: number, o: J = {}) => ok200(await W("ed", "dailyExpenseSave", { day: d, values: { method: "법인카드", amount, note: "", ...o } })).row as J;
const S: Record<string, J> = {};
const MAR = [[50, 20, 8, 78], [2, 1, 1, 4], [1, 1, 1, 3], [51, 20, 8, 79], 2, 20000, 1, 10000];

Deno.test({ name: "준비: 계정 · 2/28 기준값 50 · 20 · 8 · 3월과 4월 첫 줄", ...opts, fn: async () => {
  await setupAccounts();
  ok200(await W("ad", "dailyBaselineSave", { day: "2026-02-28", regular: 50, special: 20, separate: 8, memo: "가상 시작" }));
  S.in1 = await add("ed", "2026-03-02", row("new", "regular", "가상일", { amount: 300000 }));
  S.in2 = await add("ed", "2026-03-02", row("re", "special", "가상이", { amount: 200000 }));
  S.dg = await add("ed", "2026-03-02", row("diag", null, "가상삼"));
  S.out = await add("ed", "2026-03-04", row("quit", "regular", "가상사", { amount: 280000 }));
  await add("ed", "2026-03-04", row("pause", "separate", "가상오", { amount: null }));
  S.pre = await add("ed", "2026-03-09", row("pre", "special", "가상육"));
  S.exp = await exp("2026-03-09", 10000, { note: "가상 비품" });
  const p = ok200(await W("ed", "dailyEntryPaste", { day: "2026-03-16", rows: [row("new", "separate", "가상칠", { amount: 120000 }), row("quit", "special", "가상팔", { amount: 190000 }), row("diag", null, "가상구", { amount: 0 })] }));
  deepStrictEqual(p.added, 3);
  await add("ed", "2026-03-31", row("new", "regular", "가상십", { amount: 310000 }));
  S.conv = ok200(await W("ed", "dailyPreConvert", { id: S.pre.id, ver: S.pre.ver, day: "2026-04-01" })).row;
  await add("ed", "2026-04-02", row("quit", "regular", "가상십일", { amount: 300000 }));
  await exp("2026-04-02", 3300);
}});

step("월별 보고", async () => {
  const m = await month("2026-03-10"), a = await month("2026-04-10");
  eq(rep(m.report), MAR, "3월");
  eq(fee(m.report), [[610000, 200000, 120000, 930000], [280000, 190000, 0, 470000], [330000, 10000, 120000, 460000]], "3월 수강료");
  eq(rep(a.report), [[51, 20, 8, 79], [0, 1, 0, 1], [1, 0, 0, 1], [50, 21, 8, 79], 0, 0, 0, 3300], "4월(3월 끝에서 이어짐)");
  eq(fee(a.report), [[0, 0, 0, 0], [300000, 0, 0, 300000], [-300000, 0, 0, -300000]], "4월 수강료");
  eq(m.days.map((x: J) => [x.day.slice(5), x.weekday_ko, x.prev.total, x.inc.total, x.dec.total, x.cur.total, x.diag, x.diag_fee, x.pre, x.expense]), [
    ["03-02", "월", 78, 2, 0, 80, 1, 20000, 0, 0], ["03-04", "수", 80, 0, 2, 78, 0, 0, 0, 0], ["03-09", "월", 78, 0, 0, 78, 0, 0, 1, 10000], ["03-16", "월", 78, 1, 1, 78, 1, 0, 0, 0], ["03-31", "화", 78, 1, 0, 79, 0, 0, 0, 0]], "3월 날짜별");
  eq(m.group_counts, { all: 10, in: 4, out: 3, diag: 2, pre: 1 }, "구분별 줄 수");
  for (const [g, names] of [["in", ["가상일", "가상이", "가상칠", "가상십"]], ["out", ["가상사", "가상오", "가상팔"]], ["diag", ["가상삼", "가상구"]], ["pre", ["가상육"]]] as [string, string[]][]) {
    const x = await month("2026-03-10", { group: g });
    eq(x.rows.map((r: J) => r.student_name), names, `구분 ${g} 의 줄`);
    eq([rep(x.report), x.group_counts.all], [MAR, 10], `구분 ${g} 를 골라도 합계는 그대로`);
  }
  eq(m.expenses.map((x: J) => [x.day, x.amount, x.note]), [["2026-03-09", 10000, "가상 비품"]], "비용 줄");
  for (const who of ["ed", "ad", "owner"]) eq(JSON.stringify([(await month("2026-03-10", {}, who)).report, (await month("2026-03-10", {}, who)).rows]), JSON.stringify([m.report, m.rows]), `역할 ${who} 도 같은 숫자`);
});

step("주별 보고", async () => {
  const z = [0, 0, 0, 0];
  eq(rep((await week("2026-03-04")).report), [[50, 20, 8, 78], [1, 1, 0, 2], [1, 0, 1, 2], [50, 21, 7, 78], 1, 20000, 0, 0], "3/2 ~ 3/8");
  eq(rep((await week("2026-03-22")).report), [[50, 21, 7, 78], [0, 0, 1, 1], [0, 1, 0, 1], [50, 20, 8, 78], 1, 0, 0, 0], "3/16 ~ 3/22(일요일로 부름)");
  eq(rep((await week("2026-03-25")).report), [[50, 20, 8, 78], z, z, [50, 20, 8, 78], 0, 0, 0, 0], "줄이 없는 주");
  const w = await week("2026-04-05");
  eq([w.from, w.to, rep(w.report)], ["2026-03-30", "2026-04-05", [[50, 20, 8, 78], [1, 1, 0, 2], [1, 0, 0, 1], [50, 21, 8, 79], 0, 0, 0, 3300]], "달을 걸친 주");
  eq(w.days.map((x: J) => [x.weekday_ko, x.cur.total, x.has_records]), [["월", 78, false], ["화", 79, true], ["수", 80, true], ["목", 79, true], ["금", 79, false], ["토", 79, false], ["일", 79, false]], "요일별");
  for (const who of ["ed", "ad", "owner"]) eq(JSON.stringify((await week("2026-04-05", who)).days), JSON.stringify(w.days), `역할 ${who}`);
});

step("줄 넣기", async () => {
  // 구분 × 유형 열여섯: 5월 4일부터 하루에 하나 → [들어옴, 나감, 진단, 가등록]
  const z = [0, 0, 0, 0], U: Record<string, number[]> = { regular: [1, 0, 0, 1], special: [0, 1, 0, 1], separate: [0, 0, 1, 1] };
  let d = 4; const made: J[] = [];
  for (const [t, c] of [["new", 1], ["re", 1], ["quit", 1], ["pause", 1], ["pre", 1], ["diag", 0]] as [string, number][]) for (const k of c ? ["regular", "special", "separate"] : [null]) {
    const on = `2026-05-${String(d++).padStart(2, "0")}`; made.push(await add("ed", on, row(t, k, "가상구분", t === "diag" ? { amount: 7000 } : {})));
    const r = (await dayView(on)).report, u = k ? U[k] : z;
    eq([c4(r.inc), c4(r.dec), r.diag, r.pre], [t === "new" || t === "re" ? u : z, t === "quit" || t === "pause" ? u : z, t === "diag" ? 1 : 0, t === "pre" ? 1 : 0], `${t} · ${k}`);
  }
  const m = await month("2026-05-31");
  eq(rep(m.report), [[50, 21, 8, 79], [2, 2, 2, 6], [2, 2, 2, 6], [50, 21, 8, 79], 1, 7000, 3, 0], "5월 합: 들어온 여섯 = 나간 여섯");
  eq(fee(m.report), [[600000, 600000, 600000, 1800000], [600000, 600000, 600000, 1800000], [0, 0, 0, 0]], "5월 수강료");
  for (const r of made) await del(r);
  eq([(await month("2026-05-31")).group_counts.all, (await month("2026-05-31")).days.length], [0, 0], "모두 지우면 5월은 빔");
});

step("칸 고치기", async () => {
  const D = "2026-06-01", base = async () => await day(D); // 5월 말 50 · 21 · 8
  let r = await add("ed", D, row("new", "regular", "가상고침", { amount: 100000 }));
  eq(await base(), [[50, 21, 8, 79], [1, 0, 0, 1], [0, 0, 0, 0], [51, 21, 8, 80], 0, 0, 0, 0], "처음");
  r = await edit(r, { course: "special" }); eq(await base(), [[50, 21, 8, 79], [0, 1, 0, 1], [0, 0, 0, 0], [50, 22, 8, 80], 0, 0, 0, 0], "유형 정규 → 특강");
  r = await edit(r, { type: "quit" }); eq(await base(), [[50, 21, 8, 79], [0, 0, 0, 0], [0, 1, 0, 1], [50, 20, 8, 78], 0, 0, 0, 0], "구분 신규 → 퇴원");
  r = await edit(r, { type: "pause" }); eq((await base())[3], [50, 20, 8, 78], "퇴원 → 휴원은 그대로");
  r = await edit(r, { amount: 90000 }); eq(fee((await month(D)).report)[1], [0, 90000, 0, 90000], "금액");
  no(await W("ed", "dailyEntrySave", { id: r.id, ver: r.ver, values: { type: "diag" }, from: fromOf(r) }), 400);
  r = await edit(r, { type: "diag", amount: 20000 }); eq([await base(), r.course], [[[50, 21, 8, 79], [0, 0, 0, 0], [0, 0, 0, 0], [50, 21, 8, 79], 1, 20000, 0, 0], null], "휴원 → 진단: 학생수에서 빠지고 진단비");
  no(await W("ed", "dailyEntrySave", { id: r.id, ver: r.ver, values: { type: "new", course: "regular" }, from: fromOf(r) }), 400);
  r = await edit(r, { type: "re", course: "separate", amount: 150000 }); eq(await base(), [[50, 21, 8, 79], [0, 0, 1, 1], [0, 0, 0, 0], [50, 21, 9, 80], 0, 0, 0, 0], "진단 → 재등록 별도");
  r = await edit(r, { type: "pre" }); eq([await base(), r.amount], [[[50, 21, 8, 79], [0, 0, 0, 0], [0, 0, 0, 0], [50, 21, 8, 79], 0, 0, 1, 0], null], "재등록 → 가등록: 금액은 비움");
  r = await edit(r, { type: "new", amount: 150000 });
  const before = await base();
  r = await edit(r, { memo: "가상 기록", school_name: "가상고", grade: 3, class_name: "가상반" }); eq(await base(), before, "학교 · 학년 · 학급 · 기록은 숫자를 바꾸지 않음");
  r = await edit(r, { day: "2026-05-29" }); // 앞 달로 옮김
  eq([(await base())[0], (await base())[1], (await month("2026-05-29")).report.cur.total, (await month(D)).report.prev.total], [[50, 21, 9, 80], [0, 0, 0, 0], 80, 80], "날짜를 5월로: 5월 끝과 6월 앞이 함께 바뀜");
  r = await edit(r, { day: "2026-06-30" }, "ad");
  eq([(await month("2026-05-29")).report.cur.total, (await month(D)).report.cur.total, c4((await dayView("2026-06-29")).report.cur)], [79, 80, [50, 21, 8, 79]], "다시 6월 말로(관리)");
  S.jun = r;
});

step("줄 삭제 · 되살리기", async () => {
  for (const who of ["ed", "ad", "owner"]) {
    const g = await del(S.jun, who);
    eq([(await month("2026-06-10")).report.cur.total, (await dayView("2026-06-30")).rows.length, (await dayView("2026-06-30")).deleted_rows.map((x: J) => x.id)], [79, 0, [g.id]], `삭제(${who}): 숫자 · 줄에서 빠지고 '삭제한 줄'에 하나`);
    eq(ok200(await W(who, "dailyEntryDelete", { id: g.id, ver: g.ver })).same, true, `두 번 삭제(${who})`);
    S.jun = ok200(await W(who, "dailyEntryRestore", { id: g.id, ver: g.ver })).row;
    eq([(await month("2026-06-10")).report.cur.total, (await dayView("2026-06-30")).deleted_rows.length, S.jun.amount, S.jun.memo], [80, 0, 150000, "가상 기록"], `되살리기(${who}): 숫자와 글이 그대로 돌아옴`);
  }
  no(await W("vw", "dailyEntryDelete", { id: S.jun.id, ver: S.jun.ver }), 403);
  eq((await month("2026-06-10")).report.cur.total, 80, "열람 권한은 못 지움");
  await del(S.jun);
});

step("붙여넣기", async () => {
  const D = "2026-07-06", many = (n: number) => Array.from({ length: n }, (_, i) => row(i % 2 ? "quit" : "new", "regular", `가상붙임${i}`, { amount: 1000 }));
  no(await W("ed", "dailyEntryPaste", { day: D, rows: many(201) }), 400);
  eq((await dayView(D)).rows.length, 0, "201줄은 하나도 안 들어감");
  eq(ok200(await W("ed", "dailyEntryPaste", { day: D, rows: many(200) })).added, 200, "200줄");
  eq(await day(D), [[50, 21, 8, 79], [100, 0, 0, 100], [100, 0, 0, 100], [50, 21, 8, 79], 0, 0, 0, 0], "들어온 100 · 나간 100");
  eq((await dayView(D)).rows.map((r: J) => r.student_name), many(200).map((r) => r.student_name), "붙인 차례 그대로");
  eq(fee((await month(D)).report)[2], [0, 0, 0, 0], "수강료 차이 0");
  const bad = ok200(await W("ed", "dailyEntryPaste", { day: "2026-07-07", rows: [row("new", "regular", "가상좋음"), row("new", null, "가상유형없음"), row("diag", "regular", "가상진단유형"), row("new", "regular", "", {}), row("pre", "regular", "가상가등록금액", { amount: 5 })] }));
  eq([bad.added, [...new Set(bad.errors.map((e: J) => e.row))], (await dayView("2026-07-07")).rows.length], [0, [2, 3, 4, 5], 0], "틀린 줄 번호 넷 · 0줄");
  await sql`update daily.entries set deleted_at = now(), ver = ver + 1 where day = ${D}`; // 200줄 치우기(시험 자료)
});

step("지출", async () => {
  const D = "2026-08-03", sum = async () => [(await dayView(D)).report.expense, (await week(D)).report.expense, (await month(D)).report.expense];
  const a = await exp(D, 1), b = await exp(D, 25000, { note: "가상 간식" });
  eq(await sum(), [25001, 25001, 25001], "두 줄: 하루 = 주 = 달");
  const put = async (r: J, values: J) => ok200(await W("ed", "dailyExpenseSave", { id: r.id, ver: r.ver, values, from: { day: r.day, method: r.method, amount: r.amount, note: r.note } })).row as J;
  let x = await put(b, { amount: "30,000원" }); eq([x.amount, await sum()], [30000, [30001, 30001, 30001]], "금액 고침(쉼표 · 원)");
  x = await put(x, { note: "" }); eq([x.note, (await sum())[0]], ["", 30001], "내용을 비워도 금액은 그대로");
  x = await put(x, { day: "2026-08-10" }); eq(await sum(), [1, 1, 30001], "다음 주로 옮김: 하루 · 주에서 빠지고 달은 그대로");
  let g = ok200(await W("ed", "dailyExpenseDelete", { id: x.id, ver: x.ver })).row; eq((await sum())[2], 1, "삭제");
  eq((await dayView("2026-08-10")).deleted_expenses.map((r: J) => r.amount), [30000], "'삭제한 줄'에 남음");
  g = ok200(await W("ad", "dailyExpenseRestore", { id: g.id, ver: g.ver })).row; eq((await sum())[2], 30001, "되살리기");
  no(await W("ed", "dailyExpenseSave", { day: D, values: { method: "법인카드", amount: 0 } }), 400); no(await W("ed", "dailyExpenseSave", { day: D, values: { method: "법인카드", amount: 100_000_001 } }), 400);
  no(await W("vw", "dailyExpenseSave", { day: D, values: { method: "법인카드", amount: 5 } }), 403);
  eq((await sum())[2], 30001, "0원 · 한도 넘음 · 열람 권한은 안 들어감");
  eq((await month(D)).days.map((r: J) => [r.day, r.expense, r.cur.total]), [[D, 1, 79], ["2026-08-10", 30000, 79]], "날짜별(비용만 있는 날도 보임 · 학생수는 그대로)");
  for (const r of [a, g]) ok200(await W("ed", "dailyExpenseDelete", { id: r.id, ver: r.ver }));
});

step("가등록", async () => {
  const wait = async () => (await dayView("2026-09-01")).pending.rows.map((r: J) => r.student_name);
  eq(await wait(), [], "이미 등록으로 바꾼 가등록은 대기에 없음");
  let p = await add("ed", "2026-09-07", row("pre", "separate", "가상대기", { school_name: "가상갑중", grade: 1, class_name: "가상C반" }));
  eq([await wait(), await day("2026-09-07")], [["가상대기"], [[50, 21, 8, 79], [0, 0, 0, 0], [0, 0, 0, 0], [50, 21, 8, 79], 0, 0, 1, 0]], "대기 하나 · 학생수는 그대로");
  p = ok200(await W("ed", "dailyPreClose", { id: p.id, ver: p.ver })).row;
  eq([await wait(), (await day("2026-09-07"))[6]], [[], 1], "[오지 않음]: 대기에서 빠지고 가등록 수는 그대로");
  eq(no(await W("ed", "dailyPreConvert", { id: p.id, ver: p.ver, day: "2026-09-08" }), 409).code, "pre_closed", "오지 않음은 등록으로 못 바꿈");
  p = ok200(await W("ad", "dailyPreReopen", { id: p.id, ver: p.ver })).row; eq(await wait(), ["가상대기"], "[되돌리기](관리)");
  no(await W("ed", "dailyPreConvert", { id: p.id, ver: p.ver, day: "2026-09-06" }), 400);
  const v = ok200(await W("ed", "dailyPreConvert", { id: p.id, ver: p.ver, day: "2026-09-07" })).row;
  eq([v.type, v.course, v.student_name, v.school_name, v.grade, v.class_name, v.amount], ["new", "separate", "가상대기", "가상갑중", 1, "가상C반", null], "같은 날 등록: 적은 것이 옮겨짐");
  eq(await day("2026-09-07"), [[50, 21, 8, 79], [0, 0, 1, 1], [0, 0, 0, 0], [50, 21, 9, 80], 0, 0, 1, 0], "가등록 하나 · 신규 하나");
  eq(no(await W("ed", "dailyEntryDelete", { id: p.id, ver: p.ver }), 409).code, "linked", "이어진 가등록은 먼저 못 지움");
  await del(v); eq([await wait(), (await month("2026-09-07")).report.cur.total], [["가상대기"], 79], "등록 줄을 지우면 다시 대기");
  await del((await dayView("2026-09-07")).rows[0]); eq([await wait(), (await day("2026-09-07"))[6]], [[], 0], "가등록 줄까지 지움");
});

step("바뀐 내역", async () => {
  const D = "2026-10-05", log = async (b: J, who = "vw") => ok200(await W(who, "dailyLog", b));
  let r = await add("ed", D, row("new", "regular", "가상내역", { amount: 5000 })); r = await edit(r, { type: "quit", amount: 6000 }, "ed2"); r = await del(r); r = ok200(await W("ad", "dailyEntryRestore", { id: r.id, ver: r.ver })).row;
  const e = await exp(D, 700); ok200(await W("ed", "dailyExpenseDelete", { id: e.id, ver: e.ver }));
  const l = await log({ day: D });
  eq(l.rows.map((x: J) => [x.target_ko, x.kind_ko, x.field_ko, x.by_name]), [["비용", "삭제", "", "가상ed"], ["비용", "넣음", "", "가상ed"], ["줄", "되살림", "", "가상ad"], ["줄", "삭제", "", "가상ed"], ["줄", "고침", "금액", "가상ed2"], ["줄", "고침", "구분", "가상ed2"], ["줄", "넣음", "", "가상ed"]], "한 일 일곱이 새것부터 · 누가");
  eq(l.rows.filter((x: J) => x.kind === "edit").map((x: J) => [x.before_ko ?? x.before, x.after_ko ?? x.after]), [[5000, 6000], ["신규", "퇴원"]], "앞 값 → 뒤 값");
  eq([(await log({ month: "2026-10" })).rows.length, (await log({ day: "2026-10-06" })).rows.length], [7, 0], "그 달 = 일곱 · 다음 날 = 없음");
  const ids: number[] = []; let before: number | null = null, turns = 0;
  do { const x: J = await log({ day: D, limit: 3, ...(before ? { before } : {}) }); ids.push(...x.rows.map((y: J) => y.id)); before = x.next; turns++; } while (before);
  eq([turns, ids], [3, l.rows.map((x: J) => x.id)], "셋씩 넘겨 봐도 빠지거나 겹치지 않음");
  eq(JSON.stringify((await log({ day: D }, "owner")).rows.map((x: J) => x.id)), JSON.stringify(l.rows.map((x: J) => x.id)), "원장도 같은 목록");
  await del(r);
});

step("학생수 기준값", async () => {
  const get = async () => ok200(await W("ad", "dailySettingsGet")), put = async (b: J) => ok200(await W("ad", "dailyBaselineSave", b));
  const mar = async () => (await month("2026-03-10")).report as J;
  await put({ day: "2026-03-20", regular: 60, special: 20, separate: 8, memo: "가상 다시 셈" });
  eq([c4((await dayView("2026-03-19")).report.cur), c4((await dayView("2026-03-20")).report.cur), c4((await dayView("2026-03-20")).report.adjust)], [[50, 20, 8, 78], [60, 20, 8, 88], [10, 0, 0, 10]], "3/20 맞춤: 앞 날은 그대로 · 그날부터 88");
  eq([c4((await mar()).cur), c4((await mar()).adjust), c4((await month("2026-04-10")).report.cur)], [[61, 20, 8, 89], [10, 0, 0, 10], [60, 21, 8, 89]], "3월 끝 · 4월 끝도 열이 늘어남");
  let b = (await get()).baselines.find((x: J) => x.day === "2026-03-20");
  // 줄이 있는 날(3/16: 별도 +1 · 특강 −1)로 옮김: 기준값은 그날 '끝'이므로 그날 줄은 기준값에 들어 있는 것으로 봄
  await put({ id: b.id, ver: b.ver, day: "2026-03-16", regular: 60, special: 20, separate: 8, memo: b.memo });
  eq([c4((await dayView("2026-03-16")).report.prev), c4((await dayView("2026-03-16")).report.cur), c4((await dayView("2026-03-16")).report.adjust)], [[50, 21, 7, 78], [60, 20, 8, 88], [10, 0, 0, 10]], "줄이 있는 날의 맞춤: 전일 + 변화 + 보정 = 그날 끝");
  eq((await month("2026-03-10")).days.filter((x: J) => x.baseline).map((x: J) => x.day), ["2026-03-16"], "월별 표의 '맞춤' 표시");
  b = (await get()).baselines.find((x: J) => x.day === "2026-03-16");
  no(await W("ed", "dailyBaselineDelete", { id: b.id, ver: b.ver }), 403); ok200(await W("ad", "dailyBaselineDelete", { id: b.id, ver: b.ver }));
  eq(rep(await mar()), MAR, "보정을 지우면 처음 숫자로");
  const f = (await get()).baselines[0]; eq([f.first, no(await W("ad", "dailyBaselineDelete", { id: f.id, ver: f.ver }), 409).code], [true, "first_baseline"], "시작 기준값은 못 지움");
  const v = await dayView("2026-02-28"); eq([v.report.prev, c4(v.report.cur), v.before_start], [null, [50, 20, 8, 78], true], "시작 기준값 날: 전일은 빔");
  eq([(await dayView("2026-02-27")).report.cur, (await month("2026-02-10")).report.prev, c4((await month("2026-02-10")).report.cur)], [null, null, [50, 20, 8, 78]], "그 앞 날은 빔 · 2월 끝은 있음");
});

step("설정", async () => {
  const get = async () => ok200(await W("ad", "dailySettingsGet")).settings as J, put = async (b: J) => ok200(await W("ad", "dailySettingsSave", { ver: (await get()).ver, ...b }));
  const D = "2026-11-02"; const old = await add("ed", D, row("diag", null, "가상옛진단"));
  await put({ diag_fee: "25,000" });
  eq([(await get()).diag_fee, (await dayView(D)).report.diagFee, (await month("2026-03-10")).report.diagFee], [25000, 20000, 20000], "기본 진단비를 올려도 이미 넣은 줄은 그대로");
  await add("ed", D, row("diag", null, "가상새진단")); ok200(await W("ed", "dailyEntryPaste", { day: D, rows: [row("diag", null, "가상붙인진단"), row("diag", null, "가상무료", { amount: 0 })] }));
  eq([(await dayView(D)).report.diag, (await dayView(D)).report.diagFee], [4, 20000 + 25000 + 25000 + 0], "새 줄 · 붙인 빈칸은 새 금액 · 0은 무료");
  const e2 = await edit(old, { memo: "가상" }); eq(e2.amount, 20000, "옛 진단 줄의 기록만 고쳐도 금액은 그대로");
  const x = await exp(D, 500);
  await put({ expense_methods: ["가상현금", "가상카드"] });
  eq((await dayView(D)).settings.expense_methods, ["가상현금", "가상카드"], "비용 구분 목록 · 차례");
  const y = ok200(await W("ed", "dailyExpenseSave", { id: x.id, ver: x.ver, values: { amount: 600 }, from: { day: D, method: "법인카드", amount: 500, note: "" } })).row;
  eq([y.method, y.amount, (await month(D)).report.expense], ["법인카드", 600, 600], "목록에서 뺀 구분의 옛 줄: 이름은 남고 금액은 고쳐짐");
  no(await W("ed", "dailyExpenseSave", { day: D, values: { method: "법인카드", amount: 5 } }), 400);
  await exp(D, 400, { method: "가상카드" }); eq((await month(D)).report.expense, 1000, "새 줄은 새 구분으로만");
  const help = `가상 안내 첫 줄\n둘째 줄 ${"가".repeat(980)}`; await put({ type_help: help });
  eq((await dayView(D, "ed")).settings.type_help, help, "유형 안내 글(여러 줄 그대로) · 입력 권한 화면에도 보임");
  for (const b of [{ diag_fee: 1_000_001 }, { diag_fee: -1 }, { expense_methods: [] }, { expense_methods: ["가", "가"] }, { type_help: "가".repeat(1001) }]) no(await W("ad", "dailySettingsSave", { ver: (await get()).ver, ...b }), 400);
  const s = await get(); eq([s.diag_fee, s.expense_methods, s.type_help], [25000, ["가상현금", "가상카드"], help], "틀린 설정 다섯은 하나도 안 들어감");
  eq(ok200(await W("owner", "dailySettingsSave", { ver: s.ver - 1, diag_fee: 1 })).conflict, true, "옛 판으로 저장하면 묻기");
  eq((await get()).diag_fee, 25000, "그대로");
  for (const who of ["vw", "ed"]) { no(await W(who, "dailySettingsSave", { ver: s.ver, diag_fee: 1 }), 403); no(await W(who, "dailySettingsGet"), 403); }
  eq(ok200(await W("ad", "dailyLog", { setup: true })).rows.filter((r: J) => r.target === "settings").map((r: J) => r.field_ko), ["유형 안내 글", "비용 구분 목록", "진단비 기본 금액"], "설정의 바뀐 내역 셋");
});

step("달 마감", async () => {
  const can = async (d: string, who: string) => { const c = (await dayView(d, who)).can; return [c.edit, c.admin]; };
  eq([await can("2026-03-02", "vw"), await can("2026-03-02", "ed"), await can("2026-03-02", "ad"), await can("2026-03-02", "owner")], [[false, false], [true, false], [true, true], [true, true]], "열린 달: 역할마다 할 수 있는 것");
  for (const m of ["2026-04", "2026-03"]) ok200(await W("ad", "dailyMonthClose", { month: m }));
  eq([await can("2026-03-02", "vw"), await can("2026-03-02", "ed"), await can("2026-03-02", "ad"), await can("2026-03-02", "owner")], [[false, false], [false, false], [false, true], [false, true]], "마감한 달: 관리 · 원장도 바로는 못 고침");
  eq(ok200(await W("ad", "dailySettingsGet")).closed.map((x: J) => [x.month, x.closed_by_name]), [["2026-04-01", "가상ad"], ["2026-03-01", "가상ad"]], "마감한 달 목록(새 달부터) · 누가");
  eq(rep((await month("2026-03-10")).report), MAR, "마감해도 숫자는 같음");
  ok200(await W("ad", "dailyMonthOpen", { month: "2026-03" }));
  eq(no(await W("ed", "dailyEntrySave", { id: S.in1.id, ver: S.in1.ver, values: { type: "quit" }, from: fromOf(S.in1) }), 409).code, "later_closed", "3월만 풀면 4월이 마감이라 학생수는 못 바꿈");
  S.in1 = await edit(S.in1, { amount: 330000 });
  eq(fee((await month("2026-03-10")).report)[0], [640000, 200000, 120000, 960000], "수강료는 고쳐짐");
  ok200(await W("ad", "dailyMonthOpen", { month: "2026-04" })); S.in1 = await edit(S.in1, { type: "quit" });
  eq([c4((await month("2026-03-10")).report.cur), c4((await month("2026-04-10")).report.cur)], [[49, 20, 8, 77], [48, 21, 8, 77]], "4월까지 풀고 신규 → 퇴원: 3월 · 4월 끝이 둘씩 줄어듦");
  for (const m of ["2026-03", "2026-04"]) ok200(await W("owner", "dailyMonthClose", { month: m }));
  eq([(await month("2026-03-10")).closed, (await month("2026-04-10")).reopened_months, (await month("2026-04-10")).report.prev.total], [true, [], 77], "다시 마감: 고친 숫자로 · 풀어 둔 달 없음");
  no(await W("ad", "dailyMonthClose", { month: "2100-01" }), 400); eq(no(await W("ad", "dailyMonthOpen", { month: "2026-05" }), 409).code, "not_closed", "마감하지 않은 달");
});

step("입력 도움", async () => {
  const D = "2026-12-01"; await sql`update daily.entries set deleted_at = now() where deleted_at is null and day >= '2026-05-01'`;
  for (const [n, c, a] of [["가상도움가", "가상가반", 111000], ["가상도움가", "가상가반", 111000], ["가상도움나", "가상나반", 222000]] as [string, string, number][]) await add("ed", D, row("new", "regular", n, { class_name: c, amount: a }));
  const h = ok200(await W("ed", "dailyHelp", { q: "가상도움" }));
  eq(h.past.map((x: J) => [x.student_name, x.class_name, x.n]), [["가상도움가", "가상가반", 2], ["가상도움나", "가상나반", 1]], "전에 적은 이름: 많이 적은 차례");
  eq(ok200(await W("ed", "dailyHelp", { class_q: "가상가" })).classes, [{ class_name: "가상가반", n: 2 }], "학급 후보");
  eq(h.amounts.slice(0, 1), [111000], "자주 쓴 금액 맨 앞");
  eq(h.amounts.includes(20000), false, "진단비는 수강료 후보에 안 섞임");
});

Deno.test({ name: "정리", ...opts, fn: async () => {
  console.log(`손으로 센 값과 견준 수: ${Object.entries(N).map(([k, v]) => `${k} ${v}`).join(" · ")} = ${Object.values(N).reduce((a, b) => a + b, 0)}`);
  await closeAll();
}});
