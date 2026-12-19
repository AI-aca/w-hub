import "../local/guard_first.ts"; // 맨 앞: 시험 DB 지킴이(실서버에 닿지 않게)
// 서버 권한 표(docs/점수/권한표.json — tools/score/perm-table.mjs 가 만듦)를 도는 검사(항목 171, 총괄 msg_cc23168edcd3).
//   표의 동작 × 계정마다 화면을 거치지 않고 직접 부른다. 계정 열(원장 · 관리자 · 입력 · 열람 · 권한 없음 · 승인 대기 · 다른 작업공간)은
//   권한 검사가 입력 읽기보다 먼저라(lib/registry.ts inTx) 작업공간만 주고 부른다:
//     막힘 = 401 · 403 이어야 함. 열림 = 401 · 403 이 아니어야 함(입력이 비어 400 이 나와도 권한은 지난 것).
//   다른 센터 열은 이 센터(센터 1) 자료를 가리켜야 잴 수 있어, 요청 모양을 적은 동작만 잰다(BODY). 같은 요청을 이 센터 관리자(대조)가 부르면 막히지 않아야 함.
//     적지 않은 동작은 '못 잼'(통과로 치지 않음). 내신 · 기출 분석의 다른 센터 경우는 tests/server/naesin_access_test.ts (다) 가 잰다.
//   돌리기(tests/server 에서, db_reset 뒤): deno test -A perm_table_test.ts   환경: PERM_BATCH(기본 1) · PERM_OUT(결과 jsonl, 없으면 안 씀)
import { ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";

const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8098);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
// 바깥 AI 로는 나가지 않게(열린 계정이 빈 요청으로 불러도): 빈 결과
const realFetch = globalThis.fetch;
globalThis.fetch = ((u: string | URL | Request, init?: RequestInit) => String(u instanceof Request ? u.url : u).startsWith("https://generativelanguage.googleapis.com/")
  ? Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }), { headers: { "content-type": "application/json" } }))
  : realFetch(u, init)) as typeof fetch;
const { handle } = await import("../../supabase/functions/api/handler.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
type R = { status: number; json: J };
async function call(body: J): Promise<R> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  const text = await res.text();
  let json: J = {};
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, json };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };

const TABLE = JSON.parse(await Deno.readTextFile(new URL("../../docs/점수/권한표.json", import.meta.url)));
const BATCH = Number(Deno.env.get("PERM_BATCH") ?? "1");
const OUT = Deno.env.get("PERM_OUT") ?? "";
const ROWS = (TABLE.rows as J[]).filter((r) => r.batch === BATCH);
const T: Record<string, string> = {}, C: Record<string, number> = {}, S: J = {};
const MARK = "권한표가상학생"; // 이 센터(센터 1)에만 둔 가상 학생 이름 — 다른 센터 계정 응답에 보이면 섞인 것

/** 다른 센터 열의 요청 모양(이 센터 자료를 가리킴). judge 가 있으면 상태 말고 그것으로 막혔는지 가름 */
const BODY: Record<string, { body: () => J; judge?: (r: R) => Promise<string> }> = {
  studentGet: { body: () => ({ id: S.stu }) },
  studentScores: { body: () => ({ id: S.stu }) },
  studentClass: { body: () => ({ id: S.stu }) },
  studentAdmission: { body: () => ({ id: S.stu }) },
  studentSave: { body: () => ({ id: S.stu, ver: S.ver, name: MARK, center_id: C.A }) },
  studentArchive: { body: () => ({ id: S.stu, archived: false }) },
  studentTrackSave: { body: () => ({ student_id: S.stu, school_year: 2028, status: "active" }) },
  // 여러 명 등록: 이 센터에 학생을 두려 하면 줄마다 실패여야 함(200 이어도) — 그 이름 학생이 생기지 않았는지로 가름
  studentBulkSave: { body: () => ({ rows: [{ name: "권한표여럿", center_id: C.A }] }),
    judge: async (r) => { const [{ n }] = await sql`select count(*)::int as n from people.students where name = '권한표여럿'`; if (n) { await sql`delete from people.students where name = '권한표여럿'`; } return n ? `열림(이 센터에 학생이 생김 · ${r.status})` : `막힘(${r.status})`; } },
  // 목록: 열려 있되 이 센터 학생이 섞이지 않아야 함
  studentList: { body: () => ({}), judge: (r) => Promise.resolve(r.status !== 200 ? `막힘(${r.status})` : JSON.stringify(r.json).includes(MARK) ? "섞임(이 센터 학생이 보임)" : "열림 · 섞임 없음") },
};

Deno.test({ name: "준비: 작업공간 A 영역 모두 켜기 · 계정 8종 · 이 센터 가상 학생", ...opts, fn: async () => {
  T.own = await login("owner@test.kr");
  const cs = (await call({ action: "me", token: T.own })).json.centers as J[];
  const wsc = (ws: string) => cs.filter((c) => c.workspace_id === ws);
  C.A = wsc("weiz")[0]?.id; C.B = wsc("weiz")[1]?.id;
  ok(C.A && C.B && wsc("yonsei")[0], "시험 DB 의 센터");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz'`;
  const areas = (wsA: string) => sql`select area from core.workspace_areas where workspace_id = ${wsA}`.then((x) => x.map((r) => r.area as string));
  const A = await areas("weiz"), B = await areas("yonsei");
  const all = (ws: string, list: string[], role: string, cids: number[] | null = null) => list.map((area) => ({ workspace_id: ws, area, role, center_ids: cids }));
  const acc: [string, J[]][] = [["adm", all("weiz", A, "admin")], ["ed", all("weiz", A, "editor")], ["vw", all("weiz", A, "viewer")], ["none", []],
    ["pend", all("weiz", A, "admin")], ["oc", all("weiz", A, "admin", [C.B])], ["ows", all("yonsei", B, "admin")], ["ctl", all("weiz", A, "admin", [C.A])]];
  for (const [u, ms] of acc) {
    await login(`pt-${u}@test.kr`);
    const r = await call({ action: "userSave", token: T.own, email: `pt-${u}@test.kr`, status: "approved", memberships: ms });
    ok(r.status === 200, `${u} 계정 ${JSON.stringify(r.json)}`);
    T[u] = await login(`pt-${u}@test.kr`);
    ok(T[u], `${u} 세션`);
  }
  await sql`update core.users set status = 'pending' where email = 'pt-pend@test.kr'`; // 세션을 쥔 채 대기로
  const s = await call({ action: "studentSave", token: T.own, ws: "weiz", name: MARK, center_id: C.A, school_name: "가상중학교" });
  ok(s.status === 200, `가상 학생 ${JSON.stringify(s.json)}`);
  S.stu = s.json.id; S.ver = s.json.ver;
}});

const ROLE_COLS = ["own", "adm", "ed", "vw", "none", "pend", "ows"];
const res: J[] = [];
Deno.test({ name: `표 묶음 ${BATCH}: 동작 × 계정`, ...opts, fn: async () => {
  for (const r of ROWS) {
    for (const c of ROLE_COLS) {
      const want = r.expect[c] as string;
      const got = await call({ action: r.action, token: T[c], ws: "weiz" });
      const blocked = got.status === 401 || got.status === 403;
      const okay = want === "막힘" ? blocked : want === "열림" ? !blocked : false;
      res.push({ action: r.action, col: c, want, status: got.status, code: got.json.code ?? null, ok: okay, measured: want === "막힘" || want === "열림" });
    }
    // 다른 센터(+ 대조)
    const want = r.expect.oc as string, b = BODY[r.action];
    if (!b) { res.push({ action: r.action, col: "oc", want, ok: false, measured: false, why: r.mod.startsWith("students/") ? "요청 모양을 적지 않음" : "tests/server/naesin_access_test.ts (다) 가 잼" }); continue; }
    const got = await call({ action: r.action, token: T.oc, ws: "weiz", ...b.body() });
    const said = b.judge ? await b.judge(got) : (got.status === 403 || got.status === 404 || got.status === 401) ? `막힘(${got.status})` : `열림(${got.status})`;
    // 센터 범위 동작: 막히거나(403 · 404), 열려도 이 센터 자료가 섞이지 않아야 함(judge 가 가름). 센터 범위가 아닌 동작: 막히지 않아야 함
    const okay = want === "센터 자료 막힘 · 섞임 없음" ? /^막힘|^열림 · 섞임 없음/.test(said) : /^열림/.test(said) && !/섞임\(/.test(said);
    const ctl = await call({ action: r.action, token: T.ctl, ws: "weiz", ...b.body() });
    const ctlSaid = b.judge ? await b.judge(ctl) : `${ctl.status}`;
    if (r.action === "studentArchive" || r.action === "studentSave") { const g = await call({ action: "studentGet", token: T.own, ws: "weiz", id: S.stu }); S.ver = g.json.student?.ver ?? S.ver; }
    res.push({ action: r.action, col: "oc", want, status: got.status, said, ok: okay, measured: true, ctl: ctlSaid, ctlOk: b.judge ? !/^막힘/.test(ctlSaid) : !(ctl.status === 401 || ctl.status === 403 || ctl.status === 404) });
  }
  if (OUT) await Deno.writeTextFile(OUT, res.map((x) => JSON.stringify(x)).join("\n") + "\n");
  const measured = res.filter((x) => x.measured), bad = measured.filter((x) => !x.ok || x.ctlOk === false), un = res.filter((x) => !x.measured);
  console.log(`묶음 ${BATCH}: 동작 ${ROWS.length} · 칸 ${res.length} · 잰 칸 ${measured.length} · 맞음 ${measured.length - bad.length} · 아님 ${bad.length} · 못 잼 ${un.length}`);
  for (const x of bad) console.log(`  아님 ${x.action} × ${x.col}: 기대 ${x.want} · 받음 ${x.status}${x.code ? " " + x.code : ""}${x.said ? " " + x.said : ""}${x.ctlOk === false ? ` · 대조 ${x.ctl}` : ""}`);
  ok(bad.length === 0, `표와 다른 칸 ${bad.length}`);
}});

Deno.test({ name: "끝", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
