// 서버 시험: 입시 — 작업공간 전체가 같이 쓰는 설정·자료(admWideOnly, lib/admission_scope.ts)는 센터 제한 없는 관리만 바꾼다.
//   대상: 400점 진단 기준·AI 지시문(settings) · 학교별 자소서 문항·문자 안내(sciset) · 합격 사례(exemplars) · 입학요강·기출(materials) · 공통과제(assignments) · 공통면접질문(common_iq).
//   센터 제한 관리(한 센터만 맡은 admin) → 403 forbidden(본문 검사보다 먼저, 값은 그대로) · 같은 화면 읽기는 그대로 200 · 전체 관리·원장은 그 문으로 막히지 않음(403 아님).
// 자료는 모두 지어낸 가상 자료. 저장소는 가짜(fake_storage.ts). 로컬 Postgres(db_reset 후, 앞 시험 파일이 남긴 줄이 있어도 돌도록 이 파일 것만 봄).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, notStrictEqual } from "node:assert";
import { watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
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
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", {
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
const T: Record<string, string> = {}, C: Record<string, number> = {};
const YR = 2033, SCH = "가상넓은학교";

/** 작업공간 A·B 의 작업공간 전체 쓰기 동작(빈 본문 — 센터 제한 관리는 본문을 보기 전에 403) */
const WEIZ_WIDE = ["admScoringSave", "admPromptSave", "admPromptRestore", "admEssaySchoolSave", "admEssaySchoolDelete", "admSmsNoticeSave",
  "admExUploadUrl", "admExAdd", "admExFileSave", "admExParseStart", "admExExtractStart", "admExFileArchive", "admExUpdate", "admExDelete",
  "admMatUploadUrl", "admMatAdd", "admMatSave", "admMatArchive"];
const YONSEI_WIDE = ["admPromptSave", "admPromptRestore", "admEssaySchoolSave", "admEssaySchoolDelete", "admSmsNoticeSave",
  "admMatUploadUrl", "admMatAdd", "admMatSave", "admMatArchive", "admAsgSave", "admCiqSave"];

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정(전체 관리·한 센터만 맡은 관리, 두 작업공간)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const one = (ws: string) => Object.entries(C).find(([k]) => k.startsWith(ws + ":"))![1];
  const m = (ws: string, cids: number[] | null) => ({ workspace_id: ws, area: "admission", role: "admin", center_ids: cids });
  for (const [u, ms] of [["wad", [m("weiz", null), m("yonsei", null)]], ["wsad", [m("weiz", [one("weiz")]), m("yonsei", [one("yonsei")])]]] as [string, J[]][]) {
    await login(`${u}@test.kr`, `넓은${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`${u}@test.kr`, `넓은${u}`);
  }
  await sql`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`;
}});

Deno.test({ name: "센터 제한 관리: 작업공간 전체 설정·자료 쓰기는 403(본문 검사 전) · 읽기는 그대로", ...opts, fn: async () => {
  for (const a of WEIZ_WIDE) {
    const r = await W(T.wsad, a);
    eq([r.status, r.json.code], [403, "forbidden"], `작업공간 A ${a}: ${JSON.stringify(r.json)}`);
  }
  for (const a of YONSEI_WIDE) {
    const r = await W(T.wsad, a, {}, "yonsei");
    eq([r.status, r.json.code], [403, "forbidden"], `작업공간 B ${a}: ${JSON.stringify(r.json)}`);
  }
  eq((await W(T.wsad, "admSmsNoticeSave")).json.error, "문자 안내은(는) 모든 센터가 같이 쓰므로 원장님이나 모든 센터를 맡은 관리 권한만 바꿀 수 있습니다.");
  // 읽기(같은 화면이 부르는 것)는 막지 않는다
  ok200(await W(T.wsad, "admSettings"));
  ok200(await W(T.wsad, "admPromptGet", { key: "common" }));
  ok200(await W(T.wsad, "admSciSettings"));
  ok200(await W(T.wsad, "admMatList", { kind: "guide" }));
  ok200(await W(T.wsad, "admMatList", { kind: "guide", archived: true }));
  ok200(await W(T.wsad, "admExFiles"));
  ok200(await W(T.wsad, "admExList"));
  ok200(await W(T.wsad, "admAsgSettings", {}, "yonsei"));
  ok200(await W(T.wsad, "admCiqGet", { school_year: YR }, "yonsei"));
}});

Deno.test({ name: "센터 제한 관리가 값을 넣어 보내도 그대로 · 전체 관리는 저장되고 다른 동작도 이 문으로 막히지 않음", ...opts, fn: async () => {
  // 문자 안내: 센터 제한은 403, 값 그대로 → 전체 관리는 저장
  const before = ok200(await W(T.wad, "admSciSettings"));
  eq((await W(T.wsad, "admSmsNoticeSave", { notice: "가상 센터 안내", base_at: before.updated_at ?? "" })).status, 403);
  eq(ok200(await W(T.wad, "admSciSettings")).sms_notice, before.sms_notice, "센터 제한 관리 시도 뒤에도 그대로");
  eq(ok200(await W(T.wad, "admSmsNoticeSave", { notice: "가상 전체 안내", base_at: before.updated_at ?? "" })).notice, "가상 전체 안내");
  // 400점 기준
  const cuts = [{ min: -999, label: "가상 모두 위" }, { min: 5, label: "가상 나머지" }];
  eq((await W(T.wsad, "admScoringSave", { target: 101, cutoffs: cuts })).status, 403);
  eq(ok200(await W(T.wad, "admScoringSave", { target: 101, cutoffs: cuts })).scoring.target, 101);
  // AI 지시문(두 작업공간)
  for (const ws of ["weiz", "yonsei"]) {
    const cur = ok200(await W(T.wad, "admPromptGet", { key: "common" }, ws)).current as number;
    eq((await W(T.wsad, "admPromptSave", { key: "common", content: "가상 센터 지시", base: cur }, ws)).status, 403, ws);
    eq(ok200(await W(T.wad, "admPromptGet", { key: "common" }, ws)).current, cur, `${ws} 지시문 버전 그대로`);
    eq(ok200(await W(T.wad, "admPromptSave", { key: "common", content: `가상 전체 지시 ${ws}`, base: cur }, ws)).version, cur + 1);
    eq((await W(T.wsad, "admPromptRestore", { key: "common", base: cur + 1 }, ws)).status, 403, `${ws} 되돌리기`);
    notStrictEqual((await W(T.wad, "admPromptRestore", { key: "common", base: cur + 1 }, ws)).status, 403, `${ws} 전체 관리 되돌리기`);
  }
  // 학교별 자소서 문항: 넣기·지우기
  const q = { school_name: SCH, school_year: YR, include_spaces: true, questions: [{ label: "가상 문항", content: "가상 내용", limit_chars: 50, details: [] }] };
  eq((await W(T.wsad, "admEssaySchoolSave", q)).status, 403);
  const s = ok200(await W(T.wad, "admEssaySchoolSave", q));
  eq((await W(T.wsad, "admEssaySchoolDelete", { id: s.id, ver: s.ver })).status, 403);
  ok200(await W(T.wad, "admEssaySchoolDelete", { id: s.id, ver: s.ver }));
  // 작업공간 B 공통과제·공통면접질문
  const asg = { school_year: YR, sig: "", items: [{ label: "가상과제", content: "가상 과제 내용" }] };
  eq((await W(T.wsad, "admAsgSave", asg, "yonsei")).status, 403);
  ok200(await W(T.wad, "admAsgSave", asg, "yonsei"));
  const ciq = { school_year: YR, school_name: "전체", questions: ["가상 공통 질문"], exclude_common: false, sig: "|0" };
  eq((await W(T.wsad, "admCiqSave", ciq, "yonsei")).status, 403);
  ok200(await W(T.wad, "admCiqSave", ciq, "yonsei"));
  // 입학요강: 올릴 주소(가짜 저장소)
  eq((await W(T.wsad, "admMatUploadUrl", { kind: "guide", size: 100 })).status, 403);
  ok200(await W(T.wad, "admMatUploadUrl", { kind: "guide", size: 100 }));
  // 나머지(합격 사례·자료 고치기·숨기기 등)는 없는 번호로 — 전체 관리는 이 문을 지나 다른 까닭(404·409 등)으로 끝난다
  for (const a of ["admExUploadUrl", "admExAdd", "admExFileSave", "admExParseStart", "admExExtractStart", "admExFileArchive", "admExUpdate", "admExDelete", "admMatAdd", "admMatSave", "admMatArchive"]) {
    const r = await W(T.wad, a, { id: 999999999, file_id: 999999999, size: 100, kind: "guide" });
    notStrictEqual(r.status, 403, `전체 관리 ${a}: ${JSON.stringify(r.json)}`);
    notStrictEqual(r.status, 500, `전체 관리 ${a}: ${JSON.stringify(r.json)}`);
  }
  // 원장도 막히지 않음
  ok200(await W(T.owner, "admSmsNoticeSave", { notice: "가상 원장 안내", base_at: ok200(await W(T.owner, "admSciSettings")).updated_at }));
}});

Deno.test({ name: "끝: 시험 DB 영역 다시 끄기·연결 닫기", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = false where area = 'admission'`;
  await sql.end();
  await jwks.shutdown(); // 같은 JWKS 포트를 다음 시험 파일이 다시 연다
  await store.close();
}});
