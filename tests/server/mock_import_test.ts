// 4-C 서버 시험: 성적 › 모의고사 엑셀 가져오기(mockImportCheck·mockImport)·성적 추이 자료(mockTrend). 로컬 Postgres(db_reset 후), mock_test.ts 다음에 같은 DB 에서 돌아도 되게
// 학년도 2030·새 계정(imp-*)·새 학생만 쓴다. 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
//   권한(관리만, 서버가 막음 D-05) · 미리보기는 아무것도 쓰지 않음 · 새 시험 만들기(문항·커트라인·응시 줄·점수·칸 기록) · 우리 센터 = 명부 학생, 과거 자료용 센터 = 보존용 기록 ·
//   덮어쓰기(점수만, 바뀐 칸만, 파일에 없는 응시자 그대로) · 미리보기 뒤 변경 = 충돌 · 전부 아니면 없음(음수·명부에 없는 학생·센터·센터 범위·문항 구성 다름) ·
//   칸 수 한도 없음 · 만점을 넘는 점수는 만점으로 · 큰 파일(25,000칸) · 가져온 칸 되돌리기 · 실전특강 연결 없음(문서 61: 가져온 점수는 실전특강 평가 칸에 들어가지 않음) · 성적 추이 자료(보존용 이름 가림·반·센터).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT2", 8093);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const T: J = {}, S: J = {}, C: J = {}, I: J = {};
const ok200 = (r: { status: number; json: J }, m = "") => { eq(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
const Y = 2030;
/** 가져오기 몸통(화면 tool.ts 가 엑셀을 읽어 만드는 모양): 수학 2문항(대수 10·기하 5), 과학 1문항(물리 10) */
const base = (rows: J[], o: J = {}) => ({
  file: "시험.xlsx", school_year: Y, round: 1, title: "가상 가져오기 모의고사",
  items: { math: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "기하", max: 5 }], sci: [{ no: "1-1", area: "물리", max: 10 }] },
  cutoffs: [{ name: "서울, 경기, KSA", math: 15, sci: 6 }, { name: "광주", math: null, sci: 5 }], rows, ...o,
});
const count = async () => (await sql`select (select count(*) from assess.assessments where workspace_id = 'weiz' and school_year = ${Y})::int as e,
  (select count(*) from assess.attempts a join assess.assessments x on x.id = a.assessment_id where x.school_year = ${Y})::int as a,
  (select count(*) from assess.item_scores s join assess.attempts a on a.id = s.attempt_id join assess.assessments x on x.id = a.assessment_id where x.school_year = ${Y})::int as s,
  (select count(*) from assess.attempt_log l join assess.assessments x on x.id = l.assessment_id where x.school_year = ${Y})::int as l`)[0];
const expectOf = (c: J) => ({ exists: c.exists, exam_id: c.exam_id, ver: c.ver, revs: c.revs });

Deno.test({ name: "준비: 계정(관리·입력·열람·다래만 관리·수업)·학생(동명이인 번호·같은 이름 두 명)·과거 자료용 센터", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.name] = c.id;
  const users: [string, J[]][] = [
    ["imp-adm", [{ workspace_id: "weiz", area: "scores_mock", role: "admin" }]],
    ["imp-ed", [{ workspace_id: "weiz", area: "scores_mock", role: "editor" }]],
    ["imp-vw", [{ workspace_id: "weiz", area: "scores_mock", role: "viewer" }]],
    ["imp-cadm", [{ workspace_id: "weiz", area: "scores_mock", role: "admin" }]],
    ["imp-wk", [{ workspace_id: "weiz", area: "scores_weekly", role: "admin" }, { workspace_id: "weiz", area: "class", role: "admin" }]],
  ];
  for (const [u, memberships] of users) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships }), u);
    T[u] = await login(`${u}@test.kr`);
  }
  await sql`update core.memberships set center_ids = ${[C["청라"]]} where email = 'imp-cadm@test.kr' and area = 'scores_mock'`;
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`;
  for (const [k, name, no, c, school] of [["가온", "가온", 0, "송도", ""], ["나래", "나래", 0, "송도", ""], ["나래1", "나래", 1, "송도", ""], ["다솜", "다솜", 0, "청라", ""],
    ["라온a", "라온", 0, "송도", "가중"], ["라온b", "라온", 0, "송도", "나중"], ["마루", "마루", 0, "달빛(지역)", ""]] as const) {
    S[k] = ok200(await W(T.owner, "studentSave", { name, name_no: no, center_id: C[c], school_name: school }), k).id;
  }
  await sql`insert into org.centers (workspace_id, name, kind) values ('weiz', '대치', 'past') on conflict (workspace_id, name) do nothing`;
  C.대치 = (await sql`select id::int as id from org.centers where workspace_id = 'weiz' and name = '대치'`)[0].id;
}});

Deno.test({ name: "권한: 가져오기는 관리만(입력·열람·다른 작업공간·수업 권한은 서버가 거절, D-05)", ...opts, fn: async () => {
  const b = base([{ name: "가온", center: "송도", m: [1, 2], s: [3] }]);
  for (const u of ["imp-ed", "imp-vw", "imp-wk"]) {
    eq((await W(T[u], "mockImportCheck", b)).status, 403, `${u} 미리보기`);
    eq((await W(T[u], "mockImport", { ...b, expect: { exists: false } })).status, 403, `${u} 실행`);
  }
  eq((await call({ action: "mockImport", token: T["imp-adm"], ws: "yonsei", ...b, expect: { exists: false } })).status, 403, "작업공간 B");
  eq((await count()).e, 0, "아무 시험도 생기지 않음");
}});

Deno.test({ name: "미리보기 → 실행: 새 시험(문항·커트라인), 우리 센터 = 명부 학생(이름 끝 번호·'센터' 글자·'달빛' → 달빛(지역)), 과거 자료용 센터 = 보존용 기록, 칸 기록", ...opts, fn: async () => {
  const rows = [
    { name: "가온", center: "송도", m: [10, 0], s: [7.5] }, { name: "나래1", center: "송도센터", m: [3, null], s: [null] },
    { name: "다솜", center: "청라", m: [null, null], s: [9] }, { name: "마루", center: "달빛", m: [4, 5], s: [1] },
    { name: "옛 학 생", center: "대치", m: [6, 1], s: [2] }, { name: "", center: "송도", m: [1, 1], s: [1] }];
  const before = await count();
  const c = ok200(await W(T["imp-adm"], "mockImportCheck", base(rows)));
  eq([c.exists, c.reg, c.keep, c.rows, c.cells, c.changes, c.errors], [false, 4, 1, 5, 15, 11, []]);
  ok(c.notes.some((n: string) => n.includes("새 시험")) && c.notes.some((n: string) => n.includes("보존용 기록")), JSON.stringify(c.notes));
  eq(c.centers.map((x: J) => [x.text, x.name, x.kind]).sort(), [["달빛", "달빛(지역)", "current"], ["대치", "대치", "past"], ["송도", "송도", "current"], ["청라", "청라", "current"]]);
  eq(await count(), before, "미리보기는 아무것도 쓰지 않음");
  eq((await W(T["imp-adm"], "mockImport", { ...base(rows), expect: { exists: true, exam_id: 1, ver: 1, revs: { math: 0, sci: 0 } } })).status, 409, "미리보기와 다르면 충돌");
  const r = ok200(await W(T["imp-adm"], "mockImport", { ...base(rows), expect: expectOf(c) }));
  I.e = r.exam_id; eq(r.changed, 11);
  const g = ok200(await W(T["imp-adm"], "mockGet", { id: I.e }));
  eq([g.exam.title, g.items.math.map((x: J) => [x.no, x.area, x.max]), g.items.sci.map((x: J) => x.no)], ["가상 가져오기 모의고사", [["1", "대수", 10], ["2", "기하", 5]], ["1-1"]]);
  eq(g.cutoffs.map((x: J) => [x.name, x.math, x.sci, x.total]), [["서울, 경기, KSA", 15, 6, 21], ["광주", null, 5, 5]]);
  const tk = (n: string) => g.takers.find((t: J) => t.name === n);
  eq([tk("가온").student_id, tk("가온").m, tk("가온").s], [S.가온, [10, 0], [7.5]], "0점은 0, 빈칸은 빈칸");
  eq([tk("나래").student_id, tk("나래").name_no, tk("나래").m], [S.나래1, 1, [3, null]], "이름 끝 숫자 = 동명이인 번호");
  eq([tk("마루").center, tk("옛학생").keep, tk("옛학생").student_id, tk("옛학생").center_kind], ["달빛(지역)", true, null, "past"]);
  const [lg] = await sql`select count(*)::int as n, min(field) as f, max(email) as by from assess.attempt_log where assessment_id = ${I.e} and field = 'import'`;
  eq([lg.n, lg.f, lg.by], [11, "import", "imp-adm@test.kr"], "바뀐 칸마다 칸 기록");
  // 서버 바탕 4 — S2: 가져오기 한 번 = 그 시험의 바뀐 내역 한 줄(exam_import) 더
  const imp = await sql`select after from assess.attempt_log where assessment_id = ${I.e} and field = 'exam_import'`;
  eq([imp.length, imp[0].after.new_exam, imp[0].after.changed], [1, true, 11], "가져오기 요약 한 줄");
  const vw = ok200(await W(T["imp-vw"], "mockGet", { id: I.e }));
  eq(vw.takers.find((t: J) => t.keep).name, "", "보존용 기록 이름은 열람에게 안 보임");
}});

Deno.test({ name: "덮어쓰기: 점수만·바뀐 칸만, 파일의 빈칸은 기존 점수를 지우지 않음(검수 L-3), 파일에 없는 응시자 그대로, 미리보기 뒤 다른 분 입력 = 충돌(아무것도 안 넣음), 가져온 칸 되돌리기", ...opts, fn: async () => {
  const rows = [{ name: "가온", center: "송도", m: [9, 0], s: [null] }, { name: "옛학생", center: "대치", m: [6, 1], s: [2] }];
  const c = ok200(await W(T["imp-adm"], "mockImportCheck", base(rows, { title: "다른 이름", cutoffs: [] })));
  eq([c.exists, c.changes, c.blank_kept, c.untouched, c.new_takers, c.errors], [true, 1, 1, 3, 0, []]);
  ok(c.notes.some((n: string) => n.includes("빈칸 1칸은 이미 있는 점수를 비우지 않고")), JSON.stringify(c.notes));
  ok(c.notes.some((n: string) => n.includes("점수만")), JSON.stringify(c.notes));
  // 미리보기 뒤에 입력 계정이 칸 하나를 바꿈 → 실행은 충돌, 아무것도 안 넣음
  const g = ok200(await W(T["imp-ed"], "mockGet", { id: I.e }));
  const ga = g.takers.find((t: J) => t.name === "다솜");
  ok200(await W(T["imp-ed"], "mockCell", { id: I.e, attempt_id: ga.id, item_id: g.items.math[0].id, value: 2, from: null }));
  const n0 = await count();
  const bad = await W(T["imp-adm"], "mockImport", { ...base(rows, { title: "다른 이름", cutoffs: [] }), expect: expectOf(c) });
  eq([bad.status, bad.json.code], [409, "conflict"]);
  eq(await count(), n0, "충돌 = 아무것도 안 넣음");
  const c2 = ok200(await W(T["imp-adm"], "mockImportCheck", base(rows, { title: "다른 이름", cutoffs: [] })));
  ok200(await W(T["imp-adm"], "mockImport", { ...base(rows, { title: "다른 이름", cutoffs: [] }), expect: expectOf(c2) }));
  const g2 = ok200(await W(T["imp-adm"], "mockGet", { id: I.e }));
  const t = (n: string) => g2.takers.find((x: J) => x.name === n);
  eq([t("가온").m, t("가온").s, t("다솜").m, t("나래").m], [[9, 0], [7.5], [2, null], [3, null]], "파일 칸만 바뀌고(빈칸은 지우지 않음) 파일에 없는 응시자는 그대로");
  eq([g2.exam.title, g2.cutoffs.length], ["가상 가져오기 모의고사", 2], "시험 설정은 바꾸지 않음");
  // 가져온 칸 되돌리기(관리): 가온 수학 1번 10 → 9 를 되돌림
  const log = ok200(await W(T["imp-adm"], "mockLog", { id: I.e })).rows.find((l: J) => l.field === "import" && l.who === "가온" && l.subject === "수학");
  ok200(await W(T["imp-adm"], "mockRevert", { id: I.e, log_id: log.id }));
  eq(ok200(await W(T["imp-adm"], "mockGet", { id: I.e })).takers.find((x: J) => x.name === "가온").m, [10, 0]);
}});

/** 이 학생의 센터 이름 */
const at = async (n: string) => (await sql`select c.name from people.students s join org.centers c on c.id = s.center_id where s.id = ${S[n]}`)[0].name as string;
Deno.test({ name: "전부 아니면 없음: 음수·숫자 아님·배점 0 을 넘는 점수·명부에 없는 학생·같은 이름 여럿·없는 센터·담당 아닌 센터·같은 줄 두 번·문항 구성 다름", ...opts, fn: async () => {
  const n0 = await count(), c1 = await at("가온");
  const errs = async (tk: string, rows: J[], o: J = {}) => {
    const c = ok200(await W(T[tk], "mockImportCheck", base(rows, o)));
    const r = await W(T[tk], "mockImport", { ...base(rows, o), expect: expectOf(c) });
    eq(r.status, 400, JSON.stringify(r.json)); eq(r.json.code, "import_invalid");
    return c.errors.join(" / ");
  };
  ok((await errs("imp-adm", [{ name: "가온", center: "송도", m: ["1e1", 0], s: [1] }, { name: "다솜", center: "청라", m: [11, 1], s: [-1] }])).match(/틀린 점수 칸 2개.*숫자가 아닙니다.*음수/), "숫자 아님·음수(만점 초과 11 은 세지 않음)");
  ok((await errs("imp-adm", [{ name: "가온", center: c1, m: [1, 1], s: [1] }], { round: 9, items: { math: [{ no: "1", area: "대수", max: 0 }, { no: "2", area: "대수", max: 10 }], sci: [{ no: "1", area: "물리", max: 10 }] } })).match(/틀린 점수 칸 1개.*만점\(0\) 초과/), "배점이 0 인 문항은 0점으로 맞추지 않고 거절");
  // 틀106: 40자를 넘는 이름은 잘라서 찾지 않고 까닭을 말한다(앞 40자가 같은 다른 이름으로 이어지거나 잘린 이름이 남지 않게)
  ok((await errs("imp-adm", [{ name: "가상긴이름".repeat(9), center: "달빛", m: [1, 1], s: [1] }])).match(/이름이 40자를 넘는 줄 1개\(자르지 않습니다.*달빛, 45자\)/), "40자 넘는 이름");
  ok((await errs("imp-adm", [{ name: "없는학생", center: "송도", m: [1, 1], s: [1] }])).includes("명부에 없는 학생 1명"));
  ok((await errs("imp-adm", [{ name: "라온", center: "송도", m: [1, 1], s: [1] }])).includes("여럿이라 정할 수 없는 줄 1개"));
  ok((await errs("imp-adm", [{ name: "가온", center: "목동", m: [1, 1], s: [1] }])).includes("센터 명부에 없는 센터 '목동'"));
  ok((await errs("imp-cadm", [{ name: "가온", center: "송도", m: [1, 1], s: [1] }])).includes("담당 센터가 아닌 '송도'"));
  ok((await errs("imp-adm", [{ name: "가온", center: "송도", m: [1, 1], s: [1] }, { name: "가온", center: "송도센터", m: [2, 1], s: [1] }])).includes("같은 이름·센터 줄"));
  ok((await errs("imp-adm", [{ name: "가온", center: "송도", m: [1], s: [1] }], { items: { math: [{ no: "1", area: "대수", max: 10 }], sci: [{ no: "1-1", area: "물리", max: 10 }] } })).includes("수학 문항 구성"));
  // 검수 M-1: 같은 학생이 센터 표기만 다르게 두 줄('달빛'·'달빛(지역)') → 미리보기에서 걸러 알림, 실행도 400(500 아님)
  ok((await errs("imp-adm", [{ name: "마루", center: "달빛", m: [1, 1], s: [1] }, { name: "마루", center: "달빛(지역)", m: [2, 1], s: [1] }])).includes("같은 학생이 두 줄 넘게"), "센터 표기만 다른 같은 학생");
  eq(await count(), n0, "어떤 경우도 칸·응시 줄·기록이 바뀌지 않음");
  eq((await W(T["imp-adm"], "mockImportCheck", base([{ name: "가온", center: "송도", m: [1, 1, 1], s: [1] }]))).json.errors[0].includes("문항 수(2)보다 많습니다"), true, "칸 수가 문항보다 많으면 거절");
}});

Deno.test({ name: "검수 L-1: 같은 학년도·차수 새 시험을 동시에 가져오면 한쪽만 들어가고 다른 쪽은 409(500 아님) — 5회", ...opts, fn: async () => {
  await race(["mockImport"], {
    rounds: 5, statuses: [200, 409],
    setup: async (k) => {
      const b = base([{ name: "가온", center: "송도", m: [1, 1], s: [1] }], { round: 10 + k });
      const c = ok200(await W(T["imp-adm"], "mockImportCheck", b));
      eq(c.exists, false);
      return { ...b, expect: expectOf(c) };
    },
    calls: same(2, (body: J) => W(T["imp-adm"], "mockImport", body)),
    check: (rs) => ok(rs.find((r) => r.status === 409)!.json.error.includes("미리 보기를 다시")),
  });
  const [n] = await sql`select count(*)::int as n from assess.assessments where workspace_id = 'weiz' and school_year = ${Y} and round between 10 and 14 and status = 'active'`;
  eq(n.n, 5, "차수마다 시험 하나");
}});

/** 4-D 겹침 시험은 다른 학년도(2032)에 — 뒤 시험(성적 추이)이 2030 학년도 시험 수와 2031 학년도 빈 목록을 본다 */
const Y4D = 2032;
Deno.test({ name: "4-D: 같은 차수 가져오기와 시험 만들기(mockCreate)가 겹치면 한쪽만 되고 다른 쪽은 409 + 안내(500 아님) — 8회", ...opts, fn: async () => {
  const seen = new Set<string>();
  await race(["mockImport", "mockCreate"], {
    rounds: 8, statuses: [200, 409], // 홀수 회는 거꾸로 출발(틀 기본)
    setup: async (k) => {
      const round = 20 + k;
      const b = base([{ name: "가온", center: "송도", m: [1, 1], s: [1] }], { round, school_year: Y4D });
      return { round, body: { ...b, expect: expectOf(ok200(await W(T["imp-adm"], "mockImportCheck", b))) } };
    },
    calls: [({ body }) => W(T["imp-adm"], "mockImport", body), ({ round }) => W(T["imp-adm"], "mockCreate", { school_year: Y4D, round, title: "만들기" })],
    check: async (rs, { round }) => {
      const lost = rs.find((r) => r.status === 409)!.json;
      ok(/미리 보기를 다시|이미 있습니다|방금 다른 곳/.test(lost.error), lost.error);
      seen.add(lost.error.includes("미리 보기") ? "import" : "create");
      const [x] = await sql`select count(*)::int as n from assess.assessments where workspace_id = 'weiz' and school_year = ${Y4D} and round = ${round} and status = 'active'`;
      eq(x.n, 1, "차수마다 시험 하나");
    },
  });
  console.log(`[4-D] 겹친 요청 중 409 를 받은 쪽: ${[...seen].join("·")}`);
}});

Deno.test({ name: "4-D: 시험 설정에서 학년도·차수를 바꾸는 저장과 같은 차수 시험 만들기가 겹쳐도 500 없음 — 6회", ...opts, fn: async () => {
  await race(["mockConfigSave", "mockCreate"], {
    rounds: 6, statuses: [200, 409],
    setup: async (k) => {
      const from = 40 + k, to = 50 + k;
      const mk = ok200(await W(T["imp-adm"], "mockCreate", { school_year: Y4D, round: from, title: "옮길 시험" }));
      const g = ok200(await W(T["imp-adm"], "mockGet", { id: mk.id }));
      return { to, cfg: { id: mk.id, ver: g.exam.ver, revs: g.exam.revs, school_year: Y4D, round: to, title: g.exam.title, conv: g.exam.conv, memo: "", areas: g.exam.areas,
        items: { math: g.items.math, sci: g.items.sci }, cutoffs: g.cutoffs, in_mock_total: true } };
    },
    calls: [({ cfg }) => W(T["imp-adm"], "mockConfigSave", cfg), ({ to }) => W(T["imp-adm"], "mockCreate", { school_year: Y4D, round: to, title: "만들기" })],
  });
}});

Deno.test({ name: "칸 수 한도 없음(원본과 같음): 보존용 기록 51줄 × 100문항 = 5,100칸도 한 번에 · 과목만 골라 넣기도 그대로", ...opts, fn: async () => {
  const items = { math: Array.from({ length: 50 }, (_, i) => ({ no: String(i + 1), area: "대수", max: 2 })), sci: Array.from({ length: 50 }, (_, i) => ({ no: String(i + 1), area: "화학", max: 2 })) };
  const rows = Array.from({ length: 51 }, (_, i) => ({ name: `옛${i}`, center: "대치", m: items.math.map((_, j) => (i + j) % 3), s: items.sci.map((_, j) => (i * j) % 3) }));
  const b = (o: J = {}) => base(rows, { round: 2, items, cutoffs: [], ...o });
  const c = ok200(await W(T["imp-adm"], "mockImportCheck", b()));
  eq([c.cells, c.max_cells, c.errors, c.new_takers], [5100, 5100, [], 51]);
  eq(ok200(await W(T["imp-adm"], "mockImport", { ...b(), expect: expectOf(c) })).changed, 5100);
  const g = ok200(await W(T["imp-adm"], "mockList")).rows.find((x: J) => x.school_year === Y && x.round === 2);
  const sh = ok200(await W(T["imp-adm"], "mockGet", { id: g.id }));
  eq(sh.takers.length, 51);
  eq(sh.takers.find((t: J) => t.taker_name === "옛7").m.slice(0, 3), [1, 2, 0]);
  eq(sh.takers.find((t: J) => t.taker_name === "옛7").s.slice(0, 3), [0, 1, 2]);
  const only = { subj: "sci", rows: rows.map((r) => ({ ...r, m: [], s: r.s.map(() => 2) })) }, cs = ok200(await W(T["imp-adm"], "mockImportCheck", b(only)));
  eq([cs.exists, cs.cells, cs.new_takers, cs.errors], [true, 2550, 0, []]);
  ok200(await W(T["imp-adm"], "mockImport", { ...b(only), expect: expectOf(cs) }));
  const s2 = ok200(await W(T["imp-adm"], "mockGet", { id: g.id })).takers.find((t: J) => t.taker_name === "옛7");
  eq([s2.m.slice(0, 3), s2.s.slice(0, 3)], [[1, 2, 0], [2, 2, 2]], "과학만 바뀜");
}});

Deno.test({ name: "만점을 넘는 점수: 문항 만점으로 맞춰 넣고 몇 개 · 어느 칸인지 알림(원본 runImport 와 같음) — 고른 과목 · 센터 것만 셈, 다시 넣으면 바뀌는 것 없음", ...opts, fn: async () => {
  const c1 = await at("가온"), c2 = await at("다솜"), rows = [{ name: "가온", center: c1, m: [11, 0], s: [99.5] }, { name: "다솜", center: c2, m: ["10.04", 7], s: [3] }], o = { school_year: 2090, round: 1 };
  const c = ok200(await W(T["imp-adm"], "mockImportCheck", base(rows, o)));
  eq(c.errors, []);
  eq(c.capped, [{ name: "가온", center: c1, subj: "math", no: "1", raw: 11, max: 10 }, { name: "가온", center: c1, subj: "sci", no: "1-1", raw: 99.5, max: 10 }, { name: "다솜", center: c2, subj: "math", no: "1", raw: 10.04, max: 10 }, { name: "다솜", center: c2, subj: "math", no: "2", raw: 7, max: 5 }]);
  ok(c.notes.includes("문항 만점을 넘는 점수 4개는 문항 만점으로 맞춰 가져옵니다."), JSON.stringify(c.notes));
  eq([ok200(await W(T["imp-adm"], "mockImportCheck", base(rows, { ...o, subj: "sci" }))).capped.length, ok200(await W(T["imp-adm"], "mockImportCheck", base(rows, { ...o, center: c2 }))).capped.length], [1, 2], "고른 범위의 것만");
  const r = ok200(await W(T["imp-adm"], "mockImport", { ...base(rows, o), expect: expectOf(c) }));
  eq(r.capped.length, 4);
  const sh = ok200(await W(T["imp-adm"], "mockGet", { id: r.exam_id })), of = (n: string) => sh.takers.find((t: J) => t.name === n);
  eq([of("가온").m, of("가온").s, of("다솜").m], [[10, 0], [10], [10, 5]]);
  eq(ok200(await W(T["imp-adm"], "mockImportCheck", base(rows, o))).changes, 0);
}});

Deno.test({ name: "큰 파일 한 번에: 명부 학생 500명 × 50문항(25,000칸) — 모두 들어가고, 넣는 시간을 적는다", ...opts, fn: async () => {
  const c1 = await at("가온"), cid = C[c1];
  await sql`insert into people.students (workspace_id, name, center_id) select 'weiz', '큰파일' || chr(44032 + n) || chr(45208 + n % 50), ${cid} from generate_series(1, 500) n`;
  const names = (await sql`select name from people.students where workspace_id = 'weiz' and name like '큰파일%' order by name`).map((x) => x.name as string);
  const it = (n: number, area: string) => Array.from({ length: n }, (_, i) => ({ no: String(i + 1), area, max: 4 })), items = { math: it(25, "대수"), sci: it(25, "화학") };
  const rows = names.map((name, i) => ({ name, center: c1, m: items.math.map((_, j) => (i + j) % 5), s: items.sci.map((_, j) => (i * 3 + j) % 5) }));
  const body = base(rows, { school_year: 2090, round: 2, items, cutoffs: [] }), t0 = performance.now();
  const c = ok200(await W(T["imp-adm"], "mockImportCheck", body)), t1 = performance.now();
  eq([c.cells, c.errors, c.new_takers, c.changes], [25000, [], 500, 25000]);
  const r = ok200(await W(T["imp-adm"], "mockImport", { ...body, expect: expectOf(c) })), t2 = performance.now();
  eq(r.changed, 25000);
  console.log(`      500명 × 50문항: 보낸 크기 ${Math.round(JSON.stringify(body).length / 1024)}KB · 미리 보기 ${Math.round(t1 - t0)}ms · 넣기 ${Math.round(t2 - t1)}ms`);
  const [{ n, logs, s }] = await sql`select (select count(*)::int from assess.item_scores i join assess.attempts a on a.id = i.attempt_id where a.assessment_id = ${r.exam_id}) as n,
    (select count(*)::int from assess.attempt_log where assessment_id = ${r.exam_id} and field = 'import') as logs, (select sum(i.score)::float from assess.item_scores i join assess.attempts a on a.id = i.attempt_id where a.assessment_id = ${r.exam_id}) as s`;
  eq([n, logs, s], [25000, 25000, rows.reduce((a, x) => a + [...x.m, ...x.s].reduce((p, q) => p + q, 0), 0)], "칸 · 기록 · 점수 합이 파일과 같음");
  ok(t2 - t1 < 15_000, `넣기 ${Math.round(t2 - t1)}ms`);
}});

Deno.test({ name: "문서 61: 옛 화면이 실전특강 회차를 보내도 잇지 않음 — 가져온 모의고사 점수는 실전특강 평가 칸과 따로, 실전특강 쪽 입력은 그대로", ...opts, fn: async () => {
  const wk = T["imp-wk"];
  ok200(await W(wk, "classSetup", { kind: "course", name: "가져오기 시험반" }));
  const meta = ok200(await W(wk, "classMeta"));
  I.course = meta.courses.find((c: J) => c.name === "가져오기 시험반").id;
  ok200(await W(wk, "classSetup", { kind: "term", course_id: I.course, name: "1차" }));
  ok200(await W(wk, "classSetup", { kind: "subject", course_id: I.course, name: "대수", category: "수학" }));
  ok200(await W(wk, "classSetup", { kind: "class", course_id: I.course, name: "W9반" }));
  const m = ok200(await W(wk, "classMeta", { course_id: I.course }));
  const term = m.terms.find((t: J) => t.course_id === I.course) ?? m.terms[0], cls = m.classes.find((c: J) => c.name === "W9반"), sub = m.subjects.find((s: J) => s.name === "대수" && s.course_id === I.course) ?? m.subjects.find((s: J) => s.name === "대수");
  ok200(await W(wk, "sessionSave", { term_id: term.id, on_date: "2030-03-07", start_t: "09:00", end_t: "12:00", mock: true, week_label: "3월 1주", cells: [{ class_id: cls.id, subject_id: sub.id }] }));
  const s1 = ok200(await W(wk, "classTerm", { term_id: term.id })).sessions[0].id;
  for (const n of ["가온", "다솜"]) {
    await W(wk, "rosterAdd", { course_id: I.course, student_ids: [S[n]] });
    const r = ok200(await W(wk, "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === S[n]);
    ok200(await W(wk, "rosterSave", { course_id: I.course, student_id: S[n], ver: r.ver, class_id: cls.id }));
  }
  const g = ok200(await W(T["imp-adm"], "mockGet", { id: I.e }));
  ok200(await W(T["imp-adm"], "mockConfigSave", { id: I.e, ver: g.exam.ver, revs: g.exam.revs, school_year: Y, round: 1, title: g.exam.title, date: "", conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: s1, cutoffs: g.cutoffs, items: g.items }));
  const rows = [{ name: "가온", center: "송도", m: [8.5, 4], s: [1] }];
  const c = ok200(await W(T["imp-adm"], "mockImportCheck", base(rows)));
  ok200(await W(T["imp-adm"], "mockImport", { ...base(rows), expect: expectOf(c) }));
  const sheet = ok200(await W(wk, "weeklySheet", { session_id: s1, class_id: cls.id }));
  eq(sheet.records.find((r: J) => r.student_id === S.가온)?.mock ?? null, null, "가져온 모의고사 점수는 실전특강 평가 원점수로 읽히지 않음(다른 시험)");
  eq((await W(wk, "recordSave", { session_id: s1, class_id: cls.id, student_id: S.가온, field: "mock", value: 3 })).status, 200, "실전특강 평가는 수업에서 그대로 입력");
  eq((await W(wk, "mockScoresOf", { student_ids: [S.가온] })).status, 403, "실전특강 권한만으로는 모의고사 못 봄");
  const mine = ok200(await W(T["imp-vw"], "mockScoresOf", { student_ids: [S.가온] })).rows.find((r: J) => r.exam_id === I.e);
  eq([mine.mt, mine.st], [12.5, 1], "수업 화면은 가져온 모의고사 점수를 학생·시험 기준으로 읽기만 함");
  I.cls = "W9반";
}});

Deno.test({ name: "성적 추이 자료(mockTrend): 학년도 시험 전부·차수 순, 명부 학생(지금 센터·실전특강 반), 보존용 기록 이름은 열람에게 가림, 권한", ...opts, fn: async () => {
  const vw = ok200(await W(T["imp-vw"], "mockTrend", { school_year: Y }));
  eq(vw.exams.map((x: J) => x.exam.round), [1, 2, 10, 11, 12, 13, 14]);
  ok(vw.exams[1].takers.every((t: J) => t.keep && t.name === "" && t.taker_name === ""), "열람: 보존용 이름 없음(점수는 석차 계산용으로 옴)");
  const st = (id: string) => vw.students.find((s: J) => s.id === id);
  eq([st(S.가온).center, st(S.가온).classes, st(S.마루).center, st(S.마루).classes], ["송도", [I.cls], "달빛(지역)", []]);
  ok(!vw.students.some((s: J) => s.name.startsWith("옛")), "보존용 기록은 학생 목록에 없음");
  const ed = ok200(await W(T["imp-ed"], "mockTrend", { school_year: Y }));
  eq(ed.exams[1].takers.find((t: J) => t.taker_name === "옛0").name, "옛0", "입력·관리는 보존용 이름이 보임");
  eq((await W(T["imp-wk"], "mockTrend", { school_year: Y })).status, 403);
  eq((await W(T["imp-vw"], "mockTrend", { school_year: 1999 })).status, 400);
  eq(ok200(await W(T["imp-vw"], "mockTrend", { school_year: 2031 })).exams, []);
  // 이름만 고친 것을 10초 확인이 알게: 추이를 받을 때의 수 = 목록(보고 있는 학년도)의 수, 이름을 고치면 오르고 시험의 변경 번호는 그대로
  const seen = async (y?: unknown) => { const r = ok200(await W(T["imp-vw"], "mockList", y === undefined ? {} : { people_year: y })); return [r.people, (r.rows as J[]).filter((e) => e.school_year === Y).map((e) => [e.id, e.ver, e.updated_at])]; };
  const [n0, e0] = await seen(Y); ok(vw.people > 0); eq(n0, vw.people, "추이 = 목록"); eq((await seen())[0], undefined, "학년도를 묻지 않으면 세지 않음"); eq((await seen(2031))[0], 0);
  await sql`update people.students set name = '가온바뀜', ver = ver + 1 where id = ${S.가온}`;
  eq(await seen(Y), [n0 + vw.exams.filter((x: J) => x.takers.some((t: J) => t.student_id === S.가온)).length, e0]);
  const re = ok200(await W(T["imp-vw"], "mockTrend", { school_year: Y })); eq([re.people, re.students.find((s: J) => s.id === S.가온).name], [(await seen(Y))[0], "가온바뀜"]);
  await sql`update people.students set name = '가온', ver = ver + 1 where id = ${S.가온}`;
  eq((await W(T["imp-vw"], "mockList", { people_year: 1999 })).status, 400);
  // 종합성적의 반 칸: 연 사이 반을 옮기거나 반 이름을 바꾸면 5초 확인이 안다(받을 때의 값 = 확인의 값, 묻지 않으면 세지 않음)
  const one = vw.exams.find((x: J) => x.takers.some((t: J) => t.student_id === S.가온)).exam.id, rev = async (v: J = { classes: true }) => ok200(await W(T["imp-vw"], "mockRev", { id: one, ...v })).classes;
  const got = async () => { const r = ok200(await W(T["imp-vw"], "mockTrend", { school_year: Y, classes_of: one })); return [r.classes, r.students.find((s: J) => s.id === S.가온).classes]; };
  const a = await rev(); ok(typeof a === "string" && a.length > 0); eq(await got(), [a, [I.cls]]); eq([await rev({}), vw.classes], [undefined, undefined]);
  eq(ok200(await W(T["imp-vw"], "mockTrend", { school_year: Y, classes_of: 999999 })).classes, undefined, "그 학년도에 없는 시험");
  const year = async (v: J = { classes: true }) => [ok200(await W(T["imp-vw"], "mockList", { people_year: Y, ...v })).classes, ok200(await W(T["imp-vw"], "mockTrend", { school_year: Y, classes_of: "year" })).classes];
  const [y0, y1] = await year(); ok(typeof y0 === "string"); eq(y0, y1, "성적 추이: 받을 때 = 확인"); eq((await year({}))[0], undefined);
  await sql`update class.classes set name = name || '새' where name = ${I.cls}`; const b = await rev(); { const [z0, z1] = await year(); ok(z0 !== y0); eq(z0, z1); } ok(a !== b, "반 이름"); eq(await got(), [b, [`${I.cls}새`]]);
  await sql`update class.classes set name = ${I.cls} where name = ${`${I.cls}새`}`; eq(await rev(), a);
  const was = await sql`update class.enrollments set status = 'paused' where student_id = ${S.가온} and status = 'active' returning course_id`; ok(was.length > 0); const c = await rev(); ok(c !== a, "휴회 · 옮김"); eq(await got(), [c, []]);
  await sql`update class.enrollments set status = 'active' where student_id = ${S.가온} and course_id = any(${was.map((x) => x.course_id)}::bigint[])`; eq(await rev(), a);
}});

Deno.test({ name: "4-D 확인 검수 L-A: 옛 자료 옮기기(학년도·차수 잠금 → 시험 줄)와 시험 설정 저장(차수 바꾸기)이 겹쳐도 교착 없음 — 같은 잠금 순서", ...opts, fn: async () => {
  const mk = ok200(await W(T["imp-adm"], "mockCreate", { school_year: Y4D, round: 60, title: "옮길 시험" }));
  const g = ok200(await W(T["imp-adm"], "mockGet", { id: mk.id }));
  const cfg = { id: mk.id, ver: g.exam.ver, revs: g.exam.revs, school_year: Y4D, round: 61, title: g.exam.title, conv: g.exam.conv, memo: "", areas: g.exam.areas,
    items: { math: g.items.math, sci: g.items.sci }, cutoffs: g.cutoffs, in_mock_total: true };
  const mig = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let saved: Promise<{ status: number; json: J }> | null = null;
  // 옮기기와 같은 순서: 차수 잠금(서버 lockRound 와 같은 열쇠) → 잠시 뒤 시험 줄
  await mig.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`mock-round|weiz|${Y4D}|61`}))`;
    saved = W(T["imp-adm"], "mockConfigSave", cfg);
    await wait(400);
    await tx`select id from assess.assessments where id = ${mk.id} for no key update`;
    await wait(200);
  });
  const r = await saved!;
  await mig.end();
  eq(r.status, 200, JSON.stringify(r.json));
  eq((await sql`select round from assess.assessments where id = ${mk.id}`)[0].round, 61);
}});

// 센터 이름 표기 바꿈(0021): 옛 꼴('가명(지역)') → 새 꼴('지역가명', 괄호 없음)으로 관리 화면에서 바꿔도 가져오기 결과가 같고, 두 번 넣어도 늘지 않는다.
// 센터 글자는 이름이 같은 센터 → 옛 이름 목록(aliases) 차례로만 찾는다(이름의 꼴은 보지 않음). 과거 자료용 센터는 그대로 보존용 기록.
Deno.test({ name: "센터 표기 바꿈: 옛 꼴·새 꼴 어느 상태에서도 같은 센터·같은 학생, 다시 넣어도 응시 줄·칸이 늘지 않음, 과거 자료용은 그대로", ...opts, fn: async () => {
  const id = C["달빛(지역)"];
  const rows = (t: string) => [{ name: "마루", center: t, m: [2, 3], s: [4] }, { name: "옛 비교", center: "대치", m: [1, 1], s: [1] }];
  const b = (t: string) => base(rows(t), { round: 30 });
  const state = async () => (await sql`select name, aliases from org.centers where id = ${id}`)[0];
  eq(await state(), { name: "달빛(지역)", aliases: ["달빛"] }, "시작: 옛 꼴");
  // 옛 꼴 상태: 옛 글자·옛 이름 둘 다 그 센터
  const c1 = ok200(await W(T["imp-adm"], "mockImportCheck", b("달빛")));
  eq([c1.errors, c1.reg, c1.keep], [[], 1, 1]);
  const old = c1.centers.find((x: J) => x.text === "달빛");
  eq([old.name, old.kind], ["달빛(지역)", "current"]);
  const r1 = ok200(await W(T["imp-adm"], "mockImport", { ...b("달빛"), expect: expectOf(c1) }));
  // 시험·응시 줄·칸 수 + 칸마다의 'import' 기록 수(가져오기 요약 한 줄 exam_import 는 가져올 때마다 하나씩 남는 것이 원래 동작)
  const rowsNow = async () => ({ ...(await count()), l: undefined, cellLog: (await sql`select count(*)::int as n from assess.attempt_log where assessment_id = ${r1.exam_id} and field = 'import'`)[0].n });
  const n1 = await rowsNow();
  const g1 = ok200(await W(T["imp-adm"], "mockGet", { id: r1.exam_id }));
  const who = (g: J) => g.takers.map((t: J) => [t.name, t.student_id, t.keep, t.center_kind, t.m, t.s]).sort();
  // 관리 화면(centerSave)으로 새 꼴로 바꿈 → 0021 트리거가 옛 이름을 목록에 더함
  const ctr = ok200(await W(T.owner, "orgList")).centers.find((x: J) => x.id === id);
  ok200(await W(T.owner, "centerSave", { id, name: "지역달빛", sort: ctr.sort, active: true, stamp: ctr.stamp }));
  eq(await state(), { name: "지역달빛", aliases: ["달빛", "달빛(지역)"] }, "옛 이름이 목록에 더해짐");
  // 새 꼴 상태: 옛 글자·옛 이름·새 이름 모두 같은 센터, 같은 학생. 같은 파일을 다시 넣으면 바뀐 칸 0, 줄·칸·기록이 늘지 않음
  for (const t of ["달빛", "달빛(지역)", "지역달빛"]) {
    const c = ok200(await W(T["imp-adm"], "mockImportCheck", b(t)));
    eq([c.exists, c.exam_id, c.errors, c.reg, c.keep, c.changes], [true, r1.exam_id, [], 1, 1, 0], t);
    const m = c.centers.find((x: J) => x.text === t);
    eq([m.name, m.kind], ["지역달빛", "current"], t);
    eq(c.centers.find((x: J) => x.text === "대치").kind, "past", "과거 자료용은 그대로");
    ok200(await W(T["imp-adm"], "mockImport", { ...b(t), expect: expectOf(c) }));
    eq(await rowsNow(), n1, `${t}: 다시 넣어도 늘지 않음`);
  }
  eq(who(ok200(await W(T["imp-adm"], "mockGet", { id: r1.exam_id }))), who(g1), "응시자·학생·점수 같음");
  // 되돌리기(새 꼴 → 옛 꼴)도 같다. 다음 시험을 위해 목록도 처음대로
  const ctr2 = ok200(await W(T.owner, "orgList")).centers.find((x: J) => x.id === id);
  ok200(await W(T.owner, "centerSave", { id, name: "달빛(지역)", sort: ctr2.sort, active: true, stamp: ctr2.stamp }));
  eq(ok200(await W(T["imp-adm"], "mockImportCheck", b("지역달빛"))).centers.find((x: J) => x.text === "지역달빛").name, "달빛(지역)", "되돌린 뒤 새 이름 글자도 이어짐");
  await sql`update org.centers set aliases = '{달빛}' where id = ${id}`;
}});

// 모의고사 끝까지 걷기(12-25): 띄어쓰기가 있거나 '센터'로 끝나는 센터 이름 · 띄어쓰기가 있는 학생 이름은 W-HUB 에서 내보낸 엑셀을 그대로 올려도 막혔다
Deno.test({ name: "이름에 띄어쓰기·끝 '센터'가 있어도 그 센터·그 학생으로 이어짐, 다듬은 글자가 두 센터에 맞으면 고르지 않음", ...opts, fn: async () => {
  const mk = async (name: string) => (await sql`insert into org.centers (workspace_id, name, kind) values ('weiz', ${name}, 'current') returning id::int as id`)[0].id as number;
  const a = await mk("가상 7"), b = await mk("가상별빛센터");
  const sa = ok200(await W(T.owner, "studentSave", { name: "가상 이름", center_id: a })).id, sb = ok200(await W(T.owner, "studentSave", { name: "가상둘", center_id: b })).id;
  const body = base([{ name: "가상 이름", center: "가상 7", m: [4, 5], s: [6] }, { name: "가상둘", center: "가상별빛센터", m: [1, 2], s: [3] }], { round: 40 });
  const c = ok200(await W(T["imp-adm"], "mockImportCheck", body));
  eq([c.errors, c.reg, c.keep], [[], 2, 0]);
  const r = ok200(await W(T["imp-adm"], "mockImport", { ...body, expect: expectOf(c) }));
  const g = ok200(await W(T["imp-adm"], "mockGet", { id: r.exam_id }));
  eq(g.takers.map((t: J) => [t.student_id, t.center_id, t.m, t.s]).sort(), [[sa, a, [4, 5], [6]], [sb, b, [1, 2], [3]]].sort());
  // 담당 센터가 아니면 그대로 막힘
  ok((ok200(await W(T["imp-cadm"], "mockImportCheck", body)).errors as string[]).join(" ").includes("담당 센터가 아닌 '가상 7'"));
  const d = await mk("가 상7");
  ok((ok200(await W(T["imp-adm"], "mockImportCheck", body)).errors as string[]).join(" ").includes("어느 것인지 정할 수 없습니다"), "둘에 맞으면 고르지 않음");
  await sql`delete from org.centers where id = ${d}`;
}});

// 센터 겹침(0021 검수 높음 1): 한 글자가 두 센터를 가리키는 상태는 DB 가 막고(관리 화면은 알아듣기 쉬운 말로), 그래도 겹친 자료가 있으면
// 가져오기가 지금 운영 센터를 먼저 고르고(과거 자료용은 지금 운영 센터에 없을 때만), 지금 운영 센터 둘이면 고르지 않고 막는다.
// 겹친 자료는 트리거를 잠시 끄고 만든다(0021 앞에 생긴 자료 흉내, 시험 DB 에서만). 도구 넷의 같은 경우는 tests/migrate/center_match_test.ts.
Deno.test({ name: "센터 겹침: 관리 화면이 막고, 겹친 자료가 있어도 지금 운영 센터 먼저 · 둘이면 막음", ...opts, fn: async () => {
  const san = C["산본"];
  const force = (q: string) => sql.unsafe(`set session_replication_role = replica; ${q}; set session_replication_role = origin`).simple();
  const ctr = ok200(await W(T.owner, "orgList")).centers.find((x: J) => x.id === san);
  const r = await W(T.owner, "centerSave", { id: san, name: "달빛", sort: ctr.sort, active: true, stamp: ctr.stamp });
  eq(r.status, 400, JSON.stringify(r.json));
  ok(String(r.json.error).includes("달빛(지역)") && String(r.json.error).includes("한 글자는 한 센터만"), r.json.error);
  eq((await sql`select name from org.centers where id = ${san}`)[0].name, "산본", "바뀌지 않음");
  const b = base([{ name: "마루", center: "달빛", m: [1, 1], s: [1] }], { round: 31 });
  try {
    await force(`insert into org.centers (workspace_id, name, kind) values ('weiz', '달빛', 'past')`);
    const c = ok200(await W(T["imp-adm"], "mockImportCheck", b));
    eq([c.errors, c.reg, c.keep], [[], 1, 0], "과거 자료용 '달빛' 이 아니라 지금 운영 센터"); // 고치기 전: 과거 자료용에 붙어 보존용 기록
    eq(c.centers.map((x: J) => [x.text, x.name, x.kind]), [["달빛", "달빛(지역)", "current"]]);
    await force(`delete from org.centers where workspace_id = 'weiz' and name = '달빛' and kind = 'past'; update org.centers set aliases = '{달빛}' where id = ${san}`);
    const c2 = ok200(await W(T["imp-adm"], "mockImportCheck", b));
    eq(c2.errors.length, 1);
    ok(c2.errors[0].includes("어느 것인지 정할 수 없습니다"), c2.errors[0]);
  } finally {
    await force(`delete from org.centers where workspace_id = 'weiz' and name = '달빛' and kind = 'past'; update org.centers set aliases = '{}' where id = ${san}`);
  }
  // 옛 이름 30개 한도(검수 낮음 3): 이름을 31번째로 바꾸면 500 이 아니라 알아듣는 말로 거절, 아무것도 안 바뀜
  try {
    await sql`update org.centers set aliases = ${Array.from({ length: 30 }, (_, i) => `가상옛이름${i}`)} where id = ${san}`;
    const c3 = ok200(await W(T.owner, "orgList")).centers.find((x: J) => x.id === san);
    const r3 = await W(T.owner, "centerSave", { id: san, name: "가상새이름", sort: c3.sort, active: true, stamp: c3.stamp });
    eq(r3.status, 400, JSON.stringify(r3.json));
    ok(String(r3.json.error).includes("30개까지"), r3.json.error);
    eq((await sql`select name, cardinality(aliases) as n from org.centers where id = ${san}`)[0], { name: "산본", n: 30 });
  } finally {
    await sql`update org.centers set aliases = '{}' where id = ${san}`;
  }
}});

Deno.test({ name: "학년: 엑셀로 만든 새 시험은 시행일이 없어 빈칸 · 시행일이 있는 시험에 새로 넣는 줄은 그날의 학교 학년([+ 학생 넣기]와 같음) · 이미 있는 줄은 그대로", ...opts, fn: async () => {
  // 센터 이름은 DB 에서: 가온이 다니는 곳 · 다솜이 다니는 곳 · 과거 자료용
  const nameOf = async (sid: string) => (await sql`select c.name from people.students s join org.centers c on c.id = s.center_id where s.id = ${sid}`)[0].name as string;
  const here = await nameOf(S.가온), there = await nameOf(S.다솜), [{ name: old }] = await sql`select name from org.centers where id = ${C.대치}`;
  const y = 2033, row = (name: string, center = here) => ({ name, center, m: [1, 1], s: [1] });
  const imp = async (round: number, rows: J[]) => {
    const b = base(rows, { school_year: y, round }), c = ok200(await W(T["imp-adm"], "mockImportCheck", b));
    eq(c.errors, []);
    return ok200(await W(T["imp-adm"], "mockImport", { ...b, expect: expectOf(c) })).exam_id as number;
  };
  const sheet = async (id: number) => ok200(await W(T.owner, "mockGet", { id }));
  const gradesOf = async (id: number) => Object.fromEntries((await sheet(id)).takers.filter((t: J) => t.student_id).map((t: J) => [t.name + (t.name_no || ""), t.grade ?? ""]));
  const setG = async (id: number, name: string, grade: string) => {
    const t = (await sheet(id)).takers.find((x: J) => x.name + (x.name_no || "") === name);
    ok200(await W(T.owner, "mockTakerSave", { id, attempt_id: t.id, ver: t.ver, grade }));
  };
  const entryWas = await sql`select id::text as id, entry_year from people.students where id = any(${[S.가온, S.나래, S.다솜]})`;
  await sql`update people.students set entry_year = 2033 where id = ${S.가온}`; await sql`update people.students set entry_year = 2032 where id = ${S.나래}`; await sql`update people.students set entry_year = null where id = ${S.다솜}`;
  const e1 = await imp(1, [row("가온"), row("다솜", there), row("옛응시", old)]);
  eq(await gradesOf(e1), { 가온: "", 다솜: "" }, "엑셀로 만든 새 시험: 시행일이 없어 빈칸");
  await setG(e1, "다솜", "초6");
  const e2 = await imp(2, [row("다솜", there)]);
  eq(await gradesOf(e2), { 다솜: "" }, "앞 차수에 손으로 적은 학년은 넘어오지 않음");
  // 시행일을 넣은 뒤 같은 시험에 다시 가져오기(덮어쓰기): 있던 줄은 그대로, 새 줄만 그날의 학교 학년
  await sql`update assess.assessments set date = '2034-02-28' where id = ${e1}`;
  await imp(1, [{ ...row("가온"), m: [2, 2] }, row("나래"), row("다솜", there)]);
  eq(await gradesOf(e1), { 가온: "", 나래: "중2", 다솜: "초6" }, "2월 28일: 오르기 전 학년");
  eq((await sheet(e1)).takers.filter((t: J) => !t.student_id).map((t: J) => t.grade ?? ""), [""], "보존용 기록은 빈칸");
  // [+ 학생 넣기]와 같은 규칙
  await sql`update assess.assessments set date = '2034-03-01' where id = ${e2}`;
  await imp(2, [row("다솜", there), row("가온")]);
  ok200(await W(T.owner, "mockTakerAdd", { id: e2, student_ids: [S.나래] }));
  eq(await gradesOf(e2), { 가온: "중2", 나래: "중3", 다솜: "" }, "3월 1일: 오른 학년");
  for (const r of entryWas) await sql`update people.students set entry_year = ${r.entry_year} where id = ${r.id}`;
}});

Deno.test({ name: "만든 직후 알림: 환산 만점 · 영역이 빈 문항 수(막지 않음) · 목록에 없는 영역은 몇 개인지 알리고 막음 · 앞 차수 복사도 같음", ...opts, fn: async () => {
  const y = 2035, rows = [{ name: "가온", center: (await sql`select c.name from people.students s join org.centers c on c.id = s.center_id where s.id = ${S.가온}`)[0].name, m: [1, 1, 1], s: [1] }];
  const items = { math: [{ no: "1", area: "대수", max: 60 }, { no: "2", area: "기하", max: 40 }, { no: "3", area: "", max: 5 }], sci: [{ no: "1", area: "물리", max: 100 }] };
  const b = base(rows, { school_year: y, round: 1, items }), c = ok200(await W(T["imp-adm"], "mockImportCheck", b));
  eq([c.errors, c.about.length], [[], 2]);
  ok(c.about[0].startsWith("환산 만점은 186.7점입니다") && c.about[1].startsWith("영역이 빈 문항 1개(수학 1)"), JSON.stringify(c.about));
  ok(c.about.every((x: string) => c.notes.includes(x)), "미리보기에도 같은 글");
  const r = ok200(await W(T["imp-adm"], "mockImport", { ...b, expect: expectOf(c) }));
  eq(r.about, c.about, "넣은 뒤 결과에도 같은 글");
  eq(ok200(await W(T.owner, "mockGet", { id: r.exam_id })).exam.conv, { math: "1.2", sci: "2/3" }, "비율은 바꾸지 않음");
  const again = ok200(await W(T["imp-adm"], "mockImportCheck", b));
  eq([again.exists, again.about], [true, []], "점수만 덮어쓸 때는 알리지 않음");
  const cp = ok200(await W(T["imp-ed"], "mockCreate", { school_year: y, round: 2, title: "가상 복사", copy_from: r.exam_id }));
  eq([cp.about, cp.odd], [c.about, true], "앞 차수 복사");
  const blank = ok200(await W(T["imp-ed"], "mockCreate", { school_year: y, round: 3, title: "가상 빈 시험" }));
  eq([blank.about, blank.odd], [[], false], "문항이 없으면 만점을 말하지 않음");
  const half = ok200(await W(T["imp-adm"], "mockImportCheck", { ...b, round: 3, subj: "math", rows: rows.map((x) => ({ ...x, s: [] })) }));
  eq([half.errors, half.about.length, half.about[0]?.startsWith("영역이 빈 문항 1개(수학 1)")], [[], 1, true], "한 과목만 넣으면 안 넣은 과목은 지금 시험의 문항으로(파일의 과학 만점으로 환산 만점을 말하지 않음)");
  const off = { math: [{ no: "1", area: "확률", max: 10 }, { no: "2", area: "확률", max: 10 }, { no: "3", area: "대수", max: 10 }], sci: items.sci };
  const bad = ok200(await W(T["imp-adm"], "mockImportCheck", { ...b, round: 4, items: off }));
  eq(bad.errors, ["수학 문항 2개의 영역이 영역 목록에 없습니다: 1번 '확률', 2번 '확률'."]);
  // W-HUB 에서 내보낸 엑셀은 그 시험의 영역 목록을 같이 보낸다(tool.ts) → 새 시험도 그 영역으로
  const own = { ...b, round: 5, items: off, areas: { math: ["확률", "대수"], sci: ["물리"] } }, oc = ok200(await W(T["imp-adm"], "mockImportCheck", own));
  eq(oc.errors, []);
  const og = ok200(await W(T.owner, "mockGet", { id: ok200(await W(T["imp-adm"], "mockImport", { ...own, expect: expectOf(oc) })).exam_id }));
  eq([og.exam.areas, og.items.math.map((x: J) => x.area)], [{ math: ["확률", "대수"], sci: ["물리"] }, ["확률", "확률", "대수"]]);
  const add = await W(T["imp-ed"], "mockItemAdd", { id: blank.id, subject: "math", items: off.math });
  eq([add.status, add.json.error], [400, bad.errors[0]], "문항 줄 더하기도 같은 글");
}});
Deno.test({ name: "답만 잃은 뒤 고친 엑셀(틀191): 앞 것이 들어갔다고 알리고 고르기 전에는 안 넣음 · 바꾸기 = 앞 것이 넣은 것만 되돌리고 넣음(지운 점수가 남지 않음 · 차수를 고치면 시험이 하나) · 그대로 두기 = 전처럼 · 그 뒤 바뀌었으면 못 바꿈", ...opts, fn: async () => {
  const A = T["imp-adm"], y = 2034, k = (n: number) => `mock-import-lost-${n}`;
  const there = (await sql`select c.name from people.students s join org.centers c on c.id = s.center_id where s.id = ${S.가온}`)[0].name;
  const f = (rows: J[], o: J = {}) => base(rows, { school_year: y, cutoffs: [], ...o }), r = (name: string, m: unknown[], s: unknown[] = []) => ({ name, center: there, m, s });
  const check = async (b: J) => ok200(await W(A, "mockImportCheck", b)), run = async (b: J) => W(A, "mockImport", { ...b, expect: expectOf(await check(b)) });
  const exams = async () => (ok200(await W(A, "mockList")).rows as J[]).filter((x) => x.school_year === y).map((x) => [x.round, x.takers]);
  const scores = async (round: number) => { const e = (ok200(await W(A, "mockList")).rows as J[]).find((x) => x.school_year === y && x.round === round)!, g = ok200(await W(A, "mockGet", { id: e.id })); return Object.fromEntries(g.takers.map((t: J) => [t.name, [t.m, t.s]])); };
  // 새 시험: 가온 · 나래를 넣고 답을 잃음
  const a = f([r("가온", [10, 5], [9]), r("나래", [8, 4], [7])], { client_key: k(1) }), one = ok200(await run(a));
  const again = ok200(await W(A, "mockImport", { ...a, expect: { exists: false } }));
  eq([again.again, again.exam_id, again.changed], [true, one.exam_id, 6], "같은 파일을 그대로 다시 = 앞서 넣은 것"); eq((await check(a)).done, { changed: 6 }, "미리 보기도 '이미 들어감'");
  // 점수를 지우고(가온 기하) 나래를 뺀 파일: 고르기 전에는 넣지 않음
  const b = f([r("가온", [9, ""], [9])], { client_key: k(2), was_keys: [k(1)] }), n0 = (await sql`select count(*)::int as n from assess.attempt_log`)[0].n, c0 = await check(b);
  eq([c0.sent.file, c0.sent.round, c0.sent.changed, c0.sent.new_exam, c0.sent.touched, c0.blank_kept], ["시험.xlsx", 1, 6, true, false, 1]);
  eq([(await run(b)).status, (await run(b)).json.code], [409, "sent_first"]);
  // 그대로 두기의 미리 보기는 전과 같고, 바꾸기의 미리 보기는 앞 것을 되돌린 모습 — 둘 다 아무것도 남기지 않음
  const sw = { ...b, sent_how: "swap" }, c1 = await check(sw);
  eq([c1.exists, c1.changes, c1.blank_kept, c1.new_takers], [false, 2, 0, 1]);
  eq([(await sql`select count(*)::int as n from assess.attempt_log`)[0].n, await exams()], [n0, [[1, 2]]], "미리 보기는 아무것도 바꾸지 않음");
  ok200(await run(sw)); eq([await exams(), await scores(1)], [[[1, 1]], { 가온: [[9, null], [9]] }], "바꾸기: 지운 점수 · 뺀 학생이 남지 않음");
  // 다시 답을 잃고 차수를 고침 → 시험은 하나
  const c = f([r("가온", [9, ""], [9])], { round: 2, client_key: k(3), was_keys: [k(1), k(2)], sent_how: "swap" }); ok200(await run(c)); eq(await exams(), [[2, 1]], "차수를 고친 파일로 바꾸기");
  // 남의 열쇠로는 앞 것을 찾지 않음
  eq((await W(T.owner, "mockImportCheck", f([r("가온", [1, 1])], { client_key: k(9), was_keys: [k(3)] }))).json.sent, undefined);
  // 이미 있던 시험을 덮어쓴 가져오기: 바꾸기는 그 가져오기가 바꾼 칸만 앞 값으로 · 그때 새로 들어온 학생만 뺌
  ok200(await run(f([r("가온", [2, 3], [4]), r("나래1", [6, 1], [5])], { round: 2, client_key: k(4) })));
  eq(await scores(2), { 가온: [[2, 3], [4]], 나래: [[6, 1], [5]] });
  const d = f([r("가온", [7, ""], [""])], { round: 3, client_key: k(5), was_keys: [k(4)], sent_how: "swap" }); ok200(await run(d));
  eq([await exams(), await scores(2), await scores(3)], [[[2, 1], [3, 1]], { 가온: [[9, null], [9]] }, { 가온: [[7, null], [null]] }], "2차는 덮어쓰기 앞 값으로 · 3차가 새로");
  const e2 = (ok200(await W(A, "mockList")).rows as J[]).find((x) => x.school_year === y && x.round === 2)!.id;
  const kinds = (ok200(await W(A, "mockLog", { id: e2, v: 2, limit: 8 })).rows as J[]).map((x) => x.kind); ok(kinds.includes("revert") && kinds.includes("taker_remove") && kinds.includes("taker_delete"), `바뀐 내역: ${kinds}`);
  // 그대로 두기 = 따로 넣음(시험 둘)
  ok200(await run(f([r("가온", [1, 1])], { round: 4, client_key: k(6), was_keys: [k(5)], sent_how: "keep" }))); eq(await exams(), [[2, 1], [3, 1], [4, 1]]);
  eq((await check(f([r("가온", [1, 2])], { round: 6, client_key: k(10), was_keys: [k(5)] }))).sent.round, 3, "그대로 두고 다른 파일을 넣은 뒤에도 앞 열쇠는 앞 것(3차)을 가리킴");
  // 들어간 뒤 누가 점수를 고쳤으면 바꾸지 못함(미리 보기 · 실행 모두)
  const e4 = (ok200(await W(A, "mockList")).rows as J[]).find((x) => x.school_year === y && x.round === 4)!.id, g = ok200(await W(A, "mockGet", { id: e4 }));
  ok200(await W(T["imp-ed"], "mockCell", { id: e4, attempt_id: g.takers[0].id, item_id: g.items.math[0].id, value: 5, from: 1 }));
  const h = f([r("가온", [2, 2])], { round: 5, client_key: k(7), was_keys: [k(6)], sent_how: "swap" }), ch = await check(h);
  eq([ch.sent.touched, ch.errors.length], [true, 1]); eq([(await W(A, "mockImport", { ...h, expect: { exists: false } })).json.code, await exams()], ["conflict", [[2, 1], [3, 1], [4, 1]]]);
  // 앞서 올린 것이 그사이 삭제됐으면 묻지 않고 새로 넣음
  await sql`update assess.assessments set status = 'deleted' where school_year = ${y}`;
  ok200(await run(f([r("가온", [2, 2])], { round: 5, client_key: k(8), was_keys: [k(6)] }))); eq(await exams(), [[5, 1]]);
  await sql`update assess.assessments set status = 'deleted' where school_year = ${y}`;
}});

Deno.test({ name: "답을 못 받았는데 들어가지 않은 가져오기 닫기: 늦게 도착한 그 요청은 아무것도 넣지 않음(sent_changed) · 새 열쇠로는 들어감 · 이미 들어갔으면 닫지 않고 그 결과 · 닫은 열쇠가 섞여도 앞서 들어간 것을 찾음 · 남의 열쇠 · 권한", ...opts, fn: async () => {
  const A = T["imp-adm"], y = 2036, k = (n: number) => `mock-import-shut-${n}`;
  const there = (await sql`select c.name from people.students s join org.centers c on c.id = s.center_id where s.id = ${S.가온}`)[0].name;
  const f = (m: unknown[], o: J = {}) => base([{ name: "가온", center: there, m, s: [] }], { school_year: y, cutoffs: [], ...o });
  const check = async (b: J) => ok200(await W(A, "mockImportCheck", b)), run = async (b: J) => W(A, "mockImport", { ...b, expect: expectOf(await check(b)) });
  const exams = async () => (ok200(await W(A, "mockList")).rows as J[]).filter((x) => x.school_year === y).map((x) => x.round), shut = (n: number, t = A) => W(t, "mockImport", { client_key: k(n), close: true });
  const a = f([10, 5], { client_key: k(1) }), ex = expectOf(await check(a));
  eq(ok200(await shut(1)).closed, true); eq(ok200(await shut(1)).closed, true, "두 번 닫아도 같음");
  const late = await W(A, "mockImport", { ...a, expect: ex });
  eq([late.status, late.json.code, late.json.sent_changed, await exams()], [409, "import_closed", true, []], "늦게 온 요청은 넣지 않음");
  // 다시 실행 = 새 열쇠. 닫은 열쇠를 앞 열쇠로 같이 보내도 앞 것이 있다고 하지 않음
  const b = f([10, 5], { client_key: k(2), was_keys: [k(1)] });
  eq([(await check(b)).sent, (await check(b)).done], [undefined, undefined]); ok200(await run(b)); eq(await exams(), [1]);
  const c = ok200(await shut(2)); eq([c.closed, c.again, c.changed], [false, true, 2], "이미 들어간 것은 닫지 않고 결과를 알림");
  // 들어간 것(2) 뒤에 닫은 것(3)이 섞여도 들어간 것을 찾음
  eq(ok200(await shut(3)).closed, true); eq((await check(f([9, 5], { client_key: k(4), was_keys: [k(2), k(3)] }))).sent.round, 1);
  eq([(await W(T["imp-ed"], "mockImport", { client_key: k(5), close: true })).status, (await sql`select count(*)::int as n from core.resends where client_key = ${k(5)}`)[0].n], [403, 0], "관리 권한만");
  // 도는 중인 요청과 닫기가 겹침: 하나도 안 들어갔거나(닫힘) 들어갔거나 둘 중 하나로만 말함
  const d = f([8, 5], { round: 2, client_key: k(6) }), dx = expectOf(await check(d)), [r1, r2] = await Promise.all([W(A, "mockImport", { ...d, expect: dx }), shut(6)]);
  eq([r1.status === 200, (await exams()).includes(2)], [!r2.json.closed, !r2.json.closed]);
  await sql`update assess.assessments set status = 'deleted' where school_year = ${y}`;
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
