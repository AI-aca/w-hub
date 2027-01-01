// 7-A-2 서버 시험(2): 작업공간 B(외고·국제고) 공통과제·공통면접질문·모의면접 일정 — 권한·학년도·한 트랜잭션 일괄 저장(중간 실패면 하나도 안 바뀜)·동시 저장(race)
//   ·모의면접 칸(끝 시각을 넘는 칸 없음·학생 든 칸을 없애는 날짜 고치기 거절·다른 작업공간 학생 거절·같은 칸 동시 배정 409·확인 필요·숨긴 학생).
// 동시 시험 회수: 각 3회(같은 지문·ver 로 두 번 부름 → 하나만 성공. 연결 3개라 두 부름은 늘 겹친다 — admission_sci_test 와 같은 근거).
//   검수 M-2(날짜 고치기 × 칸 넣기)는 6회: 서로 다른 두 동작이라 출발 순서를 홀짝으로 뒤집어 양쪽이 먼저인 경우를 3회씩 본다.
// 자료는 모두 지어낸 가상 자료(학교 이름도 가상: 별빛국제고·초록외고·가람외고). 로컬 Postgres(db_reset 후, 이 파일이 만든 줄만 봄).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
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
const YR = 2028, SA = "별빛국제고", SB = "초록외고", SC = "가람외고";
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
  eq(ok200(await P("stuAsgSave", L.G1, { school_year: YR, items: [{ label: "과제1", answer: "가상 학생 답", ver: 0 }] })).saved, 0, "옛 ver 라도 지금 답과 같으면(응답을 못 받아 다시 보냄) 충돌 아님(항목 128 L8)");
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

Deno.test({ name: "검수 M-1·M-2·L-1: B 입시 등록 학년도가 학생 목록·상세·첫 화면에 셈 · 날짜 고치기와 칸 넣기 동시 · 학년도 바꾼 칸 학생 이름", ...opts, fn: async () => {
  // M-1: 외고 입시 2027학년도 등록 → 2025·2026 년(영재학교·과학고와 같은 두 해), 구분은 없음
  const cid = (await sql`select center_id::int as c from people.students where id = ${S.G1}`)[0].c;
  const before = (ok200(await call({ action: "homeData", token: T.owner, ws: "yonsei" })).cards as J[]).find((c) => c.key === "students")!;
  S.G7 = ok200(await Y(T.owner, "studentSave", { name: "가상운마", center_id: cid, school_name: "가상중학교" })).id;
  ok200(await Y(T.owner, "studentTrackSave", { student_id: S.G7, school_year: 2027 }));
  const rows = ok200(await Y(T.owner, "studentList")).rows as J[];
  eq(rows.find((r) => r.id === S.G7)?.years, { "2025": [], "2026": [] }, "목록 연도");
  eq(ok200(await Y(T.owner, "studentGet", { id: S.G7 })).years, { "2025": [], "2026": [] }, "상세 연도");
  eq(rows.find((r) => r.id === S.G1)?.years, { "2026": [], "2027": [] }, "2028 등록 = 2026·2027");
  const after = (ok200(await call({ action: "homeData", token: T.owner, ws: "yonsei" })).cards as J[]).find((c) => c.key === "students")!;
  const y = String(after.go.params.year), by: Record<string, number> = {};
  for (const r of rows.filter((r) => r.status === "active")) for (const k of Object.keys(r.years ?? {})) by[k] = (by[k] ?? 0) + 1;
  eq(after.value, y === "all" ? rows.filter((r) => r.status === "active").length : by[y] ?? 0, "첫 화면 학생 카드 = 목록 화면 집계");
  if (["2025", "2026"].includes(y) && String(before.go.params.year) === y) eq(after.value, before.value + 1, "새 B 입시 학생이 카드에 셈");
  // M-2: 면접관을 빼는 날짜 고치기와 그 면접관 칸에 학생 넣기가 동시 → 하나만, 빠진 면접관 칸에 학생이 남지 않음
  const base = { school_year: 2029, day_date: "2029-10-05", category: "외고", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가", "나"] };
  const d = ok200(await Y(T.ed, "admMockDaySave", base));
  // 다시 보내기 열쇠(항목 128): 같은 열쇠면 날짜를 또 만들지 않음
  const kd = { ...base, day_date: "2029-10-06", client_key: crypto.randomUUID() };
  const kd1 = ok200(await Y(T.ed, "admMockDaySave", kd)), kd2 = ok200(await Y(T.ed, "admMockDaySave", kd));
  eq([kd2.id, kd2.ver, kd2.again], [kd1.id, kd1.ver, true]);
  eq((await sql`select count(*)::int as n from admission.mock_interview_days where day_date = '2029-10-06'`)[0].n, 1);
  ok200(await Y(T.ed, "admMockDayDelete", { id: kd1.id, ver: kd1.ver }));
  // 처음 것이 그사이 지워졌으면 같은 열쇠로 다시 보내도 404 가 아니라 새로 만든다(#168 확인 검수 N5)
  const kd3 = ok200(await Y(T.ed, "admMockDaySave", kd)), kd4 = ok200(await Y(T.ed, "admMockDaySave", kd));
  eq([kd3.id !== kd1.id, kd3.again ?? false, kd4.id, kd4.again], [true, false, kd3.id, true], "지운 뒤 다시 = 새 날짜 하나");
  eq((await sql`select count(*)::int as n from admission.mock_interview_days where day_date = '2029-10-06'`)[0].n, 1);
  ok200(await Y(T.ed, "admMockDayDelete", { id: kd3.id, ver: kd3.ver }));
  await race(["admMockDaySave", "admMockSlotSave"], {
    rounds: 6,
    setup: async () => {
      await sql`delete from admission.mock_interview_slots where day_id = ${d.id}`;
      return (await sql`update admission.mock_interview_days set interviewers = '{가,나}', ver = ver + 1 where id = ${d.id} returning ver`)[0].ver as number;
    },
    calls: [(ver: number) => Y(T.ed, "admMockDaySave", { ...base, id: d.id, ver, interviewers: ["가"] }),
      () => Y(T.ed, "admMockSlotSave", { day_id: d.id, slot_time: "09:00", interviewer: "나", student_id: S.G9 })],
    ok: 1,
    check: async () => {
      const [x] = await sql`select interviewers from admission.mock_interview_days where id = ${d.id}`;
      const bad = await sql`select 1 from admission.mock_interview_slots where day_id = ${d.id} and not (interviewer = any(${x.interviewers}::text[]))`;
      eq(bad.length, 0, "날짜에 없는 면접관 칸에 학생이 남음");
    },
  });
  // L-1: 칸에 든 학생의 등록 학년도를 바꿔도 그 학년도 일정에 이름(숨김)으로 나옴
  await sql`delete from admission.mock_interview_slots where day_id = ${d.id}`;
  const dv = (await sql`update admission.mock_interview_days set interviewers = '{가,나}', ver = ver + 1 where id = ${d.id} returning ver`)[0].ver;
  ok200(await Y(T.ed, "admMockSlotSave", { day_id: d.id, slot_time: "09:00", interviewer: "가", student_id: S.G9 }));
  await sql`update people.student_tracks set school_year = 2030 where student_id = ${S.G9} and track = 'foreign'`;
  try {
    const g = ok200(await Y(T.ed, "admMockGet", { school_year: 2029 }));
    const st = (g.students as J[]).find((x) => x.id === S.G9);
    eq([st?.name, st?.hidden], ["가상운라", true], "학년도 바꾼 학생도 이름 + 숨김");
    ok(!(g.warnings as string[]).some((w) => w.includes("알 수 없는")), JSON.stringify(g.warnings));
  } finally {
    await sql`update people.student_tracks set school_year = 2029 where student_id = ${S.G9} and track = 'foreign'`;
  }
  eq(ok200(await Y(T.ed, "admMockDayDelete", { id: d.id, ver: dv })).slots_removed, 1);
}});

Deno.test({ name: "모의면접: 칸 시각(끝을 넘는 칸 없음)·날짜 확인 · 다른 작업공간·다른 학년도 학생 거절 · 1·2차 자동 · 학생 든 칸을 없애는 고치기 거절 · 같은 칸 동시 배정 하나만 · 확인 필요·숨김", ...opts, fn: async () => {
  const day = { school_year: YR, day_date: "2028-10-05", category: "외고", start_time: "09:00", end_time: "10:10", slot_minutes: 30, breaks: [], interviewers: ["가", "나"] };
  eq((await Y(T.vw, "admMockDaySave", day)).status, 403, "열람은 못 함");
  for (const [b, why] of [[{ slot_minutes: 25 }, "칸 길이"], [{ breaks: ["09:10"] }, "칸 시각이 아닌 휴식"], [{ end_time: "09:00" }, "끝 ≤ 시작"], [{ interviewers: [] }, "면접관 없음"], [{ interviewers: ["가", "가"] }, "면접관 겹침"], [{ day_date: "2028-02-30" }, "없는 날(다음 달로 넘어가지 않게, 검수 L-2)"]] as [J, string][]) {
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
  // 차수 고르기(원본 mock_iv.js 445): 같은 학생이 든 칸에 round 를 보내면 차수만 · 안 보내거나 같은 차수면 그대로 · 판이 다르면 409 · 1 · 2 밖은 400
  const at = async () => (await sql`select id::int as id, ver, round, student_id::text as s from admission.mock_interview_slots where day_id = ${d1.id} and slot_time = '09:20' and interviewer = '나'`)[0];
  let c = await at();
  eq((await put(S.G1, "09:20", "나", { slot_id: c.id, ver: c.ver, round: 3 })).status, 400, "없는 차수");
  eq(ok200(await put(S.G1, "09:20", "나", { slot_id: c.id, ver: c.ver, round: 1 })).round, 1, "1차로 바꿈(같은 차수가 이미 있어도 막지 않음)");
  eq((await put(S.G1, "09:20", "나", { slot_id: c.id, ver: c.ver, round: 2 })).status, 409, "앞 판으로 바꾸기");
  c = await at();
  eq([c.round, c.s, ok200(await put(S.G1, "09:20", "나", { slot_id: c.id, ver: c.ver, round: 1 })).unchanged, ok200(await put(S.G1, "09:20", "나", { slot_id: c.id, ver: c.ver })).unchanged], [1, S.G1, true, true]);
  eq(ok200(await put(S.G1, "09:20", "나", { slot_id: c.id, ver: c.ver, round: 2 })).round, 2);
  eq(ok200(await put(S.G2, "09:40", "나", { round: 2 })).round, 2, "처음 넣을 때도 고른 차수로");
  await sql`delete from admission.mock_interview_slots where day_id = ${d1.id} and slot_time = '09:40' and interviewer = '나'`;
  await sql`update people.students set status = 'archived' where id = ${S.G3}`; // 보관한 학생은 칸에 넣지 않음(PR #305 재확인 B)
  eq([(await put(S.G3, "09:40", "나")).json.code, (await sql`select count(*)::int as n from admission.mock_interview_slots where student_id = ${S.G3}`)[0].n], ["archived", 0]);
  await sql`update people.students set status = 'active' where id = ${S.G3}`;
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
  // 화면이 본 칸들(slots)이 지금과 다르면 지우지 않음: 못 본 칸이 있음 · 수는 같은데 판이 다름 · 이제 없는 칸. 틀린 모양은 400
  const seen = ((await get()).slots as J[]).filter((x) => x.day_id === d1.id).map((x) => ({ id: x.id, ver: x.ver }));
  eq(seen.length, 4);
  for (const [why, slots] of [["못 본 칸", seen.slice(1)], ["고친 칸", seen.map((x, i) => (i ? x : { ...x, ver: x.ver + 1 }))], ["겹친 칸", [seen[0], ...seen.slice(0, 3)]], ["아무 칸도 못 봄", []]] as const) {
    const r = await Y(T.ed, "admMockDayDelete", { id: d1.id, ver: d.ver, slots });
    eq([r.status, r.json.code], [409, "conflict"], why);
  }
  for (const slots of ["1:1", [null], [{ id: 1 }]]) eq((await Y(T.ed, "admMockDayDelete", { id: d1.id, ver: d.ver, slots })).status, 400);
  eq((await sql`select count(*)::int as n from admission.mock_interview_slots where day_id = ${d1.id}`)[0].n, 4, "거절하는 동안 그대로");
  eq(ok200(await Y(T.ed, "admMockDayDelete", { id: d1.id, ver: d.ver, slots: [...seen].reverse() })).slots_removed, 4, "날짜를 지우면 칸도 함께(본 차례는 상관없음)");
  eq((await call({ action: "admMockGet", ws: "yonsei", link: L.G1, school_year: YR })).status, 401, "학생 링크로 못 봄");
}});

Deno.test({ name: "참고용 학생(작업공간 B): 자소서·예상질문·모의면접 넣기·합불·링크는 409 로 막고 자료는 그대로 · 보기·정보 고치기·칸 비우기·표시 풀기는 됨 · 작업공간 A 는 자소서 · 예상질문만 막고 합불 · 모의면접은 됨", ...opts, fn: async () => {
  const t = K.G2, pf = async () => (await sql`select ver, is_reference, result_1st from admission.profiles where track_id = ${t}`)[0];
  const info = async (ref: boolean) => ok200(await Y(T.ed, "admProfileSave", { track_id: t, ver: (await pf())?.ver ?? 0, target_school: SA, is_reference: ref }));
  const home = async () => (ok200(await call({ action: "homeData", token: T.owner, ws: "yonsei" })).todos as J[]).find((x) => x.key === "adm_pass")?.total ?? 0;
  await info(false);
  const nPass = await home();
  const day = ok200(await Y(T.ed, "admMockDaySave", { school_year: YR, day_date: "2028-10-12", category: "외고", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가"] }));
  const put = (student_id: string, slot_time: string, x: J = {}) => Y(T.ed, "admMockSlotSave", { day_id: day.id, slot_time, interviewer: "가", student_id, ...x });
  const slot = ok200(await put(S.G2, "09:00"));
  await sql`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${t}, ${SA}, '가상 문항', '가상 글', '학생')`;
  await sql`insert into admission.interviews (track_id, kind, questions_json) values (${t}, 'record', ${sql.json([{ qNum: 1, mainQuestion: "가상 질문" }])})`;
  const held = async () => (await sql`select (select count(*)::int from admission.essays where track_id = ${t}) as e, (select count(*)::int from admission.interviews where track_id = ${t}) as i,
    (select count(*)::int from admission.mock_interview_slots where student_id = ${S.G2}) as m, (select essay_teacher_lock from admission.profiles where track_id = ${t}) as l`)[0];
  await info(true);
  const before = await held(), ver = (await pf()).ver;
  const q = { school: SA, label: "가상 문항" };
  for (const [a, b] of [
    ["admEssaySave", { items: [{ ...q, content: "바꾼 글" }], base: 0, force: true }], ["admEssayLock", { lock: true }], ["admEssayUnlock", {}],
    ["admAnnotSave", { ...q, quote: "가상", occurrence: 0, color: "red" }], ["admAnnotDelete", { id: 1 }], ["admEssayAi", { ...q, kind: "help", req: "r1" }], ["admEssayAi", { ...q, kind: "checklist", req: "r2" }],
    ["admEssayAiReset", { ...q, kind: "help" }], ["admIqAi", { kind: "record", req: "r3" }], ["admIqAi", { kind: "ps", req: "r4" }], ["admIqReset", { kind: "record" }],
    ["admIqAnnotSave", { kind: "record", question_title: "가상", quote: "가상", color: "red" }], ["admIqAnnotDelete", { id: 1, ver: 1 }], ["admPassSave", { key: "result_1st", value: "합", ver }],
  ] as [string, J][]) {
    const r = await Y(T.ad, a, { track_id: t, ...b });
    eq([r.status, r.json.code], [409, "ref_off"], `${a} ${JSON.stringify(b)}: ${JSON.stringify(r.json)}`);
    ok(String(r.json.error).startsWith("참고용 학생은 쓰지 않습니다"), a);
  }
  eq((await put(S.G2, "09:30")).json.code, "ref_off", "모의면접 새 칸에 넣기");
  eq((await Y(T.ed, "admLink", { track_id: t })).status, 400, "링크 · 문자는 전부터 막힘");
  eq([await held(), (await pf()).ver, (await pf()).result_1st], [before, ver, ""], "막히는 동안 자료 · 입시 칸은 그대로");
  eq((await sql`select count(*)::int as n from core.jobs where target->>'track_id' = ${String(t)}`)[0].n, 0, "AI 작업도 만들지 않음");
  // 그대로 되는 것: 보기(있던 자료 포함) · 생기부 점수 · 모의면접에 이미 든 칸(참고용 표시) 비우기
  eq(ok200(await Y(T.vw, "admEssayGet", { track_id: t })).rows.length, 1);
  eq(ok200(await Y(T.vw, "admIqGet", { track_id: t })).sets.length, 1);
  eq(ok200(await Y(T.vw, "admStudent", { student_id: S.G2 })).regs[0].is_reference, true);
  ok200(await Y(T.ad, "admForeignSave", { student_id: S.G2, basis: { englishGrades: { "2-1": "A" } } }));
  const g = ok200(await Y(T.ed, "admMockGet", { school_year: YR })).students as J[];
  eq([g.find((x) => x.id === S.G2)!.ref, g.find((x) => x.id === S.G1)!.ref], [true, undefined]);
  eq(await home(), nPass - 1, "홈 '합불 미입력'은 참고용 학생을 세지 않음(목록 칩과 같음)");
  eq(ok200(await put("", "09:00", { slot_id: slot.id, ver: slot.ver })).removed, true, "이미 든 칸은 비울 수 있음");
  // 표시를 풀면 다시 됨
  await info(false);
  eq(await home(), nPass);
  ok200(await Y(T.ad, "admPassSave", { track_id: t, key: "result_1st", value: "합", ver: (await pf()).ver }));
  ok200(await put(S.G2, "09:30"));
  // 작업공간 A: 자소서 · 예상질문은 막고, 합불 · 모의면접 넣기는 됨(옛 과학고 사이트와 같음)
  const [w] = await sql`select t.id::int as id from people.student_tracks t where t.student_id = ${S.WX}`;
  const A = (action: string, b: J) => call({ action, token: T.owner, ws: "weiz", track_id: w.id, ...b });
  ok200(await A("admProfileSave", { ver: 0, target_school: "가상과학고", is_reference: true }));
  for (const [a, b] of [["admEssayLock", { lock: true }], ["admEssayAi", { school: "가상과학고", label: "가상", kind: "help", req: "a1" }], ["admIqAi", { kind: "record", req: "a2" }], ["admIqReset", { kind: "record" }]] as [string, J][]) {
    const r = await A(a, b);
    eq([r.status, r.json.code], [409, "ref_off"], `A ${a}`);
  }
  const av = (await sql`select ver from admission.profiles where track_id = ${w.id}`)[0].ver;
  eq(ok200(await A("admPassSave", { key: "result_1st", value: "합", ver: av })).result_1st, "합", "A 참고용 합불은 됨");
  const ad = ok200(await A("admMockDaySave", { school_year: YR, day_date: "2028-10-12", category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가"] }));
  eq(ok200(await A("admMockSlotSave", { day_id: ad.id, slot_time: "09:00", interviewer: "가", student_id: S.WX })).round, 1, "A 참고용 모의면접 넣기는 됨");
  eq((ok200(await A("admMockGet", { school_year: YR })).students as J[]).find((x) => x.id === S.WX)!.ref, undefined);
  ok200(await A("admMockDayDelete", { id: ad.id, ver: ad.ver }));
  const d = (await sql`select ver from admission.mock_interview_days where id = ${day.id}`)[0];
  ok200(await Y(T.ed, "admMockDayDelete", { id: day.id, ver: d.ver }));
}});

Deno.test({ name: "모의면접 센터 범위(항목 116 검수): 센터가 정해진 편집자는 다른 센터 학생 칸 비우기·바꾸기·그 날짜 지우기 403 · 자기 센터 칸은 됨 · 전체 센터 계정은 됨", ...opts, fn: async () => {
  // 가상 센터 하나를 더 만들고(작업공간 B), 그 센터 학생 하나 · 첫 센터만 맡은 편집자 하나
  const yc = (await sql`select center_id::int as c from people.students where id = ${S.G1}`)[0].c as number;
  ok200(await call({ action: "centerSave", token: T.owner, ws: "yonsei", name: "가상센터둘" }));
  const c2 = ((await call({ action: "me", token: T.owner })).json.centers as J[]).find((c) => c.workspace_id === "yonsei" && c.name === "가상센터둘")!.id as number;
  S.G4 = ok200(await Y(T.owner, "studentSave", { name: "가상운바", center_id: c2, school_name: "가상중학교" })).id;
  ok200(await Y(T.owner, "studentTrackSave", { student_id: S.G4, school_year: YR }));
  await login("oc1@test.kr", "외고운영센터");
  ok200(await call({ action: "userSave", token: T.owner, email: "oc1@test.kr", status: "approved",
    memberships: [{ workspace_id: "yonsei", area: "admission", role: "editor", center_ids: [yc] }] }));
  T.c1 = await login("oc1@test.kr", "외고운영센터");
  const day = { school_year: YR, day_date: "2028-10-20", category: "외고", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가", "나"] };
  const d = ok200(await Y(T.ed, "admMockDaySave", day));
  const put = (token: string, student_id: string, slot_time: string, interviewer: string) => {
    return sql`select id::int as id, ver from admission.mock_interview_slots where day_id = ${d.id} and slot_time = ${slot_time} and interviewer = ${interviewer}`
      .then(([c]) => Y(token, "admMockSlotSave", { day_id: d.id, slot_time, interviewer, student_id, slot_id: c?.id ?? "", ver: c?.ver ?? 0 }));
  };
  const at = async (t: string, w: string) => (await sql`select student_id::text as s from admission.mock_interview_slots where day_id = ${d.id} and slot_time = ${t} and interviewer = ${w}`)[0]?.s ?? null;
  ok200(await put(T.ed, S.G4, "09:00", "가")); // 다른 센터 학생(편집자 c1 기준)
  ok200(await put(T.ed, S.G2, "09:00", "나")); // 자기 센터 학생
  const g = ok200(await Y(T.c1, "admMockGet", { school_year: YR }));
  eq(g.students.find((x: J) => x.id === S.G4).other_center, true, "다른 센터 학생은 이름 없이 표시");
  // 다른 센터 학생 칸: 비우기 · 바꾸기 · 그 날짜 지우기 모두 403, 칸은 그대로
  for (const [want, why] of [["", "비우기"], [S.G1, "바꾸기"]]) {
    const r = await put(T.c1, want, "09:00", "가");
    eq([r.status, r.json.code], [403, "other_center"], why);
  }
  eq(await at("09:00", "가"), S.G4, "다른 센터 학생 칸은 그대로");
  const dv = (await sql`select ver from admission.mock_interview_days where id = ${d.id}`)[0].ver;
  const del = await Y(T.c1, "admMockDayDelete", { id: d.id, ver: dv });
  eq([del.status, del.json.code], [403, "other_center"], "다른 센터 학생 칸이 있는 날짜 지우기");
  ok(String(del.json.error).includes("다른 센터 학생이 든 칸이 1개"), JSON.stringify(del.json));
  eq((await sql`select count(*)::int as n from admission.mock_interview_slots where day_id = ${d.id}`)[0].n, 2, "날짜·칸 그대로");
  // 자기 센터 칸은 됨(바꾸기 · 비우기) · 빈 칸에 자기 센터 학생 넣기도 됨
  ok200(await put(T.c1, S.G1, "09:00", "나"));
  eq(await at("09:00", "나"), S.G1);
  eq(ok200(await put(T.c1, "", "09:00", "나")).removed, true);
  ok200(await put(T.c1, S.G2, "09:30", "나"));
  // 전체 센터 계정은 됨: 다른 센터 학생 칸 바꾸기 → 되돌리기 → 날짜 지우기
  ok200(await put(T.ed, S.G3, "09:00", "가"));
  ok200(await put(T.ed, S.G4, "09:00", "가"));
  const dv2 = (await sql`select ver from admission.mock_interview_days where id = ${d.id}`)[0].ver;
  eq(ok200(await Y(T.ed, "admMockDayDelete", { id: d.id, ver: dv2 })).slots_removed, 2, "전체 센터 계정은 날짜와 칸을 함께 지움");
  await sql.end();
}});
