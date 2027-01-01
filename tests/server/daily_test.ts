// 일일보고서 서버 동작 시험(조각 D-2) — 화면 없이 직접 부른다. 가상 자료만(가상학생·가상중).
// 차례: 기준값 없는 보기 → 시작 기준값 + 손으로 센 작은 예 → 입력 막기 → 명부 잇기·입력 도움 → 버전 충돌 → 지난 날 고침 → 달 마감 →
//       가등록 → 붙여넣기 → 지우기·되살리기와 숫자 → 기준값 보정 → 다른 작업공간 줄 → 개인정보 → 계산 대조·속도.
// 권한 표는 daily_access_test.ts, 같은 순간 저장은 daily_race_test.ts.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { DailyCalc } from "../../supabase/functions/api/lib/daily_calc.ts";
import { todayKst as kst } from "../../supabase/functions/api/lib/daily_data.ts";
import { add, addDays, closeAll, dayView, type J, no, ok200, opts, rng, row, setupAccounts, sql, todayKst, W, WS } from "./daily_world.ts";

const errLines: string[] = [];
const origErr = console.error;
console.error = (...a: unknown[]) => { errLines.push(a.map(String).join(" ")); origErr(...a); };
const refused: string[] = []; // 거절 응답 글(개인정보 검사용)
const bad = (r: { status: number; json: J }, status: number, m = "") => { refused.push(String(r.json.error ?? "")); return no(r, status, m); };
const S: J = {};
const C = (regular: number, special: number, separate: number) => ({ regular, special, separate, total: regular + special + separate });
const count = async () => (await sql`select count(*)::int as n from daily.entries`)[0].n as number;
/** 달 보기에서 화면에 보이는 숫자·표(보고·날마다·줄과 비용의 보이는 칸·구분별 수) — 마감한 달이 그대로인지 견줌 */
const monthTable = async (day: string) => {
  const m = ok200(await W("vw", "dailyMonth", { day }));
  return { report: m.report, days: m.days, counts: m.group_counts, closed: m.closed,
    rows: m.rows.map((e: J) => [e.day, e.type, e.course, e.student_name, e.school_name, e.grade, e.class_name, e.amount, e.memo]),
    exps: m.expenses.map((x: J) => [x.day, x.method, x.amount, x.note]) };
};

/** DB 의 모든 자료로 계산기를 따로 만들어 서버 보고와 견줌 */
async function calcAll(ws = WS): Promise<DailyCalc> {
  const b = await sql`select day::text as day, regular, special, separate from daily.baselines where workspace_id = ${ws}`;
  const e = await sql`select day::text as day, kind, course, amount, deleted_at is not null as deleted from daily.entries where workspace_id = ${ws}`;
  const x = await sql`select day::text as day, amount, deleted_at is not null as deleted from daily.expenses where workspace_id = ${ws}`;
  return new DailyCalc(b as unknown as never[], e as unknown as never[], x as unknown as never[]);
}

Deno.test({ name: "준비: 계정·영역 켜기·명부 학생(이 작업공간 둘, 다른 작업공간 하나)", ...opts, fn: async () => {
  await setupAccounts();
  const [a] = await sql`insert into people.students (workspace_id, name, school_name, entry_year, student_phone) values (${WS}, '가상명부학생', '가상중', 2024, '010-0000-0000') returning id::text as id`;
  const [b] = await sql`insert into people.students (workspace_id, name, school_name) values ('weiz', '가상명부학생', '가상중') returning id::text as id`;
  S.stu = a.id; S.stuOther = b.id;
}});

Deno.test({ name: "기준값 없는 상태: 학생수는 비고(needs_start) 변화는 셈", ...opts, fn: async () => {
  let d = await dayView("2025-03-03");
  ok(d.needs_start && d.report.prev === null && d.report.cur === null);
  S.r01 = await add("ed", "2025-03-03", row("new", "regular", "가상학생01"));
  d = await dayView("2025-03-03");
  deepStrictEqual([d.report.inc, d.report.cur, d.needs_start], [C(1, 0, 0), null, true]);
}});

Deno.test({ name: "시작 기준값 + 손으로 센 작은 예(6줄) = 서버 보고 = 따로 만든 계산기", ...opts, fn: async () => {
  ok200(await W("ad", "dailyBaselineSave", { day: "2025-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }));
  S.r02 = await add("ed", "2025-03-03", row("re", "regular", "가상학생02", { amount: "250,000" }));
  S.r03 = await add("ed", "2025-03-03", row("quit", "special", "가상학생03"));
  S.r04 = await add("ed", "2025-03-03", row("pause", "separate", "가상학생04"));
  S.r05 = await add("ed", "2025-03-03", row("diag", null, "가상학생05"));
  S.r06 = await add("ed", "2025-03-03", row("pre", "regular", "가상학생06"));
  deepStrictEqual([S.r05.amount, S.r02.amount], [20000, 250000], "진단비 기본 금액·쉼표 금액");
  const d = await dayView("2025-03-03");
  const r = d.report;
  deepStrictEqual([r.prev, r.inc, r.dec, r.change, r.cur], [C(100, 10, 5), C(2, 0, 0), C(0, 1, 1), C(2, -1, -1), C(102, 9, 4)]);
  deepStrictEqual([r.diag, r.diagFee, r.pre, r.feeIn, r.feeOut], [1, 20000, 1, C(550000, 0, 0), C(0, 300000, 300000)]);
  deepStrictEqual(r, (await calcAll()).day("2025-03-03"));
  deepStrictEqual([d.needs_start, d.start, d.rows.length, d.pending.rows.length], [false, "2025-03-01", 6, 1]);
  const z = await add("ed", "2025-03-04", row("diag", null, "가상학생07", { amount: 0 }));
  deepStrictEqual(z.amount, 0, "무료 진단 0원은 0 그대로");
}});

Deno.test({ name: "입력 막기: 쉬운 말로 거절하고 아무것도 넣지 않음", ...opts, fn: async () => {
  const n0 = await count();
  const tomorrow = addDays(todayKst(), 1);
  const cases: [string, J, RegExp][] = [
    ["진단에 유형", { day: "2025-03-05", values: row("diag", "regular", "가상학생08") }, /진단은 유형을 고르지 않습니다/],
    ["유형 없는 신규", { day: "2025-03-05", values: row("new", null, "가상학생08") }, /유형\(정규·특강·별도\)/],
    ["가등록에 금액", { day: "2025-03-05", values: row("pre", "regular", "가상학생08", { amount: 1000 }) }, /가등록에는 금액/],
    ["앞날", { day: tomorrow, values: row("new", "regular", "가상학생08") }, /앞날/],
    ["없는 날짜 2/30", { day: "2025-02-30", values: row("new", "regular", "가상학생08") }, /없는 날짜/],
    ["이름 공백만", { day: "2025-03-05", values: row("new", "regular", "   ") }, /학생 이름을 넣으세요/],
    ["학년 7", { day: "2025-03-05", values: row("new", "regular", "가상학생08", { grade: 7 }) }, /학년은 1~6/],
    ["금액 음수", { day: "2025-03-05", values: row("new", "regular", "가상학생08", { amount: -1 }) }, /숫자/],
    ["금액 넘침", { day: "2025-03-05", values: row("new", "regular", "가상학생08", { amount: 10000001 }) }, /10,000,000원까지/],
    ["모르는 구분", { day: "2025-03-05", values: row("move", "regular", "가상학생08") }, /구분을 고르세요/],
    ["모르는 칸", { day: "2025-03-05", values: { ...row("new", "regular", "가상학생08"), kind: "in" } }, /모르는 칸/],
    ["이름 41자", { day: "2025-03-05", values: row("new", "regular", "가".repeat(41)) }, /40자까지/],
  ];
  for (const [what, b, re] of cases) {
    const j = bad(await W("ed", "dailyEntrySave", b), 400, what);
    ok(re.test(j.error), `${what}: ${j.error}`);
    ok(!/entries_|check|constraint|insert|select/i.test(j.error), `${what}: 내부 이름이 보임 ${j.error}`);
  }
  const e1 = bad(await W("ed", "dailyExpenseSave", { day: "2025-03-05", values: { method: "가상현금", amount: 1000 } }), 400);
  ok(/설정의 목록/.test(e1.error), e1.error);
  bad(await W("ed", "dailyExpenseSave", { day: "2025-03-05", values: { method: "법인카드", amount: 0 } }), 400, "비용 0원");
  bad(await W("ed", "dailyExpenseSave", { day: tomorrow, values: { method: "법인카드", amount: 1000 } }), 400, "비용 앞날");
  deepStrictEqual(await count(), n0);
  const tr = await add("ed", "2025-03-05", row("new", "regular", "  가상학생40 ", { school_name: " 가상중 ", class_name: " 가상반B  ", memo: " 가상기록 " }));
  deepStrictEqual([tr.student_name, tr.school_name, tr.class_name, tr.memo], ["가상학생40", "가상중", "가상반B", "가상기록"], "앞뒤 공백을 다듬어 저장(검수 #8)");
  ok200(await W("ed", "dailyEntryDelete", { id: tr.id, ver: tr.ver }));
  S.x1 = ok200(await W("ed", "dailyExpenseSave", { day: "2025-03-05", values: { method: "법인카드", amount: "105,000", note: "가상 사무용품" } })).row;
  deepStrictEqual(S.x1.amount, 105000);
}});

Deno.test({ name: "명부 잇기(이 작업공간만, 진단·가등록은 안 함) · 입력 도움(명부·전에 적은 이름·학급·금액)", ...opts, fn: async () => {
  const a = await add("ed", "2025-03-05", row("new", "special", "가상명부학생", { student_id: S.stu }));
  deepStrictEqual(a.student_id, S.stu);
  ok(/명부에 없는/.test(bad(await W("ed", "dailyEntrySave", { day: "2025-03-05", values: row("new", "special", "가상명부학생", { student_id: S.stuOther }) }), 400).error), "다른 작업공간 학생");
  ok(/잇지 않습니다/.test(bad(await W("ed", "dailyEntrySave", { day: "2025-03-05", values: row("diag", null, "가상명부학생", { student_id: S.stu }) }), 400).error), "진단 잇기");
  const h = ok200(await W("ed", "dailyHelp", { q: "가상명부" }));
  deepStrictEqual(h.students.map((s: J) => s.id), [S.stu], "명부 후보는 이 작업공간 학생만");
  ok(!("student_phone" in h.students[0]), "연락처는 보내지 않음");
  ok(h.past.some((p: J) => p.student_name === "가상명부학생" && p.school_name === "가상중"));
  ok(h.classes.some((c: J) => c.class_name === "9A(1)화") && h.amounts.includes(300000));
  ok200(await W("ed", "dailyHelp", { q: "%" }));
  deepStrictEqual(ok200(await W("ed", "dailyHelp", { q: "%" })).students, [], "% 는 글자 그대로");
  bad(await W("vw", "dailyHelp", { q: "가" }), 403, "열람은 입력 도움 못 씀");
}});

Deno.test({ name: "버전 충돌: 두 분이 같은 줄을 고치면 뒤 분은 conflict + 서버 값, 덮어쓰지 않음", ...opts, fn: async () => {
  const r = S.r02;
  ok200(await W("ed", "dailyEntrySave", { id: r.id, ver: r.ver, values: { memo: "가상 먼저" } }));
  const j = ok200(await W("ed2", "dailyEntrySave", { id: r.id, ver: r.ver, values: { memo: "가상 나중" } }));
  ok(j.conflict === true && j.row.memo === "가상 먼저" && j.row.ver === r.ver + 1, JSON.stringify(j));
  deepStrictEqual((await sql`select memo from daily.entries where id = ${r.id}`)[0].memo, "가상 먼저");
  S.r02 = j.row;
}});

Deno.test({ name: "지난 날 고침: 3월 줄 하나를 고치면 뒤 날·주·달 숫자가 바뀌고 바뀐 내역 1줄", ...opts, fn: async () => {
  await add("ed", "2025-04-10", row("new", "special", "가상학생09"));
  const view = async () => [(await dayView("2025-04-10")).report, ok200(await W("vw", "dailyWeek", { day: "2025-04-10" })).report, ok200(await W("vw", "dailyMonth", { day: "2025-04-10" })).report];
  const before = await view();
  const log0 = ok200(await W("vw", "dailyLog", { day: "2025-03-03" })).rows.length;
  const cur = (await dayView("2025-03-03")).rows.find((x: J) => x.id === S.r01.id);
  ok200(await W("ed", "dailyEntrySave", { id: cur.id, ver: cur.ver, values: { type: "quit" } }));
  const after = await view();
  for (const [i, k] of [[0, "prev"], [0, "cur"], [1, "prev"], [1, "cur"], [2, "prev"], [2, "cur"]] as [number, string][]) {
    deepStrictEqual(after[i][k].regular, before[i][k].regular - 2, `${i} ${k}`);
  }
  const log1 = ok200(await W("vw", "dailyLog", { day: "2025-03-03" })).rows;
  deepStrictEqual(log1.length, log0 + 1);
  deepStrictEqual([log1[0].field, log1[0].before, log1[0].after, log1[0].kind, log1[0].by_name, log1[0].label], ["type", "new", "quit", "edit", "가상ed", "가상학생01"]);
  ok(!JSON.stringify(log1).includes("@test.kr"), "바뀐 내역에 이메일 없음");
  deepStrictEqual(after[2], (await calcAll()).month("2025-04-10").report);
}});

Deno.test({ name: "달 마감: 입력자·관리자 모두 그 달 쓰기 거절(줄·비용·기준값·가등록) → 마감 풀기 → 허용", ...opts, fn: async () => {
  const pre = await add("ed", "2025-03-05", row("pre", "special", "가상학생10"));
  const del = await add("ed", "2025-03-06", row("new", "regular", "가상학생11"));
  const delD = ok200(await W("ed", "dailyEntryDelete", { id: del.id, ver: del.ver })).row;
  const apr = await add("ed", "2025-04-02", row("new", "regular", "가상학생12"));
  ok200(await W("ad", "dailyMonthClose", { month: "2025-03" }));
  const d = await dayView("2025-03-10", "ed");
  ok(d.closed && !d.can.edit, "마감 표시·고칠 수 없음");
  const cur = (await dayView("2025-03-03")).rows[0];
  const tries: [string, string, J][] = [
    ["ed", "dailyEntrySave", { day: "2025-03-10", values: row("new", "regular", "가상학생13") }],
    ["ad", "dailyEntrySave", { day: "2025-03-10", values: row("new", "regular", "가상학생13") }],
    ["ed", "dailyEntrySave", { id: cur.id, ver: cur.ver, values: { memo: "가상" } }],
    ["ad", "dailyEntrySave", { id: apr.id, ver: apr.ver, values: { day: "2025-03-31" } }],
    ["ed", "dailyEntryDelete", { id: cur.id, ver: cur.ver }],
    ["ed", "dailyEntryRestore", { id: delD.id, ver: delD.ver }],
    ["ed", "dailyEntryPaste", { day: "2025-03-10", rows: [row("new", "regular", "가상학생13")] }],
    ["ed", "dailyExpenseSave", { day: "2025-03-10", values: { method: "법인카드", amount: 1000 } }],
    ["ed", "dailyExpenseDelete", { id: S.x1.id, ver: S.x1.ver }],
    ["ad", "dailyBaselineSave", { day: "2025-03-20", regular: 1, special: 1, separate: 1 }],
    ["ed", "dailyPreConvert", { id: pre.id, ver: pre.ver, day: "2025-03-06" }],
  ];
  const n0 = await count();
  const M0 = await monthTable("2025-03-10");
  for (const [who, a, b] of tries) deepStrictEqual(bad(await W(who, a, b), 409, `${who} ${a}`).code, "month_closed", `${who} ${a}`);
  deepStrictEqual(await count(), n0);
  // 가등록 '오지 않음'·되돌리기는 마감한 달이어도 됨 — 학생수·표를 바꾸지 않는 표시(12-15 확인 검수 중간 1). 마감한 3월의 숫자·표는 그대로
  const pc = ok200(await W("ed", "dailyPreClose", { id: pre.id, ver: pre.ver }), "마감한 달 가등록 오지 않음").row;
  ok(pc.pre_closed && !(await dayView("2025-03-10", "ed")).pending.rows.some((x: J) => x.id === pre.id), "등록 대기에서 빠짐");
  deepStrictEqual(await monthTable("2025-03-10"), M0, "오지 않음 뒤 3월 숫자·표 그대로");
  const pr = ok200(await W("ed", "dailyPreReopen", { id: pre.id, ver: pc.ver }), "마감한 달 가등록 되돌리기").row;
  ok(!pr.pre_closed);
  deepStrictEqual(await monthTable("2025-03-10"), M0, "되돌리기 뒤 3월 숫자·표 그대로");
  ok((await dayView("2025-03-10", "ed")).can.pre, "마감한 달을 보는 중에도 '오지 않음'은 켜짐(can.pre)");
  // 가등록은 3월, 등록한 날은 4월(열린 달) → 됨: 새 줄이 들어갈 날의 달만 본다
  ok200(await W("ed", "dailyPreConvert", { id: pre.id, ver: pr.ver, day: "2025-04-03" }));
  bad(await W("ad", "dailyMonthClose", { month: "2025-03" }), 409, "이미 마감");
  bad(await W("ad", "dailyMonthClose", { month: addDays(todayKst(), 40).slice(0, 7) }), 400, "아직 오지 않은 달");
  ok(ok200(await W("ad", "dailySettingsGet")).closed.some((c: J) => c.month === "2025-03-01"));
  ok200(await W("ad", "dailyMonthOpen", { month: "2025-03-01" }));
  bad(await W("ad", "dailyMonthOpen", { month: "2025-03" }), 409, "마감하지 않은 달");
  ok200(await W("ed", "dailyEntrySave", { day: "2025-03-10", values: row("new", "regular", "가상학생13") }));
  ok200(await W("ed", "dailyEntryRestore", { id: delD.id, ver: delD.ver }));
  const o = await dayView("2025-03-10", "ed");
  ok(!o.closed && o.reopened, "마감을 푼 달 — 일별 reopened");
  ok(ok200(await W("vw", "dailyMonth", { day: "2025-03-10" })).reopened, "월별 reopened");
  ok(!(await dayView("2025-02-10", "ed")).reopened, "마감한 적 없는 달은 reopened 아님");
  // 작업공간에서 풀어 둔 달 모두는 어느 날·주·달을 보든 같이 옴(#147 두 번째 확인 검수 낮음 1)
  deepStrictEqual((await dayView("2025-02-10", "ed")).reopened_months, ["2025-03-01"], "다른 달 일별에도");
  deepStrictEqual(ok200(await W("vw", "dailyWeek", { day: "2025-01-15" })).reopened_months, ["2025-03-01"], "주별에도");
  deepStrictEqual(ok200(await W("vw", "dailyMonth", { day: "2025-05-10" })).reopened_months, ["2025-03-01"], "다른 달 월별에도");
  const lg = ok200(await W("vw", "dailyLog", { month: "2025-03" })).rows;
  ok(lg.some((x: J) => x.target === "close" && x.kind === "close") && lg.some((x: J) => x.target === "close" && x.kind === "open"));
}});

Deno.test({ name: "뒤 달 마감(PR #147 검수 중간 1 · 12-15 확인 검수 중간 1): 앞 날짜의 학생수를 바꾸는 쓰기만 409 later_closed, 숫자를 바꾸지 않는 쓰기는 됨 — 마감한 달 숫자·표 그대로 → 풀기 → 앞 달 고침 → 다시 마감", ...opts, fn: async () => {
  const apr = async () => ok200(await W("vw", "dailyMonth", { day: "2025-04-10" })).report;
  const Abase = await apr();
  // 3월에 학생수에 드는 줄 하나·진단 줄 하나·가등록 줄 하나(4월을 마감하기 전에)
  const inRow = await add("ed", "2025-03-21", row("new", "regular", "가상학생42"));
  const dgRow = await add("ed", "2025-03-21", row("diag", null, "가상학생43"));
  const pqRow = await add("ed", "2025-03-21", row("pre", "special", "가상학생44"));
  const A0 = await apr();
  ok200(await W("ad", "dailyMonthClose", { month: "2025-04" }));
  const T0 = await monthTable("2025-04-10");
  const msg = "2025년 4월이 마감돼 있어 그 앞 날짜의 학생수는 바꿀 수 없습니다(신규·재등록·퇴원·휴원 줄과 기준값). [월별 보고]나 [일일보고 설정]에서 2025년 4월 마감을 먼저 푸세요(일일보고 관리 권한).";
  const d = await dayView("2025-03-20", "ed");
  ok(!d.closed && d.can.edit && d.can.pre, "3월은 마감이 아니라 고칠 수 있음(학생수를 바꾸는 것만 막힘)");
  deepStrictEqual(d.later_closed, ["2025-04-01"]);
  deepStrictEqual(ok200(await W("vw", "dailyMonth", { day: "2025-03-20" })).later_closed, ["2025-04-01"]);
  deepStrictEqual(ok200(await W("vw", "dailyMonth", { day: "2025-05-20" })).later_closed, [], "뒤 달은 막지 않음");
  const st = ok200(await W("ad", "dailySettingsGet"));
  const first = st.baselines.find((b: J) => b.first);
  ok(first.day < "2025-04-01");
  const mayRow = await add("ed", "2025-05-02", row("new", "regular", "가상학생40")); // 뒤 달(열림)은 됨
  // 학생수를 바꾸는 쓰기 — 모두 막힘
  const tries: [string, string, J][] = [
    ["ed", "dailyEntrySave", { day: "2025-03-20", values: row("new", "regular", "가상학생41") }],
    ["ad", "dailyEntrySave", { day: "2025-03-20", values: row("quit", "regular", "가상학생41") }],
    ["ed", "dailyEntrySave", { id: inRow.id, ver: inRow.ver, values: { type: "quit" } }],
    ["ed", "dailyEntrySave", { id: inRow.id, ver: inRow.ver, values: { course: "special" } }],
    ["ed", "dailyEntrySave", { id: inRow.id, ver: inRow.ver, values: { type: "diag", amount: 20000 } }],
    ["ed", "dailyEntrySave", { id: inRow.id, ver: inRow.ver, values: { day: "2025-05-03" } }],
    ["ed", "dailyEntrySave", { id: dgRow.id, ver: dgRow.ver, values: { type: "new", course: "regular", amount: 1000 } }],
    ["ed", "dailyEntrySave", { id: mayRow.id, ver: mayRow.ver, values: { day: "2025-03-28" } }],
    ["ed", "dailyEntryDelete", { id: inRow.id, ver: inRow.ver }],
    ["ed", "dailyEntryPaste", { day: "2025-03-20", rows: [row("diag", null, "가상학생41"), row("new", "regular", "가상학생41")] }],
    ["ed", "dailyPreConvert", { id: pqRow.id, ver: pqRow.ver, day: "2025-03-22" }],
    ["ad", "dailyBaselineSave", { id: first.id, ver: first.ver, day: first.day, regular: first.regular + 30, special: first.special, separate: first.separate, memo: first.memo }],
    ["ad", "dailyBaselineSave", { day: "2025-03-20", regular: 1, special: 1, separate: 1 }],
  ];
  const n0 = await count();
  for (const [who, a, b] of tries) {
    const j = bad(await W(who, a, b), 409, `${who} ${a}`);
    deepStrictEqual([j.code, j.error], ["later_closed", msg], `${who} ${a}`);
  }
  deepStrictEqual(await count(), n0);
  deepStrictEqual(await monthTable("2025-04-10"), T0, "막힌 쓰기 뒤 마감한 4월 숫자·표 그대로");
  // 학생수를 바꾸지 않는 쓰기 — 됨(비용·진단·가등록·학생 칸·금액·기록·같은 쪽 구분·같은 달 안 날짜 옮김·기준값 까닭·오지 않음)
  let r = inRow;
  for (const v of [{ memo: "가상 기록" }, { amount: 310000 }, { student_name: "가상학생42b", school_name: "가상고", grade: 3, class_name: "가상반B" }, { type: "re" }, { day: "2025-03-22" }]) {
    r = ok200(await W("ed", "dailyEntrySave", { id: r.id, ver: r.ver, values: v }), `학생수 그대로 ${JSON.stringify(v)}`).row;
  }
  const dg2 = ok200(await W("ed", "dailyEntrySave", { id: dgRow.id, ver: dgRow.ver, values: { amount: 0, memo: "무료 진단" } })).row;
  const dg3 = ok200(await W("ed", "dailyEntrySave", { id: dg2.id, ver: dg2.ver, values: { type: "pre", course: "regular" } }), "진단 → 가등록(둘 다 학생수 밖)").row;
  const nd = await add("ed", "2025-03-20", row("diag", null, "가상학생45"));
  const np = await add("ed", "2025-03-20", row("pre", "regular", "가상학생46"));
  const pasted = ok200(await W("ed", "dailyEntryPaste", { day: "2025-03-20", rows: [row("diag", null, "가상학생47"), row("pre", "special", "가상학생48")] }));
  deepStrictEqual(pasted.added, 2);
  const x = ok200(await W("ed", "dailyExpenseSave", { day: "2025-03-20", values: { method: "법인카드", amount: 1000 } })).row;
  const x2 = ok200(await W("ed", "dailyExpenseSave", { id: x.id, ver: x.ver, values: { amount: 2000 } })).row;
  const xd = ok200(await W("ed", "dailyExpenseDelete", { id: x2.id, ver: x2.ver })).row;
  ok200(await W("ed", "dailyExpenseRestore", { id: xd.id, ver: xd.ver }));
  const pc = ok200(await W("ed", "dailyPreClose", { id: pqRow.id, ver: pqRow.ver })).row;
  const pr = ok200(await W("ed", "dailyPreReopen", { id: pqRow.id, ver: pc.ver })).row;
  const ndd = ok200(await W("ed", "dailyEntryDelete", { id: nd.id, ver: nd.ver })).row;
  ok200(await W("ed", "dailyEntryRestore", { id: ndd.id, ver: ndd.ver }), "진단 줄 되살리기");
  const fm = ok200(await W("ad", "dailyBaselineSave", { id: first.id, ver: first.ver, day: first.day, regular: first.regular, special: first.special, separate: first.separate, memo: "가상 까닭" }), "기준값 까닭만")
    .baselines.find((b: J) => b.first);
  deepStrictEqual(await apr(), A0, "마감한 4월 숫자 그대로");
  deepStrictEqual(await monthTable("2025-04-10"), T0, "마감한 4월 표 그대로");
  // 둘 이상이면 모두 적음 · 날짜 옮김은 두 날 사이에 마감한 달이 있을 때만
  ok200(await W("ad", "dailyMonthClose", { month: "2025-05" }));
  deepStrictEqual(bad(await W("ed", "dailyEntrySave", { day: "2025-03-20", values: row("new", "regular", "가상학생41") }), 409).error,
    "2025년 4월·2025년 5월이 마감돼 있어 그 앞 날짜의 학생수는 바꿀 수 없습니다(신규·재등록·퇴원·휴원 줄과 기준값). [월별 보고]나 [일일보고 설정]에서 2025년 4월·2025년 5월 마감을 먼저 푸세요(일일보고 관리 권한).");
  ok200(await W("ad", "dailyMonthOpen", { month: "2025-05" }));
  // 풀기 → 앞 달(시작 기준값) 고침 → 4월 숫자가 그만큼 바뀜 → 다시 마감하면 그대로
  ok200(await W("ad", "dailyMonthOpen", { month: "2025-04" }));
  const f1 = ok200(await W("ad", "dailyBaselineSave", { id: fm.id, ver: fm.ver, day: fm.day, regular: first.regular + 30, special: fm.special, separate: fm.separate, memo: first.memo }))
    .baselines.find((b: J) => b.first);
  ok200(await W("ad", "dailyMonthClose", { month: "2025-04" }));
  const A1 = await apr();
  deepStrictEqual([A1.prev.regular, A1.cur.regular, A1.cur.special], [A0.prev.regular + 30, A0.cur.regular + 30, A0.cur.special]);
  bad(await W("ad", "dailyBaselineSave", { id: f1.id, ver: f1.ver, day: f1.day, regular: first.regular, special: f1.special, separate: f1.separate, memo: f1.memo }), 409);
  deepStrictEqual(await apr(), A1);
  // 되돌려 두기(뒤 시험이 4월·시작 기준값·3월 줄에 기댐)
  ok200(await W("ad", "dailyMonthOpen", { month: "2025-04" }));
  ok200(await W("ad", "dailyBaselineSave", { id: f1.id, ver: f1.ver, day: f1.day, regular: first.regular, special: f1.special, separate: f1.separate, memo: f1.memo }));
  ok200(await W("ed", "dailyEntryDelete", { id: mayRow.id, ver: mayRow.ver }));
  const left = (await dayView("2025-03-20")).rows.concat((await dayView("2025-03-21")).rows, (await dayView("2025-03-22")).rows)
    .filter((e: J) => [r.id, dg3.id, nd.id, np.id, pr.id, ...pasted.ids].includes(e.id));
  for (const e of left) ok200(await W("ed", "dailyEntryDelete", { id: e.id, ver: e.ver }));
  const xs = (await dayView("2025-03-20")).expenses;
  for (const e of xs.filter((e: J) => e.id === x.id)) ok200(await W("ed", "dailyExpenseDelete", { id: e.id, ver: e.ver }));
  deepStrictEqual((await apr()).cur, Abase.cur);
}});

Deno.test({ name: "줄 날짜 옮기기가 기준값을 건너면(#147 두 번째 확인 검수 중간 1): 뒤에 마감한 달이 있으면 409 — 마감한 달 숫자·표 그대로 · 건너지 않으면 같은 달 안 옮김은 됨", ...opts, fn: async () => {
  // 화면에는 줄 날짜 칸이 없지만 서버가 막는다(입력 권한이 서버를 직접 불러도). 7월 = 검수 예의 2월, 8월 = 마감한 3월
  const a = await add("ed", "2025-07-10", row("new", "regular", "가상학생60"));
  const b = await add("ed", "2025-07-25", row("new", "regular", "가상학생61"));
  const c = await add("ed", "2025-06-10", row("new", "regular", "가상학생62"));
  const cur = (await dayView("2025-07-20")).report.cur;
  const base = ok200(await W("ad", "dailyBaselineSave", { day: "2025-07-20", regular: cur.regular, special: cur.special, separate: cur.separate, memo: "가상 보정" }));
  ok200(await W("ad", "dailyMonthClose", { month: "2025-08" }));
  const T0 = await monthTable("2025-08-10");
  const msg = "2025년 8월이 마감돼 있어 그 앞 날짜의 학생수는 바꿀 수 없습니다(신규·재등록·퇴원·휴원 줄과 기준값). [월별 보고]나 [일일보고 설정]에서 2025년 8월 마감을 먼저 푸세요(일일보고 관리 권한).";
  for (const [r, day] of [[a, "2025-07-25"], [b, "2025-07-05"], [c, "2025-07-25"]] as const) {
    const j = bad(await W("ed", "dailyEntrySave", { id: r.id, ver: r.ver, values: { day } }), 409, `${r.day} → ${day}`);
    deepStrictEqual([j.code, j.error], ["later_closed", msg], `${r.day} → ${day}`);
  }
  deepStrictEqual(await monthTable("2025-08-10"), T0, "마감한 8월 숫자·표 그대로");
  // 기준값을 건너지 않는 옮김(같은 달 안, 기준값 앞끼리 · 기준값 날로 옮김 — 옮긴 줄이 기준값에 묻혀 뒤는 그대로) — 됨, 8월 그대로
  const a1 = ok200(await W("ed", "dailyEntrySave", { id: a.id, ver: a.ver, values: { day: "2025-07-20" } }), "기준값 날로").row;
  const a2 = ok200(await W("ed", "dailyEntrySave", { id: a1.id, ver: a1.ver, values: { day: "2025-07-15" } }), "기준값 날에서 앞으로(기준값 앞끼리와 같음)").row;
  const b2 = ok200(await W("ed", "dailyEntrySave", { id: b.id, ver: b.ver, values: { day: "2025-07-28" } }), "기준값 뒤끼리").row;
  deepStrictEqual(await monthTable("2025-08-10"), T0, "건너지 않는 옮김 뒤 8월 그대로");
  // 되돌려 두기
  ok200(await W("ad", "dailyMonthOpen", { month: "2025-08" }));
  const bs = base.baselines.find((x: J) => x.day === "2025-07-20");
  ok200(await W("ad", "dailyBaselineDelete", { id: bs.id, ver: bs.ver }));
  for (const r of [a2, b2, c]) ok200(await W("ed", "dailyEntryDelete", { id: r.id, ver: r.ver }));
}});

Deno.test({ name: "가등록: 등록으로 바꾸기(내용 옮김·이음) → 등록 줄 지우기(다시 대기) → 다시 바꾸기 · 두 번 바꾸기 409 · 오지 않음·되돌리기", ...opts, fn: async () => {
  const p = await add("ed", "2025-04-01", row("pre", "separate", "가상학생20", { grade: 3, class_name: "가상반A", school_name: "가상고" }));
  ok((await dayView("2025-04-05")).pending.rows.some((x: J) => x.id === p.id), "등록 대기에 보임");
  bad(await W("ed", "dailyPreConvert", { id: p.id, ver: p.ver, day: "2025-03-31" }), 400, "가등록한 날보다 앞");
  const c = ok200(await W("ed", "dailyPreConvert", { id: p.id, ver: p.ver, day: "2025-04-05" }));
  deepStrictEqual([c.row.type, c.row.course, c.row.student_name, c.row.school_name, c.row.grade, c.row.class_name, c.row.pre_id, c.row.pre_day, c.row.day],
    ["new", "separate", "가상학생20", "가상고", 3, "가상반A", p.id, "2025-04-01", "2025-04-05"]);
  deepStrictEqual([c.pre.linked_id, c.pre.linked_day], [c.row.id, "2025-04-05"]);
  ok(!(await dayView("2025-04-05")).pending.rows.some((x: J) => x.id === p.id), "등록 대기에서 빠짐");
  deepStrictEqual(bad(await W("ed2", "dailyPreConvert", { id: p.id, ver: p.ver, day: "2025-04-06" }), 409).code, "linked");
  deepStrictEqual(bad(await W("ed", "dailyEntryDelete", { id: p.id, ver: p.ver }), 409).code, "linked", "이어진 가등록은 못 지움");
  deepStrictEqual(bad(await W("ed", "dailyPreClose", { id: p.id, ver: p.ver }), 409).code, "linked");
  deepStrictEqual(bad(await W("ed", "dailyEntrySave", { id: c.row.id, ver: c.row.ver, values: { type: "quit" } }), 409).code, "linked", "바꾼 등록 줄은 신규·재등록만");
  const cd = ok200(await W("ed", "dailyEntryDelete", { id: c.row.id, ver: c.row.ver })).row;
  ok((await dayView("2025-04-05")).pending.rows.some((x: J) => x.id === p.id), "등록 줄을 지우면 다시 등록 대기");
  const c2 = ok200(await W("ed", "dailyPreConvert", { id: p.id, ver: p.ver, day: "2025-04-07" }));
  deepStrictEqual(c2.row.pre_id, p.id);
  ok(/이미 다른 등록 줄과 이어져/.test(bad(await W("ed", "dailyEntryRestore", { id: cd.id, ver: cd.ver }), 409).error), "지운 등록 줄 되살리기 — 살아 있는 등록 줄이 있으면 거절(검수 #1)");
  const q = await add("ed", "2025-04-01", row("pre", "regular", "가상학생21"));
  const qc = ok200(await W("ed", "dailyPreClose", { id: q.id, ver: q.ver })).row;
  ok(qc.pre_closed && !(await dayView("2025-04-05")).pending.rows.some((x: J) => x.id === q.id), "오지 않음 → 목록에서 빠짐");
  ok((await dayView("2025-06-30")).pending.closed[0]?.id === q.id, "오지 않음으로 둔 목록: 다른 날을 봐도 있고, 나중에 둔 것이 먼저(틀246)");
  deepStrictEqual(bad(await W("ed", "dailyPreConvert", { id: q.id, ver: qc.ver, day: "2025-04-05" }), 409).code, "pre_closed");
  const qr = ok200(await W("ed", "dailyPreReopen", { id: q.id, ver: qc.ver })).row;
  ok(!qr.pre_closed && (await dayView("2025-04-05")).pending.rows.some((x: J) => x.id === q.id), "되돌리기 → 다시 보임");
  ok(!(await dayView("2025-04-05")).pending.closed.some((x: J) => x.id === q.id), "되돌리면 오지 않음 목록에서 빠짐");
  const again = ok200(await W("ed", "dailyPreReopen", { id: q.id, ver: qc.ver }));
  ok(again.conflict && !again.row.pre_closed, "답을 잃고 같은 되돌리기를 다시 보내면 지금 줄을 돌려줌(화면이 된 것으로 안다)");
  deepStrictEqual((await dayView("2025-04-01")).report.pre, 2, "가등록 수는 가등록한 날에 그대로");
  bad(await W("ed", "dailyPreConvert", { id: S.r02.id, ver: S.r02.ver, day: "2025-04-05" }), 400, "가등록 줄이 아님");
}});

Deno.test({ name: "구분 바꾸기(PR #133 검수 낮음 1): 진단↔그 밖으로 바꿀 때 금액을 안 보내면 거절(진단비가 수강료로 남지 않게)", ...opts, fn: async () => {
  const dg = await add("ed", "2025-06-02", row("diag", null, "가상학생50"));
  deepStrictEqual(dg.amount, 20000);
  const e1 = bad(await W("ed", "dailyEntrySave", { id: dg.id, ver: dg.ver, values: { type: "new", course: "regular" } }), 400, "진단 → 신규, 금액 없음");
  ok(/진단에서 신규로 바꿀 때는 금액도 함께 넣으세요/.test(e1.error), e1.error);
  deepStrictEqual(bad(await W("ed", "dailyEntrySave", { id: dg.id, ver: dg.ver, values: { type: "pause", course: "special" } }), 400, "진단 → 휴원").error.includes("휴원"), true);
  deepStrictEqual({ ...(await sql`select kind, amount, ver from daily.entries where id = ${dg.id}`)[0] }, { kind: "diag", amount: 20000, ver: dg.ver }, "거절하면 그대로");
  const nw = ok200(await W("ed", "dailyEntrySave", { id: dg.id, ver: dg.ver, values: { type: "new", course: "regular", amount: 300000 } })).row;
  deepStrictEqual([nw.type, nw.course, nw.amount], ["new", "regular", 300000]);
  const e2 = bad(await W("ed", "dailyEntrySave", { id: nw.id, ver: nw.ver, values: { type: "diag" } }), 400, "신규 → 진단, 금액 없음");
  ok(/진단으로 바꿀 때는 금액\(진단비\)도 함께 넣으세요\. 기본 진단비는 20,000원/.test(e2.error), e2.error);
  const back = ok200(await W("ed", "dailyEntrySave", { id: nw.id, ver: nw.ver, values: { type: "diag", amount: "" } })).row;
  deepStrictEqual([back.type, back.course, back.amount], ["diag", null, 20000], "빈 금액을 보내면 기본 진단비");
  const fr = ok200(await W("ed", "dailyEntrySave", { id: back.id, ver: back.ver, values: { type: "quit", course: "special", amount: 0 } })).row;
  deepStrictEqual([fr.type, fr.amount], ["quit", 0], "0 을 보내면 0");
  const pr = ok200(await W("ed", "dailyEntrySave", { id: fr.id, ver: fr.ver, values: { type: "pre" } })).row;
  deepStrictEqual([pr.type, pr.amount], ["pre", null], "가등록으로는 금액 없이 바꿈(가등록은 금액 칸이 늘 비어 있음)");
  const d2 = await add("ed", "2025-06-02", row("diag", null, "가상학생51"));
  deepStrictEqual(ok200(await W("ed", "dailyEntrySave", { id: d2.id, ver: d2.ver, values: { memo: "가상 메모" } })).row.amount, 20000, "구분을 안 바꾸면 금액도 그대로");
  const sameT = ok200(await W("ed", "dailyEntrySave", { id: d2.id, ver: d2.ver + 1, values: { type: "diag" } }));
  ok(sameT.same === true, "같은 구분을 다시 보내면 바뀐 것 없음");
}});

Deno.test({ name: "가등록에서 바꾼 등록 줄의 날짜(PR #133 검수 낮음 2): 가등록한 날보다 앞으로 못 고침(바꾸기와 같은 규칙·같은 글)", ...opts, fn: async () => {
  const p = await add("ed", "2025-06-10", row("pre", "regular", "가상학생52"));
  const c = ok200(await W("ed", "dailyPreConvert", { id: p.id, ver: p.ver, day: "2025-06-12" })).row;
  const e = bad(await W("ed", "dailyEntrySave", { id: c.id, ver: c.ver, values: { day: "2025-06-09" } }), 400, "가등록한 날보다 앞");
  deepStrictEqual(e.error, "등록한 날(2025-06-09)이 가등록한 날(2025-06-10)보다 앞입니다.");
  deepStrictEqual((await sql`select day::text as day from daily.entries where id = ${c.id}`)[0].day, "2025-06-12", "거절하면 그대로");
  bad(await W("ed", "dailyEntrySave", { id: c.id, ver: c.ver, values: { day: "2025-05-30" } }), 400, "앞 달로도 못 감");
  const same = ok200(await W("ed", "dailyEntrySave", { id: c.id, ver: c.ver, values: { day: "2025-06-10" } })).row;
  deepStrictEqual([same.day, same.pre_id], ["2025-06-10", p.id], "가등록한 날과 같은 날은 됨");
  const later = ok200(await W("ed", "dailyEntrySave", { id: same.id, ver: same.ver, values: { day: "2025-06-20" } })).row;
  deepStrictEqual(later.day, "2025-06-20", "뒤 날은 됨");
  const plain = await add("ed", "2025-06-10", row("new", "regular", "가상학생53"));
  deepStrictEqual(ok200(await W("ed", "dailyEntrySave", { id: plain.id, ver: plain.ver, values: { day: "2025-06-01" } })).row.day, "2025-06-01", "가등록과 잇지 않은 줄은 날짜를 자유롭게");
}});

Deno.test({ name: "등록으로 바꾼 가등록 줄의 날짜(D-3, 반대 방향): 이어진 등록 줄 날짜보다 뒤로 못 고침(같은 글)", ...opts, fn: async () => {
  const p = await add("ed", "2025-06-10", row("pre", "regular", "가상학생54"));
  const c = ok200(await W("ed", "dailyPreConvert", { id: p.id, ver: p.ver, day: "2025-06-12" })).row;
  const p1 = (await dayView("2025-06-10")).rows.find((x: J) => x.id === p.id);
  const e = bad(await W("ed", "dailyEntrySave", { id: p.id, ver: p1.ver, values: { day: "2025-06-13" } }), 400, "등록한 날보다 뒤");
  deepStrictEqual(e.error, "등록한 날(2025-06-12)이 가등록한 날(2025-06-13)보다 앞입니다.");
  deepStrictEqual((await sql`select day::text as day from daily.entries where id = ${p.id}`)[0].day, "2025-06-10", "거절하면 그대로");
  const same = ok200(await W("ed", "dailyEntrySave", { id: p.id, ver: p1.ver, values: { day: "2025-06-12" } })).row;
  deepStrictEqual(same.day, "2025-06-12", "등록한 날과 같은 날은 됨");
  const back = ok200(await W("ed", "dailyEntrySave", { id: p.id, ver: same.ver, values: { day: "2025-06-01" } })).row;
  deepStrictEqual(back.day, "2025-06-01", "앞 날은 됨");
  const c1 = (await dayView("2025-06-12")).rows.find((x: J) => x.id === c.id);
  ok200(await W("ed", "dailyEntryDelete", { id: c.id, ver: c1.ver }));
  deepStrictEqual(ok200(await W("ed", "dailyEntrySave", { id: p.id, ver: back.ver, values: { day: "2025-06-20" } })).row.day, "2025-06-20", "등록 줄을 지우면(다시 등록 대기) 날짜를 자유롭게");
}});

Deno.test({ name: "한 줄 칸의 탭·줄바꿈(PR #133 검수 낮음 3 · D-1 검수 B): 앞뒤는 다듬고, 가운데는 빈칸 하나 — 기록 칸은 여러 줄 그대로", ...opts, fn: async () => {
  const t = await add("ed", "2025-06-03", row("new", "regular", "\t가상\n가운데\r\n", { school_name: "가상\t\t중", class_name: "가상반 \r\n C", memo: "가상 기록\n둘째 줄" }));
  deepStrictEqual([t.student_name, t.school_name, t.class_name, t.memo], ["가상 가운데", "가상 중", "가상반 C", "가상 기록\n둘째 줄"]);
  const u = ok200(await W("ed", "dailyEntrySave", { id: t.id, ver: t.ver, values: { student_name: "가상\t고친\n이름", school_name: "\n가상고\t" } })).row;
  deepStrictEqual([u.student_name, u.school_name], ["가상 고친 이름", "가상고"], "고칠 때도 같음");
  const tb = await add("ed", "2025-06-03", row("new", "regular", "가상탭\t", { school_name: "\n가상줄", class_name: "가상CR\r" }));
  deepStrictEqual([tb.student_name, tb.school_name, tb.class_name], ["가상탭", "가상줄", "가상CR"], "앞뒤 탭·줄바꿈은 다듬음(D-1 검수 B)");
  ok(/학생 이름을 넣으세요/.test(bad(await W("ed", "dailyEntrySave", { day: "2025-06-03", values: row("new", "regular", "\t\r\n ") }), 400).error), "탭·줄바꿈만 있는 이름은 빈 이름");
  const ps = ok200(await W("ed", "dailyEntryPaste", { day: "2025-06-04", rows: [row("new", "regular", "가상\n붙인이름", { class_name: "가상\t반" })] }));
  const pr = (await sql`select student_name, class_name from daily.entries where id = ${ps.ids[0]}`)[0];
  deepStrictEqual([pr.student_name, pr.class_name], ["가상 붙인이름", "가상 반"], "붙여넣기도 같음");
  const stored = await sql`select count(*)::int as n from daily.entries where workspace_id = ${WS} and deleted_at is null and (student_name ~ '[\t\r\n]' or school_name ~ '[\t\r\n]' or class_name ~ '[\t\r\n]')`;
  deepStrictEqual(stored[0].n, 0, "DB 의 한 줄 칸에 탭·줄바꿈 없음");
}});

Deno.test({ name: "붙여넣기: 30줄 중 한 줄 틀림 → 0줄·틀린 줄 번호와 칸 / 모두 맞음 → 30줄", ...opts, fn: async () => {
  const rows = Array.from({ length: 30 }, (_, i) => row(["new", "re", "quit", "pause", "diag", "pre"][i % 6], i % 6 === 4 ? null : ["regular", "special", "separate"][i % 3], `가상붙임${i + 1}`));
  const wrong = rows.map((r, i) => (i === 16 ? { ...r, type: "diag", course: "regular", amount: null } : r));
  const n0 = await count();
  const j = ok200(await W("ed", "dailyEntryPaste", { day: "2025-05-06", rows: wrong }));
  deepStrictEqual([j.added, j.errors.length, j.errors[0].row, j.errors[0].field], [0, 1, 17, "course"]);
  deepStrictEqual(await count(), n0);
  const g = ok200(await W("ed", "dailyEntryPaste", { day: "2025-05-06", rows }));
  deepStrictEqual([g.added, g.errors.length, await count()], [30, 0, n0 + 30]);
  bad(await W("ed", "dailyEntryPaste", { day: "2025-05-06", rows: Array.from({ length: 201 }, () => rows[0]) }), 400, "줄 수 상한");
  const d = await dayView("2025-05-06");
  deepStrictEqual([d.rows.length, d.report.diag, d.report.pre, d.report.diagFee], [30, 5, 5, 100000]);
}});

Deno.test({ name: "지우기·되살리기: 지운 줄은 하루·주·달 어디에도 안 들어감, 되살리면 돌아옴", ...opts, fn: async () => {
  const nums = async () => [(await dayView("2025-05-06")).report.inc.total, ok200(await W("vw", "dailyWeek", { day: "2025-05-06" })).report.inc.total, ok200(await W("vw", "dailyMonth", { day: "2025-05-06" })).report.inc.total];
  const b = await nums();
  const t = (await dayView("2025-05-06")).rows.find((x: J) => x.type === "new");
  const dl = ok200(await W("ed", "dailyEntryDelete", { id: t.id, ver: t.ver }));
  deepStrictEqual(await nums(), b.map((x) => x - 1));
  const d = await dayView("2025-05-06");
  ok(d.deleted_rows.some((x: J) => x.id === t.id) && !d.rows.some((x: J) => x.id === t.id));
  ok200(await W("ed", "dailyEntryRestore", { id: t.id, ver: dl.row.ver }));
  deepStrictEqual(await nums(), b);
  const x = ok200(await W("ed", "dailyExpenseDelete", { id: S.x1.id, ver: S.x1.ver })).row;
  deepStrictEqual((await dayView("2025-03-05")).report.expense, 0);
  ok200(await W("ed", "dailyExpenseRestore", { id: x.id, ver: x.ver }));
  deepStrictEqual((await dayView("2025-03-05")).report.expense, 105000);
}});

Deno.test({ name: "기준값: 보정한 날 앞뒤 숫자 · 시작 기준값 지우기 거절 · 같은 날 둘 거절", ...opts, fn: async () => {
  const d14 = (await dayView("2025-04-14")).report;
  const s = ok200(await W("ad", "dailyBaselineSave", { day: "2025-04-15", regular: 50, special: 20, separate: 10, memo: "가상 출석부로 셈" }));
  const r15 = (await dayView("2025-04-15")).report, r16 = (await dayView("2025-04-16")).report;
  deepStrictEqual((await dayView("2025-04-14")).report, d14, "앞 날은 그대로");
  deepStrictEqual([r15.cur, r15.baselineDays, r16.prev], [C(50, 20, 10), ["2025-04-15"], C(50, 20, 10)]);
  deepStrictEqual(r15.adjust, { regular: 50 - d14.cur.regular, special: 20 - d14.cur.special, separate: 10 - d14.cur.separate, total: 80 - d14.cur.total });
  bad(await W("ad", "dailyBaselineSave", { day: "2025-04-15", regular: 1, special: 1, separate: 1 }), 409, "같은 날 둘");
  const first = s.baselines.find((b: J) => b.first);
  deepStrictEqual(bad(await W("ad", "dailyBaselineDelete", { id: first.id, ver: first.ver }), 409).code, "first_baseline");
  const corr = s.baselines.find((b: J) => b.day === "2025-04-15");
  ok200(await W("ad", "dailyBaselineDelete", { id: corr.id, ver: corr.ver }));
  deepStrictEqual((await dayView("2025-04-15")).report.baselineDays, []);
  const sl = ok200(await W("vw", "dailyLog", { setup: true })).rows; // 설정 화면의 바뀐 내역: 기준값·달 마감·설정만, 기준값은 날짜가 이름
  ok(sl.length && sl.every((l: J) => ["기준값", "달 마감", "설정"].includes(l.target_ko)), "설정 바뀐 내역만");
  ok(sl.some((l: J) => l.target_ko === "기준값" && l.kind_ko === "삭제" && l.label === "2025-04-15"), "지운 보정 줄");
  bad(await W("ad", "dailyBaselineSave", { day: "2025-04-15", regular: -1, special: 1, separate: 1 }), 400, "음수");
  bad(await W("ad", "dailyBaselineSave", { day: addDays(todayKst(), 1), regular: 1, special: 1, separate: 1 }), 400, "앞날");
  const st = ok200(await W("ad", "dailySettingsSave", { ver: 0, diag_fee: 25000, expense_methods: ["법인카드", "가상현금"] }));
  deepStrictEqual([st.settings.diag_fee, st.settings.expense_methods], [25000, ["법인카드", "가상현금"]]);
  deepStrictEqual((await add("ed", "2025-05-07", row("diag", null, "가상학생30"))).amount, 25000, "바꾼 진단비 기본 금액");
  ok(ok200(await W("ad", "dailySettingsSave", { ver: 0, diag_fee: 1 })).conflict, "설정 버전 충돌");
  const st2 = ok200(await W("ad", "dailySettingsSave", { ver: st.settings.ver, expense_methods: ["법인카드", "가상현금", "가상\t다른\n카드"] }));
  deepStrictEqual(st2.settings.expense_methods, ["법인카드", "가상현금", "가상 다른 카드"], "비용 구분 이름도 한 줄 칸(PR #133 검수 낮음 3)");
}});

Deno.test({ name: "다른 작업공간 줄은 번호를 알아도 못 읽고 못 고침(404)", ...opts, fn: async () => {
  const [o] = await sql`insert into daily.entries (workspace_id, day, kind, sub, course, student_name) values ('weiz', '2025-05-01', 'pre', null, 'regular', '가상남의줄') returning id::int as id`;
  bad(await W("ed", "dailyEntrySave", { id: o.id, ver: 1, values: { memo: "가상" } }), 404);
  bad(await W("ed", "dailyEntryDelete", { id: o.id, ver: 1 }), 404);
  bad(await W("ed", "dailyPreConvert", { id: o.id, ver: 1, day: "2025-05-02" }), 404);
  bad(await W("ed", "dailyPreClose", { id: o.id, ver: 1 }), 404);
  ok(!JSON.stringify(await dayView("2025-05-01")).includes("가상남의줄"));
  ok(!JSON.stringify(await dayView("2025-05-02")).includes("가상남의줄"), "등록 대기 목록에도 없음");
  bad(await W("owner", "dailyDay", { day: "2025-05-01" }, "weiz"), 403, "작업공간 A 에는 영역이 없음");
  await sql`delete from daily.entries where id = ${o.id}`;
}});

Deno.test({ name: "개인정보: 공용 감사 기록·오류 기록·거절 글에 이름·학교·금액·기록 글이 없음", ...opts, fn: async () => {
  const a = await sql`select action, detail::text as d from core.audit_log where area = 'daily'`;
  ok(a.length >= 20, `감사 기록 ${a.length}줄`);
  const words = ["가상학생", "가상명부", "가상붙임", "가상중", "가상고", "9A", "가상반", "300000", "250000", "105000", "가상 사무용품", "가상 먼저", "가상 시작"];
  for (const r of a) for (const w of words) ok(!r.d.includes(w), `감사 기록에 '${w}': ${r.action}`);
  for (const t of refused) for (const w of words) ok(!t.includes(w), `거절 글에 '${w}': ${t}`);
  for (const l of errLines) ok(!/가상/.test(l), `오류 기록에 가상 자료: ${l}`);
}});

Deno.test({ name: "계산 대조 + 속도: 1년 2,000줄(한 날 101줄)에서 서버 보고 = 따로 만든 계산기, 응답 시간", ...opts, fn: async () => {
  const R = rng(20261215), WS2 = WS;
  await sql`insert into daily.baselines (workspace_id, day, regular, special, separate) values (${WS2}, '2024-01-01', 300, 5, 18)`;
  const days = Array.from({ length: 365 }, (_, i) => addDays("2024-01-02", i)).filter((d) => d <= "2024-12-31");
  const kinds: [string, string | null][] = [["in", "new"], ["in", "re"], ["out", "quit"], ["out", "pause"], ["diag", null], ["pre", null]];
  const rows: J[] = [];
  const push = (day: string) => {
    const k = kinds[Math.floor(R() * kinds.length)];
    const course = k[0] === "diag" ? null : ["regular", "special", "separate"][Math.floor(R() * 3)];
    rows.push({ workspace_id: WS2, day, kind: k[0], sub: k[1], course, student_name: `가상속도${rows.length}`, amount: k[0] === "pre" ? null : k[0] === "diag" ? 20000 : 300000, deleted_at: R() < 0.03 ? new Date() : null });
  };
  for (let i = 0; i < 101; i++) push("2024-06-12");
  while (rows.length < 2000) push(days[Math.floor(R() * days.length)]);
  for (let i = 0; i < rows.length; i += 500) await sql`insert into daily.entries ${sql(rows.slice(i, i + 500))}`;
  await sql`insert into daily.expenses ${sql(days.filter(() => R() < 0.3).map((day) => ({ workspace_id: WS2, day, method: "법인카드", amount: 1000 + Math.floor(R() * 90000) })))}`;
  const calc = await calcAll();
  const pick = [...days.filter(() => R() < 0.04), "2024-06-12", "2024-12-31", "2024-01-01", "2025-03-03", "2025-04-15", "2025-05-06"];
  for (const d of pick) {
    deepStrictEqual((await dayView(d, "vw")).report, calc.day(d), `하루 ${d}`);
    const w = ok200(await W("vw", "dailyWeek", { day: d })), cw = calc.week(d);
    deepStrictEqual([w.report, w.days.map((x: J) => [x.day, x.inc, x.dec, x.cur, x.diag, x.pre, x.expense])], [cw.report, cw.days.map((x) => [x.from, x.inc, x.dec, x.cur, x.diag, x.pre, x.expense])], `주 ${d}`);
    const m = ok200(await W("vw", "dailyMonth", { day: d })), cm = calc.month(d);
    deepStrictEqual([m.report, m.days.map((x: J) => [x.day, x.cur])], [cm.report, cm.days.filter((x) => x.hasRecords || x.baselineDays.length).map((x) => [x.from, x.cur])], `달 ${d}`);
  }
  const time = async (a: string, d: string) => {
    const ms: number[] = [];
    for (let i = 0; i < 7; i++) { const t0 = performance.now(); ok200(await W("vw", a, { day: d })); ms.push(performance.now() - t0); }
    return Math.round(ms.sort((x, y) => x - y)[3]);
  };
  const out = { "하루(101줄 날)": await time("dailyDay", "2024-06-12"), "하루(12/30)": await time("dailyDay", "2024-12-30"), "주(12/30)": await time("dailyWeek", "2024-12-30"), "달(12월)": await time("dailyMonth", "2024-12-30"), "달(6월)": await time("dailyMonth", "2024-06-12") };
  console.log(`[속도] 1년 ${rows.length}줄(한 날 101줄), 7번 중 가운데 값 ms: ${JSON.stringify(out)}`);
  for (const [k, v] of Object.entries(out)) ok(v < 1500, `${k} ${v}ms`);
  console.log(`[대조] 날짜 ${pick.length}개 × 하루·주·달 차이 0`);
}});

Deno.test({ name: "날짜는 한국 시각 글자로만(검수 #6): 오늘은 한국 자정에서 바뀌고, 연말·연초 줄은 하루 밀리지 않음", ...opts, fn: async () => {
  deepStrictEqual([kst(Date.UTC(2025, 11, 31, 14, 59, 59)), kst(Date.UTC(2025, 11, 31, 15, 0, 0)), kst(Date.UTC(2026, 1, 28, 15, 0, 0))], ["2025-12-31", "2026-01-01", "2026-03-01"]);
  const a = await add("ed", "2023-12-31", row("new", "regular", "가상학생41")), b = await add("ed", "2024-01-01", row("new", "regular", "가상학생42"));
  deepStrictEqual([a.day, b.day], ["2023-12-31", "2024-01-01"]);
  deepStrictEqual((await dayView("2023-12-31")).rows.map((x: J) => x.student_name), ["가상학생41"]);
  deepStrictEqual(ok200(await W("vw", "dailyMonth", { day: "2024-01-15" })).rows.filter((x: J) => x.student_name.startsWith("가상학생4")).map((x: J) => x.day), ["2024-01-01"]);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { console.error = origErr; await closeAll(); } });
