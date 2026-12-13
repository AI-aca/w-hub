// 7-A-2 서버 시험(2): 작업공간 B(외고·국제고) 공통과제·공통면접질문·모의면접 일정 — 권한·학년도·한 트랜잭션 일괄 저장(중간 실패면 하나도 안 바뀜)·동시 저장(race)
//   ·모의면접 칸(끝 시각을 넘는 칸 없음·학생 든 칸을 없애는 날짜 고치기 거절·다른 작업공간 학생 거절·같은 칸 동시 배정 409·확인 필요·숨긴 학생).
// 동시 시험 회수: 각 3회(같은 지문·ver 로 두 번 부름 → 하나만 성공. 연결 3개라 두 부름은 늘 겹친다 — admission_sci_test 와 같은 근거).
// 자료는 모두 지어낸 가상 자료(학교 이름도 가상: 별빛국제고·충남외고·경기외고). 로컬 Postgres(db_reset 후, 이 파일이 만든 줄만 봄).
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = Number(Deno.env.get("WHUB_TEST_JWKS_PORT") ?? 8096), STORE_PORT = Number(Deno.env.get("WHUB_TEST_STORE_PORT") ?? 8097);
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
const Y = (token: string, action: string, b: J = {}) => call({ action, token, ws: "yonsei", ...b });
const P = (action: string, link: string, b: J = {}) => call({ action, link, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {}, S: Record<string, string> = {}, K: Record<string, number> = {}, L: Record<string, string> = {};
const YR = 2028, SA = "별빛국제고", SB = "충남외고", SC = "경기외고";
/** 시험 DB 에만 잠시 다는 실패 장치: when 이 참인 줄을 넣으면 DB 가 오류를 낸다 */
async function failOn<R>(table: string, when: string, f: () => Promise<R>): Promise<R> {
  await sql.unsafe(`create or replace function admission.t7a2_fail() returns trigger language plpgsql as $$ begin
      if ${when} then raise exception 't7a2 시험 실패'; end if; return new; end $$;
    create trigger t7a2_fail before insert on admission.${table} for each row execute function admission.t7a2_fail();`);
  try { return await f(); } finally {
    await sql.unsafe(`drop trigger if exists t7a2_fail on admission.${table}; drop function if exists admission.t7a2_fail();`);
  }
}

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정·가상 학생(2028 셋·2029 하나·작업공간 A 하나)·링크", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const C: Record<string, number> = {};
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  const YC = Object.entries(C).find(([k]) => k.startsWith("yonsei:"))![1], WC = Object.entries(C).find(([k]) => k.startsWith("weiz:"))![1];
  const m = (role: string) => ({ workspace_id: "yonsei", area: "admission", role, center_ids: null });
  for (const [u, role] of [["vw", "viewer"], ["ed", "editor"], ["ad", "admin"]]) {
    await login(`o${u}@test.kr`, `외고운영${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `o${u}@test.kr`, status: "approved", memberships: [m(role)] }));
    T[u] = await login(`o${u}@test.kr`, `외고운영${u}`);
  }
  await sql`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`;
  for (const [k, n, y] of [["G1", "가상운가", YR], ["G2", "가상운나", YR], ["G3", "가상운다", YR], ["G9", "가상운라", 2029]] as [string, string, number][]) {
    S[k] = ok200(await Y(T.owner, "studentSave", { name: n, center_id: YC, school_name: "가상중학교" })).id;
    ok200(await Y(T.owner, "studentTrackSave", { student_id: S[k], school_year: y }));
  }
  S.WX = ok200(await call({ action: "studentSave", token: T.owner, ws: "weiz", name: "가상운과", center_id: WC, school_name: "가상중학교" })).id;
  ok200(await call({ action: "studentTrackSave", token: T.owner, ws: "weiz", student_id: S.WX, school_year: YR }));
  const rows = (ok200(await Y(T.ad, "admList", { include_done: true })).rows as J[]).filter((r) => r.name.startsWith("가상운"));
  for (const r of rows) K[{ 가상운가: "G1", 가상운나: "G2", 가상운다: "G3", 가상운라: "G9" }[r.name as string]!] = r.track_id;
  ok200(await Y(T.ad, "admProfileSave", { track_id: K.G1, target_school: SA, ver: 0 }));
  for (const k of ["G1", "G9"]) L[k] = ok200(await Y(T.ad, "admLink", { track_id: K[k] })).token;
}});

Deno.test({ name: "공통과제: 관리만 설정 · 지문 409 · 한 트랜잭션(중간 실패면 그대로) · 동시 저장 하나만 · 학생 링크 답(학년도 다르면 거절·미생성·ver 409·동시)", ...opts, fn: async () => {
  eq((await Y(T.ed, "admAsgSave", { school_year: YR, sig: "", items: [] })).status, 403, "입력은 설정 못 함");
  let s = ok200(await Y(T.ad, "admAsgSave", { school_year: YR, sig: "", items: [{ label: "과제1", content: "가상 과제 하나" }, { label: "과제2", content: "가상 과제 둘" }] }));
  eq(s.items.map((x: J) => x.label), ["과제1", "과제2"]);
  eq((await Y(T.ad, "admAsgSave", { school_year: YR, sig: "", items: [] })).status, 409, "옛 지문");
  eq((await Y(T.ad, "admAsgSave", { school_year: YR, sig: s.sig, items: [{ label: "과제1" }, { label: "과제1" }] })).status, 400, "이름 겹침");
  // 한 트랜잭션: 과제1 고치기 + 과제3 넣기 중 과제3 에서 실패 → 과제1 도 그대로
  const r = await failOn("assignments", "new.label = '과제3'", () => Y(T.ad, "admAsgSave", { school_year: YR, sig: s.sig,
    items: [{ label: "과제1", content: "가상 바뀐 과제" }, { label: "과제2", content: "가상 과제 둘" }, { label: "과제3", content: "가상" }] }));
  ok(r.status >= 500, `실패 ${r.status}`);
  const now = ok200(await Y(T.ad, "admAsgSettings")).sets.find((x: J) => x.school_year === YR);
  eq([now.sig, now.items.map((x: J) => x.content)], [s.sig, ["가상 과제 하나", "가상 과제 둘"]], "되돌림");
  await race(["admAsgSave"], {
    rounds: 3,
    setup: async () => ok200(await Y(T.ad, "admAsgSettings")).sets.find((x: J) => x.school_year === YR).sig as string,
    calls: [(sig) => Y(T.ad, "admAsgSave", { school_year: YR, sig, items: [{ label: "과제1", content: "가상 가" + Math.random() }, { label: "과제2", content: "가상 과제 둘" }] }),
      (sig) => Y(T.ad, "admAsgSave", { school_year: YR, sig, items: [{ label: "과제1", content: "가상 나" + Math.random() }, { label: "과제2", content: "가상 과제 둘" }] })],
    statuses: [200, 409],
    check: async () => eq((await sql`select count(*)::int as n from admission.assignments where workspace_id = 'yonsei' and school_year = ${YR}`)[0].n, 2),
  });
  s = ok200(await Y(T.ad, "admAsgSettings")).sets.find((x: J) => x.school_year === YR);
  // 학생 링크
  const g = ok200(await P("stuAsgGet", L.G1));
  eq([g.school_year, g.generated, g.items.map((x: J) => [x.label, x.answer, x.ver])], [YR, true, [["과제1", "", 0], ["과제2", "", 0]]]);
  eq(ok200(await P("stuHome", L.G1)).has_common_assignment, true);
  const y9 = await P("stuAsgSave", L.G1, { school_year: 2029, items: [{ label: "과제1", answer: "가상", ver: 0 }] });
  eq([y9.status, y9.json.code], [409, "year_mismatch"], "학년도가 다르면 거절");
  eq([ok200(await P("stuAsgGet", L.G9)).generated, (await P("stuAsgSave", L.G9, { school_year: 2029, items: [] })).json.code], [false, "not_generated"], "그 학년도 과제 없음 = 미생성");
  eq(ok200(await P("stuAsgSave", L.G1, { school_year: YR, items: [{ label: "과제1", answer: "가상 학생 답", ver: 0 }] })).saved, 1);
  eq((await P("stuAsgSave", L.G1, { school_year: YR, items: [{ label: "과제1", answer: "가상 다른 창", ver: 0 }] })).status, 409, "옛 ver");
  await race(["stuAsgSave"], {
    rounds: 3,
    setup: async () => (await sql`select coalesce(max(ver), 0)::int as v from admission.assignment_answers where track_id = ${K.G1} and label = '과제2'`)[0].v as number,
    calls: same(2, (v: number, k: number) => P("stuAsgSave", L.G1, { school_year: YR, items: [{ label: "과제2", answer: `가상 동시 ${v}-${k}`, ver: v }] })),
    statuses: [200, 409],
    check: async () => eq((await sql`select count(*)::int as n from admission.assignment_answers where track_id = ${K.G1} and label = '과제2'`)[0].n, 1),
  });
  await race(["stuAsgGet"], { rounds: 2, calls: same(2, () => P("stuAsgGet", L.G1)), statuses: [200, 200] });
  // 선생님 보기(열람)
  eq((ok200(await Y(T.vw, "admAsgAnswers", { track_id: K.G1 })).items as J[]).map((x) => x.answer.startsWith("가상")), [true, true]);
  eq((ok200(await Y(T.vw, "admAsgList")).rows as J[]).find((x) => x.track_id === K.G1)!.answered, 2);
  eq((await P("admAsgSave", L.G1, { school_year: YR, sig: s.sig, items: [] })).status, 401, "학생 링크로 설정 못 함");
}});

Deno.test({ name: "공통면접질문: 보기 입력 이상·편집 관리 · 학년도×학교/전체·공통 빼기 · 2,000자 · 한 트랜잭션 · 동시 저장 하나만", ...opts, fn: async () => {
  const get = async (school = "") => ok200(await Y(T.ed, "admCiqGet", { school_year: YR, school_name: school }));
  const g0 = await get();
  eq([g0.groups[0].school_name, g0.groups[0].questions, g0.groups[0].sig], ["전체", [], "|0"]);
  eq((await Y(T.ed, "admCiqSave", { school_year: YR, school_name: "전체", sig: "|0", questions: ["가상"] })).status, 403, "입력은 편집 못 함");
  const all = ok200(await Y(T.ad, "admCiqSave", { school_year: YR, school_name: "전체", sig: "|0", questions: ["가상 공통 하나", "가상 공통 둘"] }));
  ok200(await Y(T.ad, "admCiqSave", { school_year: YR, school_name: SA, sig: "|0", questions: ["가상 학교 하나"], exclude_common: true }));
  ok200(await Y(T.ad, "admCiqSave", { school_year: YR, school_name: SB, sig: "|0", questions: ["가상 학교 둘"] }));
  eq((await get(SA)).for_school.questions.map((q: J) => q.question), ["가상 학교 하나"], "공통 빼기 학교");
  eq((await get(SB)).for_school.questions.map((q: J) => q.question), ["가상 학교 둘", "가상 공통 하나", "가상 공통 둘"], "학교 + 전체");
  eq((await get(SC)).for_school.questions.map((q: J) => q.school_name), ["전체", "전체"], "질문 없는 학교 = 전체만");
  for (const [b, why] of [[{ questions: ["가".repeat(2001)] }, "2,000자 넘음"], [{ questions: [" "] }, "빈 질문"], [{ school_name: "지원학교 미정" }, "미정 학교"], [{ school_year: 1999 }, "학년도"]] as [J, string][]) {
    eq((await Y(T.ad, "admCiqSave", { school_year: YR, school_name: "전체", sig: all.sig, questions: ["가상"], ...b })).status, 400, why);
  }
  eq((await Y(T.ad, "admCiqSave", { school_year: YR, school_name: "전체", sig: "|0", questions: ["가상"] })).status, 409, "옛 지문");
  // 한 트랜잭션: 세 질문 중 마지막에서 실패 → 앞 두 질문도 안 바뀜(지운 것도 되돌림)
  const r = await failOn("common_interview_questions", "new.question = '가상 실패 질문'", () =>
    Y(T.ad, "admCiqSave", { school_year: YR, school_name: "전체", sig: all.sig, questions: ["가상 새 하나", "가상 새 둘", "가상 실패 질문"] }));
  ok(r.status >= 500, `실패 ${r.status}`);
  eq([(await get()).groups[0].questions, (await get()).groups[0].sig], [["가상 공통 하나", "가상 공통 둘"], all.sig], "되돌림");
  await race(["admCiqSave"], {
    rounds: 3,
    setup: async () => (await get()).groups.find((g: J) => g.school_name === SB).sig as string,
    calls: [(sig) => Y(T.ad, "admCiqSave", { school_year: YR, school_name: SB, sig, questions: ["가상 가 " + Math.random()] }),
      (sig) => Y(T.ad, "admCiqSave", { school_year: YR, school_name: SB, sig, questions: ["가상 나 " + Math.random(), "가상 나 둘"], exclude_common: true })],
    statuses: [200, 409],
    check: async () => {
      const n = (await sql`select count(*)::int as n from admission.common_interview_questions where workspace_id = 'yonsei' and school_year = ${YR} and school_name = ${SB}`)[0].n;
      ok(n === 1 || n === 2, `한쪽 것만 남음 ${n}`);
    },
  });
  eq((await call({ action: "admCiqGet", ws: "yonsei", link: L.G1, school_year: YR })).status, 401, "학생 링크로 못 봄");
}});

Deno.test({ name: "모의면접: 칸 시각(끝을 넘는 칸 없음)·날짜 확인 · 다른 작업공간·다른 학년도 학생 거절 · 1·2차 자동 · 학생 든 칸을 없애는 고치기 거절 · 같은 칸 동시 배정 하나만 · 확인 필요·숨김", ...opts, fn: async () => {
  const day = { school_year: YR, day_date: "2028-10-05", category: "외고", start_time: "09:00", end_time: "10:10", slot_minutes: 30, breaks: [], interviewers: ["가", "나"] };
  eq((await Y(T.vw, "admMockDaySave", day)).status, 403, "열람은 못 함");
  for (const [b, why] of [[{ slot_minutes: 25 }, "칸 길이"], [{ breaks: ["09:10"] }, "칸 시각이 아닌 휴식"], [{ end_time: "09:00" }, "끝 ≤ 시작"], [{ interviewers: [] }, "면접관 없음"], [{ interviewers: ["가", "가"] }, "면접관 겹침"]] as [J, string][]) {
    eq((await Y(T.ed, "admMockDaySave", { ...day, ...b })).status, 400, why);
  }
  const d1 = ok200(await Y(T.ed, "admMockDaySave", day));
  const get = async () => ok200(await Y(T.ed, "admMockGet", { school_year: YR }));
  eq((await get()).days[0].times, ["09:00", "09:30"], "10:00 칸은 10:30 에 끝나 10:10 을 넘으므로 없음");
  let d = ok200(await Y(T.ed, "admMockDaySave", { ...day, id: d1.id, ver: d1.ver, end_time: "10:00", slot_minutes: 20 }));
  eq((await get()).days[0].times, ["09:00", "09:20", "09:40"]);
  const put = (student_id: string, slot_time: string, interviewer: string, extra: J = {}) => Y(T.ed, "admMockSlotSave", { day_id: d1.id, slot_time, interviewer, student_id, ...extra });
  eq((await put(S.WX, "09:00", "가")).status, 404, "다른 작업공간 학생 번호(N-3 ②)");
  eq((await put(S.G9, "09:00", "가")).json.code, "not_registered", "다른 학년도 학생");
  eq((await put(S.G1, "09:10", "가")).status, 400, "없는 칸");
  eq(ok200(await put(S.G1, "09:00", "가")).round, 1);
  eq(ok200(await put(S.G1, "09:20", "나")).round, 2, "1차가 있으면 2차");
  eq((await put(S.G2, "09:00", "가")).status, 409, "이미 든 칸에 칸 번호 없이");
  // 학생 든 칸이 없어지는 날짜 고치기는 거절
  for (const b of [{ interviewers: ["가"] }, { end_time: "09:20" }, { breaks: ["09:00"] }]) {
    const r = await Y(T.ed, "admMockDaySave", { ...day, id: d1.id, ver: d.ver, end_time: "10:00", slot_minutes: 20, ...b });
    eq([r.status, r.json.code], [409, "slots_in_use"], JSON.stringify(b));
  }
  // 같은 빈 칸에 두 선생님이 동시에 다른 학생 → 하나만
  await race(["admMockSlotSave"], {
    rounds: 3,
    setup: async () => { await sql`delete from admission.mock_interview_slots where day_id = ${d1.id} and slot_time = '09:40' and interviewer = '가'`; },
    calls: [() => put(S.G2, "09:40", "가"), () => put(S.G3, "09:40", "가")],
    statuses: [200, 409],
    check: async () => eq((await sql`select count(*)::int as n from admission.mock_interview_slots where day_id = ${d1.id} and slot_time = '09:40' and interviewer = '가'`)[0].n, 1),
  });
  // 확인 필요: 2차가 1차보다 먼저 · 숨긴 학생(끝낸 등록) 이름 + 숨김
  const g40 = (await sql`select id::int as id, ver, student_id::text as s from admission.mock_interview_slots where day_id = ${d1.id} and slot_time = '09:40' and interviewer = '가'`)[0];
  const who = g40.s === S.G2 ? "가상운나" : "가상운다";
  eq(ok200(await put(g40.s, "09:00", "나")).round, 2);
  await sql`update people.student_tracks set status = 'done' where student_id = ${g40.s}`;
  const w = await get();
  ok(w.warnings.some((x: string) => x.startsWith(`${who} (숨김)`) && x.includes("1차") && x.includes("먼저")), JSON.stringify(w.warnings));
  eq(w.students.find((x: J) => x.id === g40.s).hidden, true, "끝낸 학생은 숨김 표시");
  ok(w.warn_cells.length >= 2);
  await sql`update people.student_tracks set status = 'active' where student_id = ${g40.s}`;
  // 날짜 동시 고치기·학교 실제 면접일 동시 저장·날짜 동시 지우기 — 각각 하나만
  await race(["admMockDaySave"], {
    rounds: 3,
    setup: async () => (await get()).days.find((x: J) => x.id === d1.id).ver as number,
    calls: same(2, (ver: number, k: number) => Y(T.ed, "admMockDaySave", { ...day, id: d1.id, ver, end_time: "10:00", slot_minutes: 20, category: `외고${k}` })),
    statuses: [200, 409],
  });
  await race(["admMockSchoolSave"], {
    rounds: 3,
    setup: async () => { await sql`delete from admission.mock_interview_schools where workspace_id = 'yonsei' and school_year = ${YR} and school_name = ${SA}`; },
    calls: [() => Y(T.ed, "admMockSchoolSave", { school_year: YR, school_name: SA, actual_date: "10/18", ver: 0 }), () => Y(T.ed, "admMockSchoolSave", { school_year: YR, school_name: SA, actual_date: "10/19", ver: 0 })],
    statuses: [200, 409],
  });
  await race(["admMockDayDelete"], {
    rounds: 3,
    setup: async () => ok200(await Y(T.ed, "admMockDaySave", { ...day, day_date: "2028-10-07" })) as { id: number; ver: number },
    calls: same(2, (x: { id: number; ver: number }) => Y(T.ed, "admMockDayDelete", { id: x.id, ver: x.ver })),
    statuses: [200, 404],
  });
  d = (await get()).days.find((x: J) => x.id === d1.id);
  eq(ok200(await Y(T.ed, "admMockDayDelete", { id: d1.id, ver: d.ver })).slots_removed, 4, "날짜를 지우면 칸도 함께");
  eq((await call({ action: "admMockGet", ws: "yonsei", link: L.G1, school_year: YR })).status, 401, "학생 링크로 못 봄");
  await sql.end();
}});
