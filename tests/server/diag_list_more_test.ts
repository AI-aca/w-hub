// 온라인 진단의 긴 목록: 한도를 넘는 응시 · 입장 코드가 말없이 빠지지 않는다(로컬 Postgres, db_reset 뒤 · 가짜 구글 · 가상 자료).
//   채점 관리(diagGradeList): 연도 · 최근 1개월 · 시험지 · 상태를 자르기 전에 거름 · 전체 수(total) · 더 불러오기(want).
//   응시 관리(diagSessions 와 그 단추들): 다른 시험지의 코드가 아무리 많아도 이 시험지의 줄이 그대로.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { readFileSync } from "node:fs";
import { deepStrictEqual as eq } from "node:assert";
import { type J, ok200, opts, world } from "./diag_world.ts";
import { cut, MAX, STEP, wantIn } from "../../supabase/functions/api/lib/diag_more.ts";

const { sql, W, accounts, paper } = await world(8107, 8108);
const A: J = {}, B: J = {};
/** 가상 응시 n 개: day 에 시험(없으면 at 에 제출만) */
const add = async (p: J, n: number, name: string, o: { day?: string; at?: string; st?: string }) => await sql`insert into assess.attempts
  (assessment_id, taker_name, grade_at, test_date, submitted_at, status, grade_status, total_score, max_score, source, created_by, updated_by)
  select (select assessment_id from bank.papers where id = ${p.pid}), ${name} || g, '중2', ${o.day ?? null}::date, ${o.at ?? null}::timestamptz, 'submitted', ${o.st ?? "confirmed"}, 1, 10, 'legacy', 'many', 'many'
  from generate_series(1, ${n}::int) g`;
const grade = async (b: J = {}) => ok200(await W("de", "diagGradeList", b));
const count = (d: J) => [d.rows.length, d.total];

Deno.test({ name: "줄 수: 안 보내거나 이상한 값이면 500 · 5,000 까지 · 화면의 수와 같음", ...opts, fn: () => {
  eq([undefined, null, "900", 1.5, -1, 0, 499, 500, 1000, 5000, 9999].map(wantIn), [500, 500, 500, 500, 500, 500, 500, 500, 1000, 5000, 5000]);
  eq(cut([{ n: 3, id: 1 }, { n: 3, id: 2 }]), { rows: [{ id: 1 }, { id: 2 }], total: 3 });
  eq(cut([]), { rows: [], total: 0 });
  const web = readFileSync(new URL("../../web/src/areas/diag/common.ts", import.meta.url), "utf8");
  eq(web.match(/STEP = (\d+), MAX_ROWS = (\d+)/)?.slice(1).map(Number), [STEP, MAX]);
}});

Deno.test({ name: "준비: 시험지 둘 · 가상 응시 1,245건(작년 600 · 재작년 640 · 한 달 안 5)", ...opts, fn: async () => {
  await accounts("dg"); Object.assign(A, await paper("가상 긴 시험지")); Object.assign(B, await paper("가상 다른 시험지"));
  await add(A, 600, "가상작년", { day: "2025-05-05" }); await add(B, 340, "가상재작년", { day: "2024-05-05" }); await add(A, 300, "가상재작년채점", { day: "2024-06-06", st: "graded" });
  await add(B, 5, "가상최근", { day: "2026-12-20" });
}});

Deno.test({ name: "채점 관리: 시험지를 안 고르고 오래된 해를 골라도 그해 응시가 모두 셈에 들고, 늘려 받으면 다 나옴", ...opts, fn: async () => {
  const all = await grade(); // 거르지 않음(앞 판 화면도 이렇게 부름)
  eq([...count(all), all.recent, all.years], [500, 1245, false, ["2026", "2025", "2024"]]);
  const more = await grade({ want: 1500 });
  eq([...count(more), new Set((more.rows as J[]).map((r) => r.id)).size], [1245, 1245, 1245]);
  eq((more.rows as J[]).slice(0, 500).map((r) => r.id), (all.rows as J[]).map((r) => r.id), "늘려 받아도 앞줄은 그대로");
  const y = await grade({ year: "2024" });
  eq([...count(y), (y.rows as J[]).every((r) => String(r.test_date).startsWith("2024"))], [500, 640, true], "최근 500건 밖의 해");
  eq(count(await grade({ year: "2024", want: 1000 })), [640, 640]);
  eq(count(await grade({ year: "2024", status: "graded" })), [300, 300], "상태도 같이");
  eq(count(await grade({ year: "2024", paper_id: B.pid })), [340, 340], "시험지도 같이");
  eq(count(await grade({ year: "2019" })), [0, 0]);
}});

Deno.test({ name: "채점 관리: 최근 1개월 — 최근 것만 · 처음 열 때 최근 것이 없고 앞 것만 있으면 거르지 않음 · 사람이 켰으면 그대로", ...opts, fn: async () => {
  const since = "2026-12-01", got = async (b: J) => { const d = await grade({ since, ...b }); return [...count(d), d.recent]; };
  eq(await got({}), [5, 5, true]);
  eq(await got({ auto: true }), [5, 5, true]);
  eq(await got({ auto: true, paper_id: A.pid }), [500, 900, false], "최근 응시가 없는 시험지");
  eq(await got({ paper_id: A.pid }), [0, 0, true]);
  eq((await grade({ since, paper_id: A.pid })).years, ["2025", "2024"], "연도 고르기는 거르기 전의 해");
  eq(await got({ year: "2024" }), [0, 0, true]);
  eq((await W("de", "diagGradeList", { since: "2026-13-01" })).status, 400);
}});

Deno.test({ name: "응시 날짜는 한국 날짜: 응시일이 없으면 제출 시각으로(한국 1월 1일 0시 반 = 새해)", ...opts, fn: async () => {
  await add(B, 1, "가상새해", { at: "2022-12-31T15:30:00Z" }); await add(B, 1, "가상묵은해", { at: "2022-12-31T14:30:00Z" });
  const of = async (b: J) => ((await grade(b)).rows as J[]).map((r) => r.taker_name);
  eq([await of({ year: "2023" }), await of({ year: "2022" })], [["가상새해1"], ["가상묵은해1"]]);
  eq(await of({ paper_id: B.pid, since: "2023-01-01" }).then((x) => x.includes("가상새해1") && !x.includes("가상묵은해1")), true);
}});

Deno.test({ name: "응시 관리: 한 시험지의 코드가 500개를 넘으면 전체 수로 알리고 늘려 받음 · 단추를 눌러도 이 시험지의 줄만, 줄지 않음", ...opts, fn: async () => {
  const code = async (p: J, n: number, t: string, h: string) => await sql`insert into assess.diag_sessions (workspace_id, paper_id, code_hash, taker_name, grade, class_name, code_expires_at, created_by, created_at)
    select 'yonsei', ${p.pid}, md5(${h} || g) || md5(${h} || g), ${h} || g, '중2', '', now() + interval '1 hour', 'many', ${t}::timestamptz from generate_series(1, ${n}::int) g`;
  await code(A, 620, "2026-01-01", "가상앞"); await code(B, 700, "2026-02-01", "가상뒤"); // 뒤에 다른 시험지의 코드가 700개
  const list = async (b: J) => ok200(await W("de", "diagSessions", b));
  eq([count(await list({ paper_id: A.pid })), count(await list({ paper_id: A.pid, want: 1000 }))], [[500, 620], [620, 620]]);
  const first = (await list({ paper_id: A.pid, want: 1000 })).rows.at(-1) as J, ofA = (d: J) => (d.rows as J[]).every((r) => r.paper_id === A.pid);
  const off = ok200(await W("de", "diagSessionRevoke", { id: first.id, want: 1000 }));
  eq([...count(off), ofA(off), (off.rows as J[]).find((r) => r.id === first.id)?.status], [620, 620, true, "revoked"], "못 쓰게 한 뒤");
  const made = ok200(await W("de", "diagSessionIssue", { client_key: crypto.randomUUID(), paper_id: A.pid, taker_name: "가상새코드", grade: "중2", want: 1000 }));
  eq([...count(made), ofA(made), made.rows[0].taker_name], [621, 621, true, "가상새코드"], "발급한 뒤");
}});
