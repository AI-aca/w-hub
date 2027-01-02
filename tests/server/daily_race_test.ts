// 일일보고서 저장 동작 15개의 같은 순간 시험(tests/server/race.ts). 회마다 새 대상을 만들고 출발 순서를 바꿔(홀수 회 거꾸로) 3회씩 돌린다.
// 3회로 정한 까닭: 모든 경합은 줄 잠금(for update)·달 잠금(advisory)·unique 로 막는 구조라 순서 두 가지(앞·뒤 출발)를 모두 지나면 되고,
//   실패 모양(5xx·교착·멈춤)은 틀이 매 회 잡는다. 시간: 15건 × 3회.
// 불변 조건: 같은 ver 로 같은 줄을 둘이 고치면 하나만 씀 · 같은 가등록을 둘이 바꾸면 등록 줄 하나 · 같은 날 기준값 하나 ·
//   마감과 그 달 쓰기가 엇갈리면 '마감 전에 쓴 것만 남음'(마감된 뒤 쓰기는 409) · 숫자는 언제나 따로 센 값과 같음.
//   뒤 달 마감과 앞 달 쓰기가 엇갈려도 같다(뒤에 마감한 달이 있으면 앞 날짜 쓰기는 409 later_closed — 작업공간 마감 잠금).
//   마감한 달이 남아 있으면 그보다 앞 달 쓰기가 막히므로, 마감을 쓰는 경합은 회마다 마감 기록을 비우고 시작한다(시험 DB 의 가상 자료).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, type Res, same } from "./race.ts";
import { closeAll, type J, ok200, opts, row, setupAccounts, sql, W, WS } from "./daily_world.ts";
import { chainOpen, openFor } from "../../supabase/functions/api/lib/daily_data.ts";
import type { Tx } from "../../supabase/functions/api/lib/db.ts";

const no409 = (r: { status: number; json: J }) => deepStrictEqual([r.status, r.json.code], [409, "later_closed"], JSON.stringify(r.json));

const R = 3;
let k = 0;
/** 회마다 겹치지 않는 날(2025-07-01 부터) */
const fresh = () => new Date(Date.UTC(2025, 6, 1 + k++)).toISOString().slice(0, 10);
const ent = async (day: string, o: J = {}) => (await sql`insert into daily.entries ${sql({ workspace_id: WS, day, kind: "in", sub: "new", course: "regular", student_name: `가상경합${k}`, ...o } as Record<string, string>)} returning id::int as id, ver`)[0] as J;
const exp = async (day: string, o: J = {}) => (await sql`insert into daily.expenses ${sql({ workspace_id: WS, day, method: "법인카드", amount: 1000, ...o } as unknown as Record<string, string>)} returning id::int as id, ver`)[0] as J;
const clearClosed = async () => { await sql`delete from daily.month_close where workspace_id = ${WS}`; };
const oneConflict = (rs: Res[]) => deepStrictEqual(rs.filter((r) => r.json.conflict).length, 1, JSON.stringify(rs.map((r) => r.json.conflict ?? r.status)));

Deno.test({ name: "준비: 계정·시작 기준값", ...opts, fn: async () => {
  await setupAccounts();
  await sql`insert into daily.baselines (workspace_id, day, regular, special, separate) values (${WS}, '2020-01-01', 10, 1, 1)`;
}});

Deno.test({ name: "줄 고침 둘(같은 ver): 하나만 쓰고 하나는 conflict + 서버 값", ...opts, fn: async () => {
  await race(["dailyEntrySave"], {
    rounds: R, setup: async () => await ent(fresh()), statuses: [200, 200],
    calls: same(2, (e: J, i) => W(i ? "ed2" : "ed", "dailyEntrySave", { id: e.id, ver: e.ver, values: { memo: `가상${i}` } })),
    check: async (rs, e) => {
      oneConflict(rs);
      const [d] = await sql`select memo, ver from daily.entries where id = ${e.id}`;
      const win = rs.find((r) => !r.json.conflict)!.json.row;
      deepStrictEqual([d.memo, d.ver], [win.memo, e.ver + 1]);
    },
  });
}});

// ---- 칸 단위 견줌(from = 화면이 보던 줄): 같은 줄의 다른 칸은 모두 남고, 같은 칸만 conflict ----
const seenE = (day: string, o: J = {}): J => ({ day, type: "new", course: "regular", student_name: "", student_id: null, school_name: "", grade: null, class_name: "", amount: null, memo: "", ...o });
const entRow = async (id: number) => (await sql`select kind, sub, course, student_name, school_name, grade, class_name, amount, memo, ver from daily.entries where id = ${id}`)[0] as J;
const saveE = (e: J, values: J, from: J = e.seen, who = "ed") => W(who, "dailyEntrySave", { id: e.id, ver: e.ver, values, from });
/** 같은 화면을 보고 있는 줄 하나 */
const seenEnt = async (o: J = {}) => { const day = fresh(), e = await ent(day, { student_name: "가상칸", ...o }); return { ...e, seen: seenE(day, { student_name: "가상칸", ...o }) } as J; };

Deno.test({ name: "같은 줄의 다른 칸 여섯을 같은 순간에: conflict 0 · 여섯 칸 모두 남음(덮인 칸 0) · 바뀐 내역도 여섯", ...opts, fn: async () => {
  const cells: J[] = [{ memo: "가상 기록" }, { school_name: "가상중" }, { grade: 6 }, { class_name: "9A(1)화" }, { amount: 310000 }, { type: "re" }];
  await race(["dailyEntrySave"], {
    rounds: 6, setup: async () => await seenEnt(), statuses: cells.map(() => 200),
    calls: same(cells.length, (e: J, i) => saveE(e, cells[i], e.seen, i % 2 ? "ed2" : "ed")),
    check: async (rs, e) => {
      deepStrictEqual(rs.filter((r) => r.json.conflict).length, 0, JSON.stringify(rs.map((r) => r.json.conflict)));
      deepStrictEqual(await entRow(e.id), { kind: "in", sub: "re", course: "regular", student_name: "가상칸", school_name: "가상중", grade: 6, class_name: "9A(1)화", amount: 310000, memo: "가상 기록", ver: e.ver + 6 });
      const log = await sql`select field from daily.change_log where target = 'entry' and ref_id = ${e.id} and kind = 'edit' order by field`;
      deepStrictEqual(log.map((x) => x.field), ["amount", "class_name", "grade", "memo", "school_name", "type"]);
    },
  });
}});

Deno.test({ name: "같은 칸 둘 + 다른 칸 하나: 같은 칸은 하나만 쓰고 하나는 conflict, 다른 칸은 남음", ...opts, fn: async () => {
  await race(["dailyEntrySave"], {
    rounds: 6, setup: async () => await seenEnt(), statuses: [200, 200, 200],
    calls: [(e: J) => saveE(e, { memo: "가상0" }), (e: J) => saveE(e, { memo: "가상1" }, e.seen, "ed2"), (e: J) => saveE(e, { amount: 5000 }, e.seen, "ad")],
    check: async (rs, e) => {
      oneConflict(rs);
      ok(!rs[2].json.conflict, "다른 칸은 막히지 않음");
      const d = await entRow(e.id);
      deepStrictEqual([d.memo, d.amount, d.ver], [rs[0].json.conflict ? "가상1" : "가상0", 5000, e.ver + 2]);
    },
  });
}});

Deno.test({ name: "비용: 다른 칸 셋은 모두 남고, 같은 칸 둘은 하나만", ...opts, fn: async () => {
  const mk = async () => { const day = fresh(); return { ...await exp(day), from: { day, method: "법인카드", amount: 1000, note: "" } } as J; };
  const save = (x: J, values: J, who = "ed") => W(who, "dailyExpenseSave", { id: x.id, ver: x.ver, values, from: x.from });
  const get = async (x: J) => (await sql`select amount, note, ver from daily.expenses where id = ${x.id}`)[0];
  await race(["dailyExpenseSave"], {
    rounds: 6, setup: mk, statuses: [200, 200],
    calls: [(x: J) => save(x, { amount: 7000 }), (x: J) => save(x, { note: "가상 비품" }, "ed2")],
    check: async (rs, x) => { deepStrictEqual(rs.filter((r) => r.json.conflict).length, 0); deepStrictEqual({ ...await get(x) }, { amount: 7000, note: "가상 비품", ver: x.ver + 2 }); },
  });
  await race(["dailyExpenseSave"], {
    rounds: R, setup: mk, statuses: [200, 200],
    calls: same(2, (x: J, i) => save(x, { amount: 2000 + i }, i ? "ed2" : "ed")),
    check: async (rs, x) => { oneConflict(rs); deepStrictEqual((await get(x)).amount, rs[0].json.conflict ? 2001 : 2000); },
  });
}});

Deno.test({ name: "칸 견줌의 가장자리: 다시 보내기 · 함께 정해지는 칸 · 옮긴 날짜 · 지운 줄 · from 없는 옛 화면", ...opts, fn: async () => {
  const conf = async (p: Promise<{ status: number; json: J }>, want: boolean, why: string) => { const j = ok200(await p, why); deepStrictEqual(!!j.conflict, want, `${why}: ${JSON.stringify(j)}`); return j; };
  // 응답을 못 받아 다시 보냄: 이미 들어갔으면 같음, 그 뒤 다른 분이 그 칸을 바꿨으면 창
  let e = await seenEnt();
  await conf(saveE(e, { memo: "가상 내 것" }), false, "처음");
  deepStrictEqual((await conf(saveE(e, { memo: "가상 내 것" }), false, "다시")).same, true);
  await conf(saveE(e, { memo: "가상 다른 분" }, { ...e.seen, memo: "가상 내 것" }, "ed2"), false, "다른 분");
  await conf(saveE(e, { memo: "가상 내 것" }), true, "늦은 다시 보내기는 덮지 않음");
  deepStrictEqual((await entRow(e.id)).memo, "가상 다른 분");
  // ver 가 최신이어도 보던 값이 다르면 덮지 않는다(다른 칸 저장의 답으로 새 ver 를 받은 화면)
  await conf(saveE({ ...e, ver: (await entRow(e.id)).ver }, { memo: "가상 옛 값 보고 고침" }), true, "새 ver · 옛 값");
  // 진단으로 바뀐 줄에 금액·유형: 창(진단비가 수강료로 덮이지 않게). 기록은 그대로 들어감
  e = await seenEnt({ amount: 300000 });
  await conf(saveE(e, { type: "diag", course: null, amount: 300000 }, e.seen, "ed2"), false, "진단으로");
  await conf(saveE(e, { amount: 310000 }), true, "진단이 된 줄의 금액");
  await conf(saveE(e, { course: "special" }), true, "진단이 된 줄의 유형");
  await conf(saveE(e, { memo: "가상 기록" }), false, "진단이 된 줄의 기록");
  deepStrictEqual(await entRow(e.id).then((d) => [d.kind, d.course, d.amount, d.memo]), ["diag", null, 300000, "가상 기록"]);
  // 반대: 다른 분이 금액을 넣은 줄을 가등록으로 → 금액을 말없이 비우지 않고 창
  e = await seenEnt();
  await conf(saveE(e, { amount: 200000 }, e.seen, "ed2"), false, "금액");
  await conf(saveE(e, { type: "pre" }), true, "가등록으로");
  deepStrictEqual(await entRow(e.id).then((d) => [d.kind, d.amount]), ["in", 200000]);
  // 다른 분이 줄의 날짜를 옮김: 창
  e = await seenEnt();
  await conf(saveE(e, { day: fresh() }, e.seen, "ed2"), false, "날짜");
  await conf(saveE(e, { memo: "가상" }), true, "옮긴 줄");
  // 다른 분이 지운 줄: 쓰지 않고 지운 줄을 돌려줌
  e = await seenEnt();
  ok200(await W("ed2", "dailyEntryDelete", { id: e.id, ver: e.ver }));
  deepStrictEqual((await conf(saveE(e, { memo: "가상" }), true, "지운 줄")).row.deleted, true);
  // from 이 없거나 칸이 빠진 화면은 전처럼 줄 전체로 견줌
  e = await seenEnt();
  await conf(saveE(e, { memo: "가상" }), false, "앞 저장");
  await conf(W("ed2", "dailyEntrySave", { id: e.id, ver: e.ver, values: { amount: 1000 } }), true, "from 없음");
  await conf(saveE(e, { amount: 1000 }, { amount: null }), true, "칸이 빠진 from");
  // 이름을 다른 분이 바꿈 → 어느 칸이든 창(앞 이름을 보고 쓴 값이 다른 학생 줄에 들어가지 않게) · 바뀐 이름을 보고 고치면 창 없음 · 이미 같은 값이면 창 없음
  for (const [f, x] of [["memo", "가상 기록"], ["amount", 1000], ["grade", 3], ["course", "special"]] as [string, unknown][]) {
    e = await seenEnt();
    await conf(saveE(e, { student_name: "가상새이름" }, e.seen, "ed2"), false, "이름");
    await conf(saveE(e, { [f]: x }), true, `이름이 바뀐 줄의 ${f}`);
    deepStrictEqual([(await entRow(e.id)).student_name, (await entRow(e.id)).ver], ["가상새이름", e.ver + 1], "쓰지 않음");
    await conf(saveE({ ...e, ver: e.ver + 1 }, { [f]: x }, { ...e.seen, student_name: "가상새이름" }), false, "바뀐 이름을 보고 고침");
    await conf(saveE(e, { [f]: x }), false, "이미 같은 값");
  }
  // 가등록이 아닌 줄의 명부 잇기를 다른 분이 바꿈 → 학교·학년은 창(다른 학생의 값이 섞이지 않게)
  const [st] = await sql`insert into people.students (workspace_id, name, school_name) values (${WS}, '가상칸학생', '가상중') returning id::text as id`;
  e = await seenEnt();
  await conf(saveE(e, { student_id: st.id }, e.seen, "ed2"), false, "잇기");
  await conf(saveE(e, { school_name: "가상중" }), true, "이어진 줄의 학교");
  await conf(saveE(e, { amount: 1000 }), false, "이어진 줄의 금액");
}});

Deno.test({ name: "붙여넣기 × 달 마감: 마감 전에 넣은 것만 남고 마감 뒤 붙여넣기는 409", ...opts, fn: async () => {
  await race(["dailyEntryPaste", "dailyMonthClose"], {
    rounds: R, setup: async () => { await clearClosed(); return `2019-${String(k++ % 12 + 1).padStart(2, "0")}`; },
    calls: [(m: string) => W("ed", "dailyEntryPaste", { day: `${m}-10`, rows: [row("new", "regular", "가상경합붙임"), row("quit", "special", "가상경합붙임")] }), (m: string) => W("ad", "dailyMonthClose", { month: m })],
    check: async (rs, m) => {
      deepStrictEqual(rs[1].status, 200, "마감");
      const [{ n }] = await sql`select count(*)::int as n from daily.entries where workspace_id = ${WS} and day = ${m + "-10"}`;
      if (rs[0].status === 200) deepStrictEqual([rs[0].json.added, n], [2, 2]);
      else deepStrictEqual([rs[0].status, rs[0].json.code, n], [409, "month_closed", 0]);
    },
  });
}});

Deno.test({ name: "줄 지우기 둘 · 되살리기 둘: 하나만 바꾸고 하나는 conflict", ...opts, fn: async () => {
  await race(["dailyEntryDelete"], {
    rounds: R, setup: async () => await ent(fresh()), statuses: [200, 200],
    calls: same(2, (e: J) => W("ed", "dailyEntryDelete", { id: e.id, ver: e.ver })),
    check: async (rs, e) => { oneConflict(rs); deepStrictEqual((await sql`select ver, deleted_at is not null as d from daily.entries where id = ${e.id}`)[0], { ver: e.ver + 1, d: true }); },
  });
  await race(["dailyEntryRestore"], {
    rounds: R, setup: async () => await ent(fresh(), { deleted_at: new Date() }), statuses: [200, 200],
    calls: same(2, (e: J) => W("ed", "dailyEntryRestore", { id: e.id, ver: e.ver })),
    check: async (rs, e) => { oneConflict(rs); deepStrictEqual((await sql`select ver, deleted_at is not null as d from daily.entries where id = ${e.id}`)[0], { ver: e.ver + 1, d: false }); },
  });
}});

Deno.test({ name: "비용 고침·지우기·되살리기 둘씩: 하나만 바꿈", ...opts, fn: async () => {
  await race(["dailyExpenseSave"], {
    rounds: R, setup: async () => await exp(fresh()), statuses: [200, 200],
    calls: same(2, (x: J, i) => W(i ? "ed2" : "ed", "dailyExpenseSave", { id: x.id, ver: x.ver, values: { amount: 1000 + i + 1 } })),
    check: async (rs, x) => { oneConflict(rs); deepStrictEqual((await sql`select ver from daily.expenses where id = ${x.id}`)[0].ver, x.ver + 1); },
  });
  await race(["dailyExpenseDelete"], {
    rounds: R, setup: async () => await exp(fresh()), statuses: [200, 200],
    calls: same(2, (x: J) => W("ed", "dailyExpenseDelete", { id: x.id, ver: x.ver })),
    check: (rs) => oneConflict(rs),
  });
  await race(["dailyExpenseRestore"], {
    rounds: R, setup: async () => await exp(fresh(), { deleted_at: new Date() }), statuses: [200, 200],
    calls: same(2, (x: J) => W("ed", "dailyExpenseRestore", { id: x.id, ver: x.ver })),
    check: (rs) => oneConflict(rs),
  });
}});

Deno.test({ name: "가등록 → 등록 둘(다른 날로): 등록 줄은 하나, 뒤 분은 409 linked", ...opts, fn: async () => {
  await race(["dailyPreConvert"], {
    rounds: R, setup: async () => await ent(fresh(), { kind: "pre", sub: null }), statuses: [200, 409],
    calls: same(2, (p: J, i) => W(i ? "ed2" : "ed", "dailyPreConvert", { id: p.id, ver: p.ver, day: `2025-12-${String(10 + i).padStart(2, "0")}` })),
    check: async (rs, p) => {
      deepStrictEqual(rs.find((r) => r.status === 409)!.json.code, "linked");
      deepStrictEqual((await sql`select count(*)::int as n from daily.entries where pre_id = ${p.id} and deleted_at is null`)[0].n, 1);
    },
  });
}});

Deno.test({ name: "오지 않음 둘 · 되돌리기 둘: 하나만 바꿈", ...opts, fn: async () => {
  await race(["dailyPreClose"], {
    rounds: R, setup: async () => await ent(fresh(), { kind: "pre", sub: null }), statuses: [200, 200],
    calls: same(2, (p: J) => W("ed", "dailyPreClose", { id: p.id, ver: p.ver })),
    check: async (rs, p) => { oneConflict(rs); ok((await sql`select pre_closed from daily.entries where id = ${p.id}`)[0].pre_closed); },
  });
  await race(["dailyPreReopen"], {
    rounds: R, setup: async () => await ent(fresh(), { kind: "pre", sub: null, pre_closed: true }), statuses: [200, 200],
    calls: same(2, (p: J) => W("ed", "dailyPreReopen", { id: p.id, ver: p.ver })),
    check: async (rs, p) => { oneConflict(rs); ok(!(await sql`select pre_closed from daily.entries where id = ${p.id}`)[0].pre_closed); },
  });
}});

Deno.test({ name: "설정 저장 둘(같은 ver — 처음 한 번은 줄이 없는 상태): 하나만 씀", ...opts, fn: async () => {
  await race(["dailySettingsSave"], {
    rounds: R, setup: async () => (await sql`select coalesce(max(ver), 0)::int as v from daily.settings where workspace_id = ${WS}`)[0].v as number, statuses: [200, 200],
    calls: same(2, (v: number, i) => W("ad", "dailySettingsSave", { ver: v, type_help: `가상 안내 ${v}-${i}` })), // 회마다 다른 글(같은 글이면 바뀐 것이 없어 ver 를 올리지 않음)
    check: async (rs, v) => { oneConflict(rs); deepStrictEqual((await sql`select ver from daily.settings where workspace_id = ${WS}`)[0].ver, v + 1); },
  });
}});

Deno.test({ name: "기준값: 같은 날 새로 둘 → 하나(409 exists) · 같은 보정 지우기 둘 → 하나만 지움", ...opts, fn: async () => {
  await race(["dailyBaselineSave"], {
    rounds: R, setup: () => fresh(), statuses: [200, 409],
    calls: same(2, (d: string, i) => W("ad", "dailyBaselineSave", { day: d, regular: 10 + i, special: 1, separate: 1 })),
    check: async (_rs, d) => deepStrictEqual((await sql`select count(*)::int as n from daily.baselines where workspace_id = ${WS} and day = ${d}`)[0].n, 1),
  });
  await race(["dailyBaselineDelete"], {
    rounds: R, setup: async () => (await sql`insert into daily.baselines (workspace_id, day, regular, special, separate) values (${WS}, ${fresh()}, 1, 1, 1) returning id::int as id, ver`)[0] as J,
    statuses: [200, 404], calls: same(2, (b: J) => W("ad", "dailyBaselineDelete", { id: b.id, ver: b.ver })),
    check: async (_rs, b) => deepStrictEqual((await sql`select count(*)::int as n from daily.baselines where id = ${b.id}`)[0].n, 0),
  });
}});

Deno.test({ name: "달 마감 둘 · 마감 풀기 둘: 하나만(뒤 분 409)", ...opts, fn: async () => {
  await race(["dailyMonthClose"], {
    rounds: R, setup: () => `2018-${String(k++ % 12 + 1).padStart(2, "0")}`, statuses: [200, 409],
    calls: same(2, (m: string) => W("ad", "dailyMonthClose", { month: m })),
  });
  await race(["dailyMonthOpen"], {
    rounds: R, setup: async () => { const m = `2017-${String(k++ % 12 + 1).padStart(2, "0")}`; await sql`insert into daily.month_close (workspace_id, month) values (${WS}, ${m + "-01"})`; return m; },
    statuses: [200, 409], calls: same(2, (m: string) => W("ad", "dailyMonthOpen", { month: m })),
  });
}});

Deno.test({ name: "마감 × 그 달 줄 넣기·지운 줄 되살리기: 마감 뒤 쓰기는 409, 숫자는 따로 센 값과 같음", ...opts, fn: async () => {
  await race(["dailyMonthClose", "dailyEntrySave", "dailyEntryRestore"], {
    rounds: R, setup: async () => { await clearClosed(); const m = `2016-${String(k++ % 12 + 1).padStart(2, "0")}`; return { m, e: await ent(`${m}-05`, { deleted_at: new Date() }) }; },
    calls: [(s: J) => W("ad", "dailyMonthClose", { month: s.m }), (s: J) => W("ed", "dailyEntrySave", { day: `${s.m}-06`, values: row("new", "regular", "가상경합마감") }),
      (s: J) => W("ed", "dailyEntryRestore", { id: s.e.id, ver: s.e.ver })],
    check: async (rs, s) => {
      deepStrictEqual(rs[0].status, 200);
      for (const r of rs.slice(1)) ok(r.status === 200 || (r.status === 409 && r.json.code === "month_closed"), JSON.stringify(r.json));
      const [{ n }] = await sql`select count(*)::int as n from daily.entries where workspace_id = ${WS} and day >= ${s.m + "-01"}::date and day < (${s.m + "-01"}::date + interval '1 month') and deleted_at is null`;
      deepStrictEqual(n, rs.slice(1).filter((r) => r.status === 200).length);
      const v = ok200(await W("vw", "dailyMonth", { day: `${s.m}-06` }));
      deepStrictEqual(v.report.inc.total, n);
    },
  });
}});

Deno.test({ name: "뒤 달 마감 × 앞 달 줄 넣기(PR #147 검수 중간 1): 마감 전에 넣은 것만 남고, 마감 뒤에는 409 later_closed · 마감한 달 숫자는 그 뒤로 그대로", ...opts, fn: async () => {
  await race(["dailyMonthClose", "dailyEntrySave"], {
    rounds: R, setup: async () => { await clearClosed(); const a = String(k++ % 11 + 1).padStart(2, "0"), b = String(Number(a) + 1).padStart(2, "0"); return { a: `2021-${a}`, b: `2021-${b}` }; },
    calls: [(s: J) => W("ad", "dailyMonthClose", { month: s.b }), (s: J) => W("ed", "dailyEntrySave", { day: `${s.a}-20`, values: row("new", "regular", "가상경합앞달") })],
    check: async (rs, s) => {
      deepStrictEqual(rs[0].status, 200, "마감");
      ok(rs[1].status === 200 || (rs[1].status === 409 && rs[1].json.code === "later_closed"), JSON.stringify(rs[1].json));
      const [{ n }] = await sql`select count(*)::int as n from daily.entries where workspace_id = ${WS} and day = ${s.a + "-20"} and deleted_at is null`;
      deepStrictEqual(n, rs[1].status === 200 ? 1 : 0);
      const v0 = ok200(await W("vw", "dailyMonth", { day: `${s.b}-10` })).report;
      no409(await W("ed", "dailyEntrySave", { day: `${s.a}-21`, values: row("new", "regular", "가상경합앞달") }));
      deepStrictEqual(ok200(await W("vw", "dailyMonth", { day: `${s.b}-10` })).report, v0, "마감한 달 숫자 그대로");
    },
  });
  await clearClosed();
}});

Deno.test({ name: "작업공간 마감 잠금(12-15 확인 검수 ⑤): 앞 달에 쓰는 거래가 열려 있는 동안 뒤 달 마감은 기다리고, 끝난 뒤 마감 — 잠금을 지우면 떨어짐", ...opts, fn: async () => {
  // 경합 틀은 출발 순서만 바꿔 '먼저 끝난 쪽'이 늘 같을 수 있어(검수에서 잠금을 지워도 통과함을 확인) 여기서는 순서를 손으로 고정한다:
  // ① 앞 달(1월) 쓰기 거래를 열어 잠금까지 잡고 ② 그동안 뒤 달(2월) 마감을 보내 ③ 마감이 끝나지 않았음을 본 뒤 ④ 줄을 넣고 거래를 끝낸다.
  for (let i = 0; i < R; i++) {
    await clearClosed();
    const y = 2022 + i, a = `${y}-01-20`, b = `${y}-02`;
    const v0 = ok200(await W("vw", "dailyMonth", { day: `${b}-10` })).report;
    let done = false;
    let closing: Promise<{ status: number; json: J }> | null = null;
    await sql.begin(async (tx) => {
      await openFor(tx as unknown as Tx, WS, a);
      await chainOpen(tx as unknown as Tx, WS, a);
      closing = W("ad", "dailyMonthClose", { month: b }).then((r) => { done = true; return r; });
      await new Promise((r) => setTimeout(r, 600));
      ok(!done, `${y}: 앞 달 쓰기 거래가 열린 동안 뒤 달 마감이 끝나면 안 됨(작업공간 마감 잠금)`);
      await tx`insert into daily.entries (workspace_id, day, kind, sub, course, student_name) values (${WS}, ${a}, 'in', 'new', 'regular', '가상경합잠금')`;
    });
    ok200(await closing!, "앞 달 거래가 끝난 뒤 마감");
    const v1 = ok200(await W("vw", "dailyMonth", { day: `${b}-10` })).report;
    deepStrictEqual([v1.prev.regular, v1.cur.regular], [v0.prev.regular + 1, v0.cur.regular + 1], "마감 전에 들어간 줄이 마감한 달 숫자에 들어 있음");
    no409(await W("ed", "dailyEntrySave", { day: `${y}-01-21`, values: row("new", "regular", "가상경합잠금") }));
    deepStrictEqual(ok200(await W("vw", "dailyMonth", { day: `${b}-10` })).report, v1, "마감한 달 숫자 그대로");
  }
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await closeAll(); } });
