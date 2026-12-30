// 대조표 118·142 서버 시험: 학생 등록 창(studentBulkSave)의 입시 줄에서 지원학교·참고용(작업공간 B 는 + 담당·학급)을 함께 넣기.
//   ① 작업공간 A: 과학고·영재학교 지원학교·참고용이 입시 목록에 그대로 · 빈 칸만 보내면 보내지 않은 것 · 생기부 진단만으로 등록해도 들어감 · 기록('학생 등록'으로)
//   ② 입시 고치기 권한이 없으면(입시 권한 없음·열람·맡은 센터 밖) 그 칸만 빼지 않고 줄 전체가 까닭과 함께 실패 — 학생도 만들지 않음. 같은 묶음의 다른 줄은 저장
//   ③ 입시 등록을 끈 채 입시 칸 · 모양이 틀린 입시 칸 · 이미 그 학년도에 등록된 학생은 실패(덮어쓰지 않음) · 등록 안 된 기존 학생은 들어감
//   ④ 작업공간 B: 지원학교·담당·학급·참고용 · '지원학교 미정'은 거절 · A 칸(영재학교)은 받지 않음
//   ⑤ 입시 정보 창(admProfileSave)은 같은 lib 함수를 쓰고 전과 같게 동작(바뀐 칸·기록 차례)
// 자료는 모두 지어낸 가상 자료. 로컬 Postgres(db_reset 후). AI 는 부르지 않는다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { testPort } from "../local/ports.mjs";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8096), STORE_PORT = testPort("WHUB_TEST_STORE_PORT", 8097);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const store = serveStorage(STORE_PORT);
Deno.env.set("SUPABASE_URL", store.url);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", FAKE_KEY);
serveJwks(JWKS_PORT);
const api = await import("../../supabase/functions/api/handler.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await api.handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string, name = email) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name }) });
  eq(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return r.json.token as string;
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {};
let HOME = 0, OTHER = 0, YC = 0;
const P = "가상입칸"; // 이 시험이 만드는 학생 이름 앞글자
/** 묶음 등록(입시 학년도 2028) → 줄 key → 결과 */
const bulk = async (tk: string, rows: J[], b: J = {}, ws = "weiz") => {
  const r = await W(tk, "studentBulkSave", { sci: true, school_year: 2028, rows, ...b }, ws);
  const j = ok200(r);
  return Object.fromEntries((j.results as J[]).map((x) => [x.key, x])) as Record<string, J>;
};
/** 입시 목록에서 이 시험 학생 줄(이름 → 줄) */
const listBy = async (ws = "weiz") => {
  const m: Record<string, J> = {};
  for (const r of ok200(await W(T.owner, "admList", { include_done: true }, ws)).rows as J[]) if (String(r.name).startsWith(P)) m[String(r.name).slice(P.length)] = r;
  return m;
};
const made = async (name: string) => (await sql`select count(*)::int as n from people.students where name = ${P + name}`)[0].n as number;

Deno.test({ name: "준비: 영역 켜기(시험 DB 만)·계정(학생 관리 + 입시 입력 / 입시 없음 / 입시 열람 / 다른 센터만 입시 입력 / 작업공간 B)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const C: Record<string, number> = {};
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const weiz = Object.entries(C).filter(([k]) => k.startsWith("weiz:")).map(([, v]) => v);
  HOME = weiz[0]; OTHER = weiz[1];
  YC = Object.entries(C).filter(([k]) => k.startsWith("yonsei:")).map(([, v]) => v)[0];
  ok(HOME && OTHER && YC, "센터 셋");
  const st = (ws = "weiz") => ({ workspace_id: ws, area: "students", role: "admin", center_ids: null });
  const ad = (role: string, cids: number[] | null = null, ws = "weiz") => ({ workspace_id: ws, area: "admission", role, center_ids: cids });
  for (const [u, ms] of [["ed", [st(), ad("editor")]], ["no", [st()]], ["vw", [st(), ad("viewer")]], ["oc", [st(), ad("editor", [OTHER])]],
    ["yed", [st("yonsei"), ad("editor", null, "yonsei")]]] as [string, J[]][]) {
    await login(`ri${u}@test.kr`, `입칸${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `ri${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`ri${u}@test.kr`, `입칸${u}`);
  }
  await sql`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
}});

Deno.test({ name: "① 작업공간 A: 지원학교·영재학교·참고용이 입시 목록에 그대로 · 빈 칸만이면 보내지 않은 것 · 생기부 진단만도 · 기록", ...opts, fn: async () => {
  const r = await bulk(T.ed, [
    { key: "a", name: `${P}가`, center_id: HOME, adm: { target_school: "가상과학고", gifted_school: "가상영재학교", is_reference: true } },
    { key: "b", name: `${P}나`, center_id: HOME },
    { key: "c", name: `${P}다`, center_id: HOME, adm: { target_school: " ", gifted_school: "", is_reference: false } },
    { key: "d", name: `${P}라`, center_id: HOME, adm: { target_school: "가상과학고", teacher_name: "받지 않는 칸" } },
  ]);
  eq(Object.values(r).map((x) => [x.key, x.result, x.sci]), [["a", "saved", true], ["b", "saved", true], ["c", "saved", true], ["d", "saved", true]], "네 줄 모두 저장·등록");
  const by = await listBy();
  eq([by["가"].target_school, by["가"].gifted_school, by["가"].is_reference], ["가상과학고", "가상영재학교", true], "입시 목록에 그대로");
  eq([by["나"].target_school, by["나"].gifted_school, by["나"].is_reference], ["", "", false], "입시 칸 없이 등록");
  eq([by["다"].target_school, by["다"].is_reference, by["다"].ver], ["", false, 0], "빈 칸만 보내면 입시 칸을 만들지 않음");
  eq([by["라"].target_school, by["라"].ver], ["가상과학고", 1], "작업공간 A 에 없는 칸(담당 1칸)은 받지 않고 나머지만");
  eq((await sql`select teacher_name from admission.profiles where track_id = ${by["라"].track_id}`)[0].teacher_name, "", "teacher_name 은 그대로 빈 값(기본값)");
  const [lg] = await sql`select detail, email, area from core.audit_log where action = '입시 정보 고치기' and (detail->>'track_id')::int = ${by["가"].track_id}`;
  eq([lg.detail.changes, lg.detail.via, lg.email, lg.area], [["영재학교 지원학교", "지원학교", "참고용 학생"], "학생 등록", "ried@test.kr", "admission"], "기록: 바뀐 칸·어디서·누가");
  // 학생 화면 [생기부] 탭(admStudent)·입시 정보 창이 읽는 등록 줄에도 같은 값(목록과 같은 칸)
  const one = ok200(await W(T.ed, "admStudent", { student_id: by["가"].student_id }));
  eq(one.regs.length, 1, "등록 줄 하나");
  // 생기부 진단만(record)으로 등록해도 입시 칸이 들어감(등록 때 만든 입시 칸 번호를 이어 씀)
  const r2 = await bulk(T.ed, [{ key: "e", name: `${P}마`, center_id: HOME, adm: { target_school: "가상과학고", is_reference: true } }], { adm_work: "record" });
  eq([r2.e.result, r2.e.sci], ["saved", true]);
  const by2 = await listBy();
  eq([by2["마"].work_manage, by2["마"].target_school, by2["마"].is_reference, by2["마"].ver], [false, "가상과학고", true, 2], "생기부 진단만 + 지원학교·참고용");
}});

Deno.test({ name: "② 입시 고치기 권한이 없으면 줄 전체 실패(까닭) · 학생도 만들지 않음 · 다른 줄은 저장", ...opts, fn: async () => {
  for (const [u, why] of [["no", "권한"], ["vw", "권한"]] as const) {
    const r = await bulk(T[u], [
      { key: "x", name: `${P}권${u}`, center_id: HOME, adm: { target_school: "가상과학고" } },
      { key: "y", name: `${P}권${u}둘`, center_id: HOME },
    ]);
    eq(r.x.result, "failed", `${u}: 입시 칸을 보낸 줄은 실패`);
    ok(String(r.x.message).includes(why) && String(r.x.message).includes("지원학교"), `${u}: 까닭 — ${r.x.message}`);
    eq(await made(`권${u}`), 0, `${u}: 학생을 만들지 않음(그 칸만 빼고 저장하지 않음)`);
    eq([r.y.result, r.y.sci], ["saved", true], `${u}: 입시 칸 없는 줄은 저장`);
  }
  // 입시 권한이 다른 센터만이면(이 학생 센터는 맡지 않음) 그 줄 실패 — 학생·입시 등록 모두 되돌림
  const r = await bulk(T.oc, [{ key: "z", name: `${P}센터밖`, center_id: HOME, adm: { is_reference: true } }]);
  eq(r.z.result, "failed");
  ok(String(r.z.message).includes("맡은 센터"), `까닭 — ${r.z.message}`);
  eq(await made("센터밖"), 0, "학생을 만들지 않음");
  eq((await sql`select count(*)::int as n from people.student_tracks t join people.students s on s.id = t.student_id where s.name like ${P + "권%"} and t.school_year = 2028`)[0].n, 2,
    "실패한 줄의 입시 등록도 없음(저장된 두 줄만)");
}});

Deno.test({ name: "③ 입시 등록 끈 채 입시 칸 · 모양 틀림 · 이미 등록된 학생은 실패 · 등록 안 된 기존 학생은 들어감", ...opts, fn: async () => {
  const off = await bulk(T.ed, [{ key: "a", name: `${P}끔`, center_id: HOME, adm: { target_school: "가상과학고" } }], { sci: false });
  eq(off.a.result, "failed");
  ok(String(off.a.message).includes("입시 등록을 켜야"), off.a.message);
  eq(await made("끔"), 0);
  const bad = await bulk(T.ed, [{ key: "a", name: `${P}모양`, center_id: HOME, adm: "가상과학고" }]);
  eq([bad.a.result, bad.a.message], ["failed", "입시 칸 모양이 올바르지 않습니다."]);
  eq(await made("모양"), 0);
  // 칸 값이 글자가 아니거나 길거나, 참고용이 참·거짓이 아니면 말없이 바꾸지 않고 어느 칸인지 알려 실패(PR #195 검수 5)
  const typ = await bulk(T.ed, [
    { key: "o", name: `${P}값객체`, center_id: HOME, adm: { target_school: { x: 1 } } },
    { key: "l", name: `${P}값김`, center_id: HOME, adm: { gifted_school: "가".repeat(61) } },
    { key: "r", name: `${P}값참`, center_id: HOME, adm: { is_reference: "true" } },
    { key: "n", name: `${P}값숫자`, center_id: HOME, adm: { target_school: 7 } },
    { key: "k", name: `${P}값끝`, center_id: HOME, adm: { target_school: "가".repeat(60) } },
  ]);
  eq([typ.o.result, typ.o.message], ["failed", "지원학교 칸에 글자가 아닌 값이 왔습니다."]);
  eq([typ.l.result, typ.l.message], ["failed", "영재학교 지원학교는 60자까지입니다. 줄여서 다시 등록하세요."]);
  eq([typ.r.result, typ.r.message], ["failed", "참고용 학생은 켜기·끄기로만 보낼 수 있습니다."]);
  eq([typ.n.result, typ.n.message], ["failed", "지원학교 칸에 글자가 아닌 값이 왔습니다."]);
  eq(typ.k.result, "saved", "60자는 그대로");
  eq((await listBy())["값끝"].target_school, "가".repeat(60));
  for (const n of ["값객체", "값김", "값참", "값숫자"]) eq(await made(n), 0, `${n}: 학생도 만들지 않음`);
  // 이미 2028 에 등록된 학생(①의 '나')을 '이미 있는 학생으로' + 입시 칸 → 덮어쓰지 않고 실패(입시 정보 창에서 고침)
  const by = await listBy();
  const dup = await bulk(T.ed, [{ key: "a", existing_id: by["나"].student_id, name: `${P}나`, adm: { target_school: "가상과학고" } }]);
  eq(dup.a.result, "failed");
  ok(String(dup.a.message).includes("이미 입시 2028학년도에 등록") && String(dup.a.message).includes("지원 결과 표의 [고치기]"), dup.a.message);
  eq((await listBy())["나"].target_school, "", "그대로");
  // 학생은 있으나 2028 등록이 없으면 등록 + 입시 칸
  const sid = ok200(await W(T.owner, "studentSave", { name: `${P}기존`, center_id: HOME, school_name: "가상중학교" })).id;
  const ex = await bulk(T.ed, [{ key: "a", existing_id: sid, name: `${P}기존`, adm: { gifted_school: "가상영재학교" } }]);
  eq([ex.a.result, ex.a.sci], ["existing", true]);
  eq((await listBy())["기존"].gifted_school, "가상영재학교");
}});

Deno.test({ name: "④ 작업공간 B: 지원학교·담당·학급·참고용 · '지원학교 미정' 거절 · 영재학교 칸은 받지 않음", ...opts, fn: async () => {
  const r = await bulk(T.yed, [
    { key: "a", name: `${P}외가`, center_id: YC, adm: { target_school: "가상외고", teacher_name: "가상강사", class_group: "가상반", is_reference: true, gifted_school: "가상영재학교" } },
    { key: "b", name: `${P}외나`, center_id: YC, adm: { target_school: "지원학교 미정" } },
  ], {}, "yonsei");
  eq([r.a.result, r.a.sci], ["saved", true]);
  eq(r.b.result, "failed");
  ok(String(r.b.message).includes("지원학교 미정"), r.b.message);
  eq(await made("외나"), 0);
  const by = await listBy("yonsei");
  eq([by["외가"].target_school, by["외가"].teacher_name, by["외가"].class_group, by["외가"].is_reference], ["가상외고", "가상강사", "가상반", true], "입시 목록에 그대로");
  eq((await sql`select gifted_school from admission.profiles where track_id = ${by["외가"].track_id}`)[0].gifted_school, "", "영재학교 칸은 받지 않음(기본값 그대로)");
}});

Deno.test({ name: "⑤ 입시 정보 창(admProfileSave)은 같은 함수: 바뀐 칸·기록 차례·번호", ...opts, fn: async () => {
  const by = await listBy();
  const g = by["가"];
  const r = ok200(await W(T.ed, "admProfileSave", { track_id: g.track_id, ver: g.ver, target_school: "가상과학고둘", gifted_school: "가상영재학교", math_teacher: "가상수학", science_teacher: "", is_reference: false }));
  eq(r.ver, g.ver + 1);
  const [lg] = await sql`select detail from core.audit_log where action = '입시 정보 고치기' and (detail->>'track_id')::int = ${g.track_id} order by id desc limit 1`;
  eq(lg.detail.changes, ["지원학교", "수학 담당", "참고용 학생"], "기록 차례 그대로(영재학교 지원학교는 그대로라 빠짐)");
  eq(ok200(await W(T.ed, "admProfileSave", { track_id: g.track_id, ver: r.ver, target_school: "가상과학고둘", gifted_school: "가상영재학교", math_teacher: "가상수학", science_teacher: "", is_reference: false })).unchanged, true, "같은 값이면 바꾸지 않음");
  eq((await W(T.ed, "admProfileSave", { track_id: g.track_id, ver: g.ver, target_school: "가상과학고셋" })).status, 409, "낡은 번호는 거절");
  await sql.end();
}});
