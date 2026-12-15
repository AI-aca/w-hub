// 6단계 옮기기(record·sci 공통 matchSql) 학생 맞추기 vs 화면의 같은 학생 찾기(areas/students/actions.ts sameName — 여러 명 등록 '같은 학생').
// 로컬 Postgres(db_reset 후, 기본 :5433 — SUPABASE_DB_URL 로 바꿈). 지어낸 가상 학생만. 만든 학생은 끝에 지운다.
// CI 는 record_test.ts 가 이 파일을 가져와 함께 돈다(워크플로 줄을 늘리지 않음). 이 파일이 먼저 돌고 자기 것을 지운다.
//   ① 빈칸 글자 묶음이 화면(actions.ts NAME_SPACE)·JS \s 와 같다
//   ② 옛 학생 줄 10가지 — 옮기기 결정이 화면과 같거나, 다르면 '확인 필요'로 멈추는 쪽(안전)만 있다. 같은 사람이 둘 생기거나 다른 사람에게 잇는 일 0
//   ③ 옛 자료 안에서 빈칸만 다른 같은 이름 둘 → 둘 다 넣지 않음(review_dup)
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "../server/fake_google.ts";
import { matchSql, NAME_SPACE } from "../../tools/migrate/jobs/admission_common.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8098);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
Deno.env.set("SUPABASE_DB_URL", URL);
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;

Deno.test("이름 빈칸 글자: 옮기기 = 화면 = JS \\s", async () => {
  const screen = await import("../../supabase/functions/api/areas/students/actions.ts");
  eq(NAME_SPACE, screen.NAME_SPACE, "옮기기와 화면의 빈칸 글자 묶음이 같다");
  const re = new RegExp(`^[${NAME_SPACE}]$`);
  const diff: number[] = [];
  for (let c = 0; c <= 0xffff; c++) if (re.test(String.fromCharCode(c)) !== /^\s$/.test(String.fromCharCode(c))) diff.push(c);
  eq(diff, [], "0~FFFF 에서 JS \\s 와 같다");
});

Deno.test({ name: "옮기기 학생 맞추기 vs 화면 같은 학생(가상 10가지)", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const jwks = serveJwks(JWKS_PORT);
  const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
  const { handle } = await import("../../supabase/functions/api/handler.ts");
  const call = async (body: J): Promise<J> =>
    await (await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }))).json();
  const made: string[] = [];
  try {
    const tok = (await call({ action: "login", credential: await googleToken({ email: "owner@test.kr", name: "원장" }) })).token;
    const C: Record<string, number> = {};
    for (const c of (await call({ action: "me", token: tok })).centers) if (c.workspace_id === "weiz") C[c.name] = c.id;
    const W = (action: string, b: J) => call({ action, token: tok, ws: "weiz", ...b });
    // W-HUB 에 이미 있는 학생(화면으로 만듦 — 이름·학교는 화면 규칙으로 정리되어 저장)
    const mk = async (name: string, school: string, center: string, no = 0) => {
      const r = await W("studentSave", { name, school_name: school, center_id: C[center], name_no: no });
      made.push(r.id);
      return r.id as string;
    };
    const ddo = await mk("가상 또", "가상중", "송도");
    await mk("가상라", "가상중", "송도", 1);
    const ma = await mk("가상마", "가상중", "송도");
    await sql`update people.students set status = 'archived' where id = ${ma}`; // 보관
    await mk("가상바", "가상중", "청라");
    await mk("가상사", "가상중", "송도"); await mk("가상사", "가상중", "송도", 1);
    const before = (await sql`select count(*)::int as n from people.students where workspace_id = 'weiz'`)[0].n;

    // 옛 학생 줄(이름·학교·센터) — 옮기기 extract 와 같게 앞뒤 보통 빈칸만 떼어 넣는다
    const bt = (s: string) => s.replace(/^ +| +$/g, "");
    type Case = { id: string; name: string; school: string; center: string; move: string; screen: string };
    const cases: Case[] = [
      { id: "k1", name: "가상 또", school: "가상중", center: "송도", move: "link", screen: "same" },
      { id: "k2", name: "가상  또", school: "가상중", center: "송도", move: "link", screen: "same" }, // 안쪽 두 칸
      { id: "k3", name: "가상 또", school: "가상중", center: "송도", move: "link", screen: "same" }, // NBSP
      { id: "k3b", name: "가상　또 ", school: "가상중", center: "송도", move: "link", screen: "same" }, // 전각 빈칸 · 뒤에 가는 빈칸
      { id: "k4", name: "가상 또", school: "가상중학교", center: "송도", move: "review_match", screen: "same" }, // 학교 글자 다름 → 사람이 봄
      { id: "k5", name: " 가상 또 ", school: " 가상중 ", center: "송도센터", move: "link", screen: "same" },
      { id: "k6", name: "가상라", school: "가상중", center: "송도", move: "review_match", screen: "saved" }, // W-HUB 에 동명이인 번호 1 한 명만
      { id: "k7", name: "가상마", school: "가상중", center: "송도", move: "review_match", screen: "saved" }, // 보관 학생
      { id: "k8", name: "가상바", school: "가상중", center: "송도", move: "review_match", screen: "saved" }, // 다른 센터
      { id: "k9", name: "가상사", school: "가상중", center: "송도", move: "review_match", screen: "same" }, // W-HUB 동명이인 둘
      { id: "k10", name: "가상새", school: "가상중", center: "송도", move: "new", screen: "saved" },
    ];
    await sql`create temp table _in (d jsonb)`;
    await sql`create temp view _rows as select x->>'t' as t, x from _in, jsonb_array_elements(d->'rows') as e(x)`; // run.ts 의 IN_ROWS 와 같은 열(여기는 _in 을 바꿔 가며 쓰므로 보기)
    const got: Record<string, { act: string; sid: string | null }> = {};
    for (const k of cases) { // 한 줄씩(옛 자료 안 같은 이름 규칙에 걸리지 않게)
      await sql`delete from _in`;
      await sql`insert into _in values (${sql.json({ rows: [{ t: "student", id: k.id, name: bt(k.name), school: bt(k.school), center: bt(k.center.replace("센터", "")) }], opts: {} } as never)})`;
      const [m] = await sql.unsafe(matchSql({ source: "zz_match", aliasKey: "x->>'id'", year: "2028" }));
      got[k.id] = { act: m.act, sid: m.sid };
    }
    const screen: Record<string, string> = {};
    for (const k of cases) { // 화면: 여러 명 등록 한 줄(같은 학생이면 'same', 아니면 저장 → 바로 지움)
      const r = (await W("studentBulkSave", { rows: [{ key: k.id, name: k.name, school_name: k.school, center_id: C[k.center.replace("센터", "")] }] })).results[0];
      if (r.result === "saved") await sql`delete from people.students where id = ${r.id}`;
      screen[k.id] = r.result;
    }
    eq(Object.fromEntries(cases.map((k) => [k.id, [got[k.id].act, screen[k.id]]])), Object.fromEntries(cases.map((k) => [k.id, [k.move, k.screen]])), "옮기기·화면 결정");
    for (const k of cases.filter((k) => k.move === "link")) eq(got[k.id].sid, ddo, `${k.id}: 화면이 같은 학생으로 보는 그 학생에게 잇는다`);
    // 위험한 다름 0: 화면이 같은 학생인데 옮기기가 새로 만들거나, 화면이 다른 학생인데 옮기기가 잇는 일
    const risky = cases.filter((k) => (got[k.id].act === "new" && screen[k.id] === "same") || (got[k.id].act === "link" && screen[k.id] !== "same"));
    eq(risky.map((k) => k.id), [], "같은 사람이 둘 생기거나 다른 사람에게 잇는 일 없음");

    // --same-center=link(총괄 결정 12-08): 학교 글자만 다른 k4 만 잇기로 바뀌고(화면도 같은 학생), 나머지 결정은 그대로 — 다른 사람에게 잇는 일 0
    const gotL: Record<string, { act: string; sid: string | null }> = {};
    for (const k of cases) {
      await sql`delete from _in`;
      await sql`insert into _in values (${sql.json({ rows: [{ t: "student", id: k.id, name: bt(k.name), school: bt(k.school), center: bt(k.center.replace("센터", "")) }], opts: { same_center: "link" } } as never)})`;
      const [m] = await sql.unsafe(matchSql({ source: "zz_match", aliasKey: "x->>'id'", year: "2028" }));
      gotL[k.id] = { act: m.act, sid: m.sid };
    }
    eq(Object.fromEntries(cases.map((k) => [k.id, gotL[k.id].act])), Object.fromEntries(cases.map((k) => [k.id, k.id === "k4" ? "link" : k.move])), "link 일 때 옮기기 결정");
    eq(gotL.k4.sid, ddo);
    eq(cases.filter((k) => gotL[k.id].act === "link" && screen[k.id] !== "same").map((k) => k.id), [], "link 여도 화면이 다른 학생으로 보는 학생에게 잇는 일 없음");

    // 옛 자료 안에서 빈칸만 다른 같은 이름 둘 → 둘 다 넣지 않음
    await sql`delete from _in`;
    await sql`insert into _in values (${sql.json({ rows: [{ t: "student", id: "d1", name: "가상 하", school: "가상중", center: "송도" }, { t: "student", id: "d2", name: "가상 하", school: "가상중", center: "송도" }], opts: {} } as never)})`;
    eq((await sql.unsafe(matchSql({ source: "zz_match", aliasKey: "x->>'id'", year: "2028" }))).map((m) => m.act), ["review_dup", "review_dup"], "옛 자료 안 같은 이름(빈칸만 다름)");
    await sql`drop view _rows`;
    await sql`drop table _in`;
    eq((await sql`select count(*)::int as n from people.students where workspace_id = 'weiz'`)[0].n, before, "화면 시험으로 만든 학생은 지웠다");
  } finally {
    if (made.length) {
      await sql`delete from people.student_tracks where student_id = any(${made}::uuid[])`;
      await sql`delete from people.students where id = any(${made}::uuid[])`;
    }
    await sql.end();
    await jwks.shutdown();
  }
}});
