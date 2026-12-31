// 8-A 서버 시험: 문제은행(영역 bank)·진단 학급 목록 동작의 권한(보기·편집·관리·영역 없음·작업공간 A·영역 꺼짐) · 흐름(시험지·문항·묶음·파일·설정·학급) ·
// 같은 순간 저장(tests/server/race.ts — 저장 동작 13개, 회마다 새 대상·출발 순서 뒤집기 3회. 잠금은 시험지 잠금·이름 잠금·학년 잠금·ver·unique 라 순서 두 가지면 된다).
// 로컬 Postgres(db_reset 뒤) + 가짜 구글·가짜 파일 저장소. 이름·학교·학급·문항은 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { race, type Res, same, watch } from "./race.ts";
import { testPort } from "../local/ports.mjs";

const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8094), STORE_PORT = testPort("WHUB_TEST_STORE_PORT", 8095);
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const store = serveStorage(STORE_PORT);
Deno.env.set("SUPABASE_URL", store.url);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", FAKE_KEY);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB_URL, { prepare: false, max: 2, onnotice: () => {} });
const opts = { sanitizeOps: false, sanitizeResources: false };
const WS = "yonsei";
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<Res> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const T: Record<string, string> = {};
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email.split("@")[0] }) })).json.token as string;
const W = (who: string, action: string, b: J = {}, ws = WS) => call({ action, token: T[who], ws, ...b });
const ok200 = (r: Res, m = ""): J => { eq(r.status, 200, `${m} ${JSON.stringify(r.json).slice(0, 400)}`); return r.json; };
const no = (r: Res, status: number, m = ""): J => { eq(r.status, status, `${m} ${JSON.stringify(r.json).slice(0, 400)}`); return r.json; };
let n = 0;
const key = () => `k${Date.now()}x${n++}abc`;
const QV = (o: J = {}): J => ({ section: "Reading", qtype: "객관형", difficulty: "중", score: 2, title_html: "가상 질문", choices: ["가", "나", "다"], answer: "1", ...o });
const newPaper = async (name = `가상 시험지 ${n++}`) => ok200(await W("ba", "bankPaperSave", { client_key: key(), values: { name, classification: "A", target_grade: "중2", time_limit_min: 40 } }), name).id as number;
const addQ = async (paper_id: number, o: J = {}) => ok200(await W("ba", "bankQuestionSave", { paper_id, client_key: key(), values: QV(o) }), "문항");
const nos = async (pid: number) => (await sql`select no from bank.questions where paper_id = ${pid} order by no`).map((r) => r.no as number);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
async function upload(pid: number, kind = "image", mime = "image/png", bytes: Uint8Array<ArrayBuffer> = PNG): Promise<string> {
  const u = ok200(await W("ba", "bankMediaUploadUrl", { paper_id: pid, kind, mime, size: bytes.length }), "올릴 주소");
  const put = await fetch(u.url, { method: "PUT", body: bytes });
  await put.body?.cancel();
  ok(put.ok, "올리기");
  return u.path as string;
}

Deno.test({ name: "준비: 계정 8종(문제은행 보기·편집 둘·관리, 진단 보기만, 영역 없음, 작업공간 A 관리) + 영역 켜기", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const m = (ws: string, area: string, role: string) => ({ workspace_id: ws, area, role, center_ids: null });
  const list: [string, J[]][] = [
    ["bv", [m(WS, "bank", "viewer")]], ["be", [m(WS, "bank", "editor")]], ["be2", [m(WS, "bank", "editor")]], ["ba", [m(WS, "bank", "admin")]], ["ba2", [m(WS, "bank", "admin")]],
    ["dv", [m(WS, "scores_diag", "viewer")]], ["noarea", [m(WS, "students", "viewer")]], ["wz", [m("weiz", "students", "admin"), m("weiz", "scores_naesin", "admin")]],
  ];
  for (const [u, ms] of list) {
    await login(`bank-${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `bank-${u}@test.kr`, name: `가상${u}`, status: "approved", memberships: ms }), u);
    T[u] = await login(`bank-${u}@test.kr`);
  }
  await sql`update core.workspace_areas set ready = true where workspace_id = ${WS} and area in ('bank', 'scores_diag')`;
}});

// 권한 단계(55번 대조표 :281 · :353, 결정 등록부 56:332 Q-14 '권한 배분은 원문대로' — 원본 마스터 코드 영역 = 문제은행 관리, 항목 171 서버 권한 표):
//   보기 = 시험지 목록 · 학급 목록 · 파일 보기(진단 보기도) · 문항 목록(수동 입력 문항별 칸이 읽음 — 총괄 결정) · 그 밖(만들기 · 고치기 · 복사 · 파일 올리기 · AI · 휴지통 · 설정)은 관리. 편집은 보기와 같다.
Deno.test({ name: "권한: 보기·편집은 시험지·문항 목록만 · 만들기·고치기는 관리 · 진단 보기는 시험지·학급 목록만 · 영역 없음·작업공간 A(원장 포함) 거절 · 꺼진 영역은 원장만", ...opts, fn: async () => {
  const pid = await newPaper("가상 권한 시험지");
  ok200(await W("bv", "bankPapers"), "보기: 목록");
  ok200(await W("be", "bankPapers"), "편집: 목록");
  ok200(await W("bv", "bankQuestions", { paper_id: pid }), "보기: 문항");
  no(await W("be", "bankPaperSave", { client_key: key(), values: { name: "가상 편집만" } }), 403, "편집: 만들기는 관리");
  no(await W("be", "bankQuestionSave", { paper_id: pid, client_key: key(), values: QV() }), 403, "편집: 문항 만들기는 관리");
  no(await W("be", "bankPaperCopy", { id: pid, client_key: key() }), 403, "편집: 복사는 관리");
  no(await W("be", "bankMediaUploadUrl", { paper_id: pid, kind: "image", mime: "image/png", size: 10 }), 403, "편집: 파일 올리기는 관리");
  no(await W("be", "bankTrash", { paper_id: pid }), 403, "편집: 휴지통은 관리");
  no(await W("be", "bankConfigGet"), 403, "편집: 설정 읽기는 관리");
  no(await W("bv", "bankConfigGet"), 403, "보기: 설정 읽기는 관리");
  ok200(await W("dv", "bankPapers"), "진단 보기: 시험지 목록");
  ok200(await W("dv", "diagClasses"), "진단 보기: 학급 목록");
  no(await W("dv", "bankQuestions", { paper_id: pid }), 403, "진단 보기: 문항은 문제은행 권한");
  no(await W("bv", "bankPaperSave", { values: { name: "가상 보기만" } }), 403, "보기: 만들기");
  no(await W("bv", "bankQuestionSave", { paper_id: pid, values: QV() }), 403, "보기: 문항 만들기");
  no(await W("be", "bankPaperDelete", { id: pid, ver: 1 }), 403, "편집: 시험지 삭제는 관리");
  no(await W("be", "bankPaperClear", { id: pid, ver: 1 }), 403, "편집: 비우기는 관리");
  no(await W("be", "diagClassesSave", { grade: "중2", stamp: "0", rows: [] }), 403, "편집: 학급 목록은 관리");
  no(await W("be", "bankConfigSave", { ver: 0, proper_nouns: [] }), 403, "편집: 설정은 관리");
  no(await W("be", "bankPapers", { deleted: true }), 403, "편집: 지운 시험지 목록은 관리");
  for (const a of ["bankPapers", "bankQuestions", "bankPaperSave", "diagClasses", "bankMediaUrl"]) {
    no(await W("noarea", a, { paper_id: pid, values: { name: "x" }, ids: [1] }), 403, `영역 없음 ${a}`);
    no(await W("wz", a, { paper_id: pid, values: { name: "x" }, ids: [1] }, "weiz"), 403, `작업공간 A ${a}`);
    no(await W("owner", a, { paper_id: pid, values: { name: "x" }, ids: [1] }, "weiz"), 403, `원장도 작업공간 A 에는 영역 없음 ${a}`);
  }
  no(await W("wz", "bankQuestions", { paper_id: pid }, "weiz"), 403, "작업공간 A 에서 B 시험지 번호");
  await sql`update core.workspace_areas set ready = false where workspace_id = ${WS} and area in ('bank', 'scores_diag')`;
  eq(no(await W("be", "bankPapers"), 403).code, "area_closed");
  ok200(await W("owner", "bankPapers"), "꺼져도 원장은");
  await sql`update core.workspace_areas set ready = true where workspace_id = ${WS} and area in ('bank', 'scores_diag')`;
}});

Deno.test({ name: "시험지: 만들기(진단 시험 한 줄과 함께)·다시 보내기·같은 이름 거절·고치기·복사(문항·묶음·파일 그대로)·삭제·되살리기·비우기", ...opts, fn: async () => {
  const ck = key(), values = { name: "가상 레벨 테스트", classification: "A", target_grade: "중2", time_limit_min: 50 };
  const a = ok200(await W("ba", "bankPaperSave", { client_key: ck, values }));
  const again = ok200(await W("ba", "bankPaperSave", { client_key: ck, values }));
  eq([again.again, again.id], [true, a.id], "같은 열쇠는 새로 만들지 않음");
  const [p] = await sql`select p.assessment_id, a.kind, a.title from bank.papers p join assess.assessments a on a.id = p.assessment_id where p.id = ${a.id}`;
  eq([p.kind, p.title], ["diag", "가상 레벨 테스트"]);
  no(await W("ba", "bankPaperSave", { client_key: key(), values }), 409, "같은 이름");
  no(await W("ba", "bankPaperSave", { client_key: key(), values: { ...values, name: "가상/이름" } }), 400, "못 쓰는 글자");
  no(await W("ba", "bankPaperSave", { client_key: key(), values: { ...values, name: "가상 시간", time_limit_min: 601 } }), 400, "시간");
  const up = ok200(await W("ba", "bankPaperSave", { id: a.id, ver: 1, values: { ...values, name: "가상 레벨 테스트 2" } }));
  eq(up.rows.find((r: J) => r.id === a.id).name, "가상 레벨 테스트 2");
  eq((await sql`select title from assess.assessments where id = ${p.assessment_id}`)[0].title, "가상 레벨 테스트 2", "진단 시험 이름도");
  eq(ok200(await W("ba", "bankPaperSave", { id: a.id, ver: 1, values })).conflict, true, "옛 ver");
  // 문항 2 · 묶음 1 · 그림 1 을 넣고 복사
  const path = await upload(a.id);
  const img = ok200(await W("ba", "bankMediaAdd", { paper_id: a.id, kind: "image", path, file_name: "가상 그림.png" })).id;
  const q1 = (await addQ(a.id, { image_media_id: img })).id, q2 = (await addQ(a.id, { section: "Listening", qtype: "주관형", answer: "가상 답" })).id;
  ok200(await W("ba", "bankBundleSave", { paper_id: a.id, client_key: key(), values: { title: "가상 듣기 묶음", question_ids: [q1, q2] } }));
  const cp = ok200(await W("ba", "bankPaperCopy", { id: a.id, client_key: key() }));
  const c = cp.rows.find((r: J) => r.id === cp.id);
  eq([c.name, c.q_count, c.bundle_count, c.score_sum], ["가상 레벨 테스트 2 (복사본)", 2, 1, 4]);
  const parts = ok200(await W("bv", "bankQuestions", { paper_id: cp.id }));
  eq(parts.questions.map((q: J) => [q.no, q.image_media_id, q.bundle_id === parts.bundles[0].id]), [[1, img, true], [2, null, true]]);
  eq(parts.bundles[0].linked_nos, "1, 2");
  ok(parts.media.some((m: J) => m.id === img), "복사본도 같은 파일");
  // 삭제(관리) → 목록에서 빠짐 · 지운 목록은 관리만 · 같은 이름으로 새로 만든 뒤 되살리기는 거절
  ok200(await W("ba", "bankPaperDelete", { id: cp.id, ver: 1 }));
  ok(!ok200(await W("bv", "bankPapers")).rows.some((r: J) => r.id === cp.id));
  ok(ok200(await W("ba", "bankPapers", { deleted: true })).rows.some((r: J) => r.id === cp.id && r.deleted_at));
  no(await W("bv", "bankQuestions", { paper_id: cp.id }), 404, "지운 시험지 문항");
  const dup = await newPaper("가상 레벨 테스트 2 (복사본)");
  no(await W("ba", "bankPaperRestore", { id: cp.id }), 409, "같은 이름이 있으면 되살리기 거절");
  ok200(await W("ba", "bankPaperDelete", { id: dup, ver: 1 }));
  ok200(await W("ba", "bankPaperRestore", { id: cp.id }));
  // 비우기
  const ver = (await sql`select ver from bank.papers where id = ${a.id}`)[0].ver;
  for (const c of [{ q_count: 1, bundle_count: 1 }, { q_count: 2, bundle_count: 0 }]) eq(ok200(await W("ba", "bankPaperClear", { id: a.id, ver, ...c })).conflict, true, "본 수와 다르면 비우지 않음");
  eq((await sql`select count(*)::int as n from bank.questions where paper_id = ${a.id}`)[0].n, 2, "그대로");
  const cl = ok200(await W("ba", "bankPaperClear", { id: a.id, ver, q_count: 2, bundle_count: 1 }));
  eq([cl.rows.find((r: J) => r.id === a.id).q_count, cl.rows.find((r: J) => r.id === a.id).bundle_count], [0, 0]);
  eq((await sql`select count(*)::int as n from bank.media where id = ${img}`)[0].n, 1, "파일 줄은 남김");
}});

Deno.test({ name: "문항: 번호는 서버가 1부터 · 순서 바꾸기·삭제 뒤 다시 매김 · 묶음 연결 번호 · 칸 검사 · 다른 시험지 묶음·다른 종류 파일 거절", ...opts, fn: async () => {
  const pid = await newPaper(), other = await newPaper();
  const ids: number[] = [];
  for (let i = 0; i < 4; i++) ids.push((await addQ(pid, { title_html: `가상 ${i + 1}` })).id);
  eq(await nos(pid), [1, 2, 3, 4]);
  const b = ok200(await W("ba", "bankBundleSave", { paper_id: pid, client_key: key(), values: { title: "가상 묶음", question_ids: [ids[2], ids[3]], audio_max_play: 2 } }));
  eq(b.bundles[0].linked_nos, "3, 4");
  // 고치기: 내가 켜고 끈 문항만(add_ids · remove_ids) — 그사이 다른 분이 이 묶음에 넣은 문항(ids[0])은 그대로
  const bid = b.bundles[0].id, bver = async () => (await sql`select ver from bank.bundles where id = ${bid}`)[0].ver, linked = (r: J) => r.bundles.find((x: J) => x.id === bid).linked_nos;
  await sql`update bank.questions set bundle_id = ${bid} where id = ${ids[0]}`;
  eq(linked(ok200(await W("ba", "bankBundleSave", { id: bid, ver: await bver(), values: { title: "가상 묶음", audio_max_play: 2, add_ids: [ids[1]], remove_ids: [ids[2]] } }))), "1, 2, 4");
  eq(linked(ok200(await W("ba", "bankBundleSave", { id: bid, ver: await bver(), values: { title: "가상 묶음", audio_max_play: 2, add_ids: [], remove_ids: [999999999] } }))), "1, 2, 4", "그사이 지워진 문항은 지나감");
  eq(linked(ok200(await W("ba", "bankBundleSave", { id: bid, ver: await bver(), values: { title: "가상 묶음", audio_max_play: 2, question_ids: [ids[2], ids[3]] } }))), "3, 4", "옛 화면은 전처럼 통째로");
  // 최대 재생 횟수(검수 Rv274 낮음 3): 1~20 만, 0·빈칸은 1 로 저장(응시도 1번으로 셈) · 21·음수·소수는 거절
  for (const [x, want] of [[0, 1], ["", 1], [" 0 ", 1], [null, 1], [20, 20], ["3", 3]] as [unknown, number][]) {
    const r = ok200(await W("ba", "bankBundleSave", { paper_id: pid, client_key: key(), values: { title: "가상 재생", question_ids: [], audio_max_play: x } }), String(x));
    eq((await sql`select audio_max_play from bank.bundles where id = ${r.id ?? r.bundles.at(-1).id}`)[0].audio_max_play, want, `재생 ${JSON.stringify(x)}`);
  }
  for (const x of [21, -1, 1.5, "가"]) no(await W("ba", "bankBundleSave", { paper_id: pid, client_key: key(), values: { title: "가상 재생", question_ids: [], audio_max_play: x } }), 400, String(x));
  await sql`delete from bank.bundles where paper_id = ${pid} and title = '가상 재생'`;
  const v = (id: number) => sql`select ver from bank.questions where id = ${id}`.then((r) => r[0].ver);
  const mv = ok200(await W("ba", "bankQuestionMove", { id: ids[3], ver: await v(ids[3]), to: 1 }));
  eq(mv.questions.map((q: J) => q.title_html), ["가상 4", "가상 1", "가상 2", "가상 3"]);
  eq(mv.bundles[0].linked_nos, "1, 4");
  const del = ok200(await W("ba", "bankQuestionDelete", { id: ids[0], ver: await v(ids[0]) }));
  eq(del.questions.map((q: J) => [q.no, q.title_html]), [[1, "가상 4"], [2, "가상 2"], [3, "가상 3"]]);
  eq(del.bundles[0].linked_nos, "1, 3");
  eq(ok200(await W("ba", "bankQuestionDelete", { id: ids[1], ver: 99 })).conflict, true, "옛 ver");
  const ob = ok200(await W("ba", "bankBundleSave", { paper_id: other, client_key: key(), values: { title: "다른 시험지 묶음" } })).bundles[0].id;
  no(await W("ba", "bankQuestionSave", { paper_id: pid, client_key: key(), values: QV({ bundle_id: ob }) }), 404, "다른 시험지 묶음");
  no(await W("ba", "bankBundleSave", { paper_id: other, client_key: key(), values: { question_ids: [ids[1]] } }), 404, "다른 시험지 문항 묶기");
  for (const [o, m] of [[{ section: "Speaking" }, "영역"], [{ qtype: "객관식" }, "유형"], [{ difficulty: "특상" }, "난이도"], [{ score: 1.3 }, "배점 0.5 단위"], [{ choices: "가,나" }, "보기 배열"]] as [J, string][]) {
    no(await W("ba", "bankQuestionSave", { paper_id: pid, client_key: key(), values: QV(o) }), 400, m);
  }
  ok200(await W("ba", "bankQuestionSave", { paper_id: pid, client_key: key(), values: QV({ score: 1.5 }) }), "0.5 단위는 받음(일부러 다름)");
  // 서식 거름(lib/rich_text.ts): 저장 때 허용 태그(굵게·밑줄 등)만 남고 스크립트·속성은 빠진다 — 질문·지문·보기·묶음 질문·묶음 지문
  const rq = ok200(await W("ba", "bankQuestionSave", { paper_id: pid, client_key: key(), values: QV({
    title_html: "다음 중 <u onclick=\"alert(1)\">밑줄 친</u> 낱말<script>alert(1)</script>", passage_html: "<p><b>가상</b> 지문</p><img src=x onerror=alert(1)>",
    choices: ["<span style=\"text-decoration:underline\">하나</span>", "<a href=\"javascript:alert(1)\">둘</a>", "셋"] }) }));
  const [rs] = await sql`select title_html, passage_html, choices from bank.questions where id = ${rq.id ?? rq.questions.at(-1).id}`;
  eq([rs.title_html, rs.passage_html, rs.choices], ["다음 중 <u>밑줄 친</u> 낱말", "<b>가상</b> 지문", ["<u>하나</u>", "둘", "셋"]], "문항 서식 거름");
  const rb = ok200(await W("ba", "bankBundleSave", { paper_id: pid, client_key: key(), values: { title: "<i>가상</i><svg onload=alert(1)>", body_html: "<u>밑줄</u><style>*{}</style>", question_ids: [] } }));
  eq((await sql`select title, body_html from bank.bundles where id = ${rb.id}`)[0], { title: "<i>가상</i>", body_html: "<u>밑줄</u>" }, "묶음 서식 거름");
  no(await W("ba", "bankQuestionSave", { paper_id: pid, client_key: key(), values: QV({ title_html: "<b>" + "가".repeat(20001) + "</b>" }) }), 400, "거른 뒤 길이 한도");
  await sql`delete from bank.bundles where id = ${rb.id}`;
  const snd = await upload(pid, "audio", "audio/mpeg", new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 1]));
  const aid = ok200(await W("ba", "bankMediaAdd", { paper_id: pid, kind: "audio", path: snd, file_name: "가상 듣기.mp3" })).id;
  no(await W("ba", "bankQuestionSave", { paper_id: pid, client_key: key(), values: QV({ image_media_id: aid }) }), 400, "문항 그림에 소리 파일");
  const bv = (await sql`select ver from bank.bundles where paper_id = ${pid}`)[0].ver;
  ok200(await W("ba", "bankBundleSave", { id: b.bundles[0].id, ver: bv, values: { title: "가상 묶음", audio_media_id: aid } }), "묶음 소리");
  const bd = ok200(await W("ba", "bankBundleDelete", { id: b.bundles[0].id, ver: bv + 1 }));
  eq([bd.bundles.length, bd.questions.filter((q: J) => q.bundle_id).length], [0, 0], "묶음만 풀림");
}});

Deno.test({ name: "파일: 비공개 저장소·서버가 정한 위치만·머리 바이트로 종류 확인·같은 위치 다시 보내기·보기 주소 10분·이 작업공간 파일만", ...opts, fn: async () => {
  const pid = await newPaper();
  no(await W("ba", "bankMediaUploadUrl", { paper_id: pid, kind: "image", mime: "image/svg+xml", size: 10 }), 400, "SVG 거절");
  no(await W("ba", "bankMediaUploadUrl", { paper_id: pid, kind: "image", mime: "image/png", size: 31 * 1024 * 1024 }), 400, "30MB 넘음");
  const path = await upload(pid);
  eq(store.buckets.get("bank-media")?.public, false, "저장소는 비공개");
  no(await W("ba", "bankMediaAdd", { paper_id: pid, kind: "image", path: `yonsei/${pid}/image/../x.png` }), 400, "위치 모양");
  no(await W("ba", "bankMediaAdd", { paper_id: pid + 1000, kind: "image", path }), 404, "다른 시험지 번호");
  const a = ok200(await W("ba", "bankMediaAdd", { paper_id: pid, kind: "image", path, file_name: "가상.png" }));
  const b = ok200(await W("ba", "bankMediaAdd", { paper_id: pid, kind: "image", path, file_name: "가상.png" }));
  eq([b.again, b.id], [true, a.id]);
  const [m] = await sql`select mime, bytes::int as bytes, sha256 from bank.media where id = ${a.id}`;
  eq([m.mime, m.bytes, m.sha256.length], ["image/png", PNG.length, 64]);
  const fake = await upload(pid, "image", "image/png", new TextEncoder().encode("<svg onload=x>가상</svg>"));
  no(await W("ba", "bankMediaAdd", { paper_id: pid, kind: "image", path: fake }), 400, "그림이 아닌 내용");
  const u = ok200(await W("dv", "bankMediaUrl", { ids: [a.id] }), "진단 보기도 주소");
  ok(String(u.urls[a.id]).includes("/object/sign/bank-media/"));
  eq(store.signs.at(-1)?.seconds, 600);
  await sql`insert into bank.media (workspace_id, kind, storage_path, mime, bytes, sha256) values ('weiz', 'image', 'weiz/0/image/1_aaaaaaaaaaaa.png', 'image/png', 1, ${"0".repeat(64)})`;
  const wid = (await sql`select id::int as id from bank.media where workspace_id = 'weiz'`)[0].id;
  no(await W("ba", "bankMediaUrl", { ids: [wid] }), 404, "다른 작업공간 파일");
}});

Deno.test({ name: "설정: 고유명사 기본값 = 원본 7묶음 · 관리만 저장 · 묶음 검사 · 그사이 바뀜", ...opts, fn: async () => {
  const g = ok200(await W("ba", "bankConfigGet"));
  ok(g.ai && ["ai_off", "prompt_missing"].includes(g.ai.code) && g.ai.msg, "AI 도움을 못 쓰는 까닭");
  eq([g.config.ver, g.config.proper_nouns.length, g.config.proper_nouns[2]], [0, 7, ["patrick", "페트릭", "패트릭"]]);
  no(await W("ba", "bankConfigSave", { ver: 0, proper_nouns: [["혼자"]] }), 400, "표기 하나");
  const s = ok200(await W("ba", "bankConfigSave", { ver: 0, proper_nouns: [["Mina", "미나"]], sub_types: { Reading: ["가상 세부"] } }));
  eq([s.config.ver, s.config.proper_nouns, s.config.sub_types], [1, [["Mina", "미나"]], { Reading: ["가상 세부"] }]);
  eq(ok200(await W("ba", "bankConfigSave", { ver: 0, proper_nouns: [] })).conflict, true);
}});

Deno.test({ name: "학급 목록: 학년 꼴 맞춤 · 차례·미달 · 이름 맞바꾸기 · 빼기(표시만)·같은 이름 다시 넣으면 되살림 · 같은 이름 둘 거절 · 지문으로 그사이 바뀜", ...opts, fn: async () => {
  const get = async () => ok200(await W("dv", "diagClasses"));
  const g0 = (await get()).grades.find((g: J) => g.grade === "중2");
  const s1 = ok200(await W("ba", "diagClassesSave", { grade: "중 2학년", stamp: g0?.stamp ?? "0", rows: [{ name: "가상A" }, { name: "가상B" }, { name: "가상미달", is_below: true }] }));
  const g1 = s1.grades.find((g: J) => g.grade === "중2");
  eq(g1.rows.map((r: J) => [r.name, r.sort, r.is_below]), [["가상A", 0, false], ["가상B", 1, false], ["가상미달", 2, true]]);
  const [A, B, D] = g1.rows;
  // 학급마다 그 학년 · 이름으로 남은 진단 응시 수(학년을 통째로 빼기 전 확인 창에 씀)
  const [{ n: tookA }] = await sql`select count(*)::int as n from assess.attempts a join assess.assessments s on s.id = a.assessment_id where s.kind = 'diag' and a.deleted_at is null and a.class_name = '가상A' and replace(replace(coalesce(a.grade_at, ''), '학년', ''), ' ', '') = '중2'`;
  eq(g1.rows.map((r: J) => typeof r.taken), ["number", "number", "number"]);
  eq(A.taken, tookA, "가상A 응시 수");
  const s2 = ok200(await W("ba", "diagClassesSave", { grade: "중2", stamp: g1.stamp, rows: [{ id: B.id, name: "가상A" }, { id: A.id, name: "가상B" }] }));
  const g2 = s2.grades.find((g: J) => g.grade === "중2");
  eq(g2.rows.map((r: J) => [r.id, r.name]), [[B.id, "가상A"], [A.id, "가상B"]], "맞바꾸기 · 미달반 뺌");
  ok(s2.removed.some((r: J) => r.id === D.id), "뺀 학급 목록");
  eq((await sql`select deleted_at is not null as d from assess.diag_classes where id = ${D.id}`)[0].d, true, "지우지 않고 표시만");
  const s3 = ok200(await W("ba", "diagClassesSave", { grade: "중2", stamp: g2.stamp, rows: [...g2.rows.map((r: J) => ({ id: r.id, name: r.name })), { name: "가상미달", is_below: true }] }));
  ok(s3.grades.find((g: J) => g.grade === "중2").rows.some((r: J) => r.id === D.id), "같은 이름은 되살림");
  no(await W("ba", "diagClassesSave", { grade: "중2", stamp: "x", rows: [{ name: "가상Z" }, { name: "가상Z" }] }), 400, "같은 이름 둘");
  eq(ok200(await W("ba", "diagClassesSave", { grade: "중2", stamp: g2.stamp, rows: [] })).conflict, true, "옛 지문");
  // 이름을 고치는데 새 이름에 전에 넣어 둔 평균이 있음: 문제은행 관리만 있는 분께는 학급 이름만(평균 숫자는 진단 편집 권한)
  await sql`insert into assess.diag_class_avg (workspace_id, grade, class_name, total) values (${WS}, '중1', '가상갑', 8), (${WS}, '중1', '가상남은', 3)`;
  const m1 = ok200(await W("ba", "diagClassesSave", { grade: "중1", stamp: "0", rows: [{ name: "가상갑" }] })).grades.find((g: J) => g.grade === "중1");
  eq(ok200(await W("ba", "diagClassesSave", { grade: "중1", stamp: m1.stamp, rows: [{ id: m1.rows[0].id, name: "가상남은" }], avg_seen: "" })).avg_ask, [{ from: "가상갑", to: "가상남은" }]);
  eq(ok200(await W("owner", "diagClassesSave", { grade: "중1", stamp: m1.stamp, rows: [{ id: m1.rows[0].id, name: "가상남은" }], avg_seen: "" })).avg_ask[0].kept.total, 3);
}});

// ---- 같은 순간 저장 ----
const R = 3;
const oneConflict = (rs: Res[]) => eq(rs.filter((r) => r.json.conflict).length, 1, JSON.stringify(rs.map((r) => r.json.conflict ?? r.status)));
const pver = (id: number) => sql`select ver from bank.papers where id = ${id}`.then((r) => r[0].ver as number);

Deno.test({ name: "경합: 시험지 고치기 둘 · 같은 열쇠 만들기 둘 · 복사 둘(같은 열쇠) · 삭제 둘 · 되살리기 둘 · 비우기 둘", ...opts, fn: async () => {
  await race(["bankPaperSave"], {
    rounds: R, setup: async () => { const id = await newPaper(); return { id, ver: await pver(id) }; }, statuses: [200, 200],
    calls: same(2, (s: J, i) => W(i ? "ba2" : "ba", "bankPaperSave", { id: s.id, ver: s.ver, values: { name: `가상 경합 ${s.id}-${i}` } })),
    check: async (rs, s) => { oneConflict(rs); eq(await pver(s.id), s.ver + 1); },
  });
  await race(["bankPaperSave"], {
    rounds: R, setup: () => ({ ck: key(), name: `가상 경합 만들기 ${n++}` }), statuses: [200, 200],
    calls: same(2, (s: J) => W("ba", "bankPaperSave", { client_key: s.ck, values: { name: s.name } })),
    check: async (rs, s) => { eq(rs[0].json.id, rs[1].json.id); eq((await sql`select count(*)::int as n from bank.papers where name = ${s.name}`)[0].n, 1); },
  });
  await race(["bankPaperCopy"], {
    rounds: R, setup: async () => { const id = await newPaper(); await addQ(id); return { id, ck: key() }; }, statuses: [200, 200],
    calls: same(2, (s: J) => W("ba", "bankPaperCopy", { id: s.id, ck: s.ck, client_key: s.ck })),
    check: async (rs) => { eq(rs[0].json.id, rs[1].json.id); eq((await sql`select count(*)::int as n from bank.questions where paper_id = ${rs[0].json.id}`)[0].n, 1); },
  });
  // 복사 × 원본 편집(검수 Rv269 M1): 복사하는 동안 원본에서 순서 바꾸기·새 묶음 저장이 끼어도 5xx 없이, 복사본은 번호 1~12 빈틈 없음 · 문항 수 같음 · 묶음은 복사본 것만
  //   순서 바꾸기 둘이 복사 도중에 차례로 끝나게(복사는 문항마다 한 줄씩 베낀다 — 문항 12개로 틈을 넓힘). 잠금을 빼면 복사본 번호 겹침(거래 끝 5xx)·빈틈으로 걸림
  await race(["bankPaperCopy", "bankQuestionMove", "bankBundleSave"], {
    rounds: 6, warm: () => W("bv", "bankPapers"), setup: async () => { const id = await newPaper(); const ids = []; for (let i = 0; i < 12; i++) ids.push((await addQ(id)).id); return { id, ids, ck: key() }; }, statuses: [200, 200, 200, 200],
    calls: [(s: J) => W("ba", "bankPaperCopy", { id: s.id, client_key: s.ck }), (s: J) => W("ba2", "bankQuestionMove", { id: s.ids[11], ver: 1, to: 1 }),
      (s: J) => W("ba2", "bankQuestionMove", { id: s.ids[8], ver: 1, to: 2 }),
      (s: J) => W("ba2", "bankBundleSave", { paper_id: s.id, client_key: key(), values: { title: "가상 묶음", question_ids: [s.ids[9], s.ids[10]] } })],
    check: async (rs) => {
      const cp = rs[0].json.id as number;
      eq(await nos(cp), Array.from({ length: 12 }, (_, i) => i + 1));
      const bad = await sql`select q.id from bank.questions q left join bank.bundles b on b.id = q.bundle_id where q.paper_id = ${cp} and q.bundle_id is not null and b.paper_id <> ${cp}`;
      eq(bad.length, 0);
      for (const b of await sql`select id, linked_nos from bank.bundles where paper_id = ${cp}`) eq(b.linked_nos, (await sql`select coalesce(string_agg(no::text, ', ' order by no), '') as t from bank.questions where bundle_id = ${b.id}`)[0].t);
    },
  });
  await race(["bankPaperDelete"], {
    rounds: R, setup: async () => { const id = await newPaper(); return { id, ver: await pver(id) }; }, ok: [1, 2],
    calls: same(2, (s: J, i) => W(i ? "ba2" : "ba", "bankPaperDelete", { id: s.id, ver: s.ver })),
    check: async (rs, s) => { eq(rs.filter((r) => r.status === 200 && !r.json.conflict).length, 1); eq(await pver(s.id), s.ver + 1); },
  });
  await race(["bankPaperRestore"], {
    rounds: R, setup: async () => { const id = await newPaper(); ok200(await W("ba", "bankPaperDelete", { id, ver: await pver(id) })); return { id }; }, statuses: [200, 200],
    calls: same(2, (s: J, i) => W(i ? "ba2" : "ba", "bankPaperRestore", { id: s.id })),
    check: async (rs, s) => { eq(rs.filter((r) => r.json.same).length, 1); eq((await sql`select deleted_at from bank.papers where id = ${s.id}`)[0].deleted_at, null); },
  });
  await race(["bankPaperClear"], {
    rounds: R, setup: async () => { const id = await newPaper(); await addQ(id); await addQ(id); return { id, ver: await pver(id) }; }, statuses: [200, 200],
    calls: same(2, (s: J, i) => W(i ? "ba2" : "ba", "bankPaperClear", { id: s.id, ver: s.ver })),
    check: async (rs, s) => { oneConflict(rs); eq(await nos(s.id), []); },
  });
}});

Deno.test({ name: "경합: 문항 만들기 셋(다른 열쇠) → 번호 1~3 · 삭제 × 순서 바꾸기 → 번호 빈틈 없음 · 묶음 둘이 같은 문항 → 한 묶음에만 · 묶음 삭제 둘", ...opts, fn: async () => {
  await race(["bankQuestionSave"], {
    rounds: R, setup: async () => await newPaper(), statuses: [200, 200, 200],
    calls: same(3, (pid: number, i) => W(i % 2 ? "ba2" : "ba", "bankQuestionSave", { paper_id: pid, client_key: key(), values: QV({ title_html: `가상 ${i}` }) })),
    check: async (_rs, pid) => eq(await nos(pid), [1, 2, 3]),
  });
  await race(["bankQuestionDelete", "bankQuestionMove"], {
    rounds: R, setup: async () => { const pid = await newPaper(); const ids = []; for (let i = 0; i < 4; i++) ids.push((await addQ(pid)).id); return { pid, ids }; }, ok: 2,
    calls: [(s: J) => W("ba", "bankQuestionDelete", { id: s.ids[1], ver: 1 }), (s: J) => W("ba2", "bankQuestionMove", { id: s.ids[3], ver: 1, to: 1 })],
    check: async (_rs, s) => eq(await nos(s.pid), [1, 2, 3]),
  });
  await race(["bankBundleSave"], {
    rounds: R, setup: async () => { const pid = await newPaper(); const a = (await addQ(pid)).id, b = (await addQ(pid)).id; return { pid, a, b }; }, statuses: [200, 200],
    calls: same(2, (s: J, i) => W(i ? "ba2" : "ba", "bankBundleSave", { paper_id: s.pid, client_key: key(), values: { title: `가상 묶음 ${i}`, question_ids: i ? [s.b, s.a] : [s.a] } })),
    check: async (_rs, s) => {
      const qs = await sql`select bundle_id from bank.questions where paper_id = ${s.pid} and id = ${s.a}`;
      eq(qs.length, 1);
      const bs = await sql`select id, linked_nos from bank.bundles where paper_id = ${s.pid} order by id`;
      for (const b of bs) eq(b.linked_nos, (await sql`select coalesce(string_agg(no::text, ', ' order by no), '') as t from bank.questions where bundle_id = ${b.id}`)[0].t);
    },
  });
  await race(["bankBundleDelete"], {
    rounds: R, setup: async () => { const pid = await newPaper(); const q = (await addQ(pid)).id; const b = ok200(await W("ba", "bankBundleSave", { paper_id: pid, client_key: key(), values: { question_ids: [q] } })).id; return { pid, b }; },
    ok: [1, 2], calls: same(2, (s: J, i) => W(i ? "ba2" : "ba", "bankBundleDelete", { id: s.b, ver: 1 })),
    check: async (rs, s) => { eq(rs.filter((r) => r.status === 200 && !r.json.conflict).length, 1); eq((await sql`select count(*)::int as n from bank.bundles where paper_id = ${s.pid}`)[0].n, 0); },
  });
}});

Deno.test({ name: "경합: 같은 파일 등록 둘 → 한 줄 · 설정 저장 둘 → 하나만 · 학급 목록 저장 둘(같은 지문) → 하나만", ...opts, fn: async () => {
  await race(["bankMediaAdd"], {
    rounds: R, setup: async () => { const pid = await newPaper(); return { pid, path: await upload(pid) }; }, statuses: [200, 200],
    calls: same(2, (s: J) => W("ba", "bankMediaAdd", { paper_id: s.pid, kind: "image", path: s.path })),
    check: async (rs, s) => { eq(rs[0].json.id, rs[1].json.id); eq((await sql`select count(*)::int as n from bank.media where storage_path = ${s.path}`)[0].n, 1); },
  });
  await race(["bankConfigSave"], {
    rounds: R, setup: async () => (await sql`select ver from bank.settings where workspace_id = ${WS}`)[0]?.ver ?? 0, statuses: [200, 200],
    calls: same(2, (ver: number, i) => W(i ? "ba2" : "ba", "bankConfigSave", { ver, proper_nouns: [[`가상${ver}-${i}`, `kasang${i}`]] })),
    check: async (rs, ver) => { oneConflict(rs); eq((await sql`select ver from bank.settings where workspace_id = ${WS}`)[0].ver, ver + 1); },
  });
  await race(["diagClassesSave"], {
    rounds: R, setup: async (i) => ({ grade: `초${i + 1}`, stamp: "0" }), statuses: [200, 200],
    calls: same(2, (s: J, i) => W(i ? "ba2" : "ba", "diagClassesSave", { grade: s.grade, stamp: s.stamp, rows: [{ name: `가상반${i}` }] })),
    check: async (rs, s) => { oneConflict(rs); eq((await sql`select count(*)::int as n from assess.diag_classes where grade = ${s.grade} and deleted_at is null`)[0].n, 1); },
  });
  await sql.end(); jwks.shutdown(); await store.close();
}});
