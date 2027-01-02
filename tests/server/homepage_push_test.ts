// [홈페이지로 보내기] 서버 시험(항목 99 2차): anaPushHomepage(기출 분석) · naesinPushHonorsList(우수자 명단)를 handler 로 끝까지.
//   naesinPushHonors(우수자 그림)는 그만둔 유형(원장님 결정 2026-12-14): 권한·센터 범위만 보고 410 kind_retired, 아무것도 보내지 않음. 지난 기록은 그대로 보임.
//   격리 DB(db_reset 후) + 가짜 홈페이지(fake_homepage.ts: 서명·시각·멱등 키 검사). 센터는 이름을 적지 않고 me 의 순서와 시험용 가명(달빛)으로 고른다.
//   ① 정상 전송·같은 내용 다시 = deduplicated·허용 칸만·기록 ② 권한(열람·입력 403, 관리만)·타 센터 403·작업공간 B 403·영역 꺼짐 403·과목 400
//   ③ 개인정보 400·전송 0건 ④ 설정 없음 503(비밀값 안 보임)·센터 짝 없음 400 ⑤ 502 뒤 같은 멱등 키로 다시 → 성공, 실패도 기록
//   ⑥ 우수자 그림: 410 kind_retired · 보내지 않음 · 지난 기록은 그대로 ⑦ 동시(race): 같은 내용 두 번 동시 → 한 건만 새로, 하나는 deduplicated.
//   명단 ⑤: 점수 소수 둘째 자리 반올림(거르기는 원래 점수) · 받는 쪽 422 의 field·rule 안내.
//   rounds 3: 매 회 내용을 바꿔 새 멱등 키로 — 가짜 수신이 키당 한 건이므로 동시 둘 중 정확히 하나만 deduplicated: false 여야 한다.
//   실행: bash tests/local/db_reset.sh && cd tests/server && deno test -A homepage_push_test.ts
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { race, same, watch } from "./race.ts";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { serveHomepage } from "./fake_homepage.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8095), HP_PORT = testPort("WHUB_TEST_HOMEPAGE_PORT", 8097);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const SECRET = "test-secret-homepage-0123456789abcdef0123456789";
const jwks = serveJwks(JWKS_PORT);
const fake = serveHomepage(HP_PORT, SECRET);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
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
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {}, C: Record<string, number> = {}, SC: Record<string, number> = {};
const W = (u: string, action: string, b: J = {}, ws = "weiz") => call({ action, token: T[u], ws, ...b });
const ok200 = (r: R, m = "") => { eq(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
const code = (r: R, status: number, c: string, m = "") => { eq([r.status, r.json.code], [status, c], `${m} ${JSON.stringify(r.json)}`); };
const Y = 2026;
const key = (o: J = {}) => ({ school_id: SC.A, school_year: Y, subject: "수학", grade: 2, semester: 1, period: "중간", ...o });
const q = (no: string, o: J = {}) => ({ no, form: "객관식", source: "", qtype: "계산", unit: "[중2] 일차함수", difficulty: "상", variant: "", content: `문항 원문 ${no}`, note: `내부 비고 ${no}`, ...o });
const PNG = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4));
const honors = (o: J = {}) => ({ center_id: C.D, school_year: Y, semester: 1, period: "기말", subject: "과학", school_name: "센터 전체", grade: "중등 전체",
  caption: "우수자 축하", consent_checked: true, image: { mime: "image/png", data_base64: PNG }, ...o });
const ENV = ["WHUB_HOMEPAGE_INGEST_URL", "WHUB_HOMEPAGE_INGEST_SECRET", "WHUB_HOMEPAGE_CENTER_MAP"];
function configure() {
  Deno.env.set(ENV[0], fake.url);
  Deno.env.set(ENV[1], SECRET);
  Deno.env.set(ENV[2], JSON.stringify({ [String(C.A)]: "songdo", 달빛: "cheongna" })); // 센터 A 는 번호로, 센터 D 는 옛 이름(가명)으로
}
const audits = async (action: string) => (await sql`select email, workspace_id, area, detail from core.audit_log where action = ${action} order by id`) as unknown as J[];

Deno.test({ name: "준비: 두 영역 켜기·계정(관리·입력·열람·센터 D 만 관리·작업공간 B 관리)·과목·학교·선택 목록·기출 시험", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const cs = (await call({ action: "me", token: T.owner })).json.centers as J[];
  const wsc = (ws: string) => cs.filter((c) => c.workspace_id === ws);
  C.A = wsc("weiz")[0]?.id; C.D = wsc("weiz").find((c) => c.name === "달빛(지역)")?.id; C.Y = wsc("yonsei")[0]?.id;
  ok(C.A && C.D && C.Y && C.A !== C.D, "시험 DB 의 센터(가명 달빛 포함)");
  await sql`update core.workspace_areas set ready = true where area in ('analysis', 'scores_naesin')`;
  const both = (ws: string, role: string, cids: number[] | null = null) => [{ workspace_id: ws, area: "analysis", role, center_ids: cids }, { workspace_id: ws, area: "scores_naesin", role, center_ids: cids }];
  const hp = (role = "admin", cids: number[] | null = null) => ({ workspace_id: "weiz", area: "homepage_push", role, center_ids: cids }); // 보내기만 따로 주는 권한(0046)
  for (const [u, ms] of [["ad", [...both("weiz", "admin"), hp()]], ["old", both("weiz", "admin")], ["only", [hp()]], ["hv", [...both("weiz", "admin"), hp("viewer")]], ["ed", both("weiz", "editor")], ["vw", both("weiz", "viewer")], ["dad", [...both("weiz", "admin", [C.D]), hp("admin", [C.D])]], ["yad", both("yonsei", "admin")]] as [string, J[]][]) {
    await login(`hp-${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `hp-${u}@test.kr`, status: "approved", memberships: ms }), u);
    T[u] = await login(`hp-${u}@test.kr`);
  }
  for (const [cid, n, l, ws] of [[C.A, "수학", "basic", "weiz"], [C.A, "영어", "english", "weiz"], [C.D, "과학", "basic", "weiz"], [C.Y, "수학", "basic", "yonsei"]] as [number, string, string, string][]) {
    ok200(await W("owner", "naesinSubjectSave", { center_id: cid, name: n, layout: l }, ws));
  }
  for (const [k, ws, cid, n] of [["A", "weiz", C.A, "홈가중"], ["D", "weiz", C.D, "홈나중"], ["Y", "yonsei", C.Y, "홈다중"]] as [string, string, number, string][]) {
    const [s] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values (${ws}, ${cid}, ${n}, '중', 1) returning id::int as id`;
    SC[k] = s.id;
  }
  ok200(await W("owner", "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하"] }));
  ok200(await W("ad", "anaSave", { ...key(), comment: "기본 개념 위주의 시험입니다.\n둘째 줄\n[메모] 총평 아래 비밀", memo: "내부 메모 비밀", author: "작성 가명",
    questions: [q("1"), q("2", { difficulty: "중", form: "서술형" }), q("3", { difficulty: "하", unit: "[중2] 연립방정식" })] }));
  ok200(await W("ad", "anaSave", { ...key({ subject: "영어" }), comment: "영어 총평", questions: [q("1", { unit: "" })] }));
  ok200(await W("owner", "anaSave", { ...key({ school_id: SC.Y }), comment: "B 총평", questions: [q("1")] }, "yonsei"));
  configure();
}});

Deno.test({ name: "① 기출 분석 정상 전송: 서명 통과·허용 칸만·같은 내용 다시 = deduplicated·기록", ...opts, fn: async () => {
  const n0 = fake.received.length;
  const r1 = ok200(await W("ad", "anaPushHomepage", key()));
  eq([r1.deduplicated, typeof r1.post_id, String(r1.review_url).startsWith("http://127.0.0.1:")], [false, "string", true]);
  eq(fake.received.length, n0 + 1, "한 번 받음");
  const got = fake.received[n0].body as J;
  eq([got.kind, got.center_id, got.school_name, got.grade, got.year, got.semester, got.exam_name, got.subject], ["exam_analysis", "songdo", "홈가중", "중2", Y, "1학기", "중간고사", "수학"]);
  eq([got.summary, got.analysis.total_questions, got.analysis.difficulty_dist.map((x: J) => x.level)], ["기본 개념 위주의 시험입니다.", 3, ["상", "중", "하"]]);
  eq(got.analysis.unit_weights.map((x: J) => x.unit), ["일차함수", "연립방정식"]);
  ok(got.analysis.unit_weights.every((x: J) => typeof x.weight === "number" && x.weight >= 0 && x.weight <= 100 && !("ratio" in x)), "unit_weights 는 weight 키(받는 쪽 규격)");
  ok(/^\d+$/.test(r1.post_id), `받는 쪽 숫자 post_id 를 글자로: ${r1.post_id}`);
  const raw = JSON.stringify(got);
  eq(got.analysis.overview, "기본 개념 위주의 시험입니다.\n둘째 줄", "총평은 '[메모]' 줄 앞까지");
  for (const bad of ["내부 메모", "총평 아래 비밀", "작성 가명", "내부 비고", "문항 원문", "hp-ad@"]) ok(!raw.includes(bad), `보낸 글에 ${bad} 없음`);
  const r2 = ok200(await W("ad", "anaPushHomepage", key()));
  eq([r2.deduplicated, r2.post_id], [true, r1.post_id], "같은 내용 = 같은 키");
  eq(fake.received[n0 + 1].key, fake.received[n0].key);
  // 내용을 고쳐 저장(ver 증가) → 새 키 → 새 건(메모가 있는 문항을 일부러 빼므로 memo_ok — 물음은 question_note_test)
  ok200(await W("ad", "anaSave", { ...key(), memo_ok: true, comment: "고친 총평입니다.", memo: "내부 메모 비밀", author: "작성 가명", questions: [q("1"), q("2")] }));
  const r3 = ok200(await W("ad", "anaPushHomepage", key()));
  eq(r3.deduplicated, false);
  ok(fake.received[n0 + 2].key !== fake.received[n0].key, "새 멱등 키");
  const a = await audits("홈페이지 기출 분석 전송");
  eq(a.length, 3);
  eq([a[0].email, a[0].workspace_id, a[0].area, a[0].detail.ok, a[0].detail.center_code, a[0].detail.center_id, a[0].detail.http_status, a[1].detail.deduplicated],
    ["hp-ad@test.kr", "weiz", "analysis", true, "songdo", C.A, 200, true]);
  eq(a[0].detail.idempotency_key, fake.received[n0].key);
  // 보내기 동작은 새 권한만 본다: 내신 · 분석 권한이 없어도 이 권한이면 됨(원장님 12-24 — 두 갈래로 보지 않게)
  eq(ok200(await W("only", "anaPushHomepage", key())).deduplicated, true, "홈페이지 보내기 권한만 있는 계정");
}});

Deno.test({ name: "② 권한·범위: 열람·입력 403, 타 센터 403, 작업공간 B 403, 영역 꺼짐 403, 영어 400, 시험 없음 404 — 모두 보내지 않음", ...opts, fn: async () => {
  const n0 = fake.received.length;
  code(await W("vw", "anaPushHomepage", key()), 403, "forbidden", "열람");
  code(await W("ed", "anaPushHomepage", key()), 403, "forbidden", "입력(관리 이상만)");
  // 원장님 12-24: 내신 · 분석 관리 권한만으로는 못 보냄(0046 을 넣은 뒤 있던 관리 계정은 모두 이 상태) · 새 권한도 '관리'(보낼 수 있음)일 때만
  for (const u of ["old", "hv"]) code(await W(u, "anaPushHomepage", key()), 403, "forbidden", `${u}: 홈페이지 보내기 권한 없음`);
  code(await W("dad", "anaPushHomepage", key()), 403, "forbidden", "센터 D 만 맡은 관리 → 센터 A 시험");
  code(await W("yad", "anaPushHomepage", key({ school_id: SC.Y }), "yonsei"), 403, "forbidden", "작업공간 B");
  for (const [u, o, ws] of [["vw", {}, "weiz"], ["ed", {}, "weiz"], ["old", {}, "weiz"], ["dad", {}, "weiz"], ["owner", { school_id: SC.Y }, "yonsei"]] as [string, J, string][]) code(await W(u, "anaPushPreview", key(o), ws), 403, "forbidden", `미리 보기 ${u}`);
  code(await W("owner", "anaPushHomepage", key({ school_id: SC.Y }), "yonsei"), 403, "forbidden", "작업공간 B 는 원장도");
  code(await W("ad", "anaPushHomepage", key({ subject: "영어" })), 400, "subject_unsupported", "수학·과학만");
  code(await W("ad", "anaPushHomepage", key({ period: "기말" })), 404, "not_found", "저장된 시험 없음");
  code(await W("vw", "naesinPushHonors", honors()), 403, "forbidden", "우수자 열람");
  code(await W("ed", "naesinPushHonors", honors()), 403, "forbidden", "우수자 입력");
  code(await W("dad", "naesinPushHonors", honors({ center_id: C.A, subject: "수학" })), 403, "forbidden", "우수자 타 센터");
  code(await W("yad", "naesinPushHonors", honors({ center_id: C.Y, subject: "수학" }), "yonsei"), 403, "forbidden", "우수자 작업공간 B");
  code(await W("ad", "naesinPushHonors", honors({ center_id: C.A, subject: "영어" })), 410, "kind_retired", "우수자 그림은 그만둔 유형");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'homepage_push'`;
  try { code(await W("ad", "anaPushHomepage", key()), 403, "area_closed", "영역 꺼짐"); } finally {
    await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'homepage_push'`;
  }
  eq(fake.received.length, n0, "하나도 보내지 않음");
}});

Deno.test({ name: "③ 개인정보: 총평·설명의 전화번호·이메일은 400 pii_detected, 보내지 않음", ...opts, fn: async () => {
  const n0 = fake.received.length;
  const k = key({ semester: 2 });
  ok200(await W("ad", "anaSave", { ...k, comment: "문의는 010-1111-2222 로 주세요.", questions: [q("1")] }));
  code(await W("ad", "anaPushHomepage", k), 400, "pii_detected", "총평 전화번호");
  ok200(await W("ad", "anaSave", { ...k, comment: "문의 parent@example.com", questions: [q("1")] }));
  code(await W("ad", "anaPushHomepage", k), 400, "pii_detected", "총평 이메일");
  eq(fake.received.length, n0);
}});

Deno.test({ name: "③-2 문항별 표(켰을 때만): 끄면 두 칸이 없고, 켜면 유형 분포 · 문항 줄이 나가고 세부 내용으로 옮긴 옛 비고(0054)는 안 나감, 그 센터 학생 이름이 세부 내용에 있으면 막음", ...opts, fn: async () => {
  const push = async (o: J) => { const p = await W("ad", "anaPushPreview", o); return p.status === 200 ? await W("ad", "anaPushHomepage", { ...o, seen: p.json.seen }) : p; };
  const n0 = fake.received.length, k = key({ period: "기말" }), save = (content: string) => W("ad", "anaSave", { ...k, memo_ok: true, comment: "가상 총평", questions: [q("1", { content, note: "", qtype: "계산" }), q("2", { qtype: "", note: "" })] });
  ok200(await save("가상 세부 글"));
  // 옛 화면에서 적은 비고가 0054 로 옮겨 붙은 줄
  await sql`update exam_analysis.paper_questions set note = '내부 비고 비밀' where content = '가상 세부 글'`;
  await sql.unsafe(Deno.readTextFileSync(new URL("../../supabase/migrations/0054_question_note_merge.sql", import.meta.url))).simple();
  eq((await sql`select content from exam_analysis.paper_questions where note = '내부 비고 비밀'`)[0].content, "가상 세부 글\n[메모] 내부 비고 비밀", "옮겨 붙음");
  ok200(await W("ad", "anaPushHomepage", k));
  eq(ok200(await W("ad", "anaPushPreview", k)), { ok: true, detail: false }, "꺼져 있으면 미리 볼 표가 없음");
  ok(!("type_dist" in (fake.received[n0].body as J).analysis) && !("questions" in (fake.received[n0].body as J).analysis), "기본은 꺼짐");
  Deno.env.set("WHUB_HOMEPAGE_QUESTION_DETAIL", "on");
  try {
    // 본 것만 보낸다: 미리 본 표시가 없거나 그사이 내용이 바뀌면 409
    code(await W("ad", "anaPushHomepage", k), 409, "preview_first", "미리 보지 않음");
    const p = ok200(await W("ad", "anaPushPreview", k));
    eq(fake.received.length, n0 + 1, "미리 보기는 보내지 않음");
    ok200(await W("ad", "anaSave", { ...k, memo_ok: true, comment: "고친 총평", questions: [q("1")] }));
    code(await W("ad", "anaPushHomepage", { ...k, seen: p.seen }), 409, "preview_first", "본 뒤에 바뀜");
    ok200(await save("가상 세부 글"));
    await sql`update exam_analysis.paper_questions set content = '가상 세부 글' || chr(10) || '[메모] 내부 비고 비밀' where content = '가상 세부 글'`;
    const see = ok200(await W("ad", "anaPushPreview", k));
    ok200(await push(k));
    const a = (fake.received[n0 + 1].body as J).analysis;
    eq([see.detail, see.questions], [true, a.questions], "창에서 본 표 = 나간 표");
    eq([a.type_dist, a.questions.length, a.questions[0].type, a.questions[0].note], [[{ label: "계산", count: 1, ratio: 50 }], 2, "계산", "가상 세부 글"]);
    ok(!JSON.stringify(a).includes("비밀"), "비고 없음");
    ok200(await W("owner", "studentSave", { name: "가상새봄이", center_id: C.A }));
    ok200(await W("owner", "studentSave", { name: "가상다른솔", center_id: C.D }));
    ok200(await save("가상새봄이 학생이 틀린 문항"));
    code(await push(k), 400, "student_name", "그 센터 학생 이름");
    ok200(await save("가상다른솔 이야기"));
    ok200(await push(k));
    // 번호 12자까지는 보내고, 넘으면 어느 줄인지 알리고 막음(받는 쪽이 글 전체를 거절하므로)
    const nos = (no: string) => W("ad", "anaSave", { ...k, memo_ok: true, comment: "가상 총평", questions: [q("1"), q(no)] });
    ok200(await nos("서술형 가상 1-2번".padEnd(13, "가")));
    const long = await push(k);
    code(long, 400, "question_no_long", "13자");
    ok(/2번째 줄/.test(long.json.error) && !/1번째 줄/.test(long.json.error), long.json.error);
    // 빈 번호 · 겹친 번호("13번" = 13)도 받는 쪽이 거절하므로 먼저 막음
    ok200(await nos(""));
    const blank = await push(k);
    code(blank, 400, "question_no_blank"); ok(/\(2번째 줄\)/.test(blank.json.error), blank.json.error);
    ok200(await nos("1 번"));
    const twice = await push(k);
    code(twice, 400, "question_no_twice"); ok(/1 — 1 · 2번째 줄/.test(twice.json.error), twice.json.error);
    eq(fake.received.length, n0 + 3, "보내지 않음");
    // 세부 내용 300자(할 일 140번): 저장은 2,000자까지 되지만 받는 쪽이 글 전체를 거절하므로 미리 보기에서 어느 문항이 몇 자인지 알리고 막음
    ok200(await save("가".repeat(412)));
    const note = await push(k);
    code(note, 400, "too_long"); ok(note.json.error.includes("문항 1의 세부 내용이 300자를 넘습니다(지금 412자)"), note.json.error);
    eq(fake.received.length, n0 + 3, "보내지 않음");
    ok200(await nos("서술형 1-2번".padEnd(12, "가")));
    ok200(await push(k));
    // 총평의 학생 이름은 문항별 표를 꺼도 막는다
    ok200(await W("ad", "anaSave", { ...k, memo_ok: true, comment: "가상 총평\n가상새봄이 학생", questions: [q("1")] }));
    code(await push(k), 400, "student_name", "총평(켬)");
    Deno.env.delete("WHUB_HOMEPAGE_QUESTION_DETAIL");
    const off = await W("ad", "anaPushHomepage", k);
    code(off, 400, "student_name", "총평(끔)"); ok(/총평 2번째 줄/.test(off.json.error) && !off.json.error.includes("새봄"), off.json.error);
  } finally { Deno.env.delete("WHUB_HOMEPAGE_QUESTION_DETAIL"); await sql`delete from exam_analysis.papers where period = '기말' and comment like '가상 총평%'`; }
  eq(fake.received.length, n0 + 4);
}});

Deno.test({ name: "④ 설정 없음 503(비밀값·주소 안 보임) · 센터 짝 없음 400", ...opts, fn: async () => {
  const n0 = fake.received.length;
  try {
    for (const k of ENV) {
      configure();
      Deno.env.delete(k);
      for (const r of [await W("ad", "anaPushHomepage", key()), await W("ad", "naesinPushHonorsList", list())]) {
        code(r, 503, "not_configured", k);
        const s = JSON.stringify(r.json);
        ok(!s.includes(SECRET) && !s.includes(String(HP_PORT)), "응답에 비밀값·주소 없음");
      }
    }
    configure();
    Deno.env.set(ENV[2], JSON.stringify({ 물빛: "sanbon" }));
    code(await W("ad", "anaPushHomepage", key()), 400, "center_unmapped", "센터 A 짝 없음");
    code(await W("dad", "naesinPushHonorsList", list({ center_id: C.D, subject: "과학" })), 400, "center_unmapped", "센터 D 짝 없음");
  } finally { configure(); }
  eq(fake.received.length, n0);
}});

Deno.test({ name: "⑤ 홈페이지 실패 502 → 기록(ok false) → 같은 멱등 키로 다시 보내면 성공", ...opts, fn: async () => {
  const k = key({ period: "기말" });
  ok200(await W("ad", "anaSave", { ...k, comment: "기말 총평", questions: [q("1"), q("2")] }));
  const n0 = fake.received.length;
  fake.nextFail = { guard: [{ field: "body", rule: "exaggeration" }] };
  const g = await W("ad", "anaPushHomepage", k);
  code(g, 502, "homepage_rejected", "422 guard_blocked");
  ok(String(g.json.error).includes("걸린 곳: 본문 — 과장·단정 표현(exaggeration)"), `걸린 칸·규칙 안내: ${JSON.stringify(g.json)}`);
  fake.nextFail = { status: 500, code: "server_error" };
  code(await W("ad", "anaPushHomepage", k), 502, "homepage_rejected");
  const r = ok200(await W("ad", "anaPushHomepage", k));
  eq(r.deduplicated, false, "처음 건은 받는 쪽이 저장하지 않았음");
  eq(fake.received.length, n0 + 3);
  eq([fake.received[n0 + 1].key, fake.received[n0 + 2].key], [fake.received[n0].key, fake.received[n0].key], "다시 보내기 = 같은 멱등 키");
  const a = (await audits("홈페이지 기출 분석 전송")).filter((x) => x.detail.idempotency_key === fake.received[n0].key);
  eq(a.map((x) => [x.detail.ok, x.detail.http_status, x.detail.error_code]), [[false, 422, "homepage_rejected"], [false, 500, "homepage_rejected"], [true, 200, null]]);
}});

Deno.test({ name: "⑥ 우수자 그림(그만둔 유형): 관리자가 불러도 410 kind_retired · 보내지 않음 · 새 기록 없음, 설정이 없어도 같은 안내 · 지난 기록은 기록 보기에 그대로", ...opts, fn: async () => {
  const n0 = fake.received.length, a0 = (await audits("홈페이지 우수자 이미지 전송")).length;
  for (const [u, b] of [["ad", honors()], ["dad", honors()], ["ad", honors({ consent_checked: false, image: null })], ["owner", honors({ center_id: C.A, subject: "수학" })]] as [string, J][]) {
    const r = await W(u, "naesinPushHonors", b);
    code(r, 410, "kind_retired", u);
    ok(String(r.json.error).includes("[홈페이지에 명단 보내기]") && !String(r.json.error).includes("이미지"), `명단 보내기 안내(그림 이야기 없음): ${r.json.error}`);
  }
  for (const k of ENV) Deno.env.delete(k);
  try { code(await W("ad", "naesinPushHonors", honors()), 410, "kind_retired", "설정이 없어도 그만둔 유형 안내(503 아님)"); } finally { configure(); }
  eq(fake.received.length, n0, "하나도 보내지 않음");
  eq((await audits("홈페이지 우수자 이미지 전송")).length, a0, "새 기록 없음");
  // 예전에 보낸 기록(옛 꼴 그대로)은 기록 보기(logList)에서 그대로 읽힌다
  const old = { kind: "exam_honors", center_id: C.D, center_code: "cheongna", school_name: "센터 전체", grade: "전체", year: Y, semester: "1학기", exam_name: "기말고사",
    subject: "과학", idempotency_key: "whub:honors:weiz:cheongna:2026:1:final:science:0123456789abcdef", ok: true, http_status: 201, post_id: "5", deduplicated: false, error_code: null };
  await sql`insert into core.audit_log (email, action, detail, workspace_id, area) values ('hp-ad@test.kr', '홈페이지 우수자 이미지 전송', ${sql.json(old)}, 'weiz', 'scores_naesin')`;
  const lg = ok200(await W("owner", "logList", { filter_action: "홈페이지 우수자 이미지 전송" }));
  eq(lg.rows.map((x: J) => [x.action, x.detail.kind, x.detail.post_id]), [["홈페이지 우수자 이미지 전송", "exam_honors", "5"]]);
  ok((lg.actions as string[]).includes("홈페이지 우수자 이미지 전송"), "기록 종류 목록에도 그대로");
}});

Deno.test({ name: "⑦ 동시: 같은 내용 두 번 동시 → 받는 쪽 새 건은 하나, 다른 하나는 deduplicated(기출 분석 3회)", ...opts, fn: async () => {
  const k = key({ semester: 2, period: "기말" });
  const one = (rs: R[]) => eq(rs.map((r) => r.json.deduplicated).sort(), [false, true]);
  await race(["anaPushHomepage"], {
    rounds: 3, ok: 2, check: one,
    setup: async (i) => { ok200(await W("ad", "anaSave", { ...k, memo_ok: true, comment: `동시 ${i}회 총평`, questions: [q("1"), q(String(i + 2))] })); },
    calls: same(2, () => W("ad", "anaPushHomepage", k)),
  });
  const keys = fake.received.slice(-6).map((x) => x.key);
  eq(new Set(keys).size, 3, "회마다 같은 키 둘");
}});

// ---- 우수자 명단(exam_honors_list) — 서버가 DB 에서 다시 읽어 이름을 가려 만든다 ----
const list = (o: J = {}) => ({ center_id: C.A, subject: "수학", school_year: Y, semester: 2, period: "중간", cut: 90, groups: ["중1", "중2", "중3", "고등"],
  caption: "명단 축하", consent_checked: true, ...o });
const REAL = ["누리별", "다온솔", "라온", "보존찬", "새솔빛", "하람결", "미응빛", "지운별"];
Deno.test({ name: "명단 준비: 센터 A 수학 2학기 중간(90점 이상 5명 · 89.9·미응시·지운 줄은 빠짐) · 501줄 시험", ...opts, fn: async () => {
  const ex = async (sem: number, per: string) =>
    ok200(await W("owner", "naesinExamEnsure", { center_id: C.A, school_year: Y, semester: sem, period: per, subject: "수학" })).id as number;
  const e = await ex(2, "중간"), big = await ex(1, "기말");
  const sch = async (n: string, l: string) => ((await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${C.A}, ${n}, ${l}, 2) returning id::int as id`)[0]).id as number;
  SC.M = await sch("홈마중", "중"); SC.G = await sch("홈가고", "고");
  const S: Record<string, string> = {};
  for (const n of REAL.filter((x) => x !== "보존찬")) S[n] = ok200(await W("owner", "studentSave", { name: n, center_id: C.A })).id;
  const cid = C.A;
  await sql`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status) values
    (${e}, ${S.누리별}, ${cid}, ${SC.A}, '중1', 100, '정상'), (${e}, ${S.다온솔}, ${cid}, ${SC.M}, '중1', 92, ''),
    (${e}, ${S.라온}, ${cid}, ${SC.A}, '중2', 95.5, '정상'), (${e}, ${S.새솔빛}, ${cid}, ${SC.G}, '고1', 98, '정상'),
    (${e}, ${S.하람결}, ${cid}, ${SC.A}, '중2', 89.9, '정상'), (${e}, ${S.미응빛}, ${cid}, ${SC.A}, '중3', 99, '미응시'),
    (${e}, ${S.지운별}, ${cid}, ${SC.A}, '중1', 97, '정상')`;
  await sql`insert into assess.attempts (assessment_id, taker_name, taker_no, school_name_at, center_id, school_id, grade_at, score, status, source) values
    (${e}, '보존찬', 0, '홈가중', ${cid}, ${SC.A}, '중3', 90, '정상', 'legacy')`;
  await sql`update assess.attempts set deleted_at = now(), deleted_by = 'owner@test.kr' where assessment_id = ${e} and student_id = ${S.지운별}`;
  // 501줄(중1 200 · 중2 200 · 중3 101) — 받는 쪽 상한 500줄 시험용
  await sql`insert into assess.attempts (assessment_id, taker_name, taker_no, school_name_at, center_id, school_id, grade_at, score, status, source)
    select ${big}, '명' || chr(44032 + i), 0, '홈가중', ${cid}, ${SC.A}, case when i < 200 then '중1' when i < 400 then '중2' else '중3' end, 95, '정상', 'legacy'
    from generate_series(0, 500) as i`;
}});

Deno.test({ name: "명단 ① 정상: DB 에서 다시 읽어 O 가림·90점 이상만·묶음 4개·줄 순서, 화면이 보낸 이름은 무시, 같은 명단 = deduplicated, 기록(이름 없음)", ...opts, fn: async () => {
  const n0 = fake.received.length;
  const r1 = ok200(await W("ad", "naesinPushHonorsList", list({ rows: [{ name: "가짜실명", school: "가짜중", grade: "중1", score: 100 }] })));
  eq([r1.deduplicated, /^\d+$/.test(r1.post_id)], [false, true]);
  eq(fake.received.length, n0 + 1);
  const got = fake.received[n0].body as J;
  eq([got.kind, got.center_id, got.school_name, got.grade, got.year, got.semester, got.exam_name, got.subject, got.criteria, got.consent_checked, got.caption],
    ["exam_honors_list", "songdo", "센터 전체", "전체", Y, "2학기", "중간고사", "수학", "90점 이상", true, "명단 축하"]);
  eq(got.groups, [
    { label: "중1", rows: [{ name: "누O별", school: "홈가중", grade: "중1", score: 100 }, { name: "다O솔", school: "홈마중", grade: "중1", score: 92 }] },
    { label: "중2", rows: [{ name: "라O", school: "홈가중", grade: "중2", score: 95.5 }] },
    { label: "중3", rows: [{ name: "보O찬", school: "홈가중", grade: "중3", score: 90 }] },
    { label: "고등", rows: [{ name: "새O빛", school: "홈가고", grade: "고1", score: 98 }] },
  ]);
  ok(!("image" in got) && /^whub:honors_list:weiz:songdo:2026:2:mid:math:[0-9a-f]{16}$/.test(got.idempotency_key), got.idempotency_key);
  const raw = JSON.stringify(got);
  for (const bad of [...REAL, "가짜", "hp-ad@"]) ok(!raw.includes(bad), `보낸 글에 ${bad} 없음`);
  const r2 = ok200(await W("ad", "naesinPushHonorsList", list()));
  eq([r2.deduplicated, r2.post_id], [true, r1.post_id], "같은 명단 = 같은 키");
  // 받는 쪽 실패 502 도 기록(ok false) 뒤 같은 키로 다시 보내면 받음
  fake.nextFail = { status: 500, code: "server_error" };
  code(await W("ad", "naesinPushHonorsList", list({ caption: "다시" })), 502, "homepage_rejected");
  eq(ok200(await W("ad", "naesinPushHonorsList", list({ caption: "다시" }))).deduplicated, false);
  const a = await audits("홈페이지 우수자 명단 전송");
  eq(a.map((x) => [x.area, x.detail.center_code, x.detail.ok, x.detail.http_status]).slice(0, 2), [["scores_naesin", "songdo", true, 200], ["scores_naesin", "songdo", true, 200]]);
  eq([a[0].detail.criteria, a[0].detail.people], ["90점 이상", { 중1: 2, 중2: 1, 중3: 1, 고등: 1 }]);
  eq(a.slice(-2).map((x) => [x.detail.ok, x.detail.http_status, x.detail.error_code]), [[false, 500, "homepage_rejected"], [true, 200, null]]);
  const s = JSON.stringify(a);
  for (const bad of [...REAL, "누O별", "홈마중", "명단 축하", SECRET]) ok(!s.includes(bad), `기록에 ${bad} 없음`);
}});

Deno.test({ name: "명단 ② 기준·묶음: 만점만 · 고른 묶음만(학교·학년 표기 한 개)", ...opts, fn: async () => {
  const n0 = fake.received.length;
  ok200(await W("ad", "naesinPushHonorsList", list({ cut: 100 })));
  const m = fake.received[n0].body as J;
  eq([m.criteria, m.school_name, m.grade, m.groups], ["만점", "홈가중", "중1", [{ label: "중1", rows: [{ name: "누O별", school: "홈가중", grade: "중1", score: 100 }] }]]);
  ok200(await W("ad", "naesinPushHonorsList", list({ groups: ["중2"] })));
  const g = fake.received[n0 + 1].body as J;
  eq([g.school_name, g.grade, g.groups.map((x: J) => x.label)], ["홈가중", "중2", ["중2"]]);
}});

Deno.test({ name: "명단 ③ 막기: 열람·입력 403 · 타 센터 403 · 작업공간 B 403 · 영어 400 · 기준 80 400 · 동의 없음 400 · 명단 없음 400 · 501줄 400 — 모두 보내지 않음", ...opts, fn: async () => {
  const n0 = fake.received.length;
  code(await W("vw", "naesinPushHonorsList", list()), 403, "forbidden", "열람");
  code(await W("ed", "naesinPushHonorsList", list()), 403, "forbidden", "입력");
  for (const u of ["old", "hv"]) code(await W(u, "naesinPushHonorsList", list()), 403, "forbidden", `${u}: 홈페이지 보내기 권한 없음`);
  code(await W("dad", "naesinPushHonorsList", list()), 403, "forbidden", "센터 D 만 맡은 관리 → 센터 A");
  code(await W("yad", "naesinPushHonorsList", list({ center_id: C.Y }), "yonsei"), 403, "forbidden", "작업공간 B");
  code(await W("owner", "naesinPushHonorsList", list({ center_id: C.Y }), "yonsei"), 403, "forbidden", "작업공간 B 는 원장도");
  code(await W("ad", "naesinPushHonorsList", list({ subject: "영어" })), 400, "subject_unsupported");
  code(await W("ad", "naesinPushHonorsList", list({ cut: 80 })), 400, "bad_list", "기준은 90·100 만");
  code(await W("ad", "naesinPushHonorsList", list({ consent_checked: false })), 400, "consent_required");
  code(await W("ad", "naesinPushHonorsList", list({ caption: "연락 010-1111-2222" })), 400, "pii_detected", "명단 설명 전화번호");
  code(await W("ad", "naesinPushHonorsList", list({ period: "기말" })), 400, "no_honors", "그 시험에 90점 이상 없음");
  code(await W("ad", "naesinPushHonorsList", list({ groups: [] })), 400, "no_honors", "묶음을 하나도 안 고름");
  code(await W("ad", "naesinPushHonorsList", list({ semester: 1, period: "기말" })), 400, "bad_list", "501줄");
  code(await W("ad", "naesinPushHonorsList", list({ semester: 3 })), 400, "bad_request");
  code(await W("ad", "naesinPushHonorsList", list({ school_year: [Y] })), 400, "bad_request", "배열 학년도");
  code(await W("dad", "naesinPushHonorsList", list({ center_id: C.D, subject: "과학" })), 400, "no_honors", "센터 D 담당은 자기 센터는 통과(명단 없음)");
  eq(fake.received.length, n0, "하나도 보내지 않음");
  // 한 줄 지워 500줄이면 보냄(경계)
  await sql`update assess.attempts set deleted_at = now(), deleted_by = 'owner@test.kr' where taker_name = ${"명" + String.fromCharCode(44032 + 500)}`;
  ok200(await W("ad", "naesinPushHonorsList", list({ semester: 1, period: "기말" })));
  eq((fake.received[n0].body as J).groups.map((x: J) => x.rows.length), [200, 200, 100]);
}});

Deno.test({ name: "명단 ④ 동시: 같은 명단 두 번 동시 → 받는 쪽 새 건은 하나, 다른 하나는 deduplicated(3회)", ...opts, fn: async () => {
  await race(["naesinPushHonorsList"], {
    rounds: 3, ok: 2, check: (rs: R[]) => eq(rs.map((r) => r.json.deduplicated).sort(), [false, true]), setup: (i) => i,
    calls: same(2, (i: number) => W("ad", "naesinPushHonorsList", list({ caption: `명단 동시 ${i}회` }))),
  });
  eq(new Set(fake.received.slice(-6).map((x) => x.key)).size, 3, "회마다 같은 키 둘");
}});

Deno.test({ name: "명단 ⑤ 점수 소수 둘째 자리 반올림(DB 95.125·99.995·90.005, 89.996 은 빠짐) · 받는 쪽이 막으면 어느 묶음 몇째 줄 무슨 칸인지 안내(이름 없음)", ...opts, fn: async () => {
  const e = ok200(await W("owner", "naesinExamEnsure", { center_id: C.A, school_year: Y, semester: 1, period: "중간", subject: "수학" })).id as number;
  // 지금 DB 는 내신 점수를 소수 한 자리까지만 받는다(0014 attempts_naesin_check). 그 제약이 바뀌거나 계산 점수가 들어오는 날을 흉내 내려고
  // 이 격리 시험 DB 에서만 제약을 잠시 떼고 줄을 넣은 뒤, 끝에 그 줄을 지우고 같은 제약을 다시 붙인다(운영 DB·마이그레이션은 그대로).
  const [{ def }] = await sql`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'attempts_naesin_check' and conrelid = 'assess.attempts'::regclass`;
  await sql`alter table assess.attempts drop constraint attempts_naesin_check`;
  try {
    await sql`insert into assess.attempts (assessment_id, taker_name, taker_no, school_name_at, center_id, school_id, grade_at, score, status, source) values
      (${e}, '반올가', 0, '', ${C.A}, ${SC.A}, '중1', 95.125, '정상', 'legacy'), (${e}, '반올나', 0, '', ${C.A}, ${SC.M}, '중1', 95.13, '정상', 'legacy'),
      (${e}, '반올다', 0, '', ${C.A}, ${SC.A}, '중2', 99.995, '정상', 'legacy'), (${e}, '반올라', 0, '', ${C.A}, ${SC.A}, '중2', 89.996, '정상', 'legacy'),
      (${e}, '반올마', 0, '', ${C.A}, ${SC.A}, '중3', 90.005, '정상', 'legacy')`;
    await roundCase();
  } finally {
    await sql`delete from assess.attempts where assessment_id = ${e} and taker_name like '반올%'`;
    await sql.unsafe(`alter table assess.attempts add constraint attempts_naesin_check ${def}`);
  }
}});
async function roundCase() {
  const n0 = fake.received.length;
  const r = ok200(await W("ad", "naesinPushHonorsList", list({ semester: 1, period: "중간" })));
  eq(r.deduplicated, false);
  const got = fake.received[n0].body as J;
  eq(got.groups.map((g: J) => [g.label, g.rows.map((x: J) => [x.name, x.school, x.score])]), [
    ["중1", [["반O가", "홈가중", 95.13], ["반O나", "홈마중", 95.13]]], // 95.125 → 95.13: 같은 점수로 보고 학교 순
    ["중2", [["반O다", "홈가중", 99.99]]], // 99.995 는 만점이 아니라 100 으로 올리지 않음(검수 Rv137 참고 1) · 89.996 은 원래 점수로 걸러 빠짐(반올림해 90 이 되어도 넣지 않음)
    ["중3", [["반O마", "홈가중", 90.01]]],
  ]);
  // 받는 쪽 422: 첫 걸림 field·rule + blocks → 묶음 이름·줄 번호·칸·규칙을 쉬운 말로, 학생 이름·학교 값은 안내에 없음
  fake.nextFail = { guard: [{ field: "groups[0].rows[1].school", rule: "name_suspect" }] };
  const g = await W("ad", "naesinPushHonorsList", list({ semester: 1, period: "중간", caption: "반올림 시험" }));
  code(g, 502, "homepage_rejected");
  eq(g.json.error, "홈페이지 검사에 걸려 받지 않았습니다 (guard_blocked). 걸린 곳: 중1 묶음 2번째 줄 학교 — 사람 이름으로 의심됨(name_suspect). 해당 내용을 고친 뒤 다시 보내 주세요.");
  for (const bad of ["반올", "반O", "홈마중", "홈가중"]) ok(!String(g.json.error).includes(bad), `안내에 ${bad} 없음`);
  eq(ok200(await W("ad", "naesinPushHonorsList", list({ semester: 1, period: "중간", caption: "반올림 시험" }))).deduplicated, false, "422 뒤 같은 키로 다시 보내면 받음");
}

Deno.test({ name: "정리", ...opts, fn: async () => {
  for (const k of ENV) Deno.env.delete(k);
  await fake.close();
  await jwks.shutdown();
  await sql.end();
}});
