// 온라인 진단 응시 격리 순수 규칙 시험(8-B, lib/diag_exam_rules.ts). DB 없음 · 시각과 무작위 바이트는 시험이 정한다.
// 자료는 모두 지어낸 것(문항 글·묶음 id·학생 답은 가상).
//   cd tests/server && deno test diag_exam_rules_test.ts
import { deepStrictEqual, notStrictEqual, ok, strictEqual, throws } from "node:assert";
import {
  addFail, audioPlay, CLIENT_TIME_KEYS, codeExpiresAt, codeFail, denyMessage, ENTRY_ALPHABET, ENTRY_FAIL, ENTRY_LEN, entryCodeHash, entryVerdict,
  examClock, examPayload, failBlocked, isOvertime, isSecretKey, MAX_ENTRY_FAILS, maxPlays, newEntryCode, newSessionToken, normalizeEntryCode,
  secretPaths, sessionTokenHash, type SessionRow, sessionVerdict, stripSecrets, SUBMITTED_MSG, submitReply, timeLimitMin,
} from "../../supabase/functions/api/lib/diag_exam_rules.ts";

const T0 = new Date("2026-12-17T01:00:00Z");
const at = (min: number, sec = 0) => new Date(T0.getTime() + min * 60_000 + sec * 1000);
const seq = (start: number) => (n: number) => Uint8Array.from({ length: n }, (_, i) => (start + i) & 255);
const row = (o: Partial<SessionRow> = {}): SessionRow => ({ status: "open", fails: 0, code_expires_at: at(120), ...o });

Deno.test("입장 코드: 8자리 · 32글자(O·0·I·1 없음) · 바이트가 고르게 글자로 · 무작위 1만 개 모두 꼴 맞음", () => {
  strictEqual(ENTRY_ALPHABET.length, 32);
  strictEqual(new Set(ENTRY_ALPHABET).size, 32);
  for (const c of "O0I1") ok(!ENTRY_ALPHABET.includes(c), c);
  strictEqual(newEntryCode(seq(0)), "ABCDEFGH");
  strictEqual(newEntryCode(seq(32)), "ABCDEFGH"); // 32 와 0 은 같은 글자(& 31)
  strictEqual(newEntryCode(seq(24)), "23456789");
  throws(() => newEntryCode(() => new Uint8Array(7)), /rand length/);
  const seen = new Set<string>();
  for (let i = 0; i < 10_000; i++) {
    const c = newEntryCode();
    strictEqual(c.length, ENTRY_LEN);
    strictEqual(normalizeEntryCode(c), c);
    seen.add(c);
  }
  ok(seen.size > 9_990, "겹침이 너무 많음");
  // 바이트 0~255 를 모두 넣으면 글자마다 정확히 8번(치우침 없음)
  const all = Array.from({ length: 32 }, (_, k) => newEntryCode(seq(k * 8))).join("");
  const count = new Map<string, number>();
  for (const c of all) count.set(c, (count.get(c) ?? 0) + 1);
  deepStrictEqual([...count.values()].every((n) => n === 8), true);
});

Deno.test("입장 코드 정리: 소문자·띄어쓰기·하이픈·전각 허용, 헷갈리는 글자·길이·형 틀리면 null(고쳐 맞히지 않음)", () => {
  strictEqual(normalizeEntryCode("abcd-efgh"), "ABCDEFGH");
  strictEqual(normalizeEntryCode(" ab cd ef gh "), "ABCDEFGH");
  strictEqual(normalizeEntryCode("ＡＢＣＤ２３４５"), "ABCD2345");
  for (const bad of ["ABCDEFG", "ABCDEFGHJ", "ABCDEFG0", "ABCDEFGO", "ABCDEFGI", "ABCDEFG1", "ABCDEFG!", "가나다라마바사아", "", "A".repeat(65)]) {
    strictEqual(normalizeEntryCode(bad), null, bad);
  }
  for (const bad of [null, undefined, 12345678, ["ABCDEFGH"], { code: "ABCDEFGH" }]) strictEqual(normalizeEntryCode(bad), null);
});

Deno.test("지문: 코드·세션 토큰은 sha256(64자 16진)만 · 같은 코드 다른 꼴은 같은 지문 · 코드와 토큰은 다른 이름표", async () => {
  const h = await entryCodeHash("ABCD-EFGH");
  ok(h && /^[0-9a-f]{64}$/.test(h));
  strictEqual(await entryCodeHash("abcdefgh"), h);
  notStrictEqual(await entryCodeHash("ABCDEFGJ"), h);
  strictEqual(await entryCodeHash("ABCDEFG0"), null);
  ok(!h!.includes("ABCDEFGH"));
  const t = newSessionToken(seq(0));
  strictEqual(t.length, 24);
  ok(/^[A-Za-z0-9_-]{24}$/.test(t));
  const toks = new Set(Array.from({ length: 2000 }, () => newSessionToken()));
  strictEqual(toks.size, 2000);
  for (const x of toks) ok(/^[A-Za-z0-9_-]{24}$/.test(x));
  const th = await sessionTokenHash(t);
  ok(th && /^[0-9a-f]{64}$/.test(th));
  for (const bad of [t.slice(1), t + "A", t.slice(0, 23) + "=", null, 1]) strictEqual(await sessionTokenHash(bad), null);
  // 같은 글자라도 코드 지문과 토큰 지문은 다름(이름표가 다름)
  notStrictEqual(await sessionTokenHash("ABCDEFGHABCDEFGHABCDEFGH"), await entryCodeHash("ABCDEFGH"));
  throws(() => newSessionToken(() => new Uint8Array(17)), /rand length/);
});

Deno.test("오입력 5회: 코드별은 5번째에 폐기 · 같은 곳은 15분 창 안 5번이면 막고 창이 지나면 0부터", () => {
  strictEqual(MAX_ENTRY_FAILS, 5);
  let r = row();
  for (let i = 1; i <= 4; i++) {
    const f = codeFail(r);
    r = { ...r, ...f };
    strictEqual(r.status, "open", `${i}번째`);
    deepStrictEqual(entryVerdict(r, at(1)), { ok: true });
  }
  r = { ...r, ...codeFail(r) };
  deepStrictEqual([r.fails, r.status], [5, "revoked"]);
  deepStrictEqual(entryVerdict(r, at(1)), { ok: false, why: "revoked" });
  // 상태가 open 이어도 실패 수가 상한이면 막힘(다른 곳에서 숫자만 올린 경우)
  deepStrictEqual(entryVerdict(row({ fails: 5 }), at(1)), { ok: false, why: "revoked" });
  // 이미 쓴 코드에 실패가 쌓여도 상태는 그대로(제출·진행 중 세션을 폐기로 바꾸지 않음)
  strictEqual(codeFail(row({ status: "active", fails: 9 })).status, "active");

  let f = addFail(null, at(0));
  deepStrictEqual(f, { count: 1, since: at(0), blocked: false });
  for (let i = 2; i <= 5; i++) f = addFail(f, at(i));
  deepStrictEqual([f.count, f.blocked], [5, true]);
  strictEqual(failBlocked(f, at(10)), true);
  strictEqual(failBlocked(f, at(14, 59)), true);
  strictEqual(failBlocked(f, at(15)), false); // 창(15분)이 지나면 풀림
  deepStrictEqual(addFail(f, at(15)), { count: 1, since: at(15), blocked: false });
  strictEqual(failBlocked({ count: 4, since: at(0) }, at(1)), false);
  strictEqual(failBlocked(null, at(1)), false);
  // 창 없음(null) = 끝없이 셈
  let g = addFail(null, at(0), null);
  for (let i = 1; i < 5; i++) g = addFail(g, at(i * 1000), null);
  deepStrictEqual([g.count, g.blocked, failBlocked(g, at(99_999), null)], [5, true, true]);
});

Deno.test("입장·계속하기 판정: 만료·사용·폐기·제출 · 학생에게는 까닭을 숨기고 제출만 따로 알림", () => {
  deepStrictEqual(entryVerdict(null, at(1)), { ok: false, why: "none" });
  deepStrictEqual(entryVerdict(row(), at(119, 59)), { ok: true });
  deepStrictEqual(entryVerdict(row(), at(120)), { ok: false, why: "expired" });
  deepStrictEqual(entryVerdict(row({ code_expires_at: null }), at(0)), { ok: false, why: "expired" });
  deepStrictEqual(entryVerdict(row({ status: "active" }), at(1)), { ok: false, why: "used" });
  deepStrictEqual(entryVerdict(row({ status: "revoked" }), at(1)), { ok: false, why: "revoked" });
  deepStrictEqual(entryVerdict(row({ status: "locked" }), at(1)), { ok: false, why: "submitted" });
  // 이어하기 코드(새 open 코드)가 이미 제출된 응시에 묶여 있으면 들어가지 못함
  deepStrictEqual(entryVerdict(row({ attempt_status: "submitted" }), at(1)), { ok: false, why: "submitted" });
  deepStrictEqual(entryVerdict(row({ submitted_at: at(30) }), at(31)), { ok: false, why: "submitted" });

  deepStrictEqual(sessionVerdict(row({ status: "active", attempt_status: "in_progress" })), { ok: true });
  deepStrictEqual(sessionVerdict(null), { ok: false, why: "none" });
  deepStrictEqual(sessionVerdict(row()), { ok: false, why: "none" }); // 시작 전 세션 토큰은 없다
  deepStrictEqual(sessionVerdict(row({ status: "revoked" })), { ok: false, why: "revoked" });
  // 제출 뒤 다시 들어오기: 상태가 잠금이든, 응시가 제출로 바뀌었든, 제출 시각이 있든 모두 막힘
  for (const r of [row({ status: "locked" }), row({ status: "active", attempt_status: "submitted" }), row({ status: "active", submitted_at: at(40) })]) {
    deepStrictEqual(sessionVerdict(r), { ok: false, why: "submitted" });
  }
  for (const w of ["none", "expired", "used", "revoked", "blocked"] as const) strictEqual(denyMessage(w), ENTRY_FAIL);
  strictEqual(denyMessage("submitted"), SUBMITTED_MSG);
});

Deno.test("시간: 서버 시각 기준 남은 초·초과 · 초과해도 제출은 받고 is_overtime 표시 · 제한 없음 · 이상한 제한 값은 제한 없음", () => {
  deepStrictEqual(examClock(T0, 40, at(10)), { deadline: at(40), remaining_sec: 1800, overtime: false, overtime_sec: 0 });
  deepStrictEqual(examClock(T0, 40, at(40)), { deadline: at(40), remaining_sec: 0, overtime: false, overtime_sec: 0 });
  deepStrictEqual(examClock(T0, 40, at(40, 1)), { deadline: at(40), remaining_sec: 0, overtime: true, overtime_sec: 1 });
  // 제출했으면 제출 시각 기준(나중에 열어도 그대로)
  deepStrictEqual(examClock(T0, 40, at(500), at(39)).overtime, false);
  strictEqual(isOvertime(T0, 40, at(39, 59)), false);
  strictEqual(isOvertime(T0, 40, at(41)), true);
  strictEqual(isOvertime(T0, null, at(999)), false);
  deepStrictEqual(examClock(T0, null, at(999)), { deadline: null, remaining_sec: null, overtime: false, overtime_sec: 0 });
  for (const [v, want] of [[40, 40], ["40", 40], [1, 1], [600, 600], [0, null], [-5, null], [601, null], [40.5, null], ["", null], ["abc", null], [null, null], [NaN, null]] as const) {
    strictEqual(timeLimitMin(v), want, String(v));
  }
  ok(CLIENT_TIME_KEYS.includes("started_at") && CLIENT_TIME_KEYS.includes("is_overtime"));
  // 코드 유효 시간: 기본 2시간, 15분~72시간
  deepStrictEqual(codeExpiresAt(T0), at(120));
  deepStrictEqual(codeExpiresAt(T0, 0), at(15));
  deepStrictEqual(codeExpiresAt(T0, 1000), at(72 * 60));
  deepStrictEqual(codeExpiresAt(T0, "3"), at(120));
});

Deno.test("듣기: 묶음별 최대 재생 횟수(기본 1, 0 = 제한 없음) 서버 기록으로 · 다 쓰면 거절하고 기록 그대로 · 이상한 기록 값은 버림", () => {
  for (const [v, want] of [[undefined, 1], [null, 1], [0, 0], ["0", 0], [-1, 1], [2, 2], ["3", 3], [20, 20], [21, 1], [1.5, 1], ["x", 1]] as const) strictEqual(maxPlays(v), want, String(v));
  const b1 = "bundle-가상-1", b2 = "bundle-가상-2";
  let p = audioPlay({}, b1, 2);
  deepStrictEqual(p, { ok: true, plays: { [b1]: 1 }, used: 1, left: 1 });
  p = audioPlay(p.plays, b1, 2);
  deepStrictEqual(p, { ok: true, plays: { [b1]: 2 }, used: 2, left: 0 });
  const before = { ...p.plays };
  const no = audioPlay(p.plays, b1, 2);
  deepStrictEqual(no, { ok: false, plays: { [b1]: 2 }, used: 2, left: 0 });
  deepStrictEqual(p.plays, before); // 원본을 바꾸지 않음
  deepStrictEqual(audioPlay(p.plays, b2, undefined), { ok: true, plays: { [b1]: 2, [b2]: 1 }, used: 1, left: 0 });
  // 화면이 최대치를 바꿔 보내도 서버 값으로 판단 — 여기서는 받은 max 를 정리만 함(21 → 기본 1)
  deepStrictEqual(audioPlay({ [b1]: 1 }, b1, 21).ok, false);
  deepStrictEqual(audioPlay({ [b1]: -3, x: 1.5, y: "2", z: 1 }, b1, 1), { ok: true, plays: { [b1]: 1, z: 1 }, used: 1, left: 0 });
  deepStrictEqual(audioPlay(null, b1, 1).ok, true);
  deepStrictEqual(audioPlay([3], b1, 1).ok, true);
  // 0 = 제한 없음: 늘 되고 남은 횟수는 null(들은 횟수는 기록)
  deepStrictEqual(audioPlay({ [b1]: 7 }, b1, 0), { ok: true, plays: { [b1]: 8 }, used: 8, left: null });
});

const PAPER = {
  id: 7, title: "가상 진단 A", time_limit_min: 40, grades: ["중1", "중2"], score_total: 100,
  bundles_meta: [{ id: "bundle-가상-1", passage: "가상의 지문", model_answer: "지문 모범답안", audio: { media_id: "m1", max_plays: 2 } }],
};
const QUESTIONS = [
  { id: "q1", no: 1, section: "Grammar", type: "객관형", text: "가상 문항 1", choices: [{ label: "1", text: "가" }, { label: "2", text: "나", correct: true }], answer: "2", score: 4, label_type: "number" },
  { id: "q2", no: 2, section: "Writing", type: "주관형", text: "가상 문항 2", model_answer: "가상 모범", Answer: "x", "correct-answer": "y", Points: 6, keywords: ["가상"], feedback: "", AI_Graded: true, 해설: "가상 해설", 배점: 6 },
  { id: "q3", no: 3, section: "Listening", type: "객관형", text: "가상 문항 3", bundle_id: "bundle-가상-1", meta: { nested: [{ maxScore: 3, hint: "괜찮은 칸" }] }, grade: "중1" },
];

Deno.test("비밀 칸 지우기: 정답·모범답안·배점·점수·코멘트·해설을 깊이(대소문자·_-·한글 이름까지) · 원본 그대로 · 학년·지문·보기는 남김", () => {
  for (const k of ["answer", "Answer", "model_answer", "modelAnswer", "correct-answer", "score", "max_score", "Points", "feedback", "comments", "AI_Graded", "정답", "배점", "해설", "score_breakdown", "legacy_row", "score_total", "maxScore", "ai_feedback", "teacherComment", "answer_key", "모범답안", "채점결과"]) ok(isSecretKey(k), k);
  for (const k of ["id", "text", "choices", "label", "grade", "grades", "section", "passage", "bundle_id", "responses", "response", "max_plays", "time_limit_min", "checkpoint", "weighted_order"]) ok(!isSecretKey(k), k);
  const copy = JSON.parse(JSON.stringify(QUESTIONS));
  const out = stripSecrets(QUESTIONS);
  deepStrictEqual(QUESTIONS, copy); // 원본은 그대로
  deepStrictEqual(secretPaths(out), []);
  deepStrictEqual(out[0], { id: "q1", no: 1, section: "Grammar", type: "객관형", text: "가상 문항 1", choices: [{ label: "1", text: "가" }, { label: "2", text: "나" }], label_type: "number" });
  deepStrictEqual(out[1], { id: "q2", no: 2, section: "Writing", type: "주관형", text: "가상 문항 2" });
  deepStrictEqual(out[2].meta, { nested: [{ hint: "괜찮은 칸" }] });
  strictEqual(out[2].grade, "중1");
  // 지우기 전 경로는 모두 찾아냄
  const paths = secretPaths(QUESTIONS);
  for (const p of ["$[0].choices[1].correct", "$[0].answer", "$[0].score", "$[1].model_answer", "$[1].Answer", "$[1].correct-answer", "$[1].Points", "$[1].해설", "$[1].배점", "$[2].meta.nested[0].maxScore"]) ok(paths.includes(p), p);
  // 함수·날짜·깊이
  const d = new Date(T0);
  const o = stripSecrets({ when: d, fn: () => 1, list: [1, "a", null, { score: 1 }] }) as Record<string, unknown>;
  ok(o.when instanceof Date && o.when !== d && (o.when as Date).getTime() === d.getTime());
  ok(!("fn" in o));
  deepStrictEqual(o.list, [1, "a", null, {}]);
  let deep: Record<string, unknown> = { v: 1 };
  for (let i = 0; i < 40; i++) deep = { x: deep };
  throws(() => stripSecrets(deep), /너무 깊습니다/);
});

Deno.test("응시 불러오기 응답: 비밀 칸 0 · 자기 답은 response 로 · 남은 시간·듣기 남은 횟수는 서버 기록으로 · 제출 응답에는 점수 없음", () => {
  const p = examPayload({
    paper: PAPER, bundles: PAPER.bundles_meta, questions: QUESTIONS,
    responses: { q1: "2", q2: "가상 답", q3: 3 as unknown as string },
    clock: examClock(T0, 40, at(25)), plays: { "bundle-가상-1": 1, junk: -1 }, maxPlaysOf: { "bundle-가상-1": 2, "bundle-가상-2": undefined, "bundle-가상-3": 0 },
  });
  deepStrictEqual(secretPaths(p), []);
  deepStrictEqual(p.responses, { q1: "2", q2: "가상 답" });
  strictEqual(p.remaining_sec, 900);
  strictEqual(p.overtime, false);
  deepStrictEqual(p.audio_left, { "bundle-가상-1": 1, "bundle-가상-2": 1, "bundle-가상-3": null });
  strictEqual((p.paper as Record<string, unknown>).score_total, undefined);
  deepStrictEqual((p.paper as Record<string, unknown>).grades, ["중1", "중2"]);
  strictEqual((p.bundles[0] as Record<string, unknown>).model_answer, undefined);
  strictEqual((p.bundles[0] as Record<string, unknown>).passage, "가상의 지문");
  const s = submitReply(at(38));
  deepStrictEqual(s, { ok: true, submitted_at: at(38).toISOString() });
  deepStrictEqual(Object.keys(s).sort(), ["ok", "submitted_at"]);
});

Deno.test("한 번 흐름: 코드 발급 → 4번 틀림 → 맞는 코드로 시작 → 듣기 상한 → 제출(초과 표시) → 같은 세션·코드로 다시 못 들어옴", async () => {
  const code = newEntryCode(seq(100));
  const stored = { hash: await entryCodeHash(code), row: row({ code_expires_at: codeExpiresAt(T0) }) };
  for (let i = 0; i < 4; i++) {
    strictEqual((await entryCodeHash("ZZZZZZZZ")) === stored.hash, false);
    stored.row = { ...stored.row, ...codeFail(stored.row) };
  }
  strictEqual(await entryCodeHash(code.toLowerCase()), stored.hash);
  deepStrictEqual(entryVerdict(stored.row, at(5)), { ok: true });
  const token = newSessionToken(seq(7)), tokenHash = await sessionTokenHash(token);
  stored.row = { ...stored.row, status: "active", attempt_status: "in_progress" };
  deepStrictEqual(entryVerdict(stored.row, at(6)), { ok: false, why: "used" }); // 코드는 소진
  strictEqual(await sessionTokenHash(token), tokenHash);
  deepStrictEqual(sessionVerdict(stored.row), { ok: true });
  let plays: Record<string, number> = {};
  const r1 = audioPlay(plays, "b", 1);
  plays = r1.plays;
  deepStrictEqual([r1.ok, audioPlay(plays, "b", 1).ok], [true, false]);
  const sub = at(5 + 41);
  strictEqual(isOvertime(at(5), 40, sub), true);
  stored.row = { ...stored.row, status: "locked", attempt_status: "submitted", submitted_at: sub };
  deepStrictEqual(sessionVerdict(stored.row), { ok: false, why: "submitted" });
  deepStrictEqual(entryVerdict(stored.row, at(50)), { ok: false, why: "submitted" });
});
