// 선생님이 틀린 값을 넣었을 때 입시 서버가 어떻게 하는지(총괄 msg_7708709a43c2 — 기다리는 동안 확인할 일).
//   빈 칸 · 너무 긴 글 · 잘못된 날짜 · 같은 것 두 번 · 두 사람이 같은 학생을 동시에 저장. 이미 다른 시험이 메시지까지 덮는 것은 여기서 다시 하지 않는다
//   (보고 표에 그 시험 이름만 적음). 여기서는 메시지를 아직 아무 시험도 보지 않던 막이와, 막지 않고 잘라 저장하는 칸(지금 동작 그대로)을 확인한다.
//   잘라 저장하는 칸은 '고치기'가 아니라 지금 동작을 적어 둔 것 — 바꾸기로 정하면 이 시험도 함께 바꾼다.
// 자료는 모두 지어낸 가상 자료. 로컬 Postgres(db_reset 후, 이 파일이 만든 줄만 봄).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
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
const { handle } = await import("../../supabase/functions/api/handler.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
type R = { status: number; json: J };
async function call(body: J): Promise<R> {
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
const T: Record<string, string> = {}, S: Record<string, string> = {}, K: Record<string, number> = {};
const A = (action: string, b: J = {}, tk = T.owner) => call({ action, token: tk, ws: "weiz", ...b });
const B = (action: string, b: J = {}, tk = T.owner) => call({ action, token: tk, ws: "yonsei", ...b });
const ok200 = (r: R) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const YR = 2028, SCH = "가상틀린과학고", Q1 = "가상 지원 동기";
/** 보고 표: 작업공간 · 화면 일 · 넣은 값 · 서버 답 */
const ROWS: string[][] = [];
/** 막혀야 하는 경우: 상태와 메시지 글을 그대로 확인하고 표에 적는다 */
function refused(ws: string, what: string, input: string, r: R, status: number, msg: string | RegExp) {
  eq(r.status, status, `${what}: ${JSON.stringify(r.json)}`);
  const m = String(r.json.error ?? "");
  if (typeof msg === "string") eq(m, msg, what); else if (!msg.test(m)) throw new Error(`${what}: 메시지 ${m}`);
  ROWS.push([ws, what, input, `${status} "${m}"`]);
}
const trackVer = async (k: string) => (await sql`select coalesce(p.ver, 0)::int as v from people.student_tracks t left join admission.profiles p on p.track_id = t.id where t.id = ${K[k]}`)[0].v as number;

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만) · 가상 학생(작업공간 A 하나 · B 하나) · 자소서 문항 · 자소서 글", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  await sql`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`;
  const cs = (await call({ action: "me", token: T.owner })).json.centers as J[];
  const ca = cs.find((c) => c.workspace_id === "weiz")!.id, cb = cs.find((c) => c.workspace_id === "yonsei")!.id;
  S.A = ok200(await A("studentSave", { name: "가상틀린가", center_id: ca, school_name: "가상중학교" })).id;
  ok200(await A("studentTrackSave", { student_id: S.A, school_year: YR }));
  S.B = ok200(await B("studentSave", { name: "가상틀린나", center_id: cb, school_name: "가상중학교" })).id;
  ok200(await B("studentTrackSave", { student_id: S.B, school_year: YR }));
  K.A = (ok200(await A("admList")).rows as J[]).find((r) => r.student_id === S.A)!.track_id;
  K.B = (ok200(await B("admList")).rows as J[]).find((r) => r.student_id === S.B)!.track_id;
  ok200(await A("admProfileSave", { track_id: K.A, target_school: SCH, ver: 0 }));
  ok200(await A("admEssaySchoolSave", { school_name: SCH, school_year: "", include_spaces: true, questions: [{ label: Q1, content: "가상 문항", limit_chars: 800, details: [] }] }));
  ok200(await A("admEssaySave", { track_id: K.A, base: 0, items: [{ school: SCH, label: Q1, content: "가상 학생은 과학 탐구를 좋아합니다." }] }));
}});

Deno.test({ name: "너무 긴 글 · 빈 칸 · 고를 수 없는 값: 막고 쉬운 말 메시지(아직 메시지를 본 시험이 없던 곳)", ...opts, fn: async () => {
  // 작업공간 A — 자소서
  refused("A", "자소서 글 저장", "10만 1자", await A("admEssaySave", { track_id: K.A, base: 1, items: [{ school: SCH, label: Q1, content: "가".repeat(100001) }] }),
    400, `'${Q1}' 문항 글이 너무 깁니다(10만 자까지).`);
  refused("A", "자소서 피드백 저장", "2만 1자", await A("admEssaySave", { track_id: K.A, base: 1, items: [], feedback: [{ school: SCH, label: Q1, feedback: "가".repeat(20001), ver: 0 }] }),
    400, `'${Q1}' 문항 의견이 너무 깁니다(2만 자까지).`);
  // 작업공간 A — 자소서 문항 설정
  const q = (o: J) => ({ school_name: "가상설정과학고", school_year: "", include_spaces: true, questions: [{ label: "가상 문항", content: "가상", limit_chars: 500, details: [], ...o }] });
  refused("A", "자소서 문항 설정 · 학교 이름", "61자", await A("admEssaySchoolSave", { ...q({}), school_name: "가".repeat(61) }), 400, /60자/);
  refused("A", "자소서 문항 설정 · 문항 제목", "41자", await A("admEssaySchoolSave", q({ label: "가".repeat(41) })), 400, /40자/);
  refused("A", "자소서 문항 설정 · 문항 글", "3,001자", await A("admEssaySchoolSave", q({ content: "가".repeat(3001) })), 400, /3,?000자/);
  // 작업공간 B — 합불 · 문자 머리말 · 공통과제 · 공통면접질문 · 모의면접
  const bv = await trackVer("B");
  refused("B", "합불 · 받지 않는 칸(2차)", "result_2nd", await B("admPassSave", { track_id: K.B, key: "result_2nd", value: "합", ver: bv }), 400,
    "외고·국제고 합불은 서류 전형·최종 합격 중에서 고르세요.");
  refused("B", "합불 · 빈 값", "''", await B("admPassSave", { track_id: K.B, key: "result_1st", value: "", ver: bv }), 400, "합격 · 불합격 · 발표 전 중에서 고르세요.");
  refused("B", "문자 첫 줄", "41자", await B("admSmsNoticeSave", { notice: "가상 안내", head: "가".repeat(41) }), 400, "문자 첫 줄은 40자까지입니다.");
  const asg = (o: J) => ({ school_year: YR, sig: "", items: [{ label: "가상과제", content: "가상 내용", ...o }] });
  refused("B", "공통과제 · 이름", "빈 칸", await B("admAsgSave", asg({ label: "" })), 400, /과제/);
  refused("B", "공통과제 · 이름", "41자", await B("admAsgSave", asg({ label: "가".repeat(41) })), 400, /40자/);
  refused("B", "공통과제 · 내용", "5,001자", await B("admAsgSave", asg({ content: "가".repeat(5001) })), 400, /5,?000자/);
  const ciq = (qs: string[]) => ({ school_year: YR, school_name: "전체", questions: qs, exclude_common: false, sig: "|0" });
  refused("B", "공통면접질문", "빈 질문", await B("admCiqSave", ciq(["가상 질문", "   "])), 400, /질문/);
  refused("B", "공통면접질문", "2,001자", await B("admCiqSave", ciq(["가".repeat(2001)])), 400, /2,?000자/);
  const day = { school_year: YR, category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가상면접관"], day_date: "2028-10-05" };
  refused("B", "모의면접 날짜", "2028-13-40", await B("admMockDaySave", { ...day, day_date: "2028-13-40" }), 400, "날짜를 고르세요.");
  refused("B", "모의면접 날짜", "빈 칸", await B("admMockDaySave", { ...day, day_date: "" }), 400, "날짜를 고르세요.");
  refused("B", "모의면접 시각", "끝 09:00 < 시작 10:00", await B("admMockDaySave", { ...day, start_time: "10:00", end_time: "09:00" }), 400, /끝/);
  refused("B", "모의면접 면접관", "41자", await B("admMockDaySave", { ...day, interviewers: ["가".repeat(41)] }), 400, /40자/);
  refused("B", "모의면접 학교별 실제 면접일", "41자", await B("admMockSchoolSave", { school_year: YR, school_name: "가상틀린외고", actual_date: "가".repeat(41), ver: 0 }), 400,
    "실제 면접일은 40자까지입니다.");
}});

Deno.test({ name: "한도를 넘긴 글은 자르지 않고 거절 · 날짜로 보지 않는 칸(지금 동작 — 바꾸기로 정하면 함께 바꿈)", ...opts, fn: async () => {
  // 입시 정보(작업공간 B: 지원학교 60 · 담당 40 · 학급 20, A: 수학 · 과학 담당 40)는 이제 자르지 않고 거절한다(긴 글 칸 훑기 둘째 12-28). 한도까지는 저장
  const okB = { target_school: "나".repeat(60), teacher_name: "다".repeat(40), class_group: "라".repeat(20) };
  for (const [k, ch, max, what] of [["target_school", "나", 60, "지원학교는"], ["teacher_name", "다", 40, "담당은"], ["class_group", "라", 20, "학급은"]] as const) {
    refused("B", `입시 정보 ${what}`, `${max + 1}자`, await B("admProfileSave", { track_id: K.B, ver: await trackVer("B"), ...okB, [k]: ch.repeat(max + 1) }), 400, `${what} ${max}자까지입니다(지금 ${max + 1}자). 줄여서 다시 저장해 주세요.`);
  }
  ok200(await B("admProfileSave", { track_id: K.B, ver: await trackVer("B"), ...okB }));
  const [b] = await sql`select coalesce((select x.school_name from admission.targets x where x.track_id = ${K.B} order by x.sort, x.id limit 1), '') as t,
    teacher_name, class_group from admission.profiles where track_id = ${K.B}`;
  eq([b.t.length, b.teacher_name.length, b.class_group.length], [60, 40, 20], "한도까지는 그대로");
  for (const [k, ch, what] of [["math_teacher", "마", "수학 담당은"], ["science_teacher", "바", "과학 담당은"]] as const) {
    refused("A", `입시 정보 ${what}`, "41자", await A("admProfileSave", { track_id: K.A, ver: await trackVer("A"), [k]: ch.repeat(41) }), 400, `${what} 40자까지입니다(지금 41자). 줄여서 다시 저장해 주세요.`);
  }
  // 자소서 첨삭 메모 2,000 · 잠금 메모 300: 자르지 않고 거절
  const an0 = { track_id: K.A, school: SCH, label: Q1, quote: "탐구를", occurrence: 0, color: "green" };
  refused("A", "자소서 첨삭 메모", "2,001자", await A("admAnnotSave", { ...an0, memo: "사".repeat(2001) }), 400, "메모는 2,000자까지입니다(지금 2,001자). 줄여서 다시 저장해 주세요.");
  refused("A", "자소서 잠금 메모", "301자", await A("admEssayLock", { track_id: K.A, lock: true, note: "아".repeat(301) }), 400, "학생에게 보일 메모는 300자까지입니다(지금 301자). 줄여서 다시 저장해 주세요.");
  const n = ok200(await A("admAnnotSave", { ...an0, memo: "사".repeat(2000) }));
  eq((await sql`select length(memo)::int as n from admission.annotations where id = ${n.id}`)[0].n, 2000);
  // 모의면접 학교별 실제 면접일: 날짜인지 보지 않음(40자 안의 글이면 저장)
  ok200(await B("admMockSchoolSave", { school_year: YR, school_name: "가상틀린외고", actual_date: "아무 글", ver: 0 }));
  ROWS.push(["B", "모의면접 학교별 실제 면접일", "'아무 글'", "200 — 날짜인지 보지 않고 저장(화면은 날짜 칸)"]);
}});

Deno.test({ name: "같은 것 두 번 · 두 사람이 같은 학생을 동시에: 앞 저장의 번호로 다시 보내면 409 · 자소서 첨삭 고치기도 409(덮지 않음)", ...opts, fn: async () => {
  // 합불: 같은 번호(ver)로 두 번 보내면 둘째는 409 — 두 번 누름·두 사람 동시 저장이 같은 길
  const v = await trackVer("B");
  ok200(await B("admPassSave", { track_id: K.B, key: "result_1st", value: "합", ver: v }));
  refused("B", "합불 같은 번호로 두 번(두 번 누름 · 두 사람)", "ver 같음", await B("admPassSave", { track_id: K.B, key: "result_1st", value: "불", ver: v }), 409,
    "다른 분이 먼저 고쳤습니다. 다시 불러온 뒤 해 주세요.");
  eq((await sql`select result_1st from admission.profiles where track_id = ${K.B}`)[0].result_1st, "합", "앞 저장이 남음");
  // 자소서 첨삭 고치기를 두 사람이(총괄 msg_359c0fe7c4a9 결정): 같은 번호로 연 나중 사람은 409 — 앞 사람 글이 남음(예상질문 답 첨삭과 같은 글)
  const [an] = await sql`select id::int as id, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at from admission.annotations where track_id = ${K.A} order by id limit 1`;
  ok200(await A("admAnnotSave", { id: an.id, base_at: an.at, track_id: K.A, color: "red", memo: "가상 선생님 1" }));
  refused("A", "자소서 첨삭 고치기를 두 사람이(같은 번호로 연 나중 사람)", "base_at 같음", await A("admAnnotSave", { id: an.id, base_at: an.at, track_id: K.A, color: "blue", memo: "가상 선생님 2" }),
    409, "다른 분이 이 첨삭을 먼저 고쳤습니다. 다시 불러온 뒤 고치세요.");
  eq((await sql`select color, memo from admission.annotations where id = ${an.id}`)[0], { color: "red", memo: "가상 선생님 1" }, "앞 사람 글이 남음");
}});

Deno.test({ name: "정리 · 표 출력", ...opts, fn: async () => {
  console.log(["[틀린 값]", "| 작업공간 | 화면 일 | 넣은 값 | 서버 답 |", "|---|---|---|---|", ...ROWS.map((r) => `| ${r.join(" | ")} |`)].join("\n"));
  await sql`update core.workspace_areas set ready = false where area = 'admission'`;
  await sql.end();
}});
