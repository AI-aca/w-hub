// 8-B 서버 시험: 고정 PC 응시(로그인 없음) — 문지기·입장 코드·세션·시간·듣기·제출(lib/diag_exam.ts · areas/diag/exam.ts · areas/diag/sessions.ts).
//   ① 없는 코드는 같은 곳 5회면 막힘 · 코드는 맞고 이름이 틀리면 그 코드에 쌓여 5회면 폐기 ② 정답·모범답안·배점·점수가 응답에 없음
//   ③ 세션 1건 = 응시 1건(다른 세션·다른 시험지 문항은 못 건드림) ④ 시간·듣기 횟수는 서버 기록(화면이 보낸 시간 칸은 무시) ⑤ 제출 뒤 다시 들어오기 불가
//   ⑥ 같은 순간(race): 입장 오입력 수 · 같은 코드로 두 번 시작 · 답 저장 · 듣기 횟수 · 같은 세션 두 번 제출· 30명 동시 제출(세션 30개 한꺼번에).
//   ⑦ 응시 관리: 발급·폐기·이어하기 코드(같은 응시 줄로 이어짐).
// 로컬 Postgres(db_reset 뒤) + 가짜 구글·가짜 파일 저장소. 자료는 모두 지어낸 가상 자료. AI 는 부르지 않는다(키 없음 → AI 대상 문항은 ai_failed).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq, ok } from "node:assert";
import { race, same } from "./race.ts";
import { type J, no, ok200, opts, world } from "./diag_world.ts";
import { secretPaths } from "../../supabase/functions/api/lib/diag_exam_rules.ts";
import { aiIdle } from "../../supabase/functions/api/lib/diag_ai.ts";

const Wd = await world(8105, 8106);
const { sql, call, W, accounts, paper, issue, begin } = Wd;
const P: J = {};

Deno.test({ name: "준비: 계정(진단 편집·보기·문제은행만·작업공간 A) · 영역 켜기 · 가상 시험지", ...opts, fn: async () => {
  await accounts("dx");
  Object.assign(P, await paper("가상 진단 응시 시험지"));
}});

Deno.test({ name: "권한: 코드 발급·목록은 진단 편집만(보기·문제은행만·작업공간 A 거절) · 지운 시험지로는 발급 불가", ...opts, fn: async () => {
  no(await W("dv", "diagSessionIssue", { paper_id: P.pid, taker_name: "가상" }), 403, "보기");
  no(await W("be", "diagSessionIssue", { paper_id: P.pid, taker_name: "가상" }), 403, "문제은행만");
  no(await call({ action: "diagSessions", token: Wd.T.wz, ws: "weiz" }), 403, "작업공간 A");
  no(await W("de", "diagSessionIssue", { paper_id: P.pid, taker_name: " " }), 400, "이름 없음");
  const c = await issue(P.pid);
  ok(/^[A-HJ-NP-Z2-9]{8}$/.test(c.code), c.code);
  const [s] = await sql`select code_hash, session_hash, status, time_limit_min from assess.diag_sessions where id = ${c.id}`;
  eq([s.status, s.time_limit_min, s.session_hash], ["open", 30, null]);
  ok(!JSON.stringify(s).includes(c.code), "코드 글자는 DB 에 없음");
  const rows = ok200(await W("de", "diagSessions", { paper_id: P.pid })).rows as J[];
  ok(rows.some((r) => r.id === c.id) && !JSON.stringify(rows).includes(c.code), "목록에도 코드 없음");
}});

Deno.test({ name: "① 오입력: 없는 코드 5회 → 같은 곳 막힘(맞는 코드도) · 다른 곳은 됨 · 이름 틀림 5회 → 코드 폐기", ...opts, fn: async () => {
  const c = await issue(P.pid, "가상하나"), c2 = await issue(P.pid, "가상하나둘");
  const A = "10.1.1.1";
  for (let i = 0; i < 5; i++) {
    const r = ok200(await call({ action: "diagEnter", code: "ZZZZZZZZ", name: "가상하나" }, A));
    eq(r, { ok: false, reason: i < 4 ? "wrong" : "locked" }, "틀림 답에 남은 횟수 없음(코드가 있는지 드러나지 않게)");
  }
  eq(ok200(await call({ action: "diagEnter", code: "ZZZZZZZY", name: "가상하나" }, A)).reason, "locked", "막힌 곳에서 없는 코드");
  // 검수 Rv274 중간 1: 같은 곳이 막혀도 DB 에 있는 코드와 맞는 이름은 들어간다(학원 PC 여러 대가 한 주소)
  eq(ok200(await call({ action: "diagEnter", code: c.code, name: "가상하나" }, A)).ok, true, "막힌 곳에서도 맞는 코드·이름은 들어감");
  ok(ok200(await call({ action: "diagStart", code: c2.code, name: "가상하나둘" }, A)).session, "막힌 곳에서도 시작");
  const [pf] = await sql`select place_hash from assess.diag_entry_fails where count >= 5`;
  ok(!pf || /^[0-9a-f]{64}$/.test(pf.place_hash), "접속 주소는 지문만");
  const B = "10.1.1.2";
  const e = ok200(await call({ action: "diagEnter", code: c.code.toLowerCase().replace(/(.{4})/, "$1-"), name: " 가상 하나 " }, B));
  eq([e.ok, e.examinee.name, e.examinee.paper_title, e.examinee.time_limit_min], [true, "가상하나", "가상 진단 응시 시험지", 30], "소문자·하이픈·띄어쓰기 허용");
  for (let i = 0; i < 5; i++) {
    const r = ok200(await call({ action: "diagEnter", code: c.code, name: "가상다른" }, B));
    eq(r, { ok: false, reason: i < 4 ? "wrong" : "locked" }, "이름 틀림도 없는 코드와 같은 꼴");
  }
  eq(ok200(await call({ action: "diagEnter", code: c.code, name: "가상하나" }, "10.1.1.3")).reason, "locked", "폐기된 코드는 이름이 맞아도");
  eq((await sql`select status, fails from assess.diag_sessions where id = ${c.id}`)[0], { status: "revoked", fails: 5 });
  eq(ok200(await call({ action: "diagStart", code: c.code, name: "가상하나" }, "10.1.1.4")).ok, false, "폐기 코드로 시작 불가");
  // 선생님 목록에 폐기 까닭: 이름 5회 틀림(fails) · 선생님 폐기(teacher)
  const c3 = await issue(P.pid, "가상하나셋");
  ok200(await W("de", "diagSessionRevoke", { id: c3.id }));
  const why = Object.fromEntries((ok200(await W("de", "diagSessions", { paper_id: P.pid })).rows as J[]).map((r) => [r.id, r.revoke_why]));
  eq([why[c.id], why[c3.id], why[c2.id]], ["fails", "teacher", ""]);
  // 막힌 곳에서 있는 코드의 이름 틀림은 없는 코드와 같은 답(locked) — 그 코드에는 쌓임
  const c4 = await issue(P.pid, "가상하나넷");
  for (let i = 0; i < 5; i++) await call({ action: "diagEnter", code: `QQQQQQQ${"ABCDE"[i]}`, name: "가상" }, "10.1.1.9");
  eq(ok200(await call({ action: "diagEnter", code: c4.code, name: "가상다른" }, "10.1.1.9")).reason, "locked");
  eq((await sql`select fails from assess.diag_sessions where id = ${c4.id}`)[0].fails, 1);
}});

Deno.test({ name: "② 정답 미노출: 시작·불러오기·저장·듣기·제출 응답에 정답·모범답안·배점·점수 없음", ...opts, fn: async () => {
  const b = await begin(P.pid, "가상둘");
  const ld = ok200(await call({ action: "diagLoad", session: b.session }));
  const all: J[] = [ld, ok200(await call({ action: "diagSave", session: b.session, answers: { [P.q[0]]: "2" } })),
    ok200(await call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle }))];
  eq(ld.questions.length, 4);
  eq(ld.remaining_sec > 1700 && ld.remaining_sec <= 1800, true);
  eq(ld.audio_left, { [P.bundle]: 2 });
  eq(ld.questions[0].choices, ["가", "나", "다"]);
  // 응시 화면으로 보낼 때도 거른다(옮겨 온 자료는 저장 거름을 지나지 않음): DB 에 바로 넣은 위험한 글 → 허용 태그만
  const [q0] = await sql`select title_html, passage_html, choices from bank.questions where id = ${P.q[0]}`;
  await sql`update bank.questions set title_html = ${"<u>밑줄</u><img src=x onerror=alert(1)><script>alert(1)</script>"}, passage_html = ${"<b onclick=x>굵게</b>"},
    choices = ${sql.json(["<a href=\"javascript:alert(1)\">가</a>", "나", "다"])} where id = ${P.q[0]}`;
  const bx = await begin(P.pid, "가상둘거름"); // 시험지는 시작할 때의 것이라 넣은 뒤에 시작한 학생으로 본다
  const lx = ok200(await call({ action: "diagLoad", session: bx.session })).questions.find((q: J) => q.id === P.q[0]);
  eq([lx.title_html, lx.passage_html, lx.choices], ["<u>밑줄</u>", "<b>굵게</b>", ["가", "나", "다"]], "불러오기 거름");
  await sql`update bank.questions set title_html = ${q0.title_html}, passage_html = ${q0.passage_html}, choices = ${sql.json(q0.choices)} where id = ${P.q[0]}`;
  all.push(ok200(await call({ action: "diagSubmit", session: b.session, answers: { [P.q[1]]: "apple" } })));
  for (const r of all) {
    eq(secretPaths(r), [], JSON.stringify(r).slice(0, 300));
    const s = JSON.stringify(r);
    for (const bad of ["apple", "(red) car", "가상 모범답안", "가상 작문 모범", "\"score\"", "\"max\""]) ok(!s.includes(bad), `${bad} 노출: ${s.slice(0, 300)}`);
  }
  eq(Object.keys(all[3]).sort(), ["ok", "submitted_at"], "제출 응답은 제출 시각뿐");
}});

Deno.test({ name: "③ 세션 1건 묶임: 다른 세션의 답을 못 씀 · 다른 시험지 문항 번호는 무시 · 꼴 틀린·없는 세션은 같은 말", ...opts, fn: async () => {
  const other = await paper("가상 다른 시험지");
  const x = await begin(P.pid, "가상셋"), y = await begin(P.pid, "가상넷");
  ok200(await call({ action: "diagSave", session: x.session, answers: { [P.q[1]]: "가상 셋 답", [other.q[1]]: "다른 시험지 답" } }));
  const [cnt] = await sql`select count(*)::int as n from assess.item_scores where attempt_id = ${x.attempt} and answer is not null`;
  eq(cnt.n, 1, "자기 시험지 문항만");
  eq(ok200(await call({ action: "diagLoad", session: y.session })).responses, {}, "다른 응시의 답은 안 보임");
  const m1 = no(await call({ action: "diagLoad", session: "x".repeat(24) }), 404), m2 = no(await call({ action: "diagLoad", session: "짧음" }), 404);
  eq(m1.error, m2.error);
  eq((await sql`select count(*)::int as n from assess.attempts where id in (${x.attempt}, ${y.attempt}) and status = 'in_progress'`)[0].n, 2);
}});

Deno.test({ name: "④ 시간·듣기 서버 강제: 화면이 보낸 시간 칸 무시 · 시간 끝나면 저장·듣기 거절 · 제출은 받고 초과 표시(새 답은 안 씀) · 듣기 횟수는 화면을 연 동안 그대로 · 새로 고침 · 이어하기 코드면 다시 들음", ...opts, fn: async () => {
  const b = await begin(P.pid, "가상다섯");
  ok200(await call({ action: "diagSave", session: b.session, answers: { [P.q[1]]: "제때 답" }, started_at: "2000-01-01T00:00:00Z", remaining_sec: 99999 }));
  eq((await sql`select started_at > now() - interval '1 minute' as fresh from assess.attempts where id = ${b.attempt}`)[0].fresh, true, "시작 시각은 서버 값");
  eq(ok200(await call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle })).left, 1);
  eq(ok200(await call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle })).left, 0);
  eq(no(await call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle }), 409).code, "audio_used");
  ok200(await call({ action: "diagSave", session: b.session, answers: { [P.q[1]]: "제때 답" } }));
  eq(no(await call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle }), 409).code, "audio_used", "답을 저장해도 횟수는 그대로");
  const started = async () => (await sql`select started_at from assess.attempts where id = ${b.attempt}`)[0].started_at;
  const t0 = await started();
  // 새로 고침(같은 세션으로 다시 엶) = 다시 들음. 새로 연 화면에서도 횟수 제한은 그대로
  eq(ok200(await call({ action: "diagLoad", session: b.session })).audio_left, { [P.bundle]: 2 }, "새로 고침하면 다시 들음(원본과 같음)");
  for (const left of [1, 0]) eq(ok200(await call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle })).left, left);
  eq(no(await call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle }), 409).code, "audio_used", "새로 연 화면에서도 횟수 제한");
  // 이어하기 코드 → 같은 응시 줄, 답 · 시작 시각 그대로, 듣기는 처음부터
  const r = ok200(await W("de", "diagSessionResume", { id: b.id }));
  no(await call({ action: "diagLoad", session: b.session }), 404, "옛 세션 끊김");
  const s2 = ok200(await call({ action: "diagStart", code: r.code, name: "가상다섯" }, "10.7.7.7"));
  eq((await sql`select attempt_id::int as a from assess.diag_sessions where id = ${b.id}`)[0].a, b.attempt, "같은 응시 줄");
  const l2 = ok200(await call({ action: "diagLoad", session: s2.session }));
  eq([l2.audio_left, l2.responses[String(P.q[1])]], [{ [P.bundle]: 2 }, "제때 답"], "답 이어짐 · 다시 들음");
  eq(await started(), t0, "시작 시각 그대로");
  eq(ok200(await call({ action: "diagAudioPlay", session: s2.session, bundle_id: P.bundle })).left, 1, "이어하기 뒤 다시 들림");
  // 시간 끝: 시작을 32분 전으로(제한 30분 + 여유 60초를 1분 넘김). 31분이면 '여유 60초'와 딱 맞아 그 사이 흐른 몇 ms 로만 넘겨서,
  //   DB 시각(now())과 서버 시각(new Date())이 1ms 만 어긋나도 초과 60초로 저장이 받아졌다(#287 CI 50160633742). 경계 값은 diag_exam_rules_test 의 examClock 이 본다
  await sql`update assess.diag_sessions set started_at = now() - interval '32 minutes' where id = ${b.id}`;
  eq(no(await call({ action: "diagSave", session: s2.session, answers: { [P.q[1]]: "늦은 답" } }), 409).code, "time_over");
  eq(ok200(await call({ action: "diagLoad", session: s2.session })).remaining_sec, 0);
  const late = ok200(await call({ action: "diagSubmit", session: s2.session, answers: { [P.q[1]]: "늦은 답", [P.q[0]]: "" } }));
  eq([Object.keys(late).sort(), late.not_saved], [["not_saved", "ok", "submitted_at"], [P.q[1]]], "안 쓴 답의 문항 번호만 알림(저장된 것과 같은 빈 답은 빼고 · 점수 없음)");
  const [a] = await sql`select is_overtime, status from assess.attempts where id = ${b.attempt}`;
  eq([a.is_overtime, a.status], [true, "submitted"]);
  eq((await sql`select s.answer from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${b.attempt} and i.bank_question_id = ${P.q[1]}`)[0].answer, "제때 답", "늦은 답은 안 씀");
}});

Deno.test({ name: "④-2 그만두기(quit): 답 저장 · 세션 닫힘(옛 세션·옛 코드 못 씀) · 목록에서 '그만둠'으로 구별(코드 기한 = 시작 시각) · 이어하기 코드로 같은 응시 줄", ...opts, fn: async () => {
  const b = await begin(P.pid, "가상그만");
  eq(ok200(await call({ action: "diagSave", session: b.session, answers: { [P.q[1]]: "그만 전 답" }, quit: true })).quit, true);
  no(await call({ action: "diagLoad", session: b.session }), 404, "그만둔 세션 끊김");
  const [s] = await sql`select status, code_expires_at <= started_at as quit_mark from assess.diag_sessions where id = ${b.id}`;
  eq([s.status, s.quit_mark], ["open", true]);
  eq(ok200(await call({ action: "diagEnter", code: b.code, name: "가상그만" }, "10.8.8.8")).reason, "expired", "처음 코드로는 다시 못 들어옴");
  const row = (ok200(await W("de", "diagSessions", { paper_id: P.pid })).rows as J[]).find((r) => r.id === b.id)!;
  ok(row.attempt_id && Date.parse(row.code_expires_at) <= Date.parse(row.started_at), "목록 값으로 그만둠을 가림");
  const r = ok200(await W("de", "diagSessionResume", { id: b.id }));
  const e = ok200(await call({ action: "diagEnter", code: r.code, name: "가상그만" }, "10.8.8.9"));
  eq(e.examinee.resumed, true, "이어하기 입장은 표시");
  const row2 = (ok200(await W("de", "diagSessions", { paper_id: P.pid })).rows as J[]).find((x) => x.id === b.id)!;
  ok(Date.parse(row2.code_expires_at) > Date.parse(row2.started_at), "이어하기 코드는 그만둠 표시가 아님");
  const s2 = ok200(await call({ action: "diagStart", code: r.code, name: "가상그만" }, "10.8.8.9"));
  eq(ok200(await call({ action: "diagLoad", session: s2.session })).responses[String(P.q[1])], "그만 전 답", "답 이어짐");
  eq(ok200(await call({ action: "diagEnter", code: (await issue(P.pid, "가상새로")).code, name: "가상새로" }, "10.8.8.7")).examinee.resumed, false, "처음 입장은 아님");
}});

Deno.test({ name: "⑤ 제출 뒤 다시 들어오기 불가: 같은 세션(불러오기·저장·듣기·제출) · 같은 코드(입장·시작) · 폐기·이어하기 불가", ...opts, fn: async () => {
  const b = await begin(P.pid, "가상여섯");
  ok200(await call({ action: "diagSave", session: b.session, answers: { [P.q[1]]: "가상 처음 답" } }));
  const first = ok200(await call({ action: "diagSubmit", session: b.session }));
  for (const a of ["diagLoad", "diagSave", "diagAudioPlay"]) eq(no(await call({ action: a, session: b.session, bundle_id: P.bundle }), 409, a).code, "submitted");
  // 같은 세션이 제출을 다시 보냄(응답을 못 받은 화면의 재시도) → 오류가 아니라 같은 제출 결과 · 새 답은 쓰지 않음(검수 Rv274 낮음 2)
  const again = ok200(await call({ action: "diagSubmit", session: b.session, answers: { [P.q[1]]: "가상 늦은 답" } }));
  eq(first.again, undefined, "처음 제출에는 없음");
  eq(again, { ...first, again: true }, "같은 제출 결과 · 다시 보낸 것임을 알림");
  eq(Object.keys(again).sort(), ["again", "ok", "submitted_at"], "점수 · 정답은 없음");
  eq((await sql`select s.answer from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${b.attempt} and i.bank_question_id = ${P.q[1]}`)[0].answer, "가상 처음 답");
  eq(ok200(await call({ action: "diagEnter", code: b.code, name: "가상여섯" }, "10.2.2.2")).reason, "used");
  eq(ok200(await call({ action: "diagStart", code: b.code, name: "가상여섯" }, "10.2.2.2")).reason, "used");
  no(await W("de", "diagSessionRevoke", { id: b.id }), 409, "제출 뒤 폐기");
  no(await W("de", "diagSessionResume", { id: b.id }), 409, "제출 뒤 이어하기");
  const c = await issue(P.pid, "가상일곱");
  ok200(await W("de", "diagSessionRevoke", { id: c.id }));
  eq(ok200(await call({ action: "diagEnter", code: c.code, name: "가상일곱" }, "10.2.2.3")).reason, "locked", "폐기한 코드");
  no(await W("de", "diagSessionResume", { id: c.id }), 409, "시작 전은 이어하기 대신 새로 발급");
}});

Deno.test({ name: "영역 꺼짐: 코드·세션 모두 없는 값과 같은 말", ...opts, fn: async () => {
  const b = await begin(P.pid, "가상여덟");
  const c = await issue(P.pid, "가상아홉");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'yonsei' and area = 'scores_diag'`;
  try {
    eq(ok200(await call({ action: "diagEnter", code: c.code, name: "가상아홉" }, "10.3.3.3")).reason, "wrong");
    no(await call({ action: "diagLoad", session: b.session }), 404);
  } finally { await sql`update core.workspace_areas set ready = true where workspace_id = 'yonsei' and area = 'scores_diag'`; }
}});

Deno.test({ name: "⑥ 같은 순간: 입장 오입력 수 · 같은 코드 두 번 시작 · 답 저장 · 듣기 횟수 · 제출(같은 세션 둘 + 다른 세션 셋)", ...opts, fn: async () => {
  let k = 0;
  await race(["diagEnter"], {
    rounds: 3, setup: () => `10.5.5.${k++}`,
    calls: same(3, (ip: string) => call({ action: "diagEnter", code: "YYYYYYYY", name: "가상" }, ip)),
    statuses: [200, 200, 200],
    check: async (rs, ip: string) => {
      eq(rs.map((r) => r.json.reason), ["wrong", "wrong", "wrong"]);
      const [f] = await sql`select count from assess.diag_entry_fails where place_hash = encode(sha256(convert_to(${"diag-place:" + ip}, 'UTF8')), 'hex')`;
      eq(f.count, 3, "수가 빠지지 않음");
    },
  });
  await race(["diagStart"], {
    rounds: 3, setup: () => issue(P.pid, "가상동시"),
    calls: same(2, (c: J, i) => call({ action: "diagStart", code: c.code, name: "가상동시" }, `10.6.6.${i}`)),
    check: async (rs, c: J) => {
      eq(rs.map((r) => r.json.ok).sort(), [false, true], "한 번만 시작");
      eq((await sql`select count(*)::int as n from assess.attempts a join assess.diag_sessions s on s.attempt_id = a.id where s.id = ${c.id}`)[0].n, 1);
      eq((await sql`select count(*)::int as n from assess.attempts where taker_name = '가상동시' and started_at > now() - interval '5 seconds'`)[0].n >= 1, true);
    },
  });
  await race(["diagSave"], {
    rounds: 3, setup: () => begin(P.pid, "가상저장"),
    calls: same(3, (b: J, i) => call({ action: "diagSave", session: b.session, answers: { [P.q[1]]: `답${i}` } })),
    statuses: [200, 200, 200],
    check: async (_rs, b: J) => {
      const r = await sql`select s.answer from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${b.attempt} and i.bank_question_id = ${P.q[1]}`;
      eq(r.length, 1); ok(["답0", "답1", "답2"].includes(r[0].answer));
    },
  });
  await race(["diagAudioPlay"], {
    rounds: 3, setup: () => begin(P.pid, "가상듣기"),
    calls: same(3, (b: J) => call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle })),
    statuses: [200, 200, 409],
    check: async (_rs, b: J) => eq((await sql`select audio_plays from assess.attempts where id = ${b.attempt}`)[0].audio_plays, { [P.bundle]: 2 }),
  });
  // 같은 화면을 한꺼번에 여럿 열어도(새로 고침 연타) 횟수만 비고 답은 그대로
  await race(["diagLoad"], {
    rounds: 3, setup: async () => {
      const b = await begin(P.pid, "가상열기");
      ok200(await call({ action: "diagSave", session: b.session, answers: { [P.q[1]]: "그대로" } }));
      ok200(await call({ action: "diagAudioPlay", session: b.session, bundle_id: P.bundle }));
      return b;
    },
    calls: same(3, (b: J) => call({ action: "diagLoad", session: b.session })),
    statuses: [200, 200, 200],
    check: async (rs, b: J) => {
      eq(rs.map((r) => [r.json.audio_left[P.bundle], r.json.responses[String(P.q[1])]]), [[2, "그대로"], [2, "그대로"], [2, "그대로"]]);
      eq((await sql`select audio_plays from assess.attempts where id = ${b.attempt}`)[0].audio_plays, {});
    },
  });
  await race(["diagSubmit"], {
    rounds: 3, setup: async () => [await begin(P.pid, "가상제출"), await begin(P.pid, "가상제출2"), await begin(P.pid, "가상제출3"), await begin(P.pid, "가상제출4")],
    calls: [(b: J[]) => call({ action: "diagSubmit", session: b[0].session }), (b: J[]) => call({ action: "diagSubmit", session: b[0].session }),
      (b: J[]) => call({ action: "diagSubmit", session: b[1].session }), (b: J[]) => call({ action: "diagSubmit", session: b[2].session }),
      (b: J[]) => call({ action: "diagSubmit", session: b[3].session })],
    check: async (rs, b: J[]) => {
      eq(rs.slice(0, 2).map((r) => r.status), [200, 200], "같은 세션 두 번 → 둘 다 같은 제출 결과");
      eq(rs[0].json.submitted_at, rs[1].json.submitted_at, "제출은 한 번(같은 시각)");
      eq(rs.slice(2).map((r) => r.status), [200, 200, 200]);
      const st = await sql`select status, submitted_at is not null as done from assess.attempts where id = any(${b.map((x) => x.attempt)}::bigint[])`;
      eq(st.every((r) => r.status === "submitted" && r.done), true);
    },
  });
}});

Deno.test({ name: "⑥-2 30명 동시 제출: 서로 다른 세션 30개를 한꺼번에 → 빠짐·겹침 없이 30건 제출 · 1단계 자동 채점(문항 줄 넷씩)", ...opts, fn: async () => {
  const bs: J[] = [];
  for (let i = 0; i < 30; i++) bs.push(await begin(P.pid, `가상동시${i + 1}`, "중2", `10.30.0.${i + 1}`));
  const ans = (b: J) => ({ [P.q[0]]: "2", [P.q[1]]: "apple", [P.q[2]]: "가상 작문", [P.q[3]]: "1,3" });
  const rs = await Promise.all(bs.map((b) => call({ action: "diagSubmit", session: b.session, answers: ans(b) })));
  eq(rs.map((r) => r.status), Array(30).fill(200), "모두 받음");
  const ids = bs.map((b) => b.attempt as number);
  eq(new Set(ids).size, 30, "응시 줄 30개(겹침 없음)");
  const st = await sql`select a.id, a.status, a.submitted_at is not null as done, count(s.*)::int as n,
      count(s.*) filter (where i.area in ('Listening', 'Grammar', 'Reading') and s.score is not null)::int as auto
    from assess.attempts a join assess.item_scores s on s.attempt_id = a.id join assess.items i on i.id = s.item_id
    where a.id = any(${ids}::bigint[]) group by a.id, a.status, a.submitted_at`;
  eq(st.length, 30, "30건 모두 채점 줄 있음");
  eq(st.every((r) => r.status === "submitted" && r.done && r.n === 4 && r.auto === 3), true, "제출·문항 줄 넷·자동 채점 셋");
  eq((await sql`select count(*)::int as n from assess.diag_sessions where attempt_id = any(${ids}::bigint[]) and status = 'locked'`)[0].n, 30, "세션 30개 잠금");
}});

Deno.test({ name: "⑦ 같은 순간(응시 관리): 같은 열쇠로 두 번 발급 → 한 줄 · 폐기 두 번 · 이어하기 두 번(마지막 코드만 쓸 수 있음)", ...opts, fn: async () => {
  await race(["diagSessionIssue"], {
    rounds: 3, setup: () => Wd.key(),
    calls: same(2, (ck: string) => W("de", "diagSessionIssue", { client_key: ck, paper_id: P.pid, taker_name: "가상발급" })),
    statuses: [200, 200],
    check: async (rs) => {
      eq(rs.filter((r) => r.json.again).length, 1, "하나는 다시 보내기");
      eq(new Set(rs.map((r) => r.json.id)).size, 1, "같은 줄");
    },
  });
  await race(["diagSessionRevoke"], {
    rounds: 3, setup: () => issue(P.pid, "가상폐기"),
    calls: same(2, (c: J) => W("de", "diagSessionRevoke", { id: c.id })),
    statuses: [200, 200],
    check: async (_rs, c: J) => eq((await sql`select status from assess.diag_sessions where id = ${c.id}`)[0].status, "revoked"),
  });
  await race(["diagSessionResume"], {
    rounds: 3, setup: () => begin(P.pid, "가상이어"),
    calls: same(2, (b: J) => W("de", "diagSessionResume", { id: b.id })),
    statuses: [200, 200],
    check: async (rs, b: J) => {
      const okd = [];
      for (const r of rs) okd.push(ok200(await call({ action: "diagEnter", code: r.json.code, name: "가상이어" }, "10.8.8.8")).ok);
      eq(okd.filter(Boolean).length, 1, "한 코드만 살아 있음");
      eq((await sql`select status from assess.diag_sessions where id = ${b.id}`)[0].status, "open");
    },
  });
}});

Deno.test({ name: "⑧ 제출로 마감(검수 Rv274 낮음 6): 응시 중 폐기한 응시만 · 저장된 답으로 1단계 채점 · 한 번 더 눌러도 그대로 · 같은 순간 둘", ...opts, fn: async () => {
  const b = await begin(P.pid, "가상마감");
  ok200(await call({ action: "diagSave", session: b.session, answers: { [P.q[0]]: "2", [P.q[1]]: "apple" } }));
  eq(no(await W("de", "diagSessionClose", { id: b.id }), 409).code, "not_revoked", "응시 중이면 먼저 폐기");
  no(await W("dv", "diagSessionClose", { id: b.id }), 403, "보기 권한");
  const c = await issue(P.pid, "가상마감전");
  ok200(await W("de", "diagSessionRevoke", { id: c.id }));
  eq(no(await W("de", "diagSessionClose", { id: c.id }), 409).code, "not_started", "시작 전은 마감할 답 없음");
  ok200(await W("de", "diagSessionRevoke", { id: b.id }));
  const r = ok200(await W("de", "diagSessionClose", { id: b.id }));
  ok(!r.again && (r.rows as J[]).some((x) => x.id === b.id && x.status === "locked" && x.revoke_why === "teacher"));
  const [a] = await sql`select status, submitted_at is not null as done, is_overtime, total_score::float8 as total from assess.attempts where id = ${b.attempt}`;
  eq([a.status, a.done, a.is_overtime, a.total], ["submitted", true, false, 5], "저장된 답으로 자동 채점(2 + 3)");
  eq(ok200(await W("de", "diagSessionClose", { id: b.id })).again, true, "한 번 더 눌러도 안전");
  no(await call({ action: "diagSave", session: b.session, answers: { [P.q[0]]: "1" } }), 409, "학생 화면은 제출됨");
  await race(["diagSessionClose"], {
    rounds: 3, setup: async () => { const x = await begin(P.pid, "가상동시마감"); ok200(await W("de", "diagSessionRevoke", { id: x.id })); return x; },
    calls: same(2, (x: J) => W("de", "diagSessionClose", { id: x.id })),
    statuses: [200, 200],
    check: async (rs, x: J) => {
      eq(rs.filter((q) => q.json.again).length, 1, "한쪽만 마감");
      eq((await sql`select status from assess.attempts where id = ${x.attempt}`)[0].status, "submitted");
    },
  });
}});

Deno.test({ name: "닫기", ...opts, fn: async () => { await aiIdle(); await sql.end(); } });
