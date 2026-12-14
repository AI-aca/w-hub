// [홈페이지로 보내기] 공용 부품 단위 시험(항목 99 1차): DB 없이 lib/homepage_push.ts 만 가짜 수신 서버(fake_homepage.ts)로 시험한다.
//   ① 정상 전송·서명·멱등 ② 센터 코드 ③ 개인정보 3종 ④ 동의·크기·머리 바이트 ⑤ 설정 없음 503·비밀값 안 보임 ⑥ 502 뒤 같은 키로 다시 보내기 · 시간 넘김 504 · 기록 칸.
//   센터 이름은 모두 가명(달빛·물빛·별빛). 실행: cd tests/server && deno test -A homepage_push_lib_test.ts
import { deepStrictEqual as assertEquals, ok as assert, rejects as assertRejects, throws as assertThrows } from "node:assert";
import {
  assertNoPii, buildAnalysisPayload, buildHonorsListPayload, buildHonorsPayload, type HomepageConfig, IMAGE_MAX, loadHomepageConfig, postToHomepage, PushFail,
  resolveCenterCode, safeHttpUrl, signHomepageRequest, validateHonorsImage, writePushAudit,
} from "../../supabase/functions/api/lib/homepage_push.ts";
import { maskName } from "../../supabase/functions/api/lib/naesin_calc.ts";
import { Fail } from "../../supabase/functions/api/lib/util.ts";
import type { Tx } from "../../supabase/functions/api/lib/db.ts";
import { blankQ, type Question } from "../../supabase/functions/api/lib/paper_calc.ts";
import { serveHomepage } from "./fake_homepage.ts";

import { testPort } from "../local/ports.mjs";
const PORT = testPort("WHUB_TEST_HOMEPAGE_PORT", 8096);
const SECRET = "test-secret-0123456789abcdef0123456789abcdef";
const failOf = (fn: () => unknown): Fail => { try { fn(); } catch (e) { if (e instanceof Fail) return e; throw e; } throw new Error("실패하지 않음"); };
async function failOfAsync(p: Promise<unknown>): Promise<Fail> { try { await p; } catch (e) { if (e instanceof Fail) return e; throw e; } throw new Error("실패하지 않음"); }
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const WEBP = new Uint8Array([...new TextEncoder().encode("RIFF"), 8, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 ")]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

function q(p: Partial<Question>): Question { return { ...blankQ(), ...p }; }
const QS = [
  q({ no: "1", form: "객관식", unit: "[중2] 일차함수 (22개정)", difficulty: "상", note: "내부 비고 A", content: "문항 원문 A" }),
  q({ no: "2", form: "객관식", unit: "일차함수", difficulty: "중", note: "내부 비고 B" }),
  q({ no: "3", form: "서술형", unit: "연립방정식", difficulty: "최상" }),
  q({ no: "4", form: "서술형", unit: "", difficulty: "" }),
];
const PAPER = { id: 41, ver: 3, school_year: 2026, subject: "수학", grade: 2, semester: 1, period: "중간", comment: "총평 첫 줄입니다.\n둘째 줄", memo: "내부 메모 비밀", author: "작성 교사 가명" };
const codes = (k: string) => (k === "difficulty" ? ["최상", "상", "중", "하"] : []);
const analysisIn = (over: Partial<typeof PAPER> = {}) => ({
  ws: "ws_a", centerCode: "songdo" as const, paper: { ...PAPER, ...over }, school: { name: "가람중", level: "중" }, layout: "basic", questions: QS, codes,
});
const honorsIn = (over: Record<string, unknown> = {}) => ({
  ws: "ws_a", centerCode: "cheongna" as const, year: 2026, semester: 1, period: "기말", subject: "과학", school_name: "센터 전체", grade: "전체",
  caption: "2026학년도 1학기 기말고사 과학 우수자", consent_checked: true, image: { mime: "image/png", data_base64: b64(PNG) }, ...over,
});

Deno.test("① 정상 전송: 서명·멱등 키·허용 칸만·같은 키는 deduplicated", async () => {
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {} };
    const p = await buildAnalysisPayload(analysisIn());
    assert(p.idempotency_key.startsWith("whub:analysis:ws_a:songdo:41:v3:"));
    assertEquals(p.analysis.total_questions, 4);
    assertEquals(p.analysis.unit_weights, [{ unit: "일차함수", weight: 50, note: "2문항" }, { unit: "연립방정식", weight: 25, note: "1문항" }]);
    assert(p.analysis.unit_weights.every((x) => !("ratio" in x)), "옛 키 ratio 없음");
    assertEquals(p.analysis.form_dist.map((x) => [x.form, x.count]), [["객관식", 2], ["서술형", 2]]);
    assertEquals(p.analysis.difficulty_dist.map((x) => x.level), ["최상", "상", "중"]);
    assertEquals(p.summary, "총평 첫 줄입니다.");
    assertEquals([p.grade, p.semester, p.exam_name], ["중2", "1학기", "중간고사"]);
    const raw = JSON.stringify(p);
    for (const bad of ["내부 메모", "작성 교사", "내부 비고", "문항 원문", "memo", "author", "\"content\"", "\"note\":\"내부"]) assert(!raw.includes(bad), bad);
    const r1 = await postToHomepage(cfg, p);
    assertEquals([r1.ok, r1.deduplicated, r1.http_status], [true, false, 200]);
    const got = fake.received[0];
    assertEquals(got.headers["x-idempotency-key"], p.idempotency_key);
    assertEquals(got.headers["x-whub-signature"], await signHomepageRequest(SECRET, got.headers["x-whub-timestamp"], raw));
    const r2 = await postToHomepage(cfg, await buildAnalysisPayload(analysisIn()));
    assertEquals([r2.deduplicated, r2.post_id], [true, r1.post_id]);
    const r3 = await postToHomepage(cfg, await buildAnalysisPayload(analysisIn({ ver: 4 })));
    assertEquals(r3.deduplicated, false);
    // 우수자 그림도 같은 길로
    const h = await buildHonorsPayload(honorsIn());
    assert(/^whub:honors:ws_a:cheongna:2026:1:final:science:[0-9a-f]{16}$/.test(h.idempotency_key));
    assertEquals((await postToHomepage(cfg, h)).deduplicated, false);
    assertEquals((await postToHomepage(cfg, await buildHonorsPayload(honorsIn()))).deduplicated, true);
    assertEquals((await postToHomepage(cfg, await buildHonorsPayload(honorsIn({ caption: "다른 설명" })))).deduplicated, false);
    // 비밀값이 틀리면 받는 쪽이 거절 → 502
    const bad = await failOfAsync(postToHomepage({ ...cfg, secret: "wrong" }, p));
    assertEquals([bad.status, bad.code], [502, "homepage_rejected"]);
    assert(bad.message.includes("(bad_signature)"), bad.message);
  } finally { await fake.close(); }
});

Deno.test("② 센터 코드: 번호 · 이름 · 옛 이름 · 괄호 꼴 · 못 찾으면 400", () => {
  const map = { "7": "songdo", "달빛": "cheongna", "별빛": "baegot", "물 빛": "gimpo", "은빛": "nowhere" };
  assertEquals(resolveCenterCode({ id: 7, name: "아무 이름" }, map), "songdo");
  assertEquals(resolveCenterCode({ id: 1, name: "달빛" }, map), "cheongna");
  assertEquals(resolveCenterCode({ id: 1, name: "달 빛" }, map), "cheongna");
  assertEquals(resolveCenterCode({ id: 1, name: "새이름(별빛)" }, map), "baegot");
  assertEquals(resolveCenterCode({ id: 1, name: "별빛(새이름)" }, map), "baegot");
  assertEquals(resolveCenterCode({ id: 1, name: "새이름", aliases: ["물빛"] }, map), "gimpo");
  assertEquals(resolveCenterCode({ id: 1, name: "새이름", aliases: ["옛(물빛)"] }, map), "gimpo");
  assertEquals(resolveCenterCode({ id: 1, name: "빛(물)" }, { "물빛": "sanbon" }), "sanbon");
  for (const c of [{ id: 2, name: "모름" }, { id: 3, name: "은빛" }]) {
    const f = failOf(() => resolveCenterCode(c, map));
    assertEquals([f.status, f.code], [400, "center_unmapped"]);
  }
});

Deno.test("③ 개인정보 3종(전화·이메일·주민번호)은 400 pii_detected, 그림 자료 칸은 보지 않음", async () => {
  for (const s of ["연락 010-1111-2222", "문의 +82 10 0000 1234", "메일 someone@example.com", "번호 000101-3000000"]) {
    const f = failOf(() => assertNoPii({ title: "제목", analysis: { overview: s } }));
    assertEquals([f.status, f.code], [400, "pii_detected"]);
    assert(!f.message.includes(s.split(" ")[1]), "찾은 값이 오류 글에 나오지 않음");
  }
  assertNoPii({ title: "2026학년도 1학기", analysis: { overview: "총 25문항, 상위 난이도 32%" }, image: { data_base64: "010111122220" } });
  const f = await failOfAsync(buildAnalysisPayload(analysisIn({ comment: "문의는 010-1111-2222 로" })));
  assertEquals(f.code, "pii_detected");
  const g = await failOfAsync(buildHonorsPayload(honorsIn({ caption: "someone@example.com" })));
  assertEquals(g.code, "pii_detected");
});

Deno.test("④ 우수자 그림: 동의 없음·형식·크기·머리 바이트 400", () => {
  const ok = { mime: "image/png", data_base64: b64(PNG) };
  for (const c of [false, "true", 1, undefined]) assertEquals(failOf(() => validateHonorsImage(ok, c)).code, "consent_required");
  assertEquals(validateHonorsImage({ mime: "image/webp", data_base64: b64(WEBP) }, true).mime, "image/webp");
  assertEquals(validateHonorsImage({ mime: "image/jpeg", data_base64: b64(JPEG) }, true).bytes.length, JPEG.length);
  assertEquals(failOf(() => validateHonorsImage({ mime: "image/gif", data_base64: b64(PNG) }, true)).code, "bad_image");
  assertEquals(failOf(() => validateHonorsImage({ mime: "image/webp", data_base64: b64(PNG) }, true)).code, "bad_image");
  assertEquals(failOf(() => validateHonorsImage({ mime: "image/png", data_base64: b64(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])) }, true)).code, "bad_image");
  assertEquals(failOf(() => validateHonorsImage({ mime: "image/png", data_base64: "@@@@" }, true)).code, "bad_image");
  assertEquals(failOf(() => validateHonorsImage({ mime: "image/png", data_base64: "" }, true)).code, "bad_image");
  const big = new Uint8Array(IMAGE_MAX + 3); big.set(PNG);
  let s = ""; for (let i = 0; i < big.length; i += 8190) s += b64(big.subarray(i, i + 8190));
  const f = failOf(() => validateHonorsImage({ mime: "image/png", data_base64: s }, true));
  assertEquals([f.status, f.code], [400, "image_too_big"]);
  const edge = new Uint8Array(IMAGE_MAX); edge.set(PNG);
  let e = ""; for (let i = 0; i < edge.length; i += 8190) e += b64(edge.subarray(i, i + 8190));
  assertEquals(validateHonorsImage({ mime: "image/png", data_base64: e }, true).bytes.length, IMAGE_MAX);
});

Deno.test("⑤ 설정 없음·모양 틀림은 503 not_configured, 글에 주소·비밀값이 나오지 않음", () => {
  const URL_ = "https://ingest.example.test/functions/v1/whub-ingest";
  const full: Record<string, string> = { WHUB_HOMEPAGE_INGEST_URL: URL_, WHUB_HOMEPAGE_INGEST_SECRET: SECRET, WHUB_HOMEPAGE_CENTER_MAP: '{"7":"songdo","달빛":"cheongna"}' };
  const cfg = loadHomepageConfig((k) => full[k]);
  assertEquals(cfg.centerMap, { "7": "songdo", "달빛": "cheongna" });
  const cases: Record<string, string>[] = [
    { ...full, WHUB_HOMEPAGE_INGEST_URL: "" }, { ...full, WHUB_HOMEPAGE_INGEST_SECRET: "" }, { ...full, WHUB_HOMEPAGE_CENTER_MAP: "" },
    { ...full, WHUB_HOMEPAGE_CENTER_MAP: "not json" }, { ...full, WHUB_HOMEPAGE_CENTER_MAP: '{"7":"elsewhere"}' }, { ...full, WHUB_HOMEPAGE_INGEST_URL: "ftp://x" },
  ];
  for (const env of cases) {
    const f = failOf(() => loadHomepageConfig((k) => env[k]));
    assertEquals([f.status, f.code], [503, "not_configured"]);
    for (const v of [URL_, SECRET, "ingest.example", "elsewhere"]) assert(!f.message.includes(v));
  }
  assertThrows(() => loadHomepageConfig(() => undefined), (e: unknown) => e instanceof Fail);
});

Deno.test("⑥ 502 실패 뒤 같은 멱등 키로 다시 보내면 성공 · 지연은 504 · 기록 칸", async () => {
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {}, timeoutMs: 300 };
    const p = await buildAnalysisPayload(analysisIn());
    fake.nextFail = { status: 500, code: "server_error" };
    const f = await failOfAsync(postToHomepage(cfg, p));
    assert(f instanceof PushFail);
    assertEquals([f.status, f.code, f.httpStatus], [502, "homepage_rejected", 500]);
    assert(!f.message.includes(fake.url) && !f.message.includes(SECRET));
    const again = await buildAnalysisPayload(analysisIn());
    assertEquals(again.idempotency_key, p.idempotency_key);
    const ok = await postToHomepage(cfg, again);
    assertEquals([ok.ok, ok.deduplicated], [true, false]);
    assertEquals(fake.received.filter((r) => r.key === p.idempotency_key).length, 2);
    fake.nextFail = { delayMs: 2000 };
    const t = await failOfAsync(postToHomepage(cfg, p));
    assertEquals([t.status, t.code], [504, "homepage_timeout"]);
    // 기록: 그림 자료·비밀값·설명이 들어가지 않음
    const rows: unknown[][] = [];
    const tx = Object.assign((_s: TemplateStringsArray, ...v: unknown[]) => { rows.push(v); return Promise.resolve([]); }, { json: (x: unknown) => x }) as unknown as Tx;
    const h = await buildHonorsPayload(honorsIn());
    await writePushAudit(tx, "teacher@example.com", "ws_a", "scores_naesin", 3, h, await postToHomepage(cfg, h));
    await writePushAudit(tx, "teacher@example.com", "ws_a", "analysis", 3, p, f);
    const [okRow, badRow] = rows.map((r) => ({ action: r[3], detail: r[4] as Record<string, unknown> }));
    assertEquals(okRow.action, "홈페이지 우수자 이미지 전송");
    assertEquals([okRow.detail.ok, okRow.detail.center_code, okRow.detail.center_id, okRow.detail.error_code], [true, "cheongna", 3, null]);
    assertEquals([badRow.detail.ok, badRow.detail.http_status, badRow.detail.error_code], [false, 500, "homepage_rejected"]);
    const all = JSON.stringify(rows);
    for (const bad of [b64(PNG), SECRET, "data_base64", "caption", h.caption, fake.url]) assert(!all.includes(bad), bad);
  } finally { await fake.close(); }
});

Deno.test("수학·과학 밖 과목·문항 없음은 400", async () => {
  assertEquals((await failOfAsync(buildAnalysisPayload(analysisIn({ subject: "영어" })))).code, "subject_unsupported");
  await assertRejects(() => buildAnalysisPayload({ ...analysisIn(), questions: [] }), (e: unknown) => e instanceof Fail && /문항이 없습니다/.test(e.message));
});

// ---- PR #114 검수 고침(M-1~M-3, L-1~L-4) ----
Deno.test("M-1 물려받은 키(toString·constructor)·참거짓·배열 학기/학년도는 400", async () => {
  for (const over of [{ period: "toString" }, { period: "constructor" }, { subject: "toString" }, { subject: "constructor" }, { subject: "__proto__" }]) {
    const f = await failOfAsync(buildHonorsPayload(honorsIn(over)));
    assertEquals(f.status, 400, JSON.stringify(over));
  }
  assertEquals((await failOfAsync(buildHonorsPayload(honorsIn({ subject: "toString" })))).code, "subject_unsupported");
  for (const over of [{ semester: true }, { semester: [1] }, { semester: "1.0" }, { year: true }, { year: [2026] }, { year: "" }, { year: 2101 }]) {
    const f = await failOfAsync(buildHonorsPayload(honorsIn(over)));
    assertEquals([f.status, f.code], [400, "bad_request"], JSON.stringify(over));
  }
  assertEquals((await buildHonorsPayload(honorsIn({ year: "2026", semester: "2" }))).semester, "2학기");
});

Deno.test("M-2 검토 주소는 http·https 만(javascript:·data: 는 null)", async () => {
  for (const u of ["javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,x", "not a url", "", null, 5]) assertEquals(safeHttpUrl(u), null, String(u));
  assertEquals(safeHttpUrl("https://example.com/review/1"), "https://example.com/review/1");
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {} };
    fake.nextFail = { reviewUrl: "javascript:alert(1)" };
    const r = await postToHomepage(cfg, await buildAnalysisPayload(analysisIn()));
    assertEquals([r.ok, r.review_url], [true, null]);
  } finally { await fake.close(); }
});

Deno.test("M-3 멱등 키의 해시가 전화번호 꼴이어도 막지 않음(사람이 넣은 칸은 그대로 막음)", () => {
  assertNoPii({ idempotency_key: "whub:analysis:ws_a:songdo:41:v3:01011112222abcde", title: "제목" });
  assertNoPii({ idempotency_key: "whub:honors:ws_a:songdo:2026:1:mid:math:0101111222200", image: { data_base64: "010111122220" } });
  assertEquals(failOf(() => assertNoPii({ idempotency_key: "x", analysis: { idempotency_key: "010-1111-2222" } })).code, "pii_detected");
  assertEquals(failOf(() => assertNoPii({ idempotency_key: "x", caption: "010-1111-2222" })).code, "pii_detected");
});

Deno.test("L-1 총평 첫 줄은 CRLF 도 끊고, L-4 과목 거절 글은 공통 표현", async () => {
  assertEquals((await buildAnalysisPayload(analysisIn({ comment: "첫 줄\r\n둘째 줄" }))).summary, "첫 줄");
  assertEquals((await failOfAsync(buildAnalysisPayload(analysisIn({ subject: "영어" })))).message, "홈페이지에는 수학·과학만 보낼 수 있습니다.");
});

Deno.test("L-2 되돌려 보내기(307)는 따라가지 않음 · L-3 본문을 받다 시간이 넘어도 504", async () => {
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {}, timeoutMs: 300 };
    const p = await buildAnalysisPayload(analysisIn());
    fake.nextFail = { redirect: true };
    const f = await failOfAsync(postToHomepage(cfg, p));
    assertEquals([f.status, f.code], [502, "homepage_unreachable"]);
    assertEquals(fake.received.length, 1, "다시 보내지 않음");
    fake.nextFail = { bodyDelayMs: 2000 };
    const t = await failOfAsync(postToHomepage(cfg, p));
    assertEquals([t.status, t.code], [504, "homepage_timeout"]);
    assert(t instanceof PushFail && t.httpStatus === 200);
  } finally { await fake.close(); }
});

// ---- 실연동 확인 3건(2026-12-14): weight 키 · 숫자 post_id + idempotent · 422 guard_blocked 안내 ----
Deno.test("실연동 ① unit_weights 는 weight 키(0~100 숫자) — 받는 쪽이 weight 없으면 400", async () => {
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {} };
    const p = await buildAnalysisPayload(analysisIn());
    for (const x of p.analysis.unit_weights) assert(typeof x.weight === "number" && x.weight >= 0 && x.weight <= 100, JSON.stringify(x));
    const sent = await postToHomepage(cfg, p);
    assertEquals(sent.ok, true);
    assertEquals((fake.received.at(-1)!.body.analysis as { unit_weights: unknown }).unit_weights, p.analysis.unit_weights);
    // 옛 키(ratio)로 보내면 받는 쪽이 거절 → 502 · 안내에 받는 쪽 error 코드
    const old = { ...p, analysis: { ...p.analysis, unit_weights: p.analysis.unit_weights.map(({ unit, weight, note }) => ({ unit, ratio: weight, note })) } };
    const f = await failOfAsync(postToHomepage(cfg, old as unknown as typeof p));
    assert(f instanceof PushFail);
    assertEquals([f.status, f.code, f.httpStatus], [502, "homepage_rejected", 400]);
    assert(f.message.includes("(invalid_payload)"), f.message);
  } finally { await fake.close(); }
});

Deno.test("실연동 ② post_id 숫자(9)·글자 모두 글자로, idempotent·deduplicated 모두 '이미 보냄'", async () => {
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {} };
    const p = await buildAnalysisPayload(analysisIn());
    const r1 = await postToHomepage(cfg, p);
    assertEquals([r1.post_id, r1.deduplicated], ["1", false]);
    const r2 = await postToHomepage(cfg, p);
    assertEquals([r2.post_id, r2.deduplicated], ["1", true], "idempotent: true");
    fake.nextFail = { legacy: true };
    const r3 = await postToHomepage(cfg, p);
    assertEquals([r3.post_id, r3.deduplicated], ["1", true], "옛 꼴 deduplicated: true");
    fake.nextFail = { legacy: true };
    const r4 = await postToHomepage(cfg, await buildAnalysisPayload(analysisIn({ ver: 9 })));
    assertEquals([r4.post_id, r4.deduplicated], ["2", false]);
    // 실제 응답 예시를 그대로 흉내: 숫자 9 · idempotent false · status · warnings
    const raw = JSON.stringify({ ok: true, idempotent: false, post_id: 9, status: "pending", warnings: { name_suspect_count: 2, tone_warn_count: 1 } });
    const real = await withFetch(() => new Response(raw, { status: 200, headers: { "content-type": "application/json" } }), () => postToHomepage(cfg, p));
    assertEquals([real.post_id, real.deduplicated, real.review_url], ["9", false, null]);
    for (const bad of [Number.NaN, Infinity, { x: 1 }, true, ""]) {
      const r = await withFetch(() => Response.json({ ok: true, post_id: bad, idempotent: "true" }), () => postToHomepage(cfg, p));
      assertEquals([r.post_id, r.deduplicated], [null, false], String(bad));
    }
  } finally { await fake.close(); }
});

Deno.test("실연동 ③ 422 guard_blocked: 걸린 칸·규칙을 안내(정해진 꼴만), 자유 글·비밀값은 넣지 않음", async () => {
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {} };
    const p = await buildAnalysisPayload(analysisIn());
    fake.nextFail = { guard: [{ field: "body", rule: "exaggeration" }] };
    const f = await failOfAsync(postToHomepage(cfg, p));
    assert(f instanceof PushFail);
    assertEquals([f.status, f.code, f.httpStatus], [502, "homepage_rejected", 422]);
    assertEquals(f.message, "홈페이지 검사에 걸려 받지 않았습니다 (guard_blocked). 걸린 칸(규칙): body(exaggeration). 해당 내용을 고친 뒤 다시 보내 주세요.");
    // 꼴이 틀린 값(대문자·공백·긴 글·주소·비밀값·숫자 아닌 것)은 빼고, 같은 것은 한 번만
    fake.nextFail = { guard: [
      { field: "title", rule: "name_suspect" }, { field: "title", rule: "name_suspect" }, { field: "summary", rule: "Bad Rule" },
      { field: "x".repeat(41), rule: "r" }, { field: SECRET, rule: "a" }, { field: "https://evil.example", rule: "b" }, { field: 5, rule: "c" },
      { field: "caption", rule: null }, null as unknown as { field: unknown; rule: unknown },
    ] };
    const g = await failOfAsync(postToHomepage(cfg, p));
    assertEquals(g.message, "홈페이지 검사에 걸려 받지 않았습니다 (guard_blocked). 걸린 칸(규칙): title(name_suspect), summary, caption. 해당 내용을 고친 뒤 다시 보내 주세요.");
    for (const bad of [SECRET, "evil", "Bad Rule", "x".repeat(41), fake.url]) assert(!g.message.includes(bad), bad);
    // blocks 가 없어도 guard_blocked 면 고쳐 보내라는 안내 · 받는 쪽 error 가 꼴이 틀리면 코드 없이
    fake.nextFail = { guard: [] };
    assertEquals((await failOfAsync(postToHomepage(cfg, p))).message, "홈페이지 검사에 걸려 받지 않았습니다 (guard_blocked). 해당 내용을 고친 뒤 다시 보내 주세요.");
    fake.nextFail = { status: 500, code: "Server Error <b>" };
    assertEquals((await failOfAsync(postToHomepage(cfg, p))).message, "홈페이지가 받지 않았습니다. 잠시 뒤 다시 시도해 주세요.");
    // 막힌 뒤 같은 멱등 키로 다시 보내면 정상
    const again = await postToHomepage(cfg, p);
    assertEquals([again.ok, again.deduplicated], [true, false]);
  } finally { await fake.close(); }
});

/** fetch 를 잠시 바꿔 실제 응답 꼴을 그대로 돌려준다(가짜 서버를 거치지 않는 응답 해석 시험용) */
async function withFetch<T>(res: () => Response, fn: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(res());
  try { return await fn(); } finally { globalThis.fetch = orig; }
}

// ---- 우수자 명단(exam_honors_list, 2026-12-14 확정 규격) ----
const lr = (name: string, school: string, grade: string, score: number) => ({ name: maskName(name), school, grade, score });
const listIn = (over: Record<string, unknown> = {}) => ({
  ws: "ws_a", centerCode: "gimpo" as const, year: 2026, semester: 2, period: "중간", subject: "수학", criteria: "90점 이상", caption: "축하합니다", consent_checked: true,
  groups: [
    { label: "중1", rows: [lr("가나다", "별빛중", "중1", 92), lr("라마", "달빛중", "중1", 100), lr("바사아", "달빛중", "중1", 92)] },
    { label: "중2", rows: [lr("자차카타", "별빛중", "중2", 95.5)] },
    { label: "중3", rows: [lr("하가", "별빛중", "중3", 90)] },
    { label: "고등", rows: [lr("John", "물빛고", "고2", 98)] },
  ], ...over,
});

Deno.test("명단 ① 정상: 규격 칸·O 가림·줄 순서(점수↓ → 학교 → 이름)·학교/학년 표기·ASCII 멱등 키·가짜 수신 통과", async () => {
  const p = await buildHonorsListPayload(listIn());
  assertEquals([p.kind, p.center_id, p.school_name, p.grade, p.year, p.semester, p.exam_name, p.subject, p.criteria, p.consent_checked, p.caption],
    ["exam_honors_list", "gimpo", "센터 전체", "전체", 2026, "2학기", "중간고사", "수학", "90점 이상", true, "축하합니다"]);
  assertEquals(p.title, "2026학년도 2학기 중간고사 수학 내신 우수자 (90점 이상)");
  assertEquals(p.groups.map((g) => g.label), ["중1", "중2", "중3", "고등"]);
  assertEquals(p.groups[0].rows, [
    { name: "라O", school: "달빛중", grade: "중1", score: 100 }, { name: "바O아", school: "달빛중", grade: "중1", score: 92 }, { name: "가O다", school: "별빛중", grade: "중1", score: 92 },
  ]);
  assertEquals([p.groups[1].rows[0].name, p.groups[3].rows[0].name], ["자OO타", "JOOO"]);
  assert(/^whub:honors_list:ws_a:gimpo:2026:2:mid:math:[0-9a-f]{16}$/.test(p.idempotency_key), p.idempotency_key);
  assert(!("image" in p), "image 칸 없음");
  assertEquals((await buildHonorsListPayload(listIn())).idempotency_key, p.idempotency_key, "같은 명단 = 같은 키");
  assert((await buildHonorsListPayload(listIn({ caption: "" }))).idempotency_key !== p.idempotency_key, "설명이 바뀌면 새 키");
  // 중학생 한 묶음·한 학교 → 학교 이름 / 중등 전체, 만점 기준
  const m = await buildHonorsListPayload(listIn({ criteria: "만점", groups: [{ label: "중2", rows: [lr("가나", "별빛중", "중2", 100)] }, { label: "중3", rows: [lr("다라", "별빛중", "중3", 100)] }] }));
  assertEquals([m.school_name, m.grade, m.criteria], ["별빛중", "중등 전체", "만점"]);
  const fake = serveHomepage(PORT, SECRET);
  try {
    const r = await postToHomepage({ url: fake.url, secret: SECRET, centerMap: {} }, p);
    assertEquals([r.ok, r.deduplicated], [true, false]);
    assertEquals((await postToHomepage({ url: fake.url, secret: SECRET, centerMap: {} }, p)).deduplicated, true);
  } finally { await fake.close(); }
});

Deno.test("명단 ② 막기: 90점 미만·실명(O 없음)·묶음 겹침·묶음 밖 이름·0·5묶음·200줄 초과·500줄 초과·동의 없음·기준 글자·학년·학교·개인정보 → 400", async () => {
  const g1 = (rows: unknown[]) => ({ groups: [{ label: "중1", rows }] });
  const many = (n: number, g: string) => Array.from({ length: n }, (_, i) => lr(`가나${String.fromCharCode(0xac00 + i)}`, "별빛중", g, 95));
  const cases: [Record<string, unknown>, string][] = [
    [g1([lr("가나다", "별빛중", "중1", 89.9)]), "score_below_cut"],
    [g1([{ name: "가나다", school: "별빛중", grade: "중1", score: 95 }]), "name_unmasked"],
    [g1([{ name: "김o수", school: "별빛중", grade: "중1", score: 95 }]), "name_unmasked"], // 소문자 o 는 가림이 아님
    [{ groups: [{ label: "중1", rows: [lr("가나다", "별빛중", "중1", 95)] }, { label: "중1", rows: [lr("라마바", "별빛중", "중1", 95)] }] }, "bad_list"],
    [{ groups: [{ label: "고1", rows: [lr("가나다", "별빛고", "고1", 95)] }] }, "bad_list"],
    [{ groups: [] }, "bad_list"],
    [{ groups: ["중1", "중2", "중3", "고등", "중1"].map((label) => ({ label, rows: [lr("가나다", "별빛중", "중1", 95)] })) }, "bad_list"],
    [g1([]), "bad_list"],
    [g1(many(201, "중1")), "bad_list"],
    [{ groups: ["중1", "중2", "중3"].map((label) => ({ label, rows: many(167, label) })) }, "bad_list"], // 501줄
    [{ consent_checked: false }, "consent_required"],
    [{ consent_checked: "true" }, "consent_required"],
    [{ criteria: "" }, "bad_list"],
    [{ criteria: "가".repeat(41) }, "bad_list"],
    [g1([lr("가나다", "별빛중", "초6", 95)]), "bad_list"],
    [g1([lr("가나다", "", "중1", 95)]), "bad_list"],
    [g1([lr("가나다", "가".repeat(41), "중1", 95)]), "bad_list"],
    [g1([lr("가나다", "별빛중", "중1", 100.5)]), "bad_list"],
    [g1([{ ...lr("가나다", "별빛중", "중1", 95), score: "95" }]), "bad_list"],
    [g1([{ name: "O", school: "별빛중", grade: "중1", score: 95 }]), "bad_list"], // 2자 미만
    [g1([lr("가나다", "010-1234-5678", "중1", 95)]), "pii_detected"],
    [{ caption: "문의 parent@example.com" }, "pii_detected"],
    [{ subject: "영어" }, "subject_unsupported"],
  ];
  for (const [over, c] of cases) assertEquals((await failOfAsync(buildHonorsListPayload(listIn(over)))).code, c, JSON.stringify(over).slice(0, 120));
  // 경계: 200줄 한 묶음 · 모두 500줄 · 점수 90·100 은 통과
  const ok500 = await buildHonorsListPayload(listIn({ groups: [{ label: "중1", rows: many(200, "중1") }, { label: "중2", rows: many(200, "중2") }, { label: "중3", rows: many(100, "중3") }] }));
  assertEquals(ok500.groups.reduce((a, g) => a + g.rows.length, 0), 500);
});

Deno.test("명단 ③ 기록: 묶음별 인원 수·기준만(이름·학교·점수·설명 없음)", async () => {
  const p = await buildHonorsListPayload(listIn());
  const rows: unknown[][] = [];
  const tx = Object.assign((_s: TemplateStringsArray, ...v: unknown[]) => { rows.push(v); return Promise.resolve([]); }, { json: (x: unknown) => x }) as unknown as Tx;
  await writePushAudit(tx, "teacher@example.com", "ws_a", "scores_naesin", 5, p, { ok: true, http_status: 200, post_id: "7", deduplicated: false, review_url: null });
  const [r] = rows.map((x) => ({ action: x[3], detail: x[4] as Record<string, unknown> }));
  assertEquals(r.action, "홈페이지 우수자 명단 전송");
  assertEquals([r.detail.kind, r.detail.criteria, r.detail.people, r.detail.center_code], ["exam_honors_list", "90점 이상", { 중1: 3, 중2: 1, 중3: 1, 고등: 1 }, "gimpo"]);
  const s = JSON.stringify(rows);
  for (const bad of ["라O", "달빛중", "축하합니다", "95.5", "rows"]) assert(!s.includes(bad), bad);
});
