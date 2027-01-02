// [홈페이지로 보내기] 공용 부품 단위 시험(항목 99 1차): DB 없이 lib/homepage_push.ts 만 가짜 수신 서버(fake_homepage.ts)로 시험한다.
//   ① 정상 전송·서명·멱등 ② 센터 코드 ③ 개인정보 3종 ④ 동의·크기·머리 바이트 ⑤ 설정 없음 503·비밀값 안 보임 ⑥ 502 뒤 같은 키로 다시 보내기 · 시간 넘김 504 · 기록 칸.
//   센터 이름은 모두 가명(달빛·물빛·별빛). 실행: cd tests/server && deno test -A homepage_push_lib_test.ts
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as assertEquals, ok as assert, rejects as assertRejects, throws as assertThrows } from "node:assert";
import {
  assertNoPii, buildAnalysisPayload, buildHonorsListPayload, type HomepageConfig, loadHomepageConfig, postToHomepage, PushFail,
  resolveCenterCode, round2, safeHttpUrl, signHomepageRequest, writePushAudit,
} from "../../supabase/functions/api/lib/homepage_push.ts";
import { detailOf } from "../../supabase/functions/api/lib/homepage_detail.ts";
import { type HonorGroup, honorGroups, honorListPreview, honorListRows, maskName } from "../../supabase/functions/api/lib/naesin_calc.ts";
import { Fail } from "../../supabase/functions/api/lib/util.ts";
import type { Tx } from "../../supabase/functions/api/lib/db.ts";
import { foldNote, memoLines, publicContent, withNote, blankQ, type Question } from "../../supabase/functions/api/lib/paper_calc.ts";
import { serveHomepage } from "./fake_homepage.ts";

import { testPort } from "../local/ports.mjs";
const PORT = testPort("WHUB_TEST_HOMEPAGE_PORT", 8096);
const SECRET = "test-secret-0123456789abcdef0123456789abcdef";
const failOf = (fn: () => unknown): Fail => { try { fn(); } catch (e) { if (e instanceof Fail) return e; throw e; } throw new Error("실패하지 않음"); };
async function failOfAsync(p: Promise<unknown>): Promise<Fail> { try { await p; } catch (e) { if (e instanceof Fail) return e; throw e; } throw new Error("실패하지 않음"); }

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
  ws: "ws_a", centerCode: "songdo" as const, paper: { ...PAPER, ...over }, school: { name: "가람중", level: "중" }, layout: "basic", questions: QS, codes, names: [] as string[],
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
    // 비밀값이 틀리면 받는 쪽이 거절 → 502
    const bad = await failOfAsync(postToHomepage({ ...cfg, secret: "wrong" }, p));
    assertEquals([bad.status, bad.code], [502, "homepage_rejected"]);
    assert(bad.message.includes("(bad_signature)"), bad.message);
  } finally { await fake.close(); }
});

// 홈페이지가 받을 준비가 됐다고 알리기 전에는 실제로 나가는 글이 한 글자도 바뀌지 않아야 한다 — 꺼졌을 때의 글자를 통째로 못 박음(출제 경향만 01-03 에 문장으로 바꿈, 할 일 140번 — 그래서 끝의 보내기 번호도 다름)
const OFF = '{"kind":"exam_analysis","center_id":"songdo","school_name":"가람중","grade":"중2","year":2026,"semester":"1학기","exam_name":"중간고사","subject":"수학",' +
  '"title":"가람중 중2 2026학년도 1학기 중간고사 수학 기출 분석","summary":"총평 첫 줄입니다.","analysis":{"total_questions":4,"overview":"총평 첫 줄입니다.\\n둘째 줄",' +
  '"difficulty":"상위 난이도 50% (2문항 / 총 4문항)","trend":"2022 개정 교육과정 시험입니다. 출제 단원은 3개이고 문항 형태는 객관식 2문항 · 서술형 2문항입니다.","unit_weights":[{"unit":"일차함수","weight":50,"note":"2문항"},{"unit":"연립방정식","weight":25,"note":"1문항"}],' +
  '"form_dist":[{"form":"객관식","count":2,"ratio":50},{"form":"서술형","count":2,"ratio":50}],"difficulty_dist":[{"level":"최상","count":1,"ratio":25},{"level":"상","count":1,"ratio":25},{"level":"중","count":1,"ratio":25}]},"idempotency_key":"whub:analysis:ws_a:songdo:41:v3:e54a0aa983b5cde4"}';
Deno.test("문항별 표 · 유형 분포: 꺼짐이 기본이고 그때 보내는 글자는 그대로 · 켜면 두 칸만 더해짐", async () => {
  const cfg = (v?: string) => loadHomepageConfig((k) => ({ WHUB_HOMEPAGE_INGEST_URL: "https://example.test/in", WHUB_HOMEPAGE_INGEST_SECRET: SECRET, WHUB_HOMEPAGE_CENTER_MAP: "{}", WHUB_HOMEPAGE_QUESTION_DETAIL: v } as Record<string, string | undefined>)[k]);
  for (const v of [undefined, "", "off", "true", "1", "ON"]) assert(!("detail" in cfg(v)), `켜는 글자가 아님: ${v}`);
  assertEquals(cfg("on").detail, true);
  const off = await buildAnalysisPayload(analysisIn());
  assertEquals(JSON.stringify(off), OFF);
  const on = await buildAnalysisPayload({ ...analysisIn(), questions: [q({ ...QS[0], qtype: "일반/교과", content: "가상 세부 내용\n[메모] 내부 비고 A" }), q({ ...QS[1], qtype: "융합", content: "[메모] 내부 비고 B" }), q({ ...QS[2], qtype: "일반/교과" }), QS[3]], detail: true });
  const { type_dist, questions, ...rest } = on.analysis;
  assertEquals(rest, off.analysis, "다른 칸은 그대로");
  assertEquals(type_dist, [{ label: "일반/교과", count: 2, ratio: 50 }, { label: "융합", count: 1, ratio: 25 }]);
  assertEquals(questions, [
    { no: "1", difficulty: "상", form: "객관식", type: "일반/교과", unit: "일차함수", note: "가상 세부 내용" }, { no: "2", difficulty: "중", form: "객관식", type: "융합", unit: "일차함수" },
    { no: "3", difficulty: "최상", form: "서술형", type: "일반/교과", unit: "연립방정식" }, { no: "4", difficulty: "", form: "서술형", type: "", unit: "" }]);
  assert(!JSON.stringify(on).includes("내부 비고"), "비고는 나가지 않음");
});
Deno.test("문항별 표: 비고를 뗀 세부 내용 · 학생 이름이 있으면 보내지 않음(이름은 안내에 적지 않음)", async () => {
  for (const [c, w] of [["가상 글", "가상 글"], ["가상 글\n[메모] 메모", "가상 글"], ["[메모] 메모", ""], ["가상 글\n[메모] 첫 줄\n둘째 줄", "가상 글"], ["가상 글 [메모] 는 글 가운데의 말", "가상 글 [메모] 는 글 가운데의 말"], ["가상 글\n앞줄 [메모] 가운데\n  [메모] 진짜 메모", "가상 글\n앞줄 [메모] 가운데"], ["\n[메모] 앞이 빈 줄", ""], ["가상 글\n［ 메모 ］ 메모", "가상 글"], ["가상 글\n표시를 지운 메모", "가상 글\n표시를 지운 메모"]]) assertEquals(publicContent(c), w, c);
  const send = (content: string, names: string[]) => buildAnalysisPayload({ ...analysisIn(), questions: [q({ no: "7", content })], names, detail: true });
  for (const [t, name] of [["가람솔 학생이 틀린 문항", "가람솔"], ["가람 솔 이 틀림", "가람솔"], ["(가온)이 물어봄", "가온"]]) {
    const e = await failOfAsync(send(t, [name]));
    assertEquals([e.status, e.code, e.message.includes("문항 7"), e.message.includes(name)], [400, "student_name", true, false]);
  }
  for (const [t, name] of [["평가온도 계산", "가온"], ["가상 글", "가람솔"], ["가 나", "가"]]) assertEquals((await send(t, [name])).analysis.questions!.length, 1);
  assertEquals((await failOfAsync(send("문의 010-1111-2222", []))).code, "pii_detected");
});

Deno.test("총평의 '[메모]' 줄부터는 요약 · 총평 어디에도 나가지 않음 · 첫 줄이 메모면 기본 글 · 글 가운데의 말은 그대로", async () => {
  const send = (comment: string) => buildAnalysisPayload(analysisIn({ comment }));
  const base = await send(""), dflt = [base.summary, base.analysis.overview];
  assertEquals(dflt[0], "총 4문항, 상위 난이도 50%");
  for (const [c, w] of [["가상 총평 첫 줄\n둘째 줄\n[메모] 내부 글\n그 아래 줄", ["가상 총평 첫 줄", "가상 총평 첫 줄\n둘째 줄"]], ["가상 총평\r\n ［ 메모 ］ 내부 글", ["가상 총평", "가상 총평"]],
    ["[메모] 내부 글\n둘째 줄", dflt], ["\n\n[메모] 내부 글", dflt], ["가상 총평 [메모] 라는 말", ["가상 총평 [메모] 라는 말", "가상 총평 [메모] 라는 말"]]] as [string, string[]][]) {
    const p = await send(c);
    assertEquals([p.summary, p.analysis.overview], w, c); assert(!JSON.stringify(p).includes("내부 글"), c);
  }
});
Deno.test("여러 칸 붙여넣기의 세부 내용: 줄바꿈은 빈칸으로, '[메모]' 줄 앞만 남아 메모가 나가지 않음", () => {
  for (const [v, w, out] of [["가\n나", "가 나", "가 나"], ["가\n나\n[메모] 다\n라", "가 나\n[메모] 다 라", "가 나"], ["가\n\n ［ 메모 ］ 다", "가\n\n ［ 메모 ］ 다", "가"], ["[메모] 다", "[메모] 다", ""]]) assertEquals([memoLines(v), publicContent(memoLines(v))], [w, out], v);
});
Deno.test("비고 → 세부 내용: '[메모]' 줄로 붙임 · 두 번 붙지 않음 · 배점뿐인 비고는 버림 · 붙인 글은 나가지 않음", () => {
  for (const [c, n, w] of [["세부", "비고", "세부\n[메모] 비고"], ["", "비고", "[메모] 비고"], ["비고", "비고", "비고\n[메모] 비고"], ["세부\n[메모] 비고", "비고", "세부\n[메모] 비고"], ["세부", " ", "세부"], ["세부", "3점 · 가상 단원", "세부\n[메모] 3점 · 가상 단원"]]) {
    assertEquals(withNote(c, n), w); assertEquals(publicContent(withNote(c, n)), publicContent(c));
  }
  for (const n of ["3", "3점", " 4.5 점 ", "(3점)", "[4.5점]", "( 3 )"]) assertEquals([withNote("세부", n), withNote("", n), foldNote({ content: "세부", note: n })], ["세부", "", { content: "세부", note: "" }], n);
});
Deno.test("학생 이름: 나가는 칸 모두에서 봄 · 총평은 문항별 표를 꺼도 봄 · 어느 칸인지 알리고 이름은 적지 않음", async () => {
  const send = (o: { q?: Partial<Question>; comment?: string; names?: string[]; detail?: boolean }) =>
    buildAnalysisPayload({ ...analysisIn({ comment: o.comment ?? "" }), questions: [q({ no: "6" }), q({ no: "7", ...o.q })], names: o.names ?? ["가람솔"], detail: o.detail ?? true });
  for (const [o, where] of [[{ q: { no: "가람솔" } }, "문항별 표 2번째 줄의 번호"], [{ q: { qtype: "가람솔 오답" } }, "문항 7의 유형"], [{ q: { unit: "[중2] 가람 솔 단원" } }, "문항 7의 단원"], [{ q: { form: "가람솔" } }, "문항 7의 형태"],
    [{ q: { difficulty: "상(가람솔)" } }, "문항 7의 난이도"], [{ q: { content: "가람솔이 틀림" } }, "문항 7의 세부 내용"], [{ q: { qtype: "가람솔", content: "가람솔" } }, "문항 7의 유형, 문항 7의 세부 내용"], [{ comment: "첫 줄\n가람솔 학생" }, "총평 2번째 줄"]] as [Parameters<typeof send>[0], string][]) {
    const e = await failOfAsync(send(o));
    assertEquals([e.status, e.code, e.message.includes(`(${where})`), /가람\s?솔/.test(e.message)], [400, "student_name", true, false], `${where}: ${e.message}`);
  }
  // 번호 칸에 적힌 글은 안내에 그대로 적지 않는다: 세 자리까지의 숫자일 때만 번호로
  for (const no of ["010 12345678", "가상이름", "서술형 1"]) { const m = (await failOfAsync(send({ q: { no, content: "가람솔이 틀림" } }))).message; assert(m.includes("(문항별 표 2번째 줄의 세부 내용)") && !m.includes(no), m); }
  // 꺼져 있을 때: 나가는 칸(총평 · 단원 · 형태)은 막고, 나가지 않는 칸(번호 · 유형 · 세부 내용)은 보지 않는다
  for (const o of [{ comment: "가람솔 학생" }, { q: { unit: "가람솔" } }, { q: { form: "가람솔" } }]) assertEquals((await failOfAsync(send({ ...o, detail: false }))).code, "student_name");
  await send({ q: { no: "가람솔", qtype: "가람솔", content: "가람솔" }, detail: false });
  // '[메모]' 줄부터는 나가지 않으니 막지 않는다 · 같은 이름이 둘이라 뒤에 붙인 숫자는 떼고 본다
  await send({ comment: "총평\n[메모] 가람솔 학생", q: { content: "글\n[메모] 가람솔" } });
  for (const n of ["가람솔2", "가람솔(2)"]) assertEquals((await failOfAsync(send({ comment: "가람솔 학생", names: [n] }))).code, "student_name", n);
  // 낱말 가운데에서 시작해 띄어쓰기를 건너는 글자는 이름이 아니다(긴 총평이 까닭 없이 막히지 않게) · 낱말 첫머리부터 띄어 쓴 이름은 막는다
  await send({ comment: "앞가람 솔직한 문제", names: ["가람솔"] });
  assertEquals((await failOfAsync(send({ comment: "가람 솔 학생" }))).code, "student_name");
  // 선택 목록에 있는 값은 이름과 글자가 같아도 막지 않는다(고칠 길이 없으므로)
  const list = { ...analysisIn({ comment: "" }), questions: [q({ no: "1", qtype: "가람솔" })], names: ["가람솔"], detail: true };
  await buildAnalysisPayload({ ...list, codes: (k: string) => (k === "qtype" ? ["가람솔"] : []) });
  assertEquals((await failOfAsync(buildAnalysisPayload(list))).code, "student_name");
});
Deno.test("유형 분포는 문항별 표에서 센 것과 같음(유형을 안 적은 문항은 뺌)", async () => {
  const qs = ["일반/교과", "융합", "", "일반/교과", "신경향", "융합", "일반/교과"].map((qtype, i) => q({ no: String(i + 1), qtype }));
  const { type_dist, questions } = (await buildAnalysisPayload({ ...analysisIn(), questions: qs, detail: true })).analysis;
  const n: Record<string, number> = {};
  for (const x of questions!) if (x.type) n[x.type] = (n[x.type] ?? 0) + 1;
  assertEquals(Object.fromEntries(type_dist!.map((x) => [x.label, x.count])), n);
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

Deno.test("③ 개인정보 3종(전화·이메일·주민번호)은 400 pii_detected", async () => {
  for (const s of ["연락 010-1111-2222", "문의 +82 10 0000 1234", "메일 someone@example.com", "번호 000101-3000000"]) {
    const f = failOf(() => assertNoPii({ title: "제목", analysis: { overview: s } }));
    assertEquals([f.status, f.code], [400, "pii_detected"]);
    assert(!f.message.includes(s.split(" ")[1]), "찾은 값이 오류 글에 나오지 않음");
  }
  assertNoPii({ title: "2026학년도 1학기", analysis: { overview: "총 25문항, 상위 난이도 32%" } });
  const f = await failOfAsync(buildAnalysisPayload(analysisIn({ comment: "문의는 010-1111-2222 로" })));
  assertEquals(f.code, "pii_detected");
  const g = await failOfAsync(buildHonorsListPayload(listIn({ caption: "someone@example.com" })));
  assertEquals(g.code, "pii_detected");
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

/** 본문을 받다 시간이 넘는 것: 받는 쪽의 머리가 온 것을 본 다음에 시간 초과를 일으킨다. 실제 시계로 재면 느린 PC 에서 머리가 오기 전에 끊겨 다른 것을 시험하게 된다. 돌려주는 값 = 보내는 코드가 준 제한 시간 */
async function timeoutAfterHead(go: () => Promise<unknown>): Promise<{ err: Fail; asked: number }> {
  const realTimeout = AbortSignal.timeout, realFetch = globalThis.fetch, ac = new AbortController();
  let asked = 0;
  AbortSignal.timeout = (ms: number) => { asked = ms; return ac.signal; };
  globalThis.fetch = async (...a: Parameters<typeof fetch>) => { const r = await realFetch(...a); queueMicrotask(() => ac.abort(new DOMException("시간 초과", "TimeoutError"))); return r; };
  try { return { err: await failOfAsync(go()), asked }; } finally { AbortSignal.timeout = realTimeout; globalThis.fetch = realFetch; }
}

Deno.test("⑥ 502 실패 뒤 같은 멱등 키로 다시 보내면 성공 · 지연은 504 · 기록 칸", async () => {
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {} }; // 짧은 제한은 아래 지연 시험에만(느린 PC 에서 실패 · 재전송이 504 로 바뀌지 않게)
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
    fake.nextFail = { delayMs: 600_000 }; // 답하지 않음(시험이 끝나 닫을 때 풀림)
    const t = await failOfAsync(postToHomepage({ ...cfg, timeoutMs: 300 }, p));
    assertEquals([t.status, t.code], [504, "homepage_timeout"]);
    // 기록: 비밀값·설명·주소가 들어가지 않음
    const rows: unknown[][] = [];
    const tx = Object.assign((_s: TemplateStringsArray, ...v: unknown[]) => { rows.push(v); return Promise.resolve([]); }, { json: (x: unknown) => x }) as unknown as Tx;
    const h = await buildHonorsListPayload(listIn());
    await writePushAudit(tx, "teacher@example.com", "ws_a", "scores_naesin", 3, h, await postToHomepage(cfg, h));
    await writePushAudit(tx, "teacher@example.com", "ws_a", "analysis", 3, p, f);
    const [okRow, badRow] = rows.map((r) => ({ action: r[3], detail: r[4] as Record<string, unknown> }));
    assertEquals(okRow.action, "홈페이지 우수자 명단 전송");
    assertEquals([okRow.detail.ok, okRow.detail.center_code, okRow.detail.center_id, okRow.detail.error_code], [true, "gimpo", 3, null]);
    assertEquals([badRow.detail.ok, badRow.detail.http_status, badRow.detail.error_code], [false, 500, "homepage_rejected"]);
    const all = JSON.stringify(rows);
    for (const bad of [SECRET, "caption", h.caption, fake.url]) assert(!all.includes(bad), bad);
  } finally { await fake.close(); }
});

Deno.test("수학·과학 밖 과목·문항 없음은 400", async () => {
  assertEquals((await failOfAsync(buildAnalysisPayload(analysisIn({ subject: "영어" })))).code, "subject_unsupported");
  await assertRejects(() => buildAnalysisPayload({ ...analysisIn(), questions: [] }), (e: unknown) => e instanceof Fail && /문항이 없습니다/.test(e.message));
});

// ---- PR #114 검수 고침(M-1~M-3, L-1~L-4) ----
Deno.test("M-1 물려받은 키(toString·constructor)·참거짓·배열 학기/학년도는 400", async () => {
  for (const over of [{ period: "toString" }, { period: "constructor" }, { subject: "toString" }, { subject: "constructor" }, { subject: "__proto__" }]) {
    const f = await failOfAsync(buildHonorsListPayload(listIn(over)));
    assertEquals(f.status, 400, JSON.stringify(over));
  }
  assertEquals((await failOfAsync(buildHonorsListPayload(listIn({ subject: "toString" })))).code, "subject_unsupported");
  for (const over of [{ semester: true }, { semester: [1] }, { semester: "1.0" }, { year: true }, { year: [2026] }, { year: "" }, { year: 2101 }]) {
    const f = await failOfAsync(buildHonorsListPayload(listIn(over)));
    assertEquals([f.status, f.code], [400, "bad_request"], JSON.stringify(over));
  }
  assertEquals((await buildHonorsListPayload(listIn({ year: "2026", semester: "2" }))).semester, "2학기");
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
  assertNoPii({ idempotency_key: "whub:honors_list:ws_a:songdo:2026:1:mid:math:0101111222200" });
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
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {} };
    const p = await buildAnalysisPayload(analysisIn());
    fake.nextFail = { redirect: true };
    const f = await failOfAsync(postToHomepage(cfg, p));
    assertEquals([f.status, f.code], [502, "homepage_unreachable"]);
    assertEquals(fake.received.length, 1, "다시 보내지 않음");
    fake.nextFail = { bodyDelayMs: 600_000 };
    const { err: t, asked } = await timeoutAfterHead(() => postToHomepage({ ...cfg, timeoutMs: 1234 }, p));
    assertEquals([t.status, t.code, asked], [504, "homepage_timeout", 1234]);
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
    assertEquals(f.message, "홈페이지 검사에 걸려 받지 않았습니다 (guard_blocked). 걸린 곳: 본문 — 과장·단정 표현(exaggeration). 해당 내용을 고친 뒤 다시 보내 주세요.");
    // 꼴이 틀린 값(대문자·공백·긴 글·주소·비밀값·숫자 아닌 것)은 빼고, 같은 것은 한 번만
    fake.nextFail = { guard: [
      { field: "title", rule: "name_suspect" }, { field: "title", rule: "name_suspect" }, { field: "summary", rule: "Bad Rule" },
      { field: "x".repeat(41), rule: "r" }, { field: SECRET, rule: "a" }, { field: "https://evil.example", rule: "b" }, { field: 5, rule: "c" },
      { field: "caption", rule: null }, null as unknown as { field: unknown; rule: unknown },
    ] };
    const g = await failOfAsync(postToHomepage(cfg, p));
    assertEquals(g.message, "홈페이지 검사에 걸려 받지 않았습니다 (guard_blocked). 걸린 곳: 제목 — 사람 이름으로 의심됨(name_suspect) / 총평 첫 줄 / 설명. 해당 내용을 고친 뒤 다시 보내 주세요.");
    for (const bad of [SECRET, "evil", "Bad Rule", "x".repeat(41), fake.url]) assert(!g.message.includes(bad), bad);
    // blocks 가 없어도 guard_blocked 면 고쳐 보내라는 안내 · 받는 쪽 error 가 꼴이 틀리면 코드 없이
    fake.nextFail = { guard: [] };
    assertEquals((await failOfAsync(postToHomepage(cfg, p))).message, "홈페이지 검사에 걸려 받지 않았습니다 (guard_blocked). 해당 내용을 고친 뒤 다시 보내 주세요.");
    fake.nextFail = { status: 500, code: "Server Error <b>" };
    assertEquals((await failOfAsync(postToHomepage(cfg, p))).message, "홈페이지가 받지 않았습니다. 잠시 뒤 다시 보내 보고, 같은 안내가 계속되면 관리자에게 알려 주세요.");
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

// ---- 점수 소수 둘째 자리 반올림 · 받는 쪽 오류(field·rule) 안내 (2026-12-14) ----
Deno.test("명단 ④ round2: 소수 둘째 자리 반올림 — 부동소수 오차(1.005·1.255)도 사람 셈과 같게", () => {
  const cases: [number, number][] = [
    [95.125, 95.13], [95.1, 95.1], [100, 100], [92, 92], [1.005, 1.01], [1.255, 1.26], [90.005, 90.01], [90.015, 90.02], [99.995, 100],
    [95.124999, 95.12], [95.135, 95.14], [0.1 + 0.2, 0.3], [89.996, 90],
  ];
  for (const [x, y] of cases) assertEquals(round2(x), y, String(x));
  assert(Math.round(1.005 * 100) / 100 === 1, "그냥 곱해 반올림하면 1.005 → 1 (이 오차를 round2 가 고친다)");
  for (let i = 0; i < 2000; i++) { // 무작위 점수 90~100(소수 셋째 자리까지): 결과는 늘 소수 둘째 자리 이하 · 원래 값과 0.005 이하 차이
    const x = 90 + Math.floor(Math.random() * 10001) / 1000, y = round2(x);
    assert(Number(y.toFixed(2)) === y && Math.abs(y - x) <= 0.005 + 1e-9, `${x} → ${y}`);
  }
});

Deno.test("명단 ⑤ 점수 반올림은 명단 한 곳에서: 거르기(90점)는 원래 점수, 순서는 반올림한 점수, 받는 쪽 둘째 자리 검사 통과", async () => {
  const rs = [lr("가나다", "별빛중", "중1", 95.125), lr("라마바", "달빛중", "중1", 95.13), lr("사아자", "별빛중", "중1", 99.995), lr("차카타", "달빛중", "중1", 90.004), lr("파하가", "달빛중", "중1", 95.1)];
  const p = await buildHonorsListPayload(listIn({ groups: [{ label: "중1", rows: rs }] }));
  // 95.125 와 95.13 은 둘 다 95.13 — 같은 점수로 보고 학교(달빛 → 별빛) 순. 99.995 → 99.99(만점이 아니면 100 으로 올리지 않음 — 명단 ⑥), 90.004 → 90, 95.1 은 그대로
  assertEquals(p.groups[0].rows.map((r) => [r.name, r.school, r.score]),
    [["사O자", "별빛중", 99.99], ["라O바", "달빛중", 95.13], ["가O다", "별빛중", 95.13], ["파O가", "달빛중", 95.1], ["차O타", "달빛중", 90]]);
  // 89.996 은 반올림하면 90 이지만 원래 점수가 90 미만이라 넣지 않음(올라가서 명단에 드는 일 없음)
  assertEquals((await failOfAsync(buildHonorsListPayload(listIn({ groups: [{ label: "중1", rows: [lr("가나다", "별빛중", "중1", 89.996)] }] })))).code, "score_below_cut");
  // 원래 점수 100 초과는 반올림으로 감추지 않음
  assertEquals((await failOfAsync(buildHonorsListPayload(listIn({ groups: [{ label: "중1", rows: [lr("가나다", "별빛중", "중1", 100.004)] }] })))).code, "bad_list");
  // 보내는 값이 같으면(95.125 ↔ 95.13) 같은 멱등 키
  const k = async (s: number) => (await buildHonorsListPayload(listIn({ groups: [{ label: "중1", rows: [lr("가나다", "별빛중", "중1", s)] }] }))).idempotency_key;
  assertEquals(await k(95.125), await k(95.13));
  const fake = serveHomepage(PORT, SECRET);
  try {
    const r = await postToHomepage({ url: fake.url, secret: SECRET, centerMap: {} }, p);
    assertEquals([r.ok, r.deduplicated], [true, false]);
    const sent = fake.received.at(-1)!.body.groups as { rows: { score: number }[] }[];
    assertEquals(sent[0].rows.map((x) => x.score), [99.99, 95.13, 95.13, 95.1, 90]);
  } finally { await fake.close(); }
});

Deno.test("받는 쪽 오류 읽기: 400 field · 422 field·rule·blocks 를 쉬운 말로(명단은 묶음·줄 번호), 학생 이름·학교 값은 안내에 없음", async () => {
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {} };
    const p = await buildHonorsListPayload(listIn());
    // 400 칸 규칙(받는 쪽 6-1): field 만 있음 → 어느 묶음 몇째 줄 무슨 칸인지
    fake.nextFail = { status: 400, code: "bad_row_school", field: "groups[1].rows[0].school" };
    const a = await failOfAsync(postToHomepage(cfg, p));
    assert(a instanceof PushFail);
    assertEquals([a.status, a.code, a.httpStatus], [502, "homepage_rejected", 400]);
    assertEquals(a.message, "홈페이지가 받지 않았습니다 (bad_row_school). 걸린 곳: 중2 묶음 1번째 줄 학교 — 학교 이름 길이가 맞지 않음(1~40자). 해당 내용을 고친 뒤 다시 보내 주세요.");
    fake.nextFail = { status: 400, code: "score_below_min", field: "groups[0].rows[2].score" };
    assertEquals((await failOfAsync(postToHomepage(cfg, p))).message,
      "홈페이지가 받지 않았습니다 (score_below_min). 걸린 곳: 중1 묶음 3번째 줄 점수 — 90점 미만 점수. 해당 내용을 고친 뒤 다시 보내 주세요.");
    fake.nextFail = { status: 400, code: "too_many_rows", field: "groups" };
    assertEquals((await failOfAsync(postToHomepage(cfg, p))).message,
      "홈페이지가 받지 않았습니다 (too_many_rows). 걸린 곳: 명단 전체 — 인원이 너무 많음(묶음 200명 · 모두 500명까지). 해당 내용을 고친 뒤 다시 보내 주세요.");
    // 422 글자 안전장치(받는 쪽 6-2 예시 꼴): 첫 걸림 field·rule + blocks 모두
    fake.nextFail = { guard: [{ field: "groups[3].rows[0].school", rule: "bad_row_school_form" }, { field: "groups[0].rows[1].name", rule: "unmasked_name" }, { field: "criteria", rule: "banned" }, { field: "groups[2]", rule: "new_rule_x" }] };
    const g = await failOfAsync(postToHomepage(cfg, p));
    assertEquals([g.code, (g as PushFail).httpStatus], ["homepage_rejected", 422]);
    assertEquals(g.message, "홈페이지 검사에 걸려 받지 않았습니다 (guard_blocked). 걸린 곳: 고등 묶음 1번째 줄 학교 — 학교 이름 꼴이 아님(bad_row_school_form) / 중1 묶음 2번째 줄 이름 — 가리지 않은 이름(unmasked_name) / 기준 — 금지 문구(banned) / 중3 묶음(new_rule_x). 해당 내용을 고친 뒤 다시 보내 주세요.");
    const s = a.message + g.message;
    for (const grp of p.groups) for (const r of grp.rows) for (const v of [r.name, r.school]) assert(!s.includes(v), `안내에 ${v} 없음`);
    // 묶음 번호가 보낸 명단 밖이면 번호로만(추측하지 않음) · 기출 분석 글의 명단 자리도 번호로만
    fake.nextFail = { status: 400, code: "bad_row_name", field: "groups[7].rows[0].name" };
    assertEquals((await failOfAsync(postToHomepage(cfg, p))).message,
      "홈페이지가 받지 않았습니다 (bad_row_name). 걸린 곳: 8번째 묶음 1번째 줄 이름 — 이름 길이가 맞지 않음(2~20자). 해당 내용을 고친 뒤 다시 보내 주세요.");
    // field 가 꼴이 틀리면(대문자·주소·긴 글) 버리고, 코드의 쉬운 까닭과 고쳐 보내라는 안내만(검수 Rv137 참고 3)
    for (const field of ["Groups[0]", "https://evil.example/x", "a".repeat(41), "groups[0].rows[0].name.x.y.z", 7]) {
      fake.nextFail = { status: 400, code: "bad_row_name", field };
      assertEquals((await failOfAsync(postToHomepage(cfg, p))).message, "홈페이지가 받지 않았습니다 (bad_row_name). 까닭: 이름 길이가 맞지 않음(2~20자). 해당 내용을 고친 뒤 다시 보내 주세요.", String(field));
    }
    // 막힌 뒤 같은 키로 다시 보내면 받음(400 · 422 는 받는 쪽이 키를 잡지 않음)
    assertEquals((await postToHomepage(cfg, p)).deduplicated, false);
  } finally { await fake.close(); }
});
// ---- 검수 Rv137 참고 1·3 (2026-12-15): 고치기 전에는 실패, 고친 뒤 통과 ----
Deno.test("명단 ⑥ 만점이 아닌 점수는 100 으로 올라가지 않음(검수 Rv137 참고 1): 99.995 이상 100 미만 → 99.99, 만점만 100", async () => {
  const sent = async (s: number) => (await buildHonorsListPayload(listIn({ groups: [{ label: "중1", rows: [lr("가나다", "별빛중", "중1", s)] }] }))).groups[0].rows[0].score;
  const cases: [number, number][] = [[99.994, 99.99], [99.995, 99.99], [99.999, 99.99], [99.9999999, 99.99], [100, 100], [99.99, 99.99], [99.985, 99.99], [90.004, 90]];
  for (const [x, y] of cases) assertEquals(await sent(x), y, String(x));
  for (let i = 0; i < 20000; i++) { // 90~100 사이 무작위(소수 0~7자리): 100 미만은 늘 100 미만으로, 소수 둘째 자리 이하, 원래 값과 0.01 미만 차이
    const x = Math.min(100, 90 + Math.floor(Math.random() * 10 ** (1 + (i % 8))) / 10 ** (i % 8)), y = await sent(x);
    assert(x < 100 ? y < 100 : y === 100, `${x} → ${y}`);
    assert(Number(y.toFixed(2)) === y && Math.abs(y - x) < 0.01, `${x} → ${y}`);
  }
});

/** 받는 쪽 규격 6-3 · 2절 · 3절 · 5-3 의 코드 모두(받는 쪽 문서 20-whub-ingest-spec 2026-12-14 판) */
const SPEC_CODES = [
  "bad_json", "bad_body", "unauthorized", "missing_signature", "bad_timestamp", "timestamp_expired", "bad_signature", "method_not_allowed",
  "idempotency_payload_mismatch", "ingest_in_progress", "idempotency_key_failed", "body_too_large", "image_too_large", "guard_blocked", "log_failed",
  "post_insert_failed", "storage_upload_failed", "ingest_disabled",
  "bad_idempotency_key", "idempotency_key_mismatch", "bad_kind", "bad_center", "bad_school", "bad_grade", "bad_year", "bad_semester", "bad_exam_name",
  "bad_subject", "bad_title", "bad_summary",
  "bad_analysis", "bad_overview", "bad_difficulty", "bad_trend", "bad_unit_weights", "bad_study_tips", "bad_total_questions", "bad_form_dist", "bad_difficulty_dist",
  "consent_required", "bad_image", "bad_image_type", "image_mismatch", "image_empty", "bad_caption",
  "bad_criteria", "bad_groups", "too_many_rows", "bad_group_label", "bad_row", "bad_row_name", "unmasked_name", "bad_row_school", "bad_row_school_form",
  "bad_row_grade", "score_below_min", "bad_score",
  "hidden", "privacy", "person_name", "banned", "hq_result", "exaggeration", "name_suspect",
];
/** 화면에 쓰지 않는 개발 낱말 */
const DEV_WORDS = /json|utf|hmac|payload|idempotency|signature|timestamp|http|api|서명|멱등|요청|응답|서버|본문 객체/i;
Deno.test("받는 쪽 오류 쉬운 말(검수 Rv137 참고 3): 규격 6-3 등 모든 코드에 까닭·할 일, 모르는 코드도 할 일 안내, 개발 낱말 없음", async () => {
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {} };
    const p = await buildHonorsListPayload(listIn());
    const msg = async (f: Record<string, unknown>) => { fake.nextFail = f; return (await failOfAsync(postToHomepage(cfg, p))).message; };
    const plain = (m: string) => m.replace(/\([a-z0-9_]+\)/g, ""); // 괄호 속 코드(문의용 꼬리표)를 뺀 쉬운 말
    const TODO = /(다시 보내 주세요|나눠 보내 주세요|관리자에게 알려 주세요)\.$/;
    // 걸린 칸(field) 없이 코드만 온 경우: 모든 규격 코드에 쉬운 까닭이 붙고, 끝은 할 일
    for (const c of SPEC_CODES) {
      const m = c === "guard_blocked" ? await msg({ guard: [] }) : await msg({ status: c === "unauthorized" ? 401 : 400, code: c });
      assert(m.includes(`(${c})`), `${c}: 문의용 코드 꼬리표 → ${m}`);
      if (c !== "guard_blocked") assert(/까닭: [^.]+\./.test(m), `${c}: 쉬운 까닭 없음 → ${m}`);
      assert(TODO.test(m), `${c}: 할 일 없음 → ${m}`);
      assert(!DEV_WORDS.test(plain(m)), `${c}: 개발 낱말 → ${m}`);
    }
    // 401 서명 실패 하위 코드(규격 6-3: error unauthorized + code) → 하위 코드로 안내
    for (const sub of ["missing_signature", "bad_timestamp", "timestamp_expired", "bad_signature"]) {
      const m = await msg({ status: 401, code: "unauthorized", sub });
      assert(m.includes(`(${sub})`) && /까닭: /.test(m) && TODO.test(m), `${sub} → ${m}`);
    }
    assertEquals(await msg({ status: 400, code: "bad_json" }),
      "홈페이지가 받지 않았습니다 (bad_json). 까닭: 보낸 내용의 모양을 홈페이지가 읽지 못함. 잠시 뒤 다시 보내 보고, 같은 안내가 계속되면 관리자에게 알려 주세요.");
    assertEquals(await msg({ status: 400, code: "consent_required" }),
      "홈페이지가 받지 않았습니다 (consent_required). 까닭: 본인·학부모 동의 확인이 빠짐. 동의를 확인해 표시한 뒤 다시 보내 주세요.");
    assertEquals(await msg({ status: 401, code: "unauthorized", sub: "bad_signature" }),
      "홈페이지가 받지 않았습니다 (bad_signature). 까닭: W-HUB 에서 보낸 것인지 홈페이지가 확인하지 못함. 홈페이지 연결 설정 문제일 수 있으니 관리자에게 알려 주세요.");
    assertEquals(await msg({ status: 409, code: "ingest_in_progress" }),
      "홈페이지가 받지 않았습니다 (ingest_in_progress). 까닭: 같은 내용을 홈페이지가 아직 받는 중. 잠시 뒤 다시 보내 주세요.");
    // 칸 코드가 걸린 칸 없이 오면(예전엔 '잠시 뒤 다시 시도') → 까닭과 고쳐 보내라는 안내
    assertEquals(await msg({ status: 400, code: "bad_row_name" }),
      "홈페이지가 받지 않았습니다 (bad_row_name). 까닭: 이름 길이가 맞지 않음(2~20자). 해당 내용을 고친 뒤 다시 보내 주세요.");
    // 모르는 코드 · 꼴이 틀린 코드 · 코드 없음 → 할 일이 있는 기본 안내
    const ASK = "잠시 뒤 다시 보내 보고, 같은 안내가 계속되면 관리자에게 알려 주세요.";
    assertEquals(await msg({ status: 500, code: "brand_new_code" }), `홈페이지가 받지 않았습니다 (brand_new_code). ${ASK}`);
    assertEquals(await msg({ status: 500, code: "Server Error <b>" }), `홈페이지가 받지 않았습니다. ${ASK}`);
    // 물려받은 이름(constructor · __proto__)이 코드 · 칸 자리로 와도 표 밖 값(함수 글 · [object Object])이 안내에 섞이지 않음
    assertEquals(await msg({ status: 400, code: "constructor" }), `홈페이지가 받지 않았습니다 (constructor). ${ASK}`);
    assertEquals(await msg({ status: 400, code: "bad_row_name", field: "__proto__" }),
      "홈페이지가 받지 않았습니다 (bad_row_name). 걸린 곳: __proto__ — 이름 길이가 맞지 않음(2~20자). 해당 내용을 고친 뒤 다시 보내 주세요.");
    fake.nextFail = { guard: [{ field: "constructor", rule: "constructor" }] };
    assertEquals((await failOfAsync(postToHomepage(cfg, p))).message, "홈페이지 검사에 걸려 받지 않았습니다 (guard_blocked). 걸린 곳: constructor(constructor). 해당 내용을 고친 뒤 다시 보내 주세요.");
  } finally { await fake.close(); }
});
// ---- 검수 Rv137 참고 2: 미리 보기 순서 = 실제 보내는 순서(같은 규칙 하나) ----
type HR = { semester: number; period: string; status: string; level: string; grade: number; school_name: string; name: string; score: number };
const hr = (name: string, school: string, grade: string, score: number): HR => ({ semester: 2, period: "중간", status: "정상", level: grade[0], grade: Number(grade[1]), school_name: school, name, score });
const ALL: Record<HonorGroup, boolean> = { 중1: true, 중2: true, 중3: true, 고등: true };
/** 서버가 보내는 명단(areas/naesin/homepage.ts 와 같은 길: honorGroups → honorListRows → buildHonorsListPayload) */
const sentGroups = async (rows: HR[]) => (await buildHonorsListPayload(listIn({ groups: honorListRows(honorGroups(rows, 2, "중간", 90, ALL)) }))).groups;
Deno.test("명단 ⑦ 미리 보기 줄·순서 = 보내는 줄·순서(검수 Rv137 참고 2): 0.005 안 동점 · 만점 근처 · 무작위", async () => {
  // 원래 점수 순(honorGroups)이면 95.125(별빛) 가 95.13(달빛) 보다 아래지만 보내는 점수는 둘 다 95.13 — 학교 순(달빛 → 별빛)
  const tie = [hr("가나다", "별빛중", "중1", 95.13), hr("라마바", "달빛중", "중1", 95.125), hr("사아자", "별빛중", "중1", 99.995), hr("차카타", "달빛중", "중1", 100)];
  const rawOrder = honorGroups(tie, 2, "중간", 90, ALL)[0][1].map((r) => r.name);
  assertEquals(rawOrder, ["차카타", "사아자", "가나다", "라마바"], "원래 점수 순(예전 미리 보기 순서)");
  const pre = honorListPreview(honorGroups(tie, 2, "중간", 90, ALL));
  assertEquals(pre[0].rows.map((r) => [r.name, r.school, r.score]), [["차O타", "달빛중", 100], ["사O자", "별빛중", 99.99], ["라O바", "달빛중", 95.13], ["가O다", "별빛중", 95.13]]);
  assertEquals(pre, await sentGroups(tie));
  // 무작위(가상 학교·이름, 점수 90~100 소수 0~3자리, 동점 많이): 미리 보기와 보내는 명단이 줄·순서·점수까지 같음
  const schools = ["별빛중", "달빛중", "물빛중", "별빛고", "달빛고"], fam = ["가", "나", "다", "라"], given = ["하늘", "바다", "나무", "구름"];
  for (let t = 0; t < 300; t++) {
    const rows: HR[] = [];
    for (let i = 0, n = 1 + Math.floor(Math.random() * 40); i < n; i++) {
      const d = Math.floor(Math.random() * 4), score = Math.min(100, 90 + Math.floor(Math.random() * 10 * 10 ** d + (Math.random() < 0.2 ? 10 * 10 ** d : 0)) / 10 ** d);
      const sch = schools[Math.floor(Math.random() * schools.length)], grade = sch.endsWith("고") ? `고${1 + Math.floor(Math.random() * 3)}` : `중${1 + Math.floor(Math.random() * 3)}`;
      rows.push(hr(fam[Math.floor(Math.random() * fam.length)] + given[Math.floor(Math.random() * given.length)], sch, grade, score));
    }
    assertEquals(honorListPreview(honorGroups(rows, 2, "중간", 90, ALL)), await sentGroups(rows), `시행 ${t}`);
  }
});

Deno.test("문항 번호: 받는 쪽 규칙과 같게 — 숫자 뒤 마침표는 떼고, 같은 번호 · 받지 않는 글자는 보내기 전에 어느 줄인지 알리고 막음", () => {
  const send = (...nos: string[]) => detailOf(nos.map((no) => ({ no, difficulty: "", form: "", qtype: "", unit: "", content: "", note: "" }) as unknown as Parameters<typeof detailOf>[0][number])).questions.map((q) => q.no);
  const no = (code: string, line: string, ...nos: string[]) => { try { send(...nos); } catch (e) { const x = e as { code: string; message: string }; assertEquals(x.code, code, nos.join("|")); assert(x.message.includes(line), x.message); return; } throw new Error("막지 않음: " + nos.join("|")); };
  assertEquals(send("1", "2.", "13 .", "4번", "서술형  1", "서술형1", "5-(1)", "6·7", "서답형 가상 1-2가"), ["1", "2", "13", "4번", "서술형 1", "서술형1", "5-(1)", "6·7", "서답형 가상 1-2가"]);
  for (const [a, z] of [["1", "01"], ["13", "13 번"], ["13", "13."], ["서술형 1", "서술형  1"]]) no("question_no_twice", "1 · 3번째 줄", a, "가상 99", z);
  no("question_no_twice", "서술형은 '서술형 1' 처럼", "1", "1");
  for (const z of ["①", "3*", "2/3", "(1)", "-1", "1번!"]) no("question_no_char", "(2번째 줄)", "가상 1", z);
  no("question_no_long", "(2번째 줄)", "1", "가".repeat(13)); no("question_no_blank", "(1번째 줄)", "  ", "1");
});

// ---- 받는 쪽 한도(할 일 140번): 한 칸이라도 넘으면 글 전체가 거절되므로 보내기 전에 어느 칸인지 알리고 막는다. 잘라서 보내지 않는다 ----
const many = (n: number, f: (i: number) => Partial<Question>) => Array.from({ length: n }, (_, i) => q({ no: String(i + 1), ...f(i) }));
Deno.test("한도 ① 글자 수: 세부 내용 300 · 난이도 10 · 형태 30 · 유형 30 · 단원 60자까지. 넘으면 어느 문항의 무엇이 몇 자인지 알리고 막음", async () => {
  const send = (qs: Question[], detail = true) => buildAnalysisPayload({ ...analysisIn(), questions: qs, detail });
  for (const [k, what, max] of [["content", "세부 내용이", 300], ["difficulty", "난이도가", 10], ["form", "형태가", 30], ["qtype", "유형이", 30], ["unit", "단원이", 60]] as [keyof Question, string, number][]) {
    await send([q({ no: "12" }), q({ no: "13", [k]: "가".repeat(max) })]);
    const e = await failOfAsync(send([q({ no: "12" }), q({ no: "13", [k]: "가".repeat(max + 1) })]));
    assertEquals([e.status, e.code, e.message.includes(`문항 13의 ${what} ${max}자를 넘습니다(지금 ${max + 1}자)`)], [400, "too_long", true], e.message);
    await send([q({ no: "13", [k]: "가".repeat(max + 1) })], false); // 문항별 표를 끄면 이 칸들의 글자 수는 보지 않음
  }
  // 나가지 않는 글은 세지 않는다: [메모] 뒤 · 단원의 [중2] · (22개정)
  await send([q({ no: "1", content: "가".repeat(300) + "\n[메모] " + "나".repeat(500), unit: "[중2] " + "가".repeat(60) + " (22개정)" })]);
  // 여럿이면 모두 알림(10개까지), 글 내용은 안내에 넣지 않음
  const e = await failOfAsync(send(many(12, () => ({ content: "다".repeat(412) }))));
  assert(e.message.includes("문항 1의 세부 내용이 300자를 넘습니다(지금 412자)") && e.message.includes("문항 10의") && !e.message.includes("문항 11의") && e.message.includes("밖 2개") && !e.message.includes("다다"), e.message);
});
Deno.test("한도를 넘은 문항의 번호가 세 자리까지의 숫자가 아니면 번호를 적지 않고 몇 번째 줄인지로(번호 칸에 적힌 전화번호 · 이름이 안내에 나오지 않게)", async () => {
  const say = async (no: string) => (await failOfAsync(buildAnalysisPayload({ ...analysisIn(), questions: [q({ no: "1" }), q({ no, content: "가".repeat(301) })], detail: true }))).message;
  for (const no of ["13", "13번", "200"]) assert((await say(no)).includes(`문항 ${no}의 세부 내용이 300자를 넘습니다(지금 301자)`), no);
  for (const no of ["010 12345678", "가상이름", "서술형 1"]) { const m = await say(no); assert(m.includes("문항별 표 2번째 줄의 세부 내용이 300자를 넘습니다(지금 301자)") && !m.includes(no), m); }
});
Deno.test("한도 ② 총평 2,000자: 문항별 표를 꺼도 막음 · [메모] 뒤는 세지 않음", async () => {
  await buildAnalysisPayload(analysisIn({ comment: "가".repeat(2000) + "\n[메모] 내부 글" }));
  const e = await failOfAsync(buildAnalysisPayload(analysisIn({ comment: "가".repeat(2001) })));
  assertEquals([e.status, e.code, e.message.includes("총평이 2,000자를 넘습니다(지금 2,001자)")], [400, "too_long", true], e.message);
});
Deno.test("한도 ③ 번호: 숫자는 1부터 200까지(13번 꼴도). 글이 섞인 번호는 그대로", () => {
  const send = (...nos: string[]) => detailOf(nos.map((no) => q({ no }))).questions.map((x) => x.no);
  assertEquals(send("1", "200번", "서술형 201"), ["1", "200번", "서술형 201"]);
  for (const no of ["0", "201", "201번", "00", "99999999999"]) { const e = failOf(() => send("1", no)); assertEquals([e.code, e.message.includes("2번째 줄")], ["question_no_range", true], e.message); }
});
Deno.test("한도 ④ 줄 수: 유형 · 형태 · 난이도 나눔 10줄, 단원별 비중 30줄까지. 넘으면 앞 줄 + '그 외', 문항 수의 합은 그대로", async () => {
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {} };
    const sum = (xs: { count: number }[]) => xs.reduce((a, x) => a + x.count, 0);
    const cells = (i: number, n: number, u: number) => ({ qtype: `유형${i % n}`, form: `형태${i % n}`, difficulty: `난${i % n}`, unit: `단원${i % u}` });
    const a = (await buildAnalysisPayload({ ...analysisIn(), questions: many(66, (i) => cells(i, 11, 33)), detail: true })), x = a.analysis;
    assertEquals([x.type_dist!.length, x.form_dist.length, x.difficulty_dist.length, x.unit_weights.length], [10, 10, 10, 30]);
    assertEquals([x.type_dist!.at(-1), x.form_dist.at(-1)!.form, x.difficulty_dist.at(-1)!.level, x.unit_weights.at(-1)], [{ label: "그 외", count: 12, ratio: 18.2 }, "그 외", "그 외", { unit: "그 외", weight: 12.1, note: "8문항" }]);
    assertEquals([sum(x.type_dist!), sum(x.form_dist), sum(x.difficulty_dist)], [66, 66, 66]);
    assertEquals(x.questions!.map((r) => r.type).includes("유형10"), true, "문항별 표의 값은 그대로");
    assertEquals((await postToHomepage(cfg, a)).ok, true, "받는 쪽이 받음");
    // 꼭 한도까지는 묶지 않음
    const b = (await buildAnalysisPayload({ ...analysisIn(), questions: many(60, (i) => cells(i, 10, 30)), detail: true })).analysis;
    assertEquals([b.type_dist!.length, b.unit_weights.length, JSON.stringify(b).includes("그 외")], [10, 30, false]);
    // '그 외'라는 값이 이미 있으면 한 줄로 합침
    const c = (await buildAnalysisPayload({ ...analysisIn(), questions: many(36, (i) => (i < 12 ? { qtype: "그 외" } : { qtype: `유형${i % 12}` })), detail: true })).analysis;
    assertEquals([c.type_dist!.filter((r) => r.label === "그 외").length, c.type_dist!.length, sum(c.type_dist!)], [1, 10, 36]);
    // 형태가 아주 많아도 출제 경향 · 기본 총평이 길어지지 않음
    const d = (await buildAnalysisPayload({ ...analysisIn({ comment: "" }), questions: many(200, (i) => ({ form: `${"가".repeat(50)}${i}` })) })).analysis;
    assert(d.trend.length <= 2000 && d.overview.length <= 2000, `${d.trend.length} · ${d.overview.length}`);
  } finally { await fake.close(); }
});
Deno.test("출제 경향은 문장으로: 단원 · 형태를 안 적었으면 그 말은 뺌", async () => {
  const trend = async (qs: Question[]) => (await buildAnalysisPayload({ ...analysisIn(), questions: qs })).analysis.trend;
  assertEquals(await trend(many(3, (i) => ({ unit: `단원${i}`, form: i ? "객관식" : "서술형" }))), "2022 개정 교육과정 시험입니다. 출제 단원은 3개이고 문항 형태는 객관식 2문항 · 서술형 1문항입니다.");
  assertEquals(await trend(many(2, () => ({ unit: "단원" }))), "2022 개정 교육과정 시험입니다. 출제 단원은 1개입니다.");
  assertEquals(await trend(many(2, () => ({ form: "객관식" }))), "2022 개정 교육과정 시험입니다. 문항 형태는 객관식 2문항입니다.");
  assertEquals(await trend(many(2, () => ({}))), "2022 개정 교육과정 시험입니다.");
});
Deno.test("기출 분석의 걸린 곳을 쉬운 말로: 문항 번호와 몇 번째 줄 · 개인정보 검사도 같은 말 · 409 는 '총평'을 바꾸라고", async () => {
  const fake = serveHomepage(PORT, SECRET);
  try {
    const cfg: HomepageConfig = { url: fake.url, secret: SECRET, centerMap: {} };
    const p = await buildAnalysisPayload({ ...analysisIn(), questions: [q({ no: "5" }), q({ no: "2", content: "가상 글" }), q({ no: "서술형 1" })], detail: true });
    const at = async (field: string) => { fake.nextFail = { status: 400, code: "new_code_x", field }; return /걸린 곳: (.+?)\. /.exec((await failOfAsync(postToHomepage(cfg, p))).message)?.[1]; };
    for (const [f, w] of [["analysis.questions[1].note", "문항 2(2번째 줄)의 세부 내용"], ["analysis.questions[0].type", "문항 5(1번째 줄)의 유형"], ["analysis.questions[2].difficulty", "문항별 표 3번째 줄의 난이도"],
      ["analysis.questions[9].unit", "문항별 표 10번째 줄의 단원"], ["analysis.questions[1]", "문항 2(2번째 줄)"], ["analysis.questions", "문항별 표"], ["analysis.type_dist", "유형 분포"], ["analysis.type_dist[1].label", "유형 분포 2번째 줄의 이름"],
      ["analysis.unit_weights[0].unit", "단원별 비중 1번째 줄의 단원"], ["analysis.form_dist", "형태 나눔"], ["analysis.difficulty_dist", "난이도 나눔"], ["analysis.overview", "총평"], ["analysis.trend", "출제 경향"], ["summary", "총평 첫 줄"]]) assertEquals(await at(f), w, f);
    assertEquals(await at("analysis.new_field"), "analysis.new_field", "모르는 칸은 그대로");
    // 개인정보 검사: 같은 말로. 전화번호 꼴인 번호는 안내에 나오지 않음
    const pii = async (o: Partial<Question>, comment = "") => (await failOfAsync(buildAnalysisPayload({ ...analysisIn({ comment }), questions: [q({ no: "1" }), q({ no: "2", ...o })], detail: true }))).message;
    for (const [o, c, w] of [[{ content: "문의 010-1111-2222" }, "", "문항 2(2번째 줄)의 세부 내용"], [{}, "첫 줄\n문의 010-1111-2222", "총평"], [{}, "문의 010-1111-2222", "총평 첫 줄"]] as [Partial<Question>, string, string][]) {
      const m = await pii(o, c); assert(m.startsWith(`보낼 내용(${w})에 전화번호`) && !m.includes("1111"), m);
    }
    for (const no of ["01011112222", "010 11112222"]) { const m = await pii({ no }); assert(!m.includes("1111"), m); }
    // 409: 기출 분석 창에는 '설명' 칸이 없다
    fake.nextFail = { status: 409, code: "idempotency_payload_mismatch" };
    assert((await failOfAsync(postToHomepage(cfg, p))).message.endsWith("총평을 조금 바꿔 다시 보내 보고, 같은 안내가 계속되면 관리자에게 알려 주세요."));
    fake.nextFail = { status: 409, code: "idempotency_payload_mismatch" };
    assert((await failOfAsync(postToHomepage(cfg, await buildHonorsListPayload(listIn())))).message.includes("설명을 조금 바꿔"));
  } finally { await fake.close(); }
});
