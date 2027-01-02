// 6-8 서버 시험: 입시 › 학생 목록의 과학고 쪽(합불·입시 정보·숨김·학생 링크/문자) · 입학요강·기출 · 설정(학교별 자소서 문항·문자 추가 안내).
// 권한(열람·입력·관리·다른 센터·다른 작업공간·영역 꺼짐), 합불 연쇄(원본 updatePassStatus), 링크(같은 링크 다시 복사·새 링크·숨기면 막힘·참고용 없음·DB 에는 지문만),
// 입시 학년도 바꾸기(관리, 같은 학년도 있으면 막음), 자료 올리기(비공개 저장소·서버가 만든 위치만·크기 확인·다시 등록하면 이어 감)·보기·내려받기·숨기기(지우지 않음),
// 문항 저장(학교 하나씩·덮어쓰기 막음·같은 학교×학년도 막음·항목명 겹침 막음)·지우기, 문자 안내(1000자), 기록(감사)에 학생 이름·담당 이름·문항 글이 없음.
// 자료는 모두 지어낸 가상 자료. 저장소는 가짜(fake_storage.ts). 로컬 Postgres(db_reset 후, 앞 시험 파일이 남긴 줄이 있어도 돌도록 이 파일 것만 봄).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { lastDay } from "../../web/src/shared/core/kst.ts";
import { essayLink, NEW_LINK_RE, smsText } from "../../supabase/functions/api/lib/admission_sci.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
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
const jwks = serveJwks(JWKS_PORT);
void jwks;
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const { essayToken, untilOf } = await import("../../supabase/functions/api/lib/admission_link.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
const real = globalThis.fetch;

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
// 로그인 실패(JWKS 미응답 등)를 다음 줄의 엉뚱한 401 이 아니라 여기서 바로 알린다(검수 PR #96 낮음-1)
const login = async (email: string, name = email) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name }) });
  eq(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return r.json.token as string;
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {}, C: Record<string, number> = {}, S: Record<string, string> = {}, K: Record<string, number> = {};
const hex = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
/** 이 파일 학생의 목록 줄(이름 → 줄) */
const rows = async (tk = T.ed, b: J = {}) => Object.fromEntries((ok200(await W(tk, "admList", b)).rows as J[]).filter((r) => r.name.startsWith("가상과")).map((r) => [`${r.name}:${r.school_year}`, r]));

const ALL = ["admPassSave", "admProfileSave", "admHide", "admLink", "admMatList", "admMatUploadUrl", "admMatAdd", "admMatUrl", "admMatSave", "admMatArchive",
  "admSciSettings", "admEssaySchoolSave", "admEssaySchoolDelete", "admSmsNoticeSave"];

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정(열람·입력·관리·소라만 입력)·가상 학생(소라·다래·참고용·두 학년도)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const m = (role: string, cids: number[] | null = null) => ({ workspace_id: "weiz", area: "admission", role, center_ids: cids });
  for (const [u, ms] of [["vw", [m("viewer")]], ["ed", [m("editor")]], ["ad", [m("admin")]], ["sed", [m("editor", [C["weiz:송도"]])]]] as [string, J[]][]) {
    await login(`k${u}@test.kr`, `과학${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `k${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`k${u}@test.kr`, `과학${u}`);
  }
  for (const [k, n, c] of [["A", "가상과가", "송도"], ["B", "가상과나", "청라"], ["R", "가상과참", "송도"], ["Y", "가상과해", "송도"]]) {
    S[k] = ok200(await W(T.owner, "studentSave", { name: n, center_id: C["weiz:" + c], school_name: "가상중학교" })).id;
    ok200(await W(T.owner, "studentTrackSave", { student_id: S[k], school_year: 2028 }));
  }
  ok200(await W(T.owner, "studentTrackSave", { student_id: S.Y, school_year: 2029 }));
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  await sql`delete from core.settings where key in ('admission_sms_notice', 'admission_link_key')`;
  await sql`delete from admission.essay_schools where workspace_id = 'weiz'`;
  const r = await rows();
  // 합불은 그 구분의 지원학교가 있어야 고를 수 있다(과학고 = targets, 영재학교 = 아래 합불 시험에서 넣음)
  for (const [k, n] of [["A", "가상과가:2028"], ["B", "가상과나:2028"], ["R", "가상과참:2028"], ["Y", "가상과해:2028"], ["Y9", "가상과해:2029"]]) K[k] = r[n].track_id;
  for (const k of ["A", "B"]) await sql`insert into admission.targets (track_id, school_name) values (${K[k]}, '가상과학고')`;
}});

Deno.test({ name: "권한: 열람은 보기만 · 입력은 합불·입시 정보·링크(숨김·새 링크·학년도·자료 올리기·설정은 관리) · 다른 센터·다른 작업공간·영역 꺼짐 막음", ...opts, fn: async () => {
  for (const a of ["admPassSave", "admProfileSave", "admHide", "admLink", "admMatUploadUrl", "admMatAdd", "admMatSave", "admMatArchive", "admSciSettings", "admEssaySchoolSave", "admEssaySchoolDelete", "admSmsNoticeSave"]) {
    eq((await W(T.vw, a, { track_id: K.A, kind: "guide", id: 1 })).status, 403, `열람 ${a}`);
  }
  for (const a of ["admHide", "admMatUploadUrl", "admMatAdd", "admMatSave", "admMatArchive", "admSciSettings", "admEssaySchoolSave", "admEssaySchoolDelete", "admSmsNoticeSave"]) {
    eq((await W(T.ed, a, { track_id: K.A, kind: "guide", id: 1 })).status, 403, `입력 ${a}`);
  }
  eq((await W(T.ed, "admLink", { track_id: K.A, renew: true })).status, 403, "새 링크는 관리");
  eq(ok200(await W(T.vw, "admMatList", { kind: "guide" })).rows, [], "열람도 자료 목록은 봄");
  eq((await W(T.vw, "admMatList", { kind: "guide", archived: true })).status, 403, "숨긴 자료는 관리");
  // 다른 센터(소라만 맡은 입력 → 다래 학생): 없음으로 보임
  for (const a of ["admPassSave", "admProfileSave", "admLink"]) eq((await W(T.sed, a, { track_id: K.B, key: "result_1st", value: "합", ver: 0 })).status, 404, `다른 센터 ${a}`);
  ok200(await W(T.sed, "admPassSave", { track_id: K.A, key: "result_final", value: "대기", ver: 0 }));
  // 다른 작업공간(작업공간 B, 7-A-2 부터 입시 열림): 작업공간 A 등록 줄은 없음(404) · 자료·설정은 B 것만(A 것이 섞이지 않음)
  eq((await W(T.owner, "admPassSave", { track_id: K.A, key: "result_1st", value: "합", ver: 0 }, "yonsei")).status, 404, "작업공간 B admPassSave");
  eq(ok200(await W(T.owner, "admMatList", { kind: "guide" }, "yonsei")).rows, [], "작업공간 B 자료는 B 것만");
  ok200(await W(T.owner, "admSciSettings", {}, "yonsei"));
  eq((await W(T.owner, "admPassSave", { track_id: 999999999, key: "result_1st", value: "합", ver: 0 })).status, 404, "없는 등록 줄");
  // 영역 꺼짐: 원장 말고는 모두 막힘(공통 장치)
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  try {
    for (const a of ALL) eq((await W(T.ad, a, { track_id: K.A, kind: "guide" })).json.code, "area_closed", `영역 꺼짐 ${a}`);
  } finally { await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`; }
}});

Deno.test({ name: "합불: 원본 연쇄(1차 불 → 2·최종 불, 1차 합·대기 → 2·최종 대기, 2차 불 → 최종 불) · '불' 뒤 단계는 고칠 수 없음 · 덮어쓰기 막음", ...opts, fn: async () => {
  const pass = (r: J) => [r.result_1st, r.result_2nd, r.result_final];
  const gift = (r: J) => [r.gifted_1st, r.gifted_2nd, r.gifted_final];
  let ver = (await rows())["가상과가:2028"].ver;
  eq([ver, pass((await rows())["가상과가:2028"])], [1, ["", "", "대기"]], "앞 시험의 최종 대기");
  // 지원학교가 없는 구분은 고를 수 없고, 이미 든 값은 지우지 않는다
  await sql`update admission.profiles set gifted_1st = '합' where track_id = ${K.A}`;
  for (const key of ["gifted_1st", "gifted_final"]) {
    const no = await W(T.ed, "admPassSave", { track_id: K.A, key, value: "합", ver });
    eq([no.status, no.json.code, no.json.error], [409, "no_school", "영재학교 지원학교가 없습니다. [고치기]에서 지원학교를 먼저 넣으세요."], key);
  }
  eq((await W(T.ed, "admPassSave", { track_id: K.R, key: "result_1st", value: "합", ver: 0 })).json.error, "과학고 지원학교가 없습니다. [고치기]에서 지원학교를 먼저 넣으세요.");
  eq(gift((await rows())["가상과가:2028"])[0], "합", "이미 든 값은 그대로");
  await sql`update admission.profiles set gifted_1st = '', gifted_school = '가상영재학교' where track_id = ${K.A}`;
  let r = ok200(await W(T.ed, "admPassSave", { track_id: K.A, key: "result_1st", value: "불", ver }));
  eq(pass(r), ["불", "불", "불"]);
  // 영재학교 1차·2차·최종(0017): 과학고와 같은 연쇄·잠금을 영재학교 안에서만 — 과학고 칸은 건드리지 않음
  r = ok200(await W(T.ed, "admPassSave", { track_id: K.A, key: "gifted_1st", value: "불", ver: r.ver }));
  eq([pass(r), gift(r)], [["불", "불", "불"], ["불", "불", "불"]], "영재학교 1차 불 → 영재학교 2차·최종 불, 과학고 그대로");
  eq((await W(T.ed, "admPassSave", { track_id: K.A, key: "gifted_2nd", value: "합", ver: r.ver })).json.error, "영재학교 1차가 '불합격'이면 2차·최종은 '불합격'으로 고정됩니다. 1차를 먼저 바꾸세요.");
  eq((await W(T.ed, "admPassSave", { track_id: K.A, key: "gifted_final", value: "합격", ver: r.ver })).json.error, "합격 · 불합격 · 발표 전 중에서 고르세요.");
  r = ok200(await W(T.ed, "admPassSave", { track_id: K.A, key: "gifted_1st", value: "합", ver: r.ver }));
  eq(gift(r), ["합", "대기", "대기"]);
  r = ok200(await W(T.ed, "admPassSave", { track_id: K.A, key: "gifted_final", value: "합", ver: r.ver }));
  eq([pass(r), gift(r)], [["불", "불", "불"], ["합", "대기", "합"]], "영재학교 최종 합 — 이미 있던 과학고 값은 지우지 않음");
  // 영재학교 최종 합격 = 과학고 지원 안 함(원장님 12-08): 과학고 합불은 고칠 수 없음. 영재학교 최종을 바꾸면 다시 고칠 수 있음
  eq((await W(T.ed, "admPassSave", { track_id: K.A, key: "result_1st", value: "합", ver: r.ver })).json.error,
    "영재학교 합격 — 과학고 지원 안 함. 과학고 결과를 고치려면 영재학교 최종을 먼저 바꾸세요.");
  r = ok200(await W(T.ed, "admPassSave", { track_id: K.A, key: "gifted_final", value: "불", ver: r.ver }));
  eq((await W(T.ed, "admPassSave", { track_id: K.A, key: "result_2nd", value: "합", ver: r.ver })).json.error, "과학고 1차가 '불합격'이면 2차·최종은 '불합격'으로 고정됩니다. 1차를 먼저 바꾸세요.");
  eq((await W(T.ed, "admPassSave", { track_id: K.A, key: "result_1st", value: "합", ver })).status, 409, "옛 ver");
  r = ok200(await W(T.ed, "admPassSave", { track_id: K.A, key: "result_1st", value: "합", ver: r.ver }));
  eq([pass(r), gift(r)], [["합", "대기", "대기"], ["합", "대기", "불"]], "과학고 1차를 바꿔도 영재학교는 그대로");
  r = ok200(await W(T.ed, "admPassSave", { track_id: K.A, key: "result_2nd", value: "불", ver: r.ver }));
  eq(pass(r), ["합", "불", "불"]);
  eq((await W(T.ed, "admPassSave", { track_id: K.A, key: "result_final", value: "합", ver: r.ver })).json.error, "과학고 2차가 '불합격'이면 최종은 '불합격'으로 고정됩니다. 2차를 먼저 바꾸세요.");
  r = ok200(await W(T.ed, "admPassSave", { track_id: K.A, key: "result_2nd", value: "합", ver: r.ver }));
  r = ok200(await W(T.ed, "admPassSave", { track_id: K.A, key: "result_final", value: "합", ver: r.ver }));
  eq(pass(r), ["합", "합", "합"]);
  await sql`update admission.profiles set gifted_school = '' where track_id = ${K.A}`;
  ver = r.ver;
  eq((await W(T.ed, "admPassSave", { track_id: K.A, key: "result_1st", value: "", ver })).json.error, "합격 · 불합격 · 발표 전 중에서 고르세요.");
  eq((await W(T.ed, "admPassSave", { track_id: K.A, key: "nope", value: "합", ver })).json.error, "영재학교·과학고의 1차·2차·최종 중에서 고르세요.");
  const lr = (await rows(T.vw))["가상과가:2028"];
  eq([pass(lr), gift(lr)], [["합", "합", "합"], ["합", "대기", "불"]], "목록에 보임(영재학교 포함)");
  eq((await rows(T.vw))["가상과해:2029"].result_1st, "", "학년도마다 따로");
}});

Deno.test({ name: "입시 정보: 지원학교·담당·참고용(입력) · 입시 학년도 바꾸기는 관리만·같은 학년도가 있으면 막음 · 이름·연락처는 고치지 않음", ...opts, fn: async () => {
  let a = (await rows())["가상과가:2028"];
  ok200(await W(T.ed, "admProfileSave", { track_id: K.A, ver: a.ver, target_school: " 가상과학고 ", math_teacher: "가상수학쌤", science_teacher: "가상과학쌤", is_reference: false }));
  a = (await rows())["가상과가:2028"];
  eq([a.target_school, a.math_teacher, a.science_teacher, a.is_reference, a.gifted_school], ["가상과학고", "가상수학쌤", "가상과학쌤", false, ""]);
  // 영재학교 지원학교(0017 gifted_school)는 따로 — 보내지 않으면 그대로, 과학고 지원학교와 서로 건드리지 않음
  ok200(await W(T.ed, "admProfileSave", { track_id: K.A, ver: a.ver, target_school: "가상과학고", gifted_school: " 가상영재학교 ", math_teacher: "가상수학쌤", science_teacher: "가상과학쌤" }));
  a = (await rows())["가상과가:2028"];
  eq([a.target_school, a.gifted_school], ["가상과학고", "가상영재학교"]);
  // 지원학교만 바꿈(한 곳) — 이때도 입시 칸 ver 로 덮어쓰기를 막는다(PR #55 검수 낮음 4)
  const v0 = a.ver;
  eq((await W(T.ed, "admProfileSave", { track_id: K.A, ver: v0 - 1, target_school: "가상둘째과고", math_teacher: "가상수학쌤", science_teacher: "가상과학쌤" })).status, 409, "지원학교만 바꿀 때도 옛 ver 는 막음");
  eq(ok200(await W(T.ed, "admProfileSave", { track_id: K.A, ver: a.ver, target_school: "가상둘째과고", math_teacher: "가상수학쌤", science_teacher: "가상과학쌤" })).ver, v0 + 1);
  a = (await rows())["가상과가:2028"];
  eq((await sql`select school_name from admission.targets where track_id = ${K.A}`).map((x) => x.school_name), ["가상둘째과고"], "지원학교는 한 곳");
  eq(ok200(await W(T.ed, "admProfileSave", { track_id: K.A, ver: a.ver, target_school: "가상둘째과고", math_teacher: "가상수학쌤", science_teacher: "가상과학쌤" })).unchanged, true);
  eq((await W(T.ed, "admProfileSave", { track_id: K.A, ver: a.ver - 1, target_school: "가상둘째과고", math_teacher: "", science_teacher: "가상과학쌤" })).status, 409, "옛 ver");
  // 참고용 학생
  const rr = (await rows())["가상과참:2028"];
  ok200(await W(T.ed, "admProfileSave", { track_id: K.R, ver: rr.ver, is_reference: true }));
  eq((await rows())["가상과참:2028"].is_reference, true);
  // 입시 학년도: 입력은 못 바꿈 · 관리는 바꿈(등록 줄을 그 자리에서) · 이미 있는 학년도면 막음
  const y = (await rows())["가상과해:2028"];
  eq((await W(T.ed, "admProfileSave", { track_id: K.Y, ver: y.ver, track_ver: y.track_ver, school_year: 2030 })).status, 403);
  eq((await W(T.ad, "admProfileSave", { track_id: K.Y, ver: y.ver, track_ver: y.track_ver, school_year: 2029 })).json.error, "이 학생은 이미 입시 2029학년도에 등록되어 있습니다. 학생 › 구분에서 확인하세요.");
  eq((await W(T.ad, "admProfileSave", { track_id: K.Y, ver: y.ver, track_ver: y.track_ver - 1, school_year: 2030 })).status, 409, "옛 등록 ver");
  const ch = ok200(await W(T.ad, "admProfileSave", { track_id: K.Y, ver: y.ver, track_ver: y.track_ver, school_year: 2030 }));
  eq([(await sql`select school_year from people.student_tracks where id = ${K.Y}`)[0].school_year, ch.track_ver], [2030, y.track_ver + 1], "같은 등록 줄의 학년도만 바뀜");
  eq((await W(T.ad, "admProfileSave", { track_id: K.Y, ver: y.ver, track_ver: ch.track_ver, school_year: 1999 })).json.error, "입시 학년도를 확인하세요(예: 2028).");
  // 이름·학교·연락처는 [학생] 것 그대로(입시 화면에서 받지 않음)
  ok200(await W(T.ed, "admProfileSave", { track_id: K.B, ver: 0, name: "바꾼이름", school_name: "바꾼학교", target_school: "가상다래만과고" }));
  eq((await sql`select name, school_name from people.students where id = ${S.B}`)[0], { name: "가상과나", school_name: "가상중" });
  // 지원학교 고르기 목록: 맡은 센터 학생 것만(소라만 맡은 입력에게는 다래 학생의 지원학교 이름이 안 보임, PR #55 검수 알림)
  eq([ok200(await W(T.ed, "admList")).schools.includes("가상다래만과고"), ok200(await W(T.sed, "admList")).schools.includes("가상다래만과고")], [true, false]);
  const logs = await sql`select detail::text as d from core.audit_log where action = '입시 정보 고치기'`;
  eq([logs.length > 0, logs.some((x) => /가상/.test(x.d))], [true, false], "기록에 학생·담당·학교 이름 없음(바뀐 칸 이름만)");
}});

Deno.test({ name: "학생 링크·문자: 24자 링크(DB 에는 지문만)·다시 복사하면 같은 링크·새 링크는 앞 링크 막음·참고용은 없음·숨기면 막힘·숨김 풀면 새 링크", ...opts, fn: async () => {
  const l1 = ok200(await W(T.ed, "admLink", { track_id: K.A }));
  ok(NEW_LINK_RE.test(l1.token), "24자 영문·숫자·-·_");
  eq(l1.notice, "", "학생에게 보낼 문자 글 없음");
  const acc = await sql`select token_hash, expires_at from people.student_access where student_id = ${S.A} and purpose = 'essay'`;
  eq([acc.length, acc[0].token_hash, new Date(acc[0].expires_at).toISOString()], [1, await hex(l1.token), "2028-02-29T15:00:00.000Z"], "지문만 · 만료 = 입시 학년도 3월 1일(한국 시간)");
  eq([l1.expires_at, "2027-02-28T15:00:00.000Z", "2027-01-31T05:20:00.000Z"].map(lastDay), ["2028-02-29", "2027-02-28", "2027-01-31"], "복사 알림의 '○○까지 열립니다' = 끝나는 때 바로 앞 날(윤년 29일 · 보통 해 28일 · 30일짜리는 끝나는 그날)");
  eq((await sql`select count(*)::int as n from people.student_access where token_hash = ${l1.token}`)[0].n, 0, "링크 값 자체는 DB 에 없음");
  const l2 = ok200(await W(T.ad, "admLink", { track_id: K.A, sms: true }));
  eq(l2.token, l1.token, "다시 복사하면 같은 링크");
  const [a1] = await sql`select name, center_id::int as center_id from people.students where id = ${S.A}`;
  eq([l1.who, l2.who], [undefined, { name: a1.name, center_id: a1.center_id }], "문자 글에 적을 이름 · 센터는 문자일 때만");
  await sql`update people.students set name = '가상새이름' where id = ${S.A}`;
  eq(ok200(await W(T.ad, "admLink", { track_id: K.A, sms: true })).who.name, "가상새이름", "그사이 고친 이름(틀394)");
  await sql`update people.students set name = ${a1.name} where id = ${S.A}`;
  eq(essayLink("https://ai-aca.github.io/w-hub/essay.html#x", l1.token), `https://ai-aca.github.io/w-hub/essay.html?student=${l1.token}`, "주소 규칙(52번 D-20 B안)");
  // 문자 추가 안내(설정) → 문구
  ok200(await W(T.ad, "admSmsNoticeSave", { notice: "  가상 안내 문장입니다.\r\n둘째 줄  " }));
  const l3 = ok200(await W(T.ed, "admLink", { track_id: K.A, sms: true }));
  eq(l3.notice, "가상 안내 문장입니다.\n둘째 줄");
  // 작업공간 A 머리말 = [작업공간 이름(시험 DB) 센터] — 코드에 기관 이름 없음, 이름이 비면 [센터] 만
  const [wsr] = await sql`select name from core.workspaces where id = 'weiz'`;
  const t = smsText("소라", "가상과가", "https://x/?student=abc", l3.notice, undefined, wsr.name);
  ok(t.startsWith(`[${String(wsr.name).trim()} 소라]\n\n과학고 합격을 위한 개별 관리 링크를 보내드립니다.`) && t.includes("작성해 주세요.\n가상 안내 문장입니다.\n둘째 줄\n* 모바일이 아닌") && t.endsWith("링크를 외부 유출하지 말아주세요."), "원본 문구 모양");
  ok(smsText("소라", "가", "u", "", undefined, "  ").startsWith("[소라]\n\n과학고"), "작업공간 이름이 비면 [센터] 만");
  ok(!smsText("소라", "가", "u", "").includes("\n\n*") && smsText("소라", "가", "u", "").includes("작성해 주세요.\n* 모바일"), "안내가 없으면 그 줄을 뺌");
  eq((await W(T.ad, "admSmsNoticeSave", { notice: "가".repeat(1001) })).json.error, "학생에게 보낼 문자 글은 1000자까지입니다.");
  // 새 링크(관리): 앞 링크는 바로 막힘
  const n1 = ok200(await W(T.ad, "admLink", { track_id: K.A, renew: true }));
  ok(n1.token !== l1.token);
  eq((await sql`select count(*)::int as n from people.student_access where student_id = ${S.A} and purpose = 'essay' and expires_at > now()`)[0].n, 1, "쓸 수 있는 링크는 하나");
  eq((await sql`select expires_at <= now() as dead from people.student_access where token_hash = ${await hex(l1.token)}`)[0].dead, true, "앞 링크 막힘");
  // 참고용 학생은 링크 없음(원본 '-')
  eq((await W(T.ed, "admLink", { track_id: K.R })).json.error, "참고용 학생은 링크가 없습니다.");
  // 숨김(관리): 등록 줄 끝냄 + 링크 막음 · 목록에서 빠짐 · 숨긴 학생은 링크 없음
  let a = (await rows(T.ad, { include_done: true }))["가상과가:2028"];
  eq((await W(T.ad, "admHide", { track_id: K.A, hidden: true, track_ver: a.track_ver - 1 })).status, 409, "옛 등록 ver");
  const h = ok200(await W(T.ad, "admHide", { track_id: K.A, hidden: true, track_ver: a.track_ver }));
  eq(h.links_closed, 1);
  // 답을 잃고 같은 단추를 다시 누름: 이미 끝낸 학생이면 옛 판 번호라도 된 것으로 답한다(기록도 판 번호도 늘지 않음) · 다른 일(다시 관리)은 옛 판 번호면 그대로 막는다
  const again = ok200(await W(T.ad, "admHide", { track_id: K.A, hidden: true, track_ver: a.track_ver }));
  eq([again.track_ver, again.links_closed], [h.track_ver, 0], "다시 눌러도 된 것으로");
  eq((await W(T.ad, "admHide", { track_id: K.A, hidden: false, track_ver: a.track_ver })).status, 409, "옛 판 번호로 다시 관리는 막음");
  eq((await rows(T.ad))["가상과가:2028"], undefined, "관리 중 목록에서 빠짐");
  a = (await rows(T.ad, { include_done: true }))["가상과가:2028"];
  eq([a.track_status, a.result_final], ["done", "합"], "끝낸 학생 보기에서는 보이고 입시 칸은 그대로");
  eq((await sql`select count(*)::int as n from people.student_access where student_id = ${S.A} and expires_at > now()`)[0].n, 0, "링크 막힘");
  eq((await W(T.ed, "admLink", { track_id: K.A })).json.error, "입시를 끝낸 학생은 링크가 없습니다. 다시 관리한 뒤 복사하세요.");
  eq((await sql`select status from people.students where id = ${S.A}`)[0].status, "active", "학생 자체는 그대로([학생]에 보임)");
  ok200(await W(T.ad, "admHide", { track_id: K.A, hidden: false, track_ver: h.track_ver }));
  const back = ok200(await W(T.ed, "admLink", { track_id: K.A }));
  ok(back.token !== n1.token && back.token !== l1.token, "숨김을 풀면 새 링크(막은 링크는 되살리지 않음)");
  // 두 학년도 등록 학생: 한 해만 숨기면 링크는 그대로
  const y9 = (await rows())["가상과해:2029"];
  const ly = ok200(await W(T.ed, "admLink", { track_id: K.Y9 }));
  eq(new Date((await sql`select expires_at from people.student_access where token_hash = ${await hex(ly.token)}`)[0].expires_at).toISOString(), "2030-02-28T15:00:00.000Z", "가장 늦은 관리 중 학년도(2030) 기준");
  eq(ok200(await W(T.ad, "admHide", { track_id: K.Y9, hidden: true, track_ver: y9.track_ver })).links_closed, 0, "다른 학년도가 관리 중이면 링크 그대로");
  const logs = await sql`select action, detail::text as d from core.audit_log where action in ('학생 링크 복사', '학생 새 링크', '입시 관리 끝냄', '입시 다시 관리')`;
  eq((await sql`select count(*)::int as n from core.audit_log where action in ('입시 관리 끝냄', '입시 다시 관리')`)[0].n >= 3, true, "기록 이름은 화면 말과 같게(끝냄·다시 관리)");
  eq([logs.length >= 8, logs.some((x) => x.d.includes(l1.token) || x.d.includes(back.token) || /가상/.test(x.d))], [true, false], "기록에 링크 값·이름 없음");
}});

Deno.test({ name: "링크 만료(PR #55 검수 낮음 1): 입시 학년도 3월 1일 · 그날이 지났는데 아직 관리 중이면 복사 때부터 30일 · 관리 중 등록이 없으면 만들지 않음", ...opts, fn: async () => {
  type LTx = Parameters<typeof untilOf>[0];
  const inTx = <X>(f: (tx: LTx) => Promise<X>) => sql.begin((tx) => f(tx as unknown as LTx)) as Promise<X>;
  const sid = ok200(await W(T.owner, "studentSave", { name: "가상과만", center_id: C["weiz:송도"], school_name: "가상중학교" })).id as string;
  eq(await inTx((tx) => untilOf(tx, sid)), null, "등록 없음 → 만료 값 없음");
  eq(await inTx((tx) => essayToken(tx, sid, "kad@test.kr", false)), null, "등록 없음 → 링크를 만들지 않음");
  eq((await sql`select count(*)::int as n from people.student_access where student_id = ${sid}`)[0].n, 0);
  const now = Date.now(), y = new Date(now).getUTCFullYear();
  // 지난해 학년도(그 해 3월 1일은 이미 지남)인데 아직 관리 중 → 지금부터 30일
  ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: y - 1 }));
  const past = (await inTx((tx) => untilOf(tx, sid)))!.getTime();
  ok(Math.abs(past - (now + 30 * 86400000)) < 120000, "지난 학년도(관리 중) → 지금부터 30일");
  // 앞으로 올 학년도 → 그 해 3월 1일 0시(한국 시간 = 전날 15시 UTC). 30일로 늘리지 않음
  ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: y + 2 }));
  eq((await inTx((tx) => untilOf(tx, sid)))!.getTime(), Date.UTC(y + 2, 2, 1) - 9 * 3600000);
  await sql`update people.student_tracks set status = 'done' where student_id = ${sid}`;
  eq(await inTx((tx) => untilOf(tx, sid)), null, "관리 중 등록이 모두 끝나면 다시 null");
}});

Deno.test({ name: "입학요강·지난 입학시험: 올리기(비공개 저장소·서버가 만든 위치·크기 확인·학교) · 목록·보기(열람)·내려받기(입력) · 이름·학교 고치기 · 숨기기(지우지 않음)", ...opts, fn: async () => {
  const pdf = new TextEncoder().encode("%PDF-1.4 가상 입학요강");
  const u = ok200(await W(T.ad, "admMatUploadUrl", { kind: "guide", size: pdf.length }));
  ok(/^guide\/\d{10,16}_[0-9a-f]{12}\.pdf$/.test(u.path), "위치는 종류/시각_난수");
  eq(store.buckets.get("materials"), { public: false, limit: 20 * 1024 * 1024, mime: ["application/pdf"] }, "비공개·20MB(옛 과학고와 같은 한도)·PDF");
  eq((await W(T.ad, "admMatUploadUrl", { kind: "guide", size: 20 * 1024 * 1024 + 1 })).json.error, "파일이 20MB를 넘습니다. 용량을 줄여 주세요.");
  eq((await W(T.ad, "admMatUploadUrl", { kind: "guide", size: 20 * 1024 * 1024 })).status, 200, "딱 20MB 는 됨");
  eq((await W(T.ad, "admMatUploadUrl", { kind: "nope", size: 10 })).json.error, "입학요강·지난 입학시험 중에서 고르세요.");
  eq((await W(T.ad, "admMatAdd", { kind: "guide", path: u.path, file_name: "x.pdf" })).status, 404, "아직 올리지 않은 파일");
  eq((await real(u.url, { method: "PUT", body: pdf, headers: { "content-type": "application/pdf", "x-upsert": "false" } })).status, 200);
  // 이름만 .pdf 인 파일은 등록하지 않는다(학생 화면 목록에 나오는데 열리지 않았다)
  const n0 = store.files.get(`materials/${u.path}`)!;
  store.files.set(`materials/${u.path}`, new TextEncoder().encode("가상 글 파일"));
  const no = await W(T.ad, "admMatAdd", { kind: "guide", path: u.path, file_name: "x.pdf" });
  eq([no.status, no.json.error, (await sql`select count(*)::int as n from admission.materials`)[0].n], [400, "올린 파일이 PDF가 아닙니다. PDF 파일을 다시 올려 주세요.", 0]);
  store.files.set(`materials/${u.path}`, n0);
  eq((await W(T.ad, "admMatAdd", { kind: "exam", path: u.path, file_name: "x.pdf" })).status, 400, "종류와 위치가 다름");
  eq((await W(T.ad, "admMatAdd", { kind: "guide", path: "guide/../x.pdf", file_name: "x.pdf" })).status, 400, "서버가 만든 모양이 아닌 위치");
  const a = ok200(await W(T.ad, "admMatAdd", { kind: "guide", path: u.path, file_name: "2027 가상과고 입학요강.pdf", school: "가상과고" }));
  eq(a.again, false);
  eq(ok200(await W(T.ad, "admMatAdd", { kind: "guide", path: u.path, file_name: "2027 가상과고 입학요강.pdf", school: "가상과고" })), { ok: true, id: a.id, again: true }, "다시 등록하면 이어 감");
  const l = ok200(await W(T.vw, "admMatList", { kind: "guide" })).rows;
  eq(l.map((r: J) => [r.id, r.file_name, r.school_name, r.file_size, r.by_name]), [[a.id, "2027 가상과고 입학요강.pdf", "가상과고", pdf.length, "과학ad"]]);
  eq(ok200(await W(T.vw, "admMatList", { kind: "exam" })).rows, [], "종류마다 따로");
  const v = ok200(await W(T.vw, "admMatUrl", { id: a.id }));
  eq([v.seconds, v.url.includes("download="), store.signs.at(-1)!.seconds], [600, false, 600], "보기 10분");
  eq((await W(T.vw, "admMatUrl", { id: a.id, download: true })).status, 403, "내려받기는 입력 이상");
  ok(decodeURIComponent(ok200(await W(T.ed, "admMatUrl", { id: a.id, download: true })).url).includes("download=2027 가상과고 입학요강.pdf"), "내려받기 이름 = 파일 이름");
  ok200(await W(T.ad, "admMatSave", { id: a.id, file_name: "2028 가상과고 요강", school: "" }));
  eq((await sql`select file_name, school_name from admission.materials where id = ${a.id}`)[0], { file_name: "2028 가상과고 요강.pdf", school_name: "" }, "'.pdf' 붙임");
  eq((await W(T.ad, "admMatAdd", { kind: "guide", path: u.path, file_name: "가".repeat(197) + ".pdf" })).json.error, "파일 이름은 200자까지입니다(지금 201자). 줄여서 다시 저장해 주세요.", "올릴 때도");
  // 틀96: 넘친 파일 이름 · 학교를 자르지 않고 거절(.pdf 를 붙이면 넘는 것도). 한도까지는 그대로
  for (const [b, msg] of [[{ file_name: "가".repeat(197) + ".pdf" }, "파일 이름은 200자까지입니다(지금 201자). 줄여서 다시 저장해 주세요."], [{ file_name: "가".repeat(198) }, "파일 이름은 끝에 붙는 .pdf 까지 더해 200자까지입니다(지금 202자). 줄여서 다시 저장해 주세요."],
    [{ file_name: "가상.pdf", school: "가".repeat(61) }, "학교 이름은 60자까지입니다(지금 61자). 줄여서 다시 저장해 주세요."]] as const) {
    const r = await W(T.ad, "admMatSave", { id: a.id, school: "", ...b });
    eq([r.status, r.json.error], [400, msg]);
  }
  ok200(await W(T.ad, "admMatSave", { id: a.id, file_name: "가".repeat(196), school: "나".repeat(60) }));
  eq((await sql`select file_name, school_name from admission.materials where id = ${a.id}`)[0], { file_name: "가".repeat(196) + ".pdf", school_name: "나".repeat(60) }, "한도까지는 그대로");
  // 창을 연 뒤 다른 분이 학교를 바꿈(목록 98번): 이름만 고친 저장이 학교를 되돌리지 않고 409. 본 값이 맞으면 저장 · 본 값을 안 보내는 옛 화면은 전처럼
  const seen = { file_name: "가".repeat(196) + ".pdf", school: "나".repeat(60) };
  await sql`update admission.materials set school_name = '가상바뀐고' where id = ${a.id}`;
  const cl = await W(T.ad, "admMatSave", { id: a.id, file_name: "가상 이름만 고침", school: seen.school, seen });
  eq([cl.status, cl.json.code], [409, "conflict"]);
  eq((await sql`select file_name, school_name from admission.materials where id = ${a.id}`)[0], { file_name: seen.file_name, school_name: "가상바뀐고" }, "하나도 바뀌지 않음");
  eq(ok200(await W(T.ad, "admMatSave", { id: a.id, file_name: "가상 이름만 고침", school: "가상바뀐고", seen: { ...seen, school: "가상바뀐고" } })), { ok: true, file_name: "가상 이름만 고침.pdf", school: "가상바뀐고" }, "새 값을 보고 다시 저장");
  eq(ok200(await W(T.ad, "admMatSave", { id: a.id, file_name: "가상 이름만 고침.pdf", school: "가상바뀐고", seen })).unchanged, true, "답을 잃어 다시 보낸 저장은 거절하지 않음");
  eq((await W(T.ad, "admMatSave", { id: a.id, file_name: "가상", school: "", seen: "가상" })).status, 400);
  ok200(await W(T.ad, "admMatArchive", { id: a.id, archived: true }));
  eq(ok200(await W(T.vw, "admMatList", { kind: "guide" })).rows, []);
  eq(ok200(await W(T.ad, "admMatList", { kind: "guide", archived: true })).rows.map((r: J) => r.id), [a.id]);
  eq((await W(T.vw, "admMatUrl", { id: a.id })).status, 404, "숨긴 파일은 열람이 못 엶");
  ok200(await W(T.ad, "admMatUrl", { id: a.id }));
  ok200(await W(T.ad, "admMatArchive", { id: a.id, archived: false }));
  eq([(await sql`select count(*)::int as n from admission.materials`)[0].n, store.files.has(`materials/${u.path}`)], [1, true], "아무것도 지우지 않음");
  const logs = await sql`select detail::text as d from core.audit_log where action like '입시 자료%'`;
  eq([logs.length, logs.some((x) => /가상|입학요강/.test(x.d))], [6, false], "기록에 파일 이름 없음(번호만)");
}});

Deno.test({ name: "설정: 학교별 자소서 문항(학교 하나씩·세부 항목·덮어쓰기 막음·같은 학교×학년도 막음·항목명 겹침 막음·지우기) · 목록의 지원학교 고르기에 쓰임", ...opts, fn: async () => {
  const qs = [{ label: "가상 자기주도", content: "가상 문항 내용", limit_chars: 1500, details: [] },
    { label: "가상 탐구", content: "가상 둘째 문항", limit_chars: "", details: [{ title: "가상 소문항 1", limit_chars: 500 }, { title: "가상 소문항 2", limit_chars: 700 }] }];
  const s1 = ok200(await W(T.ad, "admEssaySchoolSave", { school_name: "가상과학고", school_year: "", include_spaces: true, questions: qs }));
  const s2 = ok200(await W(T.ad, "admEssaySchoolSave", { school_name: "가상과학고", school_year: 2028, include_spaces: false, questions: [qs[0]] }));
  eq((await W(T.ad, "admEssaySchoolSave", { school_name: "가상과학고", school_year: 2028, questions: [qs[0]] })).json.error, "가상과학고 2028학년도 문항이 이미 있습니다.");
  eq((await W(T.ad, "admEssaySchoolSave", { school_name: "가상과학고", questions: [qs[0]] })).json.error, "가상과학고 기본 문항이 이미 있습니다.");
  eq((await W(T.ad, "admEssaySchoolSave", { school_name: "가상새과고", questions: [qs[0], qs[0]] })).json.error, "항목명 '가상 자기주도'가 두 번 있습니다. 항목명은 학교 안에서 겹치지 않게 넣으세요.");
  eq((await W(T.ad, "admEssaySchoolSave", { school_name: "가상새과고", questions: [] })).json.error, "문항을 하나 이상 넣으세요.");
  eq((await W(T.ad, "admEssaySchoolSave", { school_name: "가상새과고", questions: [{ label: "가", limit_chars: -1 }] })).json.error, "1번째 문항의 글자 수는 0~100000 사이 정수로 넣으세요.");
  eq((await W(T.ad, "admEssaySchoolSave", { school_name: " ", questions: [qs[0]] })).json.error, "학교 이름을 넣으세요.");
  const g = ok200(await W(T.ad, "admSciSettings"));
  eq(g.schools.map((s: J) => [s.school_name, s.school_year, s.include_spaces, s.questions.length, s.by_name]), [["가상과학고", null, true, 2, "과학ad"], ["가상과학고", 2028, false, 1, "과학ad"]]);
  eq(g.schools[0].questions[1], { label: "가상 탐구", content: "가상 둘째 문항", limit_chars: null, details: [{ title: "가상 소문항 1", limit_chars: 500 }, { title: "가상 소문항 2", limit_chars: 700 }] });
  eq([g.sms_notice, g.sms_max], ["가상 안내 문장입니다.\n둘째 줄", 1000]);
  // 고치기: 문항을 통째로 바꿈 · 옛 ver 막음
  const up = ok200(await W(T.ad, "admEssaySchoolSave", { id: s1.id, ver: s1.ver, school_name: "가상과학고", school_year: null, include_spaces: false, questions: [qs[1]] }));
  eq(up.ver, s1.ver + 1);
  eq((await W(T.ad, "admEssaySchoolSave", { id: s1.id, ver: s1.ver, school_name: "가상과학고", questions: [qs[1]] })).status, 409, "옛 ver");
  eq((await W(T.ad, "admEssaySchoolSave", { id: s1.id, ver: up.ver, school_name: "가상과학고", school_year: 2028, questions: [qs[1]] })).status, 409, "다른 설정과 같은 학교×학년도");
  const g2 = ok200(await W(T.ad, "admSciSettings")).schools[0];
  eq([g2.include_spaces, g2.questions.map((q: J) => q.label), (await sql`select count(*)::int as n from admission.essay_question_details`)[0].n], [false, ["가상 탐구"], 2], "옛 문항·세부 항목은 바뀜");
  // 이미 쓴 자소서 글 길이(lens — 글자수를 바꾸기 전 화면이 넘는 글을 셈, 12-23): 마지막 글만 · 표지 뺌 · 빈 글 안 셈 · 학년도 설정이 있는 학년도는 그 설정으로
  const [tk] = await sql`select t.id::int as id, t.school_year::int as y from people.student_tracks t join people.students s on s.id = t.student_id where s.workspace_id = 'weiz' order by t.id limit 1`;
  await sql`insert into admission.essays (track_id, school_name, question_label, content) values (${tk.id}, '가상과학고', '가상 탐구', '옛 글'), (${tk.id}, '가상과학고', '가상 탐구', 'ab cd[상세분할]ef'), (${tk.id}, '가상과학고', '가상 없음', '   ')`;
  const L = ok200(await W(T.ad, "admSciSettings")).lens;
  const mine = tk.y === 2028 ? L[String(s2.id)] : L[String(s1.id)], other = tk.y === 2028 ? L[String(s1.id)] : L[String(s2.id)];
  eq([mine["가상 탐구"], mine["가상 없음"], other["가상 탐구"]], [[[7, 6]], undefined, undefined], JSON.stringify(L));
  // 목록의 지원학교 고르기: 설정의 학교 이름(겹치지 않게) + 이미 정한 지원학교 이름
  const sch = ok200(await W(T.ed, "admList")).schools as string[];
  ok(sch[0] === "가상과학고" && sch.filter((x) => x === "가상과학고").length === 1 && sch.includes("가상둘째과고"), JSON.stringify(sch));
  // 지우기(설정만)
  eq((await W(T.ad, "admEssaySchoolDelete", { id: s2.id, ver: s2.ver + 5 })).status, 409);
  ok200(await W(T.ad, "admEssaySchoolDelete", { id: s2.id, ver: s2.ver }));
  eq((await W(T.ad, "admEssaySchoolDelete", { id: s2.id, ver: s2.ver })).status, 404);
  eq(ok200(await W(T.ad, "admSciSettings")).schools.length, 1);
  const logs = await sql`select detail::text as d from core.audit_log where action in ('자소서 문항 저장', '자소서 문항 지우기', '문자 안내 저장')`;
  eq([logs.length, logs.some((x) => /문항 내용|소문항|안내 문장/.test(x.d))], [5, false], "기록에 문항 글·안내 글 없음");
}});

Deno.test({ name: "입시 SV2·SV4: admPassSave/admProfileSave 409 충돌 후 재조회 최신 확인 · admSmsNoticeSave base_at 보호", ...opts, fn: async () => {
  // 1) admPassSave: 다른 사람이 영재학교 최종 '합'으로 바꾼 뒤 옛 ver 로 과학고 합불 저장 시 400 이 아닌 409 conflict + admList 재조회로 최신 값·ver 확인
  const a0 = (await rows())["가상과가:2028"];
  const p1 = ok200(await W(T.ed, "admPassSave", { track_id: K.A, key: "gifted_final", value: "합", ver: a0.ver }));
  const pc = await W(T.ed, "admPassSave", { track_id: K.A, key: "result_1st", value: "합", ver: a0.ver });
  eq([pc.status, pc.json.code], [409, "conflict"], "옛 ver 는 상태 잠금보다 먼저 409 conflict");
  const a1 = (await rows())["가상과가:2028"];
  eq([a1.ver, a1.gifted_final], [p1.ver, "합"], "admList 재조회 시 최신 합불·ver");
  // 2) admProfileSave: 옛 ver / 옛 track_ver 충돌 409 conflict + 재조회 최신 값 확인
  const pr1 = ok200(await W(T.ed, "admProfileSave", { track_id: K.A, ver: a1.ver, target_school: "가상최신과고", math_teacher: "가상최신수학", science_teacher: "가상과학쌤" }));
  const prc = await W(T.ed, "admProfileSave", { track_id: K.A, ver: a1.ver, target_school: "가상옛과고", math_teacher: "가상옛수학", science_teacher: "가상과학쌤" });
  eq([prc.status, prc.json.code], [409, "conflict"], "admProfileSave 옛 ver 409");
  const a2 = (await rows())["가상과가:2028"];
  eq([a2.ver, a2.target_school, a2.math_teacher], [pr1.ver, "가상최신과고", "가상최신수학"], "admList 재조회 최신 입시 정보");
  const y0 = (await rows())["가상과해:2030"];
  const trc = await W(T.ad, "admProfileSave", { track_id: K.Y, ver: y0.ver, track_ver: y0.track_ver - 1, school_year: 2031 });
  eq([trc.status, trc.json.code], [409, "conflict"], "admProfileSave 옛 track_ver 409");

  // 3) admSciSettings updated_at + admSmsNoticeSave base_at (미저장 null → 일치 200 · 불일치 409 + 재조회 · 생략 호환 200 · 잘못된 타입 400)
  await sql`delete from core.settings where key = 'admission_sms_notice'`;
  const s0 = ok200(await W(T.ad, "admSciSettings"));
  eq(s0.updated_at, null, "미저장 시 updated_at=null");
  for (const bad of [123, true, false, null, [], {}]) {
    eq((await W(T.ad, "admSmsNoticeSave", { notice: "가상", base_at: bad })).status, 400, `잘못된 base_at=${JSON.stringify(bad)}`);
  }
  const sv1 = ok200(await W(T.ad, "admSmsNoticeSave", { notice: "가상 첫 문자 안내", base_at: "" }));
  ok(typeof sv1.updated_at === "string" && sv1.updated_at.length > 0, "저장 후 updated_at 반환");
  const s1 = ok200(await W(T.ad, "admSciSettings"));
  eq([s1.sms_notice, s1.updated_at], ["가상 첫 문자 안내", sv1.updated_at]);
  // 일치 → 200
  const sv2 = ok200(await W(T.ad, "admSmsNoticeSave", { notice: "가상 둘째 문자 안내", base_at: s1.updated_at }));
  ok(sv2.updated_at !== s1.updated_at, "저장마다 updated_at 갱신");
  // 불일치 → 409 conflict + 재조회 시 최신 값·updated_at 확인
  const sc = await W(T.ad, "admSmsNoticeSave", { notice: "가상 덮어쓰기", base_at: s1.updated_at });
  eq([sc.status, sc.json.code], [409, "conflict"]);
  const s2 = ok200(await W(T.ad, "admSciSettings"));
  eq([s2.sms_notice, s2.updated_at], ["가상 둘째 문자 안내", sv2.updated_at], "재조회 시 최신 안내·updated_at");
  // base_at 생략 → 기존 호환 200
  const sv3 = ok200(await W(T.ad, "admSmsNoticeSave", { notice: "가상 생략 호환 안내" }));
  eq(sv3.notice, "가상 생략 호환 안내");
}});

// 동시 저장 시험 틀(race.ts)로 [입시] 설정·합불 저장 동작: 같은 ver·base_at 으로 둘 → 하나만, 같은 학교 문항 새로 만들기 둘 → 하나만(500 없음).
Deno.test({ name: "동시 저장(틀): 합불 두 창 · 문자 안내 두 창 · 학교별 자소서 문항 새로 만들기 둘", ...opts, fn: async () => {
  await race(["admPassSave"], { rounds: 3, statuses: [200, 409],
    setup: async () => { const r = (await rows())["가상과나:2028"]; return { ver: r.ver as number, vals: ["대기", "합", "불"].filter((v) => v !== r.result_1st) }; },
    calls: [0, 1].map((k) => ({ ver, vals }: { ver: number; vals: string[] }) => W(k ? T.ad : T.ed, "admPassSave", { track_id: K.B, key: "result_1st", value: vals[k], ver })) });
  await race(["admSmsNoticeSave"], { rounds: 3, statuses: [200, 409],
    setup: async () => ok200(await W(T.ad, "admSciSettings")).updated_at as string,
    calls: ["가", "나"].map((v) => (base_at: string) => W(T.ad, "admSmsNoticeSave", { notice: `가상 동시 안내 ${v} ${base_at.slice(-6)}`, base_at })) });
  const q = [{ label: "가상 동시 문항", content: "가상", limit_chars: 500, details: [] }];
  await race(["admEssaySchoolSave"], { rounds: 3, ok: 1,
    setup: (i) => `가상동시과고${i}`,
    calls: [T.ad, T.owner].map((t) => (name: string) => W(t, "admEssaySchoolSave", { school_name: name, school_year: 2031, questions: q })),
    check: async (rs, name) => {
      eq((await sql`select count(*)::int as n from admission.essay_schools where school_name = ${name}`)[0].n, 1, "학교 설정 하나");
      eq(rs.find((r) => r.status !== 200)!.json.code, "conflict", "다른 쪽은 '이미 있습니다'(409)");
    } });
  // 같은 학교 설정을 두 창에서 같은 ver 로 지우기 → 하나 200, 다른 쪽은 없음(404), 문항까지 남지 않음
  await race(["admEssaySchoolDelete"], { rounds: 3, statuses: [200, 404],
    setup: async (i) => ok200(await W(T.ad, "admEssaySchoolSave", { school_name: `가상지울과고${i}`, school_year: 2031, questions: q })) as { id: number; ver: number },
    calls: [T.ad, T.owner].map((t) => ({ id, ver }: { id: number; ver: number }) => W(t, "admEssaySchoolDelete", { id, ver })),
    check: async (_, { id }) => eq((await sql`select count(*)::int as n from admission.essay_questions where school_id = ${id}`)[0].n, 0, "문항 0") });
  // 이미 있는 학교 설정 두 개를 두 창에서 같은 순간 같은 (학교·학년도)로 고치기 → 하나 200, 다른 쪽 409 '이미 있습니다'(500 아님, 검수 PR #96 중간-1)
  await race(["admEssaySchoolSave"], { rounds: 5, statuses: [200, 409],
    setup: async (i) => {
      const a = ok200(await W(T.ad, "admEssaySchoolSave", { school_name: `가상고칠갑${i}`, school_year: 2032, questions: q }));
      const b = ok200(await W(T.ad, "admEssaySchoolSave", { school_name: `가상고칠을${i}`, school_year: 2032, questions: q }));
      return { i, rows: [a, b] as { id: number; ver: number }[] };
    },
    calls: [T.ad, T.owner].map((t, k) => ({ i, rows }: { i: number; rows: { id: number; ver: number }[] }) =>
      W(t, "admEssaySchoolSave", { id: rows[k].id, ver: rows[k].ver, school_name: `가상같은이름${i}`, school_year: 2032, questions: q })),
    check: async (rs, { i }) => {
      eq((await sql`select count(*)::int as n from admission.essay_schools where school_name = ${`가상같은이름${i}`}`)[0].n, 1, "같은 이름 하나");
      eq(rs.find((r) => r.status === 409)!.json.code, "conflict");
    } });
}});

Deno.test({ name: "끝: 시험 DB 영역 다시 끄기·연결 닫기", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = false where area = 'admission'`;
  await sql.end();
  await jwks.shutdown(); // 같은 JWKS 포트를 다음 시험 파일이 다시 연다: 앞 서버를 닫아 남은 연결과 부딪히지 않게(검수 PR #96 낮음-1)
  await store.close();
}});
