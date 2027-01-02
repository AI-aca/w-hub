// 8-B 서버 시험: 채점·평가(areas/diag/{grade,attempts,manual,report,comments,classavg,stats}.ts · lib/diag_grade.ts · lib/diag_ai.ts).
//   ① 제출 즉시 1단계 자동 채점(객관형 전부 맞아야 · 주관형 키워드·괄호 펼침) ② AI 키·지시문 없음 → AI 대상은 점수 빈 칸 + ai_failed
//   ③ 가짜 AI 채점(점수 반올림·만점으로 자름) ④ AI 실패(500) → ai_failed → [AI 채점 다시 하기]로 채워짐
//   ④-2 제출 응답은 AI 를 기다리지 않음 · 주관형 한꺼번에(상한) · 문항·묶음 그림 보냄 · 뒤 작업 끊김 → 다시 하기(검수 Rv274 낮음 1·2) ⑤ 선생님 점수 고치기·확정(만점 넘김·0.5 단위·ver)
//   ⑥ 점수 직접 넣기(문항별·영역별, 새로·고치기) ⑦ 성적표(백분위·학급 추천·학급 평균) · 통계 · 학급 평균 저장 · 코멘트(손·AI) · 응시 기록 고치기·지우기 ⑦-2 여럿 지우기·되살리기
//   ⑧ 권한(보기는 성적표·기록·통계만) ⑨ 같은 순간(race): 채점 저장 · AI 채점 · 기록 고치기·지우기 · 점수 직접 넣기 · 코멘트 · AI 코멘트 · 학급 평균 · 다시 채점.
//   ⑪ 다시 채점(정답을 바로잡은 뒤): 먼저 보임 → 보인 것과 같을 때만 바꿈 · 손으로 고친 점수 · 서술형 · 직접 넣은 점수는 그대로 ⑫ 성적표 모집단 = 채점이 끝난 응시 · 통계의 만점은 시험지의 지금 만점
// 로컬 Postgres(db_reset 뒤) + 가짜 구글·가짜 파일 저장소·가짜 AI(구글 AI 주소만 가로챔). 자료는 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq, ok } from "node:assert";
import { race, same } from "./race.ts";
import { AI, type J, no, ok200, opts, SECTIONS5, world } from "./diag_world.ts";
import { AI_PARALLEL, aiIdle, aiPeak } from "../../supabase/functions/api/lib/diag_ai.ts";

const Wd = await world(8107, 8108);
const { named } = await import("../../supabase/functions/api/areas/diag/comments.ts"); // 가짜 세계(환경) 뒤에 들임
const { LIST_MAX } = await import("../../supabase/functions/api/areas/diag/attempts.ts");
const { sql, call, W, key, accounts, paper, issue, begin } = Wd;
const P: J = {};
const scores = async (attempt: number) => Object.fromEntries((await sql`select i.bank_question_id::int as q, s.score::float8 as score, s.correct, s.ai_graded, s.ai_failed, s.feedback
  from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${attempt}`).map((r) => [r.q, r]));
const att = async (id: number) => (await sql`select total_score::float8 as total, max_score::float8 as max, grade_status, ver from assess.attempts where id = ${id}`)[0];
/** 응시 → 답 → 제출(AI 채점은 제출 응답 뒤에서 돌므로 끝날 때까지 기다림) */
async function sit(name: string, answers: J, grade = "중2") {
  const b = await begin(P.pid, name, grade);
  ok200(await call({ action: "diagSubmit", session: b.session, answers }));
  await aiIdle();
  return b.attempt as number;
}
const AIKEYS = async () => {
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`;
  await sql`delete from ai.prompts where workspace_id = 'yonsei' and area = 'diag'`;
  for (const [k, t] of [["common", "가상 공통"], ["grade", "<<GRADE>>"], ["overall", "<<OVERALL>>"], ["section", "<<SECTION>>"]]) {
    await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('yonsei', 'diag', ${k}, 1, ${t})`;
  }
};

Deno.test({ name: "준비: 계정 · 영역 · 가상 시험지(객관형 2 · 주관형 키워드 1 · 주관형 AI 1)", ...opts, fn: async () => {
  await accounts("dg");
  Object.assign(P, await paper("가상 채점 시험지"));
}});

Deno.test({ name: "① ② 제출 즉시 1단계: 객관형(순서 무관·전부 맞아야) · 주관형 키워드(괄호 펼침) · AI 대상은 키 없으면 ai_failed · 상태 ungraded", ...opts, fn: async () => {
  const a = await sit("가상채점하나", { [P.q[0]]: "2", [P.q[1]]: "it is a car", [P.q[2]]: "가상 작문 답", [P.q[3]]: "3,1" });
  const s = await scores(a);
  eq([s[P.q[0]].score, s[P.q[0]].correct, s[P.q[1]].score, s[P.q[3]].score], [2, true, 3, 1]);
  eq([s[P.q[2]].score, s[P.q[2]].ai_failed], [null, true], "AI 키 없음");
  eq(await att(a).then((x) => [x.total, x.max, x.grade_status]), [6, 10, "ungraded"]);
  const b = await sit("가상채점둘", { [P.q[0]]: "1", [P.q[3]]: "1" });
  const t = await scores(b);
  eq([t[P.q[0]].score, t[P.q[1]].score, t[P.q[2]].score, t[P.q[3]].score], [0, 0, 0, 0], "틀림·빈 답은 0(빈 주관형은 AI 안 감)");
  eq((await att(b)).grade_status, "graded");
  P.a1 = a; P.a2 = b;
}});

Deno.test({ name: "채점 목록의 답안 수: 답을 쓴 문항 수와 모든 문항 수(빈칸 · 띄어쓰기만 있는 답은 뺌) · 점수만 직접 넣은 기록은 0", ...opts, fn: async () => {
  const c = await sit("가상답안셋", { [P.q[0]]: "2", [P.q[1]]: "   ", [P.q[2]]: "가상 답", [P.q[3]]: "1" });
  const man = async (name: string, more: J) => ok200(await W("owner", "diagManualSave", { paper_id: P.pid, client_key: crypto.randomUUID(),
    values: { taker_name: name, grade: "중2", class_name: "", test_date: "2026-03-02", items: {}, sections: {}, ...more } })).id as number;
  const byItem = await man("가상직접문항", { mode: "items", items: { [P.q[0]]: 2 } }), bySec = await man("가상직접영역", { mode: "sections", sections: { Reading: 1 } });
  const rows = ok200(await W("de", "diagGradeList", { paper_id: P.pid })).rows as J[];
  const of = (id: number) => { const r = rows.find((x) => x.id === id)!; return [r.answered, r.items]; };
  eq([of(c), of(P.a1), of(P.a2), of(byItem), of(bySec)], [[3, 4], [4, 4], [2, 4], [0, 4], [0, 0]]);
  await sql`update assess.attempts set deleted_at = now() where id = any(${[c, byItem, bySec]}::bigint[])`; // 뒤 시험의 수에 섞이지 않게
}});

Deno.test({ name: "③ ④ 가짜 AI 채점 · 실패(500) → ai_failed → 다시 하기", ...opts, fn: async () => {
  await AIKEYS();
  AI.mode = "ok"; AI.score = 3.4; AI.calls.length = 0;
  const a = await sit("가상AI", { [P.q[0]]: "2", [P.q[2]]: "가상 긴 작문" });
  const s = await scores(a);
  eq([s[P.q[2]].score, s[P.q[2]].ai_graded, s[P.q[2]].ai_failed, s[P.q[2]].feedback], [3, true, false, "가상 채점 풀이"], "반올림");
  ok(AI.calls.some((c) => c.includes("가상 공통") && c.includes("<<GRADE>>") && c.includes("가상 긴 작문")), "공통 + 채점 지시문 + 학생 답");
  eq((await att(a)).grade_status, "graded");
  AI.score = 99;
  const big = await sit("가상AI큰", { [P.q[2]]: "가상" });
  eq((await scores(big))[P.q[2]].score, 4, "만점으로 자름");
  AI.mode = "err";
  const f = await sit("가상AI실패", { [P.q[2]]: "가상 실패 답" });
  eq([(await scores(f))[P.q[2]].score, (await scores(f))[P.q[2]].ai_failed, (await att(f)).grade_status], [null, true, "ungraded"]);
  AI.mode = "ok"; AI.score = 2;
  const r = ok200(await W("de", "diagGradeAi", { attempt_id: f }));
  eq([r.graded, r.failed, r.attempt.grade_status], [1, 0, "graded"]);
  eq((await scores(f))[P.q[2]].score, 2);
  // 앞 시험의 ai_failed(키 없음) 응시도 다시 하기로 채움
  eq(ok200(await W("de", "diagGradeAi", { attempt_id: P.a1 })).graded, 1);
}});

Deno.test({ name: "④-2 문항마다 마지막으로 매긴 것이 AI 인지: AI 가 막 채움 → 참 · 선생님이 고치면 거짓('AI 가 매김' 표시는 그대로) · 비운 뒤 AI 가 다시 채우면 참", ...opts, fn: async () => {
  await AIKEYS();
  AI.mode = "ok"; AI.score = 1;
  const a = await sit("가상AI뒤손", { [P.q[0]]: "2", [P.q[2]]: "가상 작문" });
  const look = async () => {
    const g = ok200(await W("de", "diagGradeGet", { attempt_id: a }));
    const of = (q: number) => { const i = g.items.find((x: J) => x.question_id === q); return [i.score, i.ai_graded, i.ai_last]; };
    return { ver: g.attempt.ver, item: g.items.find((x: J) => x.question_id === P.q[2]).item_id, ai: of(P.q[2]), auto: of(P.q[0]) };
  };
  const one = await look();
  eq([one.ai, one.auto], [[1, true, true], [2, false, false]], "AI 가 막 채운 문항만 참");
  const saved = ok200(await W("de", "diagGradeSave", { attempt_id: a, ver: one.ver, scores: { [one.item]: 3 } }));
  eq(saved.items.find((x: J) => x.item_id === one.item).ai_last, false, "저장 답에도 들어 있음");
  const two = await look();
  eq(two.ai, [3, true, false], "선생님이 고친 뒤: 표시는 남고 마지막은 사람");
  const stale = ok200(await W("de", "diagGradeSave", { attempt_id: a, ver: one.ver, scores: { [one.item]: 2 } }));
  eq([stale.conflict, stale.items.find((x: J) => x.item_id === one.item).ai_last], [true, false], "막힌 저장의 답에도 들어 있음");
  ok200(await W("de", "diagGradeSave", { attempt_id: a, ver: two.ver, scores: { [one.item]: null } }));
  eq((await look()).ai, [null, true, false], "비운 것도 사람");
  ok200(await W("de", "diagGradeAi", { attempt_id: a }));
  eq((await look()).ai, [1, true, true], "AI 가 다시 채움");
}});

Deno.test({ name: "제출을 다시 보내도 AI 는 한 번만: 채점이 끝난 뒤 · 채점하는 동안 · 같은 순간 셋 · AI 가 실패한 뒤", ...opts, fn: async () => {
  await AIKEYS();
  const submit = (session: string) => call({ action: "diagSubmit", session, answers: { [P.q[2]]: "가상 다시 보낸 작문" } });
  const grades = () => AI.calls.filter((c) => c.includes("<<GRADE>>")).length;
  AI.mode = "ok"; AI.score = 2;
  try {
    // 채점이 끝난 뒤
    AI.calls.length = 0;
    const a = await begin(P.pid, "가상다시하나");
    const first = ok200(await submit(a.session));
    await aiIdle();
    eq(grades(), 1, "첫 제출은 AI 를 한 번 부름");
    for (let i = 0; i < 3; i++) eq(ok200(await submit(a.session)), { ...first, again: true }, "앞 답에 again 만 더함");
    await aiIdle();
    eq(grades(), 1, "채점이 끝난 뒤 다시 보냄");
    // 채점하는 동안
    AI.calls.length = 0; AI.wait = 800;
    const b = await begin(P.pid, "가상다시둘");
    ok200(await submit(b.session));
    ok200(await submit(b.session));
    await aiIdle();
    eq(grades(), 1, "채점하는 동안 다시 보냄");
    // 같은 순간
    AI.calls.length = 0;
    const c = await begin(P.pid, "가상다시셋");
    for (const r of await Promise.all([1, 2, 3].map(() => submit(c.session)))) ok200(r);
    await aiIdle();
    eq(grades(), 1, "같은 순간 셋");
    // AI 가 실패한 뒤: 응시 화면의 다시 보내기는 AI 를 또 부르지 않음(다시 하기는 선생님만)
    AI.wait = 0; AI.mode = "err";
    const d = await begin(P.pid, "가상다시넷");
    ok200(await submit(d.session));
    await aiIdle();
    eq((await scores(d.attempt))[P.q[2]].ai_failed, true);
    AI.mode = "ok"; AI.calls.length = 0;
    ok200(await submit(d.session));
    await aiIdle();
    eq([grades(), (await scores(d.attempt))[P.q[2]].score], [0, null], "실패한 뒤 다시 보냄");
  } finally { AI.mode = "ok"; AI.wait = 0; }
}});

Deno.test({ name: "④-2 제출은 AI 를 기다리지 않음(뒤에서 채점) · 주관형 한꺼번에(상한 AI_PARALLEL, 여러 학생 합쳐도) · 문항·묶음 그림 보냄 · 뒤 작업 끊김 → 빈 점수로 보이고 다시 하기", ...opts, fn: async () => {
  await AIKEYS();
  // 가상 시험지: 주관형 AI 6개 — 1번은 문항 그림, 2번은 묶음 그림
  const pid = ok200(await W("owner", "bankPaperSave", { client_key: key(), values: { name: "가상 그림 작문 시험지", classification: "A", target_grade: "중2", time_limit_min: 30 } })).id as number;
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const u = ok200(await W("owner", "bankMediaUploadUrl", { paper_id: pid, kind: "image", mime: "image/png", size: png.length }));
  await (await fetch(u.url, { method: "PUT", body: png })).body?.cancel();
  const img = ok200(await W("owner", "bankMediaAdd", { paper_id: pid, kind: "image", path: u.path, file_name: "가상 그림.png" })).id as number;
  const q: number[] = [];
  for (let i = 0; i < 6; i++) {
    const v: J = { section: "Writing", qtype: "주관형", difficulty: "중", score: 4, title_html: `가상 그림 작문 ${i + 1}`, answer: "", model_answer: "가상 모범", ...(i === 0 ? { image_media_id: img } : {}) };
    const r = ok200(await W("owner", "bankQuestionSave", { paper_id: pid, client_key: key(), values: v }));
    q.push(r.questions.find((x: J) => !q.includes(x.id)).id);
  }
  ok200(await W("owner", "bankBundleSave", { paper_id: pid, client_key: key(), values: { title: "가상 그림 묶음", question_ids: [q[1]], image_media_id: img } }));
  const answers = Object.fromEntries(q.map((id) => [id, "가상 답"]));
  const pend = async (a: number) => (ok200(await W("de", "diagGradeList", { paper_id: pid })).rows as J[]).find((r) => r.id === a) as J;
  AI.mode = "ok"; AI.score = 2; AI.wait = 1500; AI.images.length = 0; aiPeak(true);
  try {
    // 한 학생: 응답은 AI 를 기다리지 않음 → 응답 직후 점수 빈 칸 6 · 채점 중
    const one = await begin(pid, "가상뒤채점");
    ok200(await call({ action: "diagSubmit", session: one.session, answers }));
    const p0 = await pend(one.attempt);
    eq([p0.pending, p0.ai_failed, p0.grade_status], [6, 0, "ungraded"], "제출 응답은 AI 채점 전");
    await aiIdle();
    eq((Object.values(await scores(one.attempt)) as J[]).map((s) => [s.score, s.ai_graded]), Array(6).fill([2, true]));
    eq((await att(one.attempt)).grade_status, "graded");
    eq(aiPeak(true), AI_PARALLEL, "한 응시의 주관형을 한꺼번에(상한까지)");
    eq(AI.images.filter((m) => m === "image/png").length, 2, "문항 그림 · 묶음 그림을 AI 에 보냄");
    // 두 학생이 함께 제출해도 상한을 넘지 않음(합쳐 12문항)
    AI.wait = 300;
    const two = [await begin(pid, "가상뒤채점둘"), await begin(pid, "가상뒤채점셋")];
    await Promise.all(two.map(async (b) => ok200(await call({ action: "diagSubmit", session: b.session, answers }))));
    await aiIdle();
    eq(aiPeak(true), AI_PARALLEL, "여러 응시 합쳐도 상한");
    for (const b of two) eq((await att(b.attempt)).grade_status, "graded");
    // 뒤 작업이 끊긴 것처럼(점수 빈 칸 · ai_failed 아님) → 채점 관리에 빈 점수로 보이고 [AI 채점 다시 하기]가 이어서 채움
    const cut = two[0].attempt as number;
    await sql`update assess.item_scores set score = null, correct = null, ai_graded = false, ai_failed = false, feedback = '' where attempt_id = ${cut}`;
    await sql`update assess.attempts set grade_status = 'ungraded', total_score = 0 where id = ${cut}`;
    eq(await pend(cut).then((r) => [r.pending, r.ai_failed, r.grade_status]), [6, 0, "ungraded"]);
    AI.wait = 0;
    const r = ok200(await W("de", "diagGradeAi", { attempt_id: cut }));
    eq([r.graded, r.failed, r.attempt.grade_status], [6, 0, "graded"]);
  } finally { AI.wait = 0; await aiIdle(); }
}});

Deno.test({ name: "⑤ 채점 고치기·확정: 목록 · 문항별 보기(정답 보임) · 만점 넘김·0.5 단위 거절 · 옛 ver 는 충돌 · 빈 칸 있으면 확정 불가", ...opts, fn: async () => {
  const rows = ok200(await W("de", "diagGradeList", { paper_id: P.pid })).rows as J[];
  ok(rows.length >= 4 && rows.every((r) => r.paper_id === P.pid));
  const g = ok200(await W("de", "diagGradeGet", { attempt_id: P.a2 }));
  eq(g.items.find((i: J) => i.question_id === P.q[1]).key, "apple, (red) car", "선생님에게는 정답 보임");
  const v = g.attempt.ver, item = g.items.find((i: J) => i.question_id === P.q[1]).item_id;
  eq(no(await W("de", "diagGradeSave", { attempt_id: P.a2, ver: v, scores: { [item]: 3.5 } }), 400, "만점 넘김").error, "2번 점수가 만점 3점보다 큽니다.");
  no(await W("de", "diagGradeSave", { attempt_id: P.a2, ver: v, scores: { [item]: 1.3 } }), 400, "0.5 단위");
  const s1 = ok200(await W("de", "diagGradeSave", { attempt_id: P.a2, ver: v, scores: { [item]: 1.5 }, confirm: true }));
  eq([s1.attempt.total_score, s1.attempt.grade_status], [1.5, "confirmed"]);
  eq(ok200(await W("de", "diagGradeSave", { attempt_id: P.a2, ver: v, scores: { [item]: 3 } })).conflict, true, "옛 ver");
  AI.mode = "err";
  const f = await sit("가상확정불가", { [P.q[2]]: "가상" });
  const gf = ok200(await W("de", "diagGradeGet", { attempt_id: f }));
  eq(no(await W("de", "diagGradeSave", { attempt_id: f, ver: gf.attempt.ver, scores: {}, confirm: true }), 409).code, "pending");
  AI.mode = "ok";
}});

Deno.test({ name: "⑥ 점수 직접 넣기: 문항별 새로(다시 보내기 안전) · 영역별 새로 · 고치기 · 만점 넘김 거절", ...opts, fn: async () => {
  const ck = key();
  const vals = { taker_name: "가상수동", grade: "중2", class_name: "가상A반", test_date: "2026-12-01", mode: "items", items: { [P.q[0]]: 2, [P.q[1]]: 3, [P.q[2]]: 2.5, [P.q[3]]: 0 } };
  const a = ok200(await W("de", "diagManualSave", { client_key: ck, paper_id: P.pid, values: vals }));
  eq(ok200(await W("de", "diagManualSave", { client_key: ck, paper_id: P.pid, values: vals })).id, a.id, "같은 열쇠");
  eq(await att(a.id).then((x) => [x.total, x.max, x.grade_status]), [7.5, 10, "confirmed"]);
  no(await W("de", "diagManualSave", { client_key: key(), paper_id: P.pid, values: { ...vals, items: { [P.q[0]]: 5 } } }), 400, "만점 넘김");
  for (const test_date of ["0027-01-09", "1999-12-31", "2101-01-01"]) no(await W("de", "diagManualSave", { client_key: key(), paper_id: P.pid, values: { ...vals, test_date } }), 400, `응시일 ${test_date} 는 2000 ~ 2100년 밖`);
  const sec = ok200(await W("de", "diagManualSave", { client_key: key(), paper_id: P.pid, values: { ...vals, taker_name: "가상영역", mode: "sections", sections: { Listening: 1, Reading: 3, Writing: 4 } } }));
  const [sb] = await sql`select total_score::float8 as t, max_score::float8 as m, score_breakdown from assess.attempts where id = ${sec.id}`;
  eq([sb.t, sb.m, sb.score_breakdown.mode, sb.score_breakdown.sections.Grammar], [8, 10, "sections", { s: 0, m: 1 }]);
  no(await W("de", "diagManualSave", { client_key: key(), paper_id: P.pid, values: { ...vals, mode: "sections", sections: { Grammar: 2 } } }), 400, "영역 만점 넘김");
  const v = (await att(a.id)).ver;
  ok200(await W("de", "diagManualSave", { id: a.id, ver: v, values: { ...vals, items: { [P.q[0]]: 0, [P.q[1]]: 3, [P.q[2]]: 4, [P.q[3]]: 1 } } }));
  eq((await att(a.id)).total, 8);
  eq(ok200(await W("de", "diagManualSave", { id: a.id, ver: v, values: vals })).conflict, true);
  P.manual = a.id;
  // 온라인 응시(옮겨 온 기록도 같음)는 점수 직접 넣기 고치기로 문항 점수를 다시 쓰지 않음 — 채점 관리에서 고친다
  const on = await att(P.a1);
  no(await W("de", "diagManualSave", { id: P.a1, ver: on.ver, values: { ...vals, mode: "sections", sections: { Reading: 1 } } }), 409, "점수 직접 넣기 기록만");
  eq((await att(P.a1)).total, on.total, "온라인 응시 점수 그대로");
}});

Deno.test({ name: "⑦ 성적표 · 학급 평균 · 통계 · 코멘트(손·AI) · 응시 기록 고치기·지우기·되살리기", ...opts, fn: async () => {
  await sql`insert into assess.diag_classes (workspace_id, grade, name, sort) values ('yonsei', '중2', '가상A반', 1), ('yonsei', '중2', '가상B반', 2)`;
  const ca = ok200(await W("de", "diagClassAvg"));
  ok(ca.grades.includes("중2"));
  // 학년마다 응시한 시험지의 만점(다른 것만, 작은 것부터) — 설정 화면의 '지금 n점' 한 줄
  const mx = (await sql`select distinct a.max_score::float8 as m from assess.attempts a join assess.assessments x on x.id = a.assessment_id where x.workspace_id = 'yonsei' and a.kind = 'diag'
    and a.status = 'submitted' and a.deleted_at is null and a.total_score is not null and a.max_score > 0 and replace(replace(a.grade_at, '학년', ''), ' ', '') = '중2' order by 1`).map((r) => r.m);
  ok(mx.length > 0, "중2 응시가 있음"); eq(ca.maxes["중2"], mx, "만점");
  ok200(await W("de", "diagClassAvgSave", { grade: "중2", stamp: ca.stamps["중2"], rows: [
    { class_name: "가상A반", listening: 2, reading: 3, writing: 3, vocab: 0, grammar: 1, total: 8 },
    { class_name: "가상B반", listening: 1, reading: 1, writing: 1, vocab: 0, grammar: 0, total: 3 }] }));
  eq(ok200(await W("de", "diagClassAvgSave", { grade: "중2", stamp: ca.stamps["중2"], rows: [] })).conflict, true, "옛 지문");
  // 평균은 0 이상만(-1 이 저장되던 것 — 설정 걷기 3)
  no(await W("de", "diagClassAvgSave", { grade: "중2", stamp: ok200(await W("de", "diagClassAvg")).stamps["중2"], rows: [{ class_name: "가상A반", listening: -1, reading: 3, writing: 3, vocab: 0, grammar: 1, total: 8 }] }), 400, "음수 평균");
  no(await W("dv", "diagReport", { attempt_id: P.manual }), 403, "진단 보기: 성적표는 편집(결정 56:332 Q-14)");
  no(await W("dv", "diagStats", { paper_id: P.pid }), 403, "진단 보기: 통계는 편집");
  const r = ok200(await W("de", "diagReport", { attempt_id: P.manual }));
  eq([r.attempt.total, r.recommend, r.chosen, r.class_avg.total, r.classes], [8, "가상A반", "가상A반", 8, ["가상A반", "가상B반"]]);
  ok(r.overall.pct >= 1 && r.overall.pct <= 100 && typeof r.overall.level === "string");
  eq(r.sections.map((s: J) => s.key), ["Grammar", "Writing", "Reading", "Listening", "Vocabulary"]);
  eq(ok200(await W("de", "diagReport", { attempt_id: P.manual, cls: "가상B반" })).class_avg.total, 3, "고른 학급");
  const st = ok200(await W("de", "diagStats", { paper_id: P.pid }));
  ok(st.count >= 6 && st.graded <= st.count && st.questions.length === 4 && st.bins.length === 10);
  eq([st.composition.length, st.students.length], [4, st.graded], "시험지 짜임 · 학생 통계 줄 = 채점 끝난 응시");
  ok(st.students.every((x: J) => /^\d{4}$/.test(x.year) && typeof x.total === "number" && "Reading" in x.sections), "학생 통계 줄 꼴");
  ok(typeof r.all_avg.total === "number" && typeof r.all_avg.Reading === "number", "성적표 전체 평균");
  // 코멘트: 손으로 → AI 로(종합·영역만 바뀜, 기타사항은 그대로)
  ok200(await W("de", "diagCommentSave", { attempt_id: P.manual, kind: "note", body: "가상 기타사항" }));
  const c1 = ok200(await W("de", "diagCommentSave", { attempt_id: P.manual, kind: "overall", body: "가상 손 코멘트" }));
  eq(c1.comments.find((c: J) => c.kind === "overall").source, "teacher");
  eq(ok200(await W("de", "diagCommentSave", { attempt_id: P.manual, kind: "overall", body: "가상 옛 ver", ver: 9 })).conflict, true);
  const ai = ok200(await W("de", "diagCommentAi", { attempt_id: P.manual }));
  const byK = (k: string, s = "") => ai.comments.find((c: J) => c.kind === k && c.section === s);
  // 선생님이 쓴 종합은 바로 바꾸지 않고 제안(검수 Rv278 중간 1). 빈 영역 칸은 바로 들어감 · 기타사항은 그대로
  eq([byK("overall").body, byK("overall").source, byK("section", "Reading").body, byK("note").body], ["가상 손 코멘트", "teacher", "가상 독해 코멘트", "가상 기타사항"]);
  eq(ai.suggest, [{ kind: "overall", section: "", body: "가상 종합 코멘트", why: "teacher" }], "선생님 글 칸은 제안");
  // [이 글로 바꾸기](from_ai): 옛 판이면 막고, 맞는 판이면 AI 글로(글쓴이 AI) · 바뀌기 전 글은 내역에
  eq(ok200(await W("de", "diagCommentSave", { attempt_id: P.manual, kind: "overall", body: "가상 종합 코멘트", ver: byK("overall").ver - 1, from_ai: true })).conflict, true);
  const took = ok200(await W("de", "diagCommentSave", { attempt_id: P.manual, kind: "overall", body: "가상 종합 코멘트", ver: byK("overall").ver, from_ai: true }));
  eq([took.comments.find((c: J) => c.kind === "overall").body, took.comments.find((c: J) => c.kind === "overall").source], ["가상 종합 코멘트", "ai"]);
  const h1 = ok200(await W("de", "diagCommentHistory", { attempt_id: P.manual, kind: "overall" })).rows as J[];
  eq([h1[0].body, h1[0].source, h1[0].why], ["가상 손 코멘트", "teacher", "ai"], "바뀌기 전 선생님 글이 내역에");
  no(await W("dv", "diagCommentHistory", { attempt_id: P.manual, kind: "overall" }), 403, "내역은 편집 권한");
  // 같은 순간: AI 를 기다리는 사이 다른 선생님이 같은 칸(AI 글)을 고쳐 저장 → AI 글은 덮지 않고 제안(why changed) · 선생님 글 그대로
  const rd = () => took.comments.find((c: J) => c.kind === "section" && c.section === "Reading") as J;
  //   '사이' = 서버가 칸의 판을 읽고 AI 를 부른 뒤. 정해진 120ms 를 기다리던 것은 느린 PC 에서 판을 읽기 전에 선생님 저장이 먼저 끝나
  //   why 가 teacher 로 나왔다(예행 보고 Fw1223, 따로 두 번 돌려 같음). 가짜 AI 가 요청을 받은 것을 본 뒤에 저장한다.
  AI.wait = 1500; AI.sections = { ...SECTIONS5, Reading: "가상 늦은 독해" };
  const asked = AI.calls.length;
  const slow = W("de", "diagCommentAi", { attempt_id: P.manual, only: "Reading" });
  for (let i = 0; i < 400 && AI.calls.length === asked; i++) await new Promise((r) => setTimeout(r, 25));
  eq(AI.calls.length > asked, true, "AI 를 부름");
  ok200(await W("de", "diagCommentSave", { attempt_id: P.manual, kind: "section", section: "Reading", body: "가상 그사이 선생님 독해", ver: rd().ver }));
  const late = ok200(await slow);
  AI.wait = 0; AI.sections = { ...SECTIONS5 };
  eq(late.suggest, [{ kind: "section", section: "Reading", body: "가상 늦은 독해", why: "changed" }], "그사이 바뀐 칸은 제안");
  eq(late.comments.find((c: J) => c.kind === "section" && c.section === "Reading").body, "가상 그사이 선생님 독해", "선생님 글을 덮지 않음");
  const h2 = ok200(await W("de", "diagCommentHistory", { attempt_id: P.manual, kind: "section", section: "Reading" })).rows as J[];
  eq([h2[0].body, h2[0].why], ["가상 독해 코멘트", "teacher"], "선생님이 덮은 AI 글도 내역에");
  const rv = (late.comments as J[]).find((c) => c.kind === "section" && c.section === "Reading")!.ver;
  ok200(await W("de", "diagCommentSave", { attempt_id: P.manual, kind: "section", section: "Reading", body: "가상 독해 코멘트", ver: rv, from_ai: true })); // 다음 시험은 AI 칸에서
  // 내역은 응시 기록을 지웠다 되살려도 그대로(지우기는 표시만)
  const hx = await sit("가상내역따라감", { [P.q[0]]: "2" });
  const n1 = ok200(await W("de", "diagCommentSave", { attempt_id: hx, kind: "note", body: "가상 처음" }));
  ok200(await W("de", "diagCommentSave", { attempt_id: hx, kind: "note", body: "가상 다음", ver: n1.comments[0].ver }));
  const vx = async (deleted: boolean) => ((ok200(await W("de", "diagAttempts", { paper_id: P.pid, deleted })).rows as J[]).find((x) => x.id === hx) as J).ver as number;
  ok200(await W("de", "diagAttemptDelete", { id: hx, ver: await vx(false) }));
  no(await W("de", "diagCommentHistory", { attempt_id: hx, kind: "note" }), 404, "지운 기록의 내역은 안 보임");
  ok200(await W("de", "diagAttemptDelete", { id: hx, ver: await vx(true), restore: true }));
  eq((ok200(await W("de", "diagCommentHistory", { attempt_id: hx, kind: "note" })).rows as J[]).map((x) => x.body), ["가상 처음"], "되살리면 내역도 그대로");
  // AI 자료: 전체 평균 · 비교 학급(고른 가상B반) 평균·학급 안 백분위 · 이름은 자리표만(받은 글에서 서버가 이름으로 바꿈)
  AI.calls.length = 0; AI.comment = "{{이름}} 학생은 가상 종합";
  const ai2 = ok200(await W("de", "diagCommentAi", { attempt_id: P.manual, cls: "가상B반" }));
  eq(ai2.comments.find((c: J) => c.kind === "overall").body, "가상수동 학생은 가상 종합", "자리표 → 이름");
  ok(AI.calls.length === 2 && AI.calls.every((t) => t.includes("{{이름}}") && !t.includes("가상수동")), "바깥 AI 에 이름 없음");
  const sent = JSON.parse(AI.calls[0].slice(AI.calls[0].indexOf("[자료]") + 5));
  eq([sent.compare.label, sent.compare.class, sent.compare.below, sent.compare.total_avg], ["권장학급", "가상B반", false, 3], "비교 학급 = 고른 학급, 평균 = 설정 값");
  ok(typeof sent.compare.total_pct === "number" || sent.compare.total_pct === null);
  // 원본 [세부 유형별 현황] · [난이도별 정답률]: 유형 · 난이도마다 문항 수와 맞은(틀린) 수
  ok(sent.sub_types.length > 0 && sent.sub_types.every((x: J) => x.section && x.sub_type && x.n > 0 && x.right <= x.n && x.mark === (x.right === x.n ? "강점" : x.right * 2 <= x.n ? "취약" : "")), "유형별 수·표시");
  ok(sent.difficulties.every((x: J) => typeof x.n === "number" && x.wrong <= x.n) && sent.difficulties.reduce((a: number, x: J) => a + x.n, 0) === sent.sub_types.reduce((a: number, x: J) => a + x.n, 0), "난이도별 문항 수 = 유형별 문항 수 합");
  eq(ok200(await W("de", "diagReport", { attempt_id: P.manual })).comment_ai, null, "키 · 지시문이 있으면 잠그지 않음");
  ok(typeof sent.overall.avg === "number" && sent.sections.every((x: J) => typeof x.avg === "number" && x.class_avg != null), "전체 평균·학급 평균");
  // 문항이 없는 영역(어휘): 자료에 없고, AI 가 글을 지어 주어도(SECTIONS5 에 어휘 있음) 넣지 않음 · 그 영역만 만들기는 거절
  eq(sent.sections.map((x: J) => x.key), ["Grammar", "Writing", "Reading", "Listening"], "문항이 있는 영역만 AI 에");
  eq([ai, ai2].map((x) => x.comments.filter((c: J) => c.section === "Vocabulary").length), [0, 0], "없는 영역의 평은 저장하지 않음");
  eq(no(await W("de", "diagCommentAi", { attempt_id: P.manual, only: "Vocabulary" }), 409).code, "no_items");
  eq(AI.calls.length, 2, "없는 영역으로는 AI 를 부르지 않음");
  AI.comment = "가상 종합 코멘트";
  eq(named("{{이름}} 학생 · {{ 이름 }}", "가$&상"), "가$&상 학생 · 가$&상", "이름 속 $ 글자는 그대로");
  // 지시문이 깨져 AI 답에서 코멘트를 못 읽으면(검수 Rv2756 중간 1): 하나도 없으면 409 ai_empty · 아무것도 안 바뀜.
  //   일부만이면 읽은 칸만 쓰고 못 만든 칸(missing)·까닭(warn) — 이미 있던 코멘트는 빈 글로 덮지 않음
  const cm = async () => (await sql`select kind, section, body, ver from assess.attempt_comments where attempt_id = ${P.manual} order by kind, section`).map((x) => ({ ...x }));
  const before = await cm();
  AI.comment = ""; AI.sections = {};
  const e = no(await W("de", "diagCommentAi", { attempt_id: P.manual }), 409);
  eq(e.code, "ai_empty");
  ok(e.error.includes("하나도 읽지 못해") && e.error.includes("AI 지시문"), "지시문을 확인하라는 까닭");
  eq(await cm(), before, "아무것도 바꾸지 않음");
  AI.comment = "가상 새 종합"; AI.sections = { Reading: "가상 새 독해", Grammar: "  " };
  const part = ok200(await W("de", "diagCommentAi", { attempt_id: P.manual }));
  eq(part.missing, ["문법", "작문", "듣기"], "시험지에 문항이 없는 영역(어휘)은 못 만든 칸으로 알리지 않음");
  ok(part.warn.includes("문법·작문·듣기 코멘트를 읽지 못해") && part.warn.includes("AI 지시문"), "못 만든 칸과 까닭");
  const after = await cm(), of = (rows: J[], k: string, s = "") => rows.find((x) => x.kind === k && x.section === s) as J;
  eq([of(after, "overall").body, of(after, "section", "Reading").body], ["가상 새 종합", "가상 새 독해"]);
  for (const k of ["Grammar", "Writing", "Listening", "Vocabulary"]) eq(of(after, "section", k), of(before, "section", k), `${k} 는 그대로`);
  AI.comment = "가상 종합 코멘트"; AI.sections = { ...SECTIONS5 };
  await sql`delete from ai.prompts where workspace_id = 'yonsei' and area = 'diag' and key = 'overall'`;
  eq(no(await W("de", "diagCommentAi", { attempt_id: P.manual }), 409).code, "ai_off", "지시문 없음");
  const blk = ok200(await W("de", "diagReport", { attempt_id: P.manual })).comment_ai;
  eq([blk.code, blk.keys], ["prompt_missing", ["overall"]], "성적표가 누르기 전에 까닭을 알림");
  ok(blk.msg.includes("학습 TIP") && blk.msg.includes("온라인 진단 설정"));
  await AIKEYS();
  // 하나씩 다시 만들기(only — 원본 regenerateSectionComment·regenerateOverallComment) · 원본 글 다듬기(API script.gs 1269~ · cleanCommentSpacing)
  const keep = await cm();
  AI.calls.length = 0; AI.sections = { ...SECTIONS5, Listening: "듣기 영역 피드백입니다.\n듣기를 잘 하셨습니다.다음도" };
  ok200(await W("de", "diagCommentAi", { attempt_id: P.manual, only: "Listening" }));
  eq(AI.calls.length, 1, "영역 하나만 부름(종합은 부르지 않음)");
  eq(JSON.parse(AI.calls[0].slice(AI.calls[0].indexOf("[자료]") + 5)).sections.map((s: J) => s.key), ["Listening"], "그 영역만 자료에");
  const one = await cm();
  eq(of(one, "section", "Listening").body, "듣기를 잘 했습니다. 다음도", "소개 줄 빼기 · 존칭 · 띄어쓰기");
  for (const [k, s] of [["overall", ""], ["section", "Reading"], ["note", ""]]) eq(of(one, k, s), of(keep, k, s), `${k} ${s} 는 그대로`);
  AI.calls.length = 0; AI.comment = "상위 약 70%에 해당되는 수준을 보여주셨습니다";
  ok200(await W("de", "diagCommentAi", { attempt_id: P.manual, only: "overall" }));
  eq(AI.calls.length, 1);
  eq(JSON.parse(AI.calls[0].slice(AI.calls[0].indexOf("[자료]") + 5)).section_comments.Listening, "듣기를 잘 했습니다. 다음도", "종합은 지금 영역 코멘트를 받음");
  eq(of(await cm(), "overall").body, "백분위 약 70%에 해당하는(하위권) 수준을 보여줍니다", "백분위 표현 · 존칭");
  eq(of(await cm(), "section", "Listening").body, "듣기를 잘 했습니다. 다음도", "종합만 바뀜");
  eq(no(await W("de", "diagCommentAi", { attempt_id: P.manual, only: "Math" }), 400).error.includes("다시 만들 코멘트"), true);
  AI.calls.length = 0; AI.comment = "가상 종합 코멘트"; AI.sections = { ...SECTIONS5 };
  ok200(await W("de", "diagCommentAi", { attempt_id: P.manual }));
  ok(AI.calls.length === 2 && AI.calls[0].includes("<<SECTION>>") && AI.calls[1].includes("<<OVERALL>>"), "모두: 영역 먼저, 종합은 그 뒤(원본 regenerateAllComments)");
  const sv = await cm(), ver = (k: string) => of(sv, k).ver;
  ok200(await W("de", "diagCommentSave", { attempt_id: P.manual, kind: "overall", body: "가상.손 코멘트", ver: ver("overall") }));
  ok200(await W("de", "diagCommentSave", { attempt_id: P.manual, kind: "note", body: "가상.기타", ver: ver("note") }));
  eq([of(await cm(), "overall").body, of(await cm(), "note").body], ["가상. 손 코멘트", "가상.기타"], "선생님 글: 종합·영역만 띄어쓰기(원본 saveReportData)");
  // 응시 기록
  const rows = ok200(await W("dv", "diagAttempts", { paper_id: P.pid })).rows as J[];
  const me = rows.find((x) => x.id === P.manual)!;
  no(await W("de", "diagAttemptSave", { id: P.manual, ver: me.ver, values: { test_date: "0027-01-09" } }), 400, "응시일 0027년");
  const s1 = ok200(await W("de", "diagAttemptSave", { id: P.manual, ver: me.ver, values: { class_name: "가상B반" } }));
  eq(s1.rows.find((x: J) => x.id === P.manual).class_name, "가상B반");
  eq(ok200(await W("de", "diagAttemptSave", { id: P.manual, ver: me.ver, values: { class_name: "가상A반" } })).conflict, true);
  const v2 = s1.rows.find((x: J) => x.id === P.manual).ver;
  ok200(await W("de", "diagAttemptDelete", { id: P.manual, ver: v2 }));
  no(await W("de", "diagReport", { attempt_id: P.manual }), 404, "지운 기록");
  no(await W("dv", "diagAttempts", { paper_id: P.pid, deleted: true }), 403, "삭제한 기록 목록은 편집만");
  const del = ok200(await W("de", "diagAttempts", { paper_id: P.pid, deleted: true })).rows as J[];
  ok200(await W("de", "diagAttemptDelete", { id: P.manual, ver: del.find((x) => x.id === P.manual)!.ver, restore: true }));
  ok200(await W("de", "diagReport", { attempt_id: P.manual }));
}});

Deno.test({ name: "⑦-2 응시 기록 여럿 삭제·되살리기(원본 BULK_DELETE_STUDENTS, R-14): 모두 되거나 하나도 안 됨 · 옛 ver 하나면 충돌 · 겹침·빈 목록 거절 · 보기 권한 거절", ...opts, fn: async () => {
  const x = await sit("가상여럿하나", {}), y = await sit("가상여럿둘", {});
  const live = async () => (ok200(await W("de", "diagAttempts", { paper_id: P.pid })).rows as J[]);
  const gone = async () => (ok200(await W("de", "diagAttempts", { paper_id: P.pid, deleted: true })).rows as J[]);
  const ver = (rows: J[], id: number) => rows.find((r) => r.id === id)!.ver as number;
  let rows = await live();
  no(await W("de", "diagAttemptDelete", { items: [] }), 400, "빈 목록");
  no(await W("de", "diagAttemptDelete", { items: [{ id: x, ver: ver(rows, x) }, { id: x, ver: ver(rows, x) }] }), 400, "같은 기록 두 번");
  no(await W("dv", "diagAttemptDelete", { items: [{ id: x, ver: ver(rows, x) }] }), 403, "보기 권한");
  // 하나가 옛 ver → 아무것도 안 바뀜
  const c = ok200(await W("de", "diagAttemptDelete", { items: [{ id: x, ver: ver(rows, x) }, { id: y, ver: ver(rows, y) - 1 }] }));
  eq(c.conflict, true);
  eq((await live()).filter((r) => r.id === x || r.id === y).length, 2, "둘 다 그대로");
  rows = await live();
  const d = ok200(await W("de", "diagAttemptDelete", { items: [{ id: x, ver: ver(rows, x) }, { id: y, ver: ver(rows, y) }] }));
  eq([d.done, d.conflict], [2, undefined]);
  eq((await live()).some((r) => r.id === x || r.id === y), false, "목록에서 빠짐");
  no(await W("de", "diagReport", { attempt_id: x }), 404, "삭제한 기록은 성적표 없음");
  const g = await gone();
  eq(g.filter((r) => r.id === x || r.id === y).length, 2);
  const [log1] = await sql`select count(*)::int as n from core.audit_log where action = '진단 응시 기록 여럿 삭제'`;
  ok(log1.n >= 1, "변경 기록");
  const back = ok200(await W("de", "diagAttemptDelete", { items: [{ id: x, ver: ver(g, x) }, { id: y, ver: ver(g, y) }], restore: true }));
  eq(back.done, 2);
  eq((await live()).filter((r) => r.id === x || r.id === y).length, 2, "되살림");
  ok200(await W("de", "diagReport", { attempt_id: y }));
}});

Deno.test({ name: "⑦-3 응시 기록 목록: 1,000건이 넘어도 모두 나옴(잘리지 않음) · 한도를 넘으면 more 로 알림 · 고치기 응답도 같음", ...opts, fn: async () => {
  const [{ a }] = await sql`select assessment_id::int as a from bank.papers where id = ${P.pid}`;
  const add = (from: number, to: number) => sql`insert into assess.attempts (assessment_id, taker_name, grade_at, test_date, status, grade_status, total_score, max_score, source, created_by, updated_by)
    select ${a}, '가상많음' || g, '중2', '2020-01-01', 'submitted', 'confirmed', 1, 10, 'legacy', 'many', 'many' from generate_series(${from}::int, ${to}::int) g`;
  const base = (ok200(await W("dv", "diagAttempts", {})).rows as J[]).length;
  try {
    await add(1, 1285);
    const all = ok200(await W("dv", "diagAttempts", {}));
    eq([all.rows.length, all.more], [base + 1285, undefined], "시험지를 안 골라도 모두");
    await add(1286, LIST_MAX - base);
    eq(await W("dv", "diagAttempts", {}).then((r) => [ok200(r).rows.length, ok200(r).more]), [LIST_MAX, undefined], "딱 한도면 알림 없음");
    await add(LIST_MAX - base + 1, LIST_MAX - base + 1);
    const cut = ok200(await W("dv", "diagAttempts", {}));
    eq([cut.rows.length, cut.more], [LIST_MAX, true], "하나라도 넘으면 알림");
    const r = cut.rows[0] as J, s = ok200(await W("de", "diagAttemptSave", { id: r.id, ver: r.ver, values: { class_name: r.class_name } }));
    eq([s.rows.length, s.more], [LIST_MAX, true], "고친 뒤 받은 목록도 같음");
  } finally { await sql`delete from assess.attempts where created_by = 'many'`; }
}});

Deno.test({ name: "⑧ 권한: 보기는 성적표·기록·통계만 · 문제은행만·작업공간 A 거절", ...opts, fn: async () => {
  for (const a of ["diagGradeList", "diagGradeGet", "diagGradeSave", "diagManualSave", "diagCommentSave", "diagClassAvgSave", "diagAttemptSave", "diagSessions"]) {
    no(await W("dv", a, { attempt_id: P.a1, id: P.a1, paper_id: P.pid }), 403, `보기 ${a}`);
  }
  for (const a of ["diagReport", "diagAttempts", "diagStats"]) no(await W("be", a, { attempt_id: P.a1, paper_id: P.pid }), 403, `문제은행만 ${a}`);
  no(await call({ action: "diagReport", token: Wd.T.wz, ws: "weiz", attempt_id: P.a1 }), 403, "작업공간 A");
}});

Deno.test({ name: "⑨ 같은 순간: 채점 저장 · AI 채점 · 기록 고치기·지우기 · 점수 직접 넣기 · 코멘트 · AI 코멘트 · 학급 평균", ...opts, fn: async () => {
  AI.mode = "ok"; AI.score = 1;
  await race(["diagGradeSave"], {
    rounds: 3, setup: async () => { const a = await sit("가상동시채점", { [P.q[2]]: "가상" }); return { a, v: (await att(a)).ver, g: ok200(await W("de", "diagGradeGet", { attempt_id: a })) }; },
    calls: same(2, (s: J, k) => W("de", "diagGradeSave", { attempt_id: s.a, ver: s.v, scores: { [s.g.items[2].item_id]: k } })),
    statuses: [200, 200],
    check: async (rs) => eq(rs.filter((r) => r.json.conflict).length, 1, "한쪽만"),
  });
  await race(["diagGradeAi"], {
    rounds: 3, setup: async () => { AI.mode = "err"; const a = await sit("가상동시AI", { [P.q[2]]: "가상" }); AI.mode = "ok"; return a; },
    calls: same(2, (a: number) => W("de", "diagGradeAi", { attempt_id: a })),
    statuses: [200, 200],
    check: async (rs, a: number) => {
      eq(rs.reduce((n, r) => n + r.json.graded, 0), 1, "한 번만 매김");
      eq((await scores(a))[P.q[2]].score, 1);
    },
  });
  await race(["diagAttemptSave", "diagAttemptDelete"], {
    rounds: 3, setup: async () => { const a = await sit("가상동시기록", {}); return { a, v: (await att(a)).ver }; },
    calls: [(s: J) => W("de", "diagAttemptSave", { id: s.a, ver: s.v, values: { class_name: "가상B반" } }), (s: J) => W("de", "diagAttemptDelete", { id: s.a, ver: s.v })],
    // 고치기가 먼저면 지우기는 옛 ver(충돌) · 지우기가 먼저면 고치기는 지운 기록(404)
    check: async (rs) => eq(rs.filter((r) => r.status === 200 && !r.json.conflict).length, 1, JSON.stringify(rs.map((r) => [r.status, r.json.conflict]))),
  });
  await race(["diagManualSave"], {
    rounds: 3, setup: () => key(),
    calls: same(2, (ck: string) => W("de", "diagManualSave", { client_key: ck, paper_id: P.pid, values: { taker_name: "가상동시수동", mode: "sections", sections: { Reading: 1 } } })),
    statuses: [200, 200],
    check: async (rs) => eq(new Set(rs.map((r) => r.json.id)).size, 1, "한 줄"),
  });
  await race(["diagCommentSave"], {
    rounds: 3, setup: () => sit("가상동시코멘트", { [P.q[0]]: "2" }),
    calls: same(2, (a: number, k) => W("de", "diagCommentSave", { attempt_id: a, kind: "note", body: `가상 ${k}` })),
    statuses: [200, 200],
    check: async (rs, a: number) => {
      eq(rs.filter((r) => r.json.conflict).length, 1, "새 글 둘 중 하나만");
      eq((await sql`select count(*)::int as n from assess.attempt_comments where attempt_id = ${a}`)[0].n, 1);
    },
  });
  await race(["diagCommentAi"], {
    rounds: 3, setup: () => sit("가상동시AI코멘트", { [P.q[0]]: "2" }),
    calls: same(2, (a: number) => W("de", "diagCommentAi", { attempt_id: a })),
    statuses: [200, 200],
    check: async (_rs, a: number) => eq((await sql`select count(*)::int as n from assess.attempt_comments where attempt_id = ${a} and kind = 'overall'`)[0].n, 1),
  });
  await race(["diagClassAvgSave"], {
    // 회마다 다른 값(같은 값을 다시 저장하면 바뀌는 줄이 없어 지문도 그대로 — 둘 다 통과해도 잃는 것이 없음)
    rounds: 3, setup: async (i) => ({ st: ok200(await W("de", "diagClassAvg")).stamps["중2"] as string, base: 10 + i * 2 }),
    calls: same(2, (s: J, k) => W("de", "diagClassAvgSave", { grade: "중2", stamp: s.st, rows: [{ class_name: "가상A반", listening: s.base + k, reading: 3, writing: 3, vocab: 0, grammar: 1, total: 8 }] })),
    statuses: [200, 200],
    check: async (rs) => eq(rs.filter((r) => r.json.conflict).length, 1, "옛 지문 하나는 충돌"),
  });
}});

Deno.test({ name: "⑩ 시험지를 고친 뒤: 문항별 정답률은 같은 문항끼리 · 직접 넣은 기록은 이름만 고치면 점수 그대로 · 없는 날 거절 · 삭제한 시험지에는 새로 못 넣음", ...opts, fn: async () => {
  const p = await paper("가상 고칠 시험지"), [l, r, w, g] = p.q; // 듣기 2 · 독해 3 · 작문 4 · 문법 1
  const vals = (o: J = {}) => ({ taker_name: "가상고칠이", grade: "중2", class_name: "", test_date: "2026-12-01", mode: "items", items: { [l]: 2, [r]: 0, [w]: 4, [g]: 1 }, ...o });
  const add = async (o: J = {}) => ok200(await W("de", "diagManualSave", { client_key: key(), paper_id: p.pid, values: vals(o) })).id as number;
  const fix = async (id: number, o: J) => ok200(await W("de", "diagManualSave", { id, ver: (await att(id)).ver, values: vals(o) }));
  const tot = async (id: number) => { const x = await att(id); return [x.total, x.max, x.grade_status]; };
  const qs = async () => (ok200(await W("de", "diagStats", { paper_id: p.pid })).questions as J[]).map((q) => [q.no, q.gone, q.section, q.n, q.correct]);
  const live = async (id: number) => (ok200(await W("owner", "bankQuestions", { paper_id: p.pid })).questions as J[]).find((q) => q.id === id)!;
  const a = await add(), s = await add({ taker_name: "가상영역이", mode: "sections", items: {}, sections: { Listening: 2, Reading: 1, Writing: 0.5, Grammar: 1 } });
  // 듣기 문항을 1번 → 2번으로 옮긴 뒤 한 명 더
  ok200(await W("owner", "bankQuestionMove", { id: l, ver: (await live(l)).ver, to: 2 }));
  const b = await add({ taker_name: "가상고칠둘", items: { [l]: 2, [r]: 3, [w]: 0, [g]: 1 } });
  eq(await qs(), [["1", false, "Reading", 2, 1], ["2", false, "Listening", 2, 2], ["3", false, "Writing", 2, 1], ["4", false, "Grammar", 2, 2]], "지금 번호 · 같은 문항끼리");
  // 듣기 문항을 지우고 문법 배점을 1 → 2 로
  const gq = await live(g);
  ok200(await W("owner", "bankQuestionSave", { id: g, ver: gq.ver, values: { ...gq, score: 2 } }));
  ok200(await W("owner", "bankQuestionDelete", { id: l, ver: (await live(l)).ver }));
  eq((await qs()).filter((q) => q[1]), [["1", true, "Listening", 1, 1], ["2", true, "Listening", 1, 1]], "지운 문항은 응시 때 번호로 따로");
  eq((await qs()).filter((q) => !q[1]), [["1", false, "Reading", 2, 1], ["2", false, "Writing", 2, 1], ["3", false, "Grammar", 2, 2]], "남은 문항은 당겨진 번호");
  const v0 = (await att(a)).ver;
  await fix(a, { taker_name: "가상새이름", items: { [r]: 0, [w]: 4, [g]: 1 } });
  eq(await tot(a), [7, 10, "confirmed"], "이름만 고침: 점수 · 만점 그대로");
  eq([(await att(a)).ver > v0, (await sql`select taker_name as n from assess.attempts where id = ${a}`)[0].n], [true, "가상새이름"], "이름은 바뀌고 판도 오름");
  await fix(s, { taker_name: "가상영역둘", mode: "sections", items: {}, sections: { Listening: 2, Reading: 1, Writing: 0.5, Grammar: 1 } });
  eq(await tot(s), [4.5, 10, "confirmed"], "영역별로 넣은 기록도 그대로");
  await fix(b, { taker_name: "가상고칠둘", items: { [r]: 3, [w]: 1, [g]: 2 } });
  eq(await tot(b), [6, 9, "confirmed"], "점수를 고치면 지금 시험지 문항 · 배점으로");
  // 달력에 없는 날
  for (const d of ["2027-02-30", "2027-02-29", "2027-04-31", "2027-13-01"]) {
    no(await W("de", "diagManualSave", { client_key: key(), paper_id: p.pid, values: vals({ test_date: d }) }), 400, `새로 넣기 ${d}`);
    no(await W("de", "diagAttemptSave", { id: a, ver: (await att(a)).ver, values: { test_date: d } }), 400, `응시 기록 고치기 ${d}`);
  }
  ok200(await W("de", "diagAttemptSave", { id: a, ver: (await att(a)).ver, values: { test_date: "2028-02-29" } }), "윤년 2월 29일은 됨");
  // 삭제한 시험지: 새로 넣기는 막고, 이미 넣은 기록 고치기는 됨
  const pv = (ok200(await W("owner", "bankPapers")).rows as J[]).find((x) => x.id === p.pid)!.ver;
  ok200(await W("owner", "bankPaperDelete", { id: p.pid, ver: pv }));
  no(await W("de", "diagManualSave", { client_key: key(), paper_id: p.pid, values: vals() }), 400, "삭제한 시험지에 새로 넣기");
  await fix(a, { taker_name: "가상끝이름", items: { [r]: 0, [w]: 4, [g]: 1 } });
  eq(await tot(a), [7, 10, "confirmed"]);
}});

/** 문항 하나의 칸을 고친다(정답 · 배점) */
async function fixQ(pid: number, id: number, v: J) {
  const q = (ok200(await W("owner", "bankQuestions", { paper_id: pid })).questions as J[]).find((x) => x.id === id)!;
  ok200(await W("owner", "bankQuestionSave", { id, ver: q.ver, values: { ...q, ...v } }));
}
/** 한 시험지에서 응시 → 제출. 서술형(가짜 AI)은 score 점, null 이면 AI 실패(채점 중으로 남음) */
async function sitOn(pid: number, name: string, answers: J, score: number | null = 2) {
  AI.mode = score == null ? "err" : "ok"; AI.score = score ?? 0;
  const b = await begin(pid, name);
  ok200(await call({ action: "diagSubmit", session: b.session, answers }));
  await aiIdle(); AI.mode = "ok";
  return b.attempt as number;
}
const handScore = async (a: number, q: number, v: number, confirm = false) => {
  const g = ok200(await W("de", "diagGradeGet", { attempt_id: a }));
  ok200(await W("de", "diagGradeSave", { attempt_id: a, ver: g.attempt.ver, scores: { [(g.items as J[]).find((x) => x.question_id === q)!.item_id]: v }, confirm }));
};

Deno.test({ name: "⑪ 다시 채점: 바뀌는 응시와 점수를 먼저 보임 · 객관식만 · 손으로 고친 점수 · 서술형 · 직접 넣은 점수는 그대로 · 바뀐 내역", ...opts, fn: async () => {
  await AIKEYS();
  const p = await paper("가상 다시채점 시험지"), [l, r, w, g] = p.q; // 듣기 객관 2점(정답 2) · 독해 3 · 작문 4(AI) · 문법 객관 1점(정답 1,3)
  const go = (o: J = {}, who = "de") => W(who, "diagRegrade", { paper_id: p.pid, ...o });
  // 듣기 정답을 1 로 넣어야 했는데 2 로 넣은 시험지
  const down = await sitOn(p.pid, "가상내려감", { [l]: "2", [r]: "car", [w]: "가상 글", [g]: "3,1" }); // 2+3+2+1 = 8 → 6
  const up = await sitOn(p.pid, "가상올라감", { [l]: "1", [w]: "가상 글" }); // 0+0+2+0 = 2 → 4
  const same0 = await sitOn(p.pid, "가상그대로", { [l]: "3", [g]: "1,3" }); // 1 그대로
  const hand = await sitOn(p.pid, "가상손고침", { [l]: "2", [w]: "가상 글" }); await handScore(hand, l, 1.5); // 1.5+2 = 3.5 그대로
  const conf = await sitOn(p.pid, "가상확정", { [l]: "1", [w]: "가상 글" }); await handScore(conf, w, 3.5, true); // 0+3.5 → 5.5 · 서술형 3.5 그대로
  const wait = await sitOn(p.pid, "가상채점중", { [l]: "1", [w]: "가상 글" }, null); // 0(작문 빈 점수) → 2
  const gone = await sitOn(p.pid, "가상지움", { [l]: "1" }); await sql`update assess.attempts set deleted_at = now() where id = ${gone}`;
  const typed = ok200(await W("de", "diagManualSave", { client_key: key(), paper_id: p.pid, values: { taker_name: "가상직접", mode: "items", items: { [l]: 2 } } })).id as number;
  const all = [down, up, same0, hand, conf, wait, gone, typed], tots = async () => (await Promise.all(all.map(att))).map((x) => x.total);
  eq(await tots(), [8, 2, 1, 3.5, 3.5, 0, 0, 2]);
  const none = ok200(await go()); eq([none.rows, none.questions, none.kept], [[], [], 1], "정답을 고치기 전에는 바뀔 것이 없음(손으로 고친 1.5점만 그대로 두는 것으로 셈)");
  await fixQ(p.pid, l, { answer: "1" });
  eq(await tots(), [8, 2, 1, 3.5, 3.5, 0, 0, 2], "정답만 고쳐서는 점수가 그대로");
  const see = ok200(await go());
  eq((see.rows as J[]).map((x) => [x.id, x.from, x.to, x.max, x.items.map((i: J) => [i.no, i.from, i.to])]).sort((a, b) => a[0] - b[0]),
    [[down, 8, 6, 10, [[1, 2, 0]]], [up, 2, 4, 10, [[1, 0, 2]]], [conf, 3.5, 5.5, 10, [[1, 0, 2]]], [wait, 0, 2, 10, [[1, 0, 2]]]].sort((a, b) => (a[0] as number) - (b[0] as number)));
  eq([see.questions, see.kept, see.nokey, see.done], [[{ no: 1, key: "1", up: 3, down: 1 }], 1, [], undefined]);
  eq(await tots(), [8, 2, 1, 3.5, 3.5, 0, 0, 2], "보기만 해서는 그대로");
  for (const who of ["dv", "be"]) no(await go({ sig: see.sig }, who), 403, `권한 ${who}`);
  // 보던 사이 한 응시를 손으로 고치면 바꾸지 않고 새로 보임
  await handScore(up, l, 1);
  const c = ok200(await go({ sig: see.sig }));
  eq([c.conflict, c.done, c.rows.length, c.kept, await tots()], [true, undefined, 3, 2, [8, 3, 1, 3.5, 3.5, 0, 0, 2]]);
  const before = await scores(down), d = ok200(await go({ sig: c.sig }));
  eq([d.done, d.conflict, await tots()], [3, undefined, [6, 3, 1, 3.5, 5.5, 2, 0, 2]]);
  const now = await scores(down);
  eq([now[l].score, now[l].correct, now[r], now[w], now[g]], [0, false, before[r], before[w], before[g]], "다른 문항은 한 칸도 안 바뀜");
  eq([(await scores(conf))[w].score, (await att(conf)).grade_status, (await att(wait)).grade_status, (await att(down)).grade_status], [3.5, "confirmed", "ungraded", "graded"], "확정 · 채점 중은 그대로");
  const [b] = await sql`select score_breakdown as b from assess.attempts where id = ${down}`;
  eq([b.b.sections.Listening, b.b.sections.Reading, b.b.difficulties["중"]], [{ s: 0, m: 2 }, { s: 3, m: 3 }, { s: 0, m: 2 }], "영역 · 난이도 합계도 같이");
  const [lg] = await sql`select email, area, detail from core.audit_log where action = '진단 다시 채점' order by id desc limit 1`;
  eq([lg.email, lg.area, lg.detail.attempts, lg.detail.questions, (lg.detail.changed as J[]).find((x) => x.id === down)], ["dg-de@test.kr", "scores_diag", 3, [1], { id: down, from: 8, to: 6 }]);
  // 한 번 더 눌러도 그대로 · 정답을 되돌리면 다시 매길 수 있음
  const again = ok200(await go({ sig: c.sig })); eq([again.conflict, again.rows], [true, []]);
  await fixQ(p.pid, l, { answer: "2" });
  const back = ok200(await go()); eq(ok200(await go({ sig: back.sig })).done, 3);
  eq(await tots(), [8, 3, 1, 3.5, 3.5, 0, 0, 2], "되돌리면 처음 점수");
  // 정답이 빈 객관식은 매기지 않는다(그대로 매기면 모두 0점)
  await sql`update bank.questions set answer = '' where id = ${l}`;
  const blank = ok200(await go()); eq([blank.rows, blank.nokey], [[], [1]]);
  no(await W("de", "diagRegrade", { paper_id: 999999 }), 404, "없는 시험지");
}});

Deno.test({ name: "⑪-2 같은 순간: 다시 채점 둘 → 한 번만 · 손으로 고치기와 겹쳐도 손 점수가 남음", ...opts, fn: async () => {
  const p = await paper("가상 겹친 다시채점"), l = p.q[0];
  const ids: number[] = []; for (let i = 0; i < 4; i++) ids.push(await sitOn(p.pid, `가상겹침${i}`, { [l]: i % 2 ? "1" : "2" }));
  const ready = async (i: number) => { await fixQ(p.pid, l, { answer: i % 2 ? "2" : "1" }); return ok200(await W("de", "diagRegrade", { paper_id: p.pid })).sig as string; };
  await race(["diagRegrade"], {
    rounds: 4, setup: ready, calls: same(2, (sig: string) => W("de", "diagRegrade", { paper_id: p.pid, sig })), statuses: [200, 200],
    check: async (rs, _s, i) => {
      eq(rs.map((r) => r.json.done ?? 0).sort(), [0, 4], "한쪽만");
      eq((await Promise.all(ids.map(att))).map((x) => x.total), i % 2 ? [2, 0, 2, 0] : [0, 2, 0, 2]);
    },
  });
  await race(["diagRegrade", "diagGradeSave"], {
    rounds: 4,
    setup: async (i) => {
      await sql`update assess.item_scores set updated_by = 'auto' where attempt_id = ${ids[0]}`;
      const sig = await ready(i), g = ok200(await W("de", "diagGradeGet", { attempt_id: ids[0] }));
      return { sig, ver: g.attempt.ver, hand: i % 2 ? 1 : 0.5, item: (g.items as J[]).find((x) => x.question_id === l)!.item_id };
    },
    calls: [(s: J) => W("de", "diagRegrade", { paper_id: p.pid, sig: s.sig }), (s: J) => W("de", "diagGradeSave", { attempt_id: ids[0], ver: s.ver, scores: { [s.item]: s.hand } })],
    statuses: [200, 200],
    // 앞선 쪽만 된다: 다시 채점이 먼저면 손 고치기는 옛 판(충돌), 손 고치기가 먼저면 다시 채점은 새로 보이기만
    check: async (rs, s: J) => { eq(rs.filter((r) => r.json.conflict).length, 1); if (!rs[1].json.conflict) eq((await scores(ids[0]))[l].score, s.hand); },
  });
}});

Deno.test({ name: "⑫ 성적표 평균 · 상위 % 는 채점이 끝난 응시만(통계와 같음) · 통계의 만점은 시험지의 지금 만점이고 만점이 다른 응시 수를 알림", ...opts, fn: async () => {
  const p = await paper("가상 모집단 시험지"), [l, r, w, g] = p.q, full = { [l]: "2", [r]: "apple", [w]: "가상 글", [g]: "1,3" };
  const a = await sitOn(p.pid, "가상끝하나", full, 4), b = await sitOn(p.pid, "가상끝둘", { [l]: "2", [w]: "가상 글" }, 2); // 10 · 4
  const c = await sitOn(p.pid, "가상아직", { [l]: "2", [w]: "가상 글" }, null); // 부분 점수 2
  eq((await Promise.all([a, b, c].map(att))).map((x) => [x.total, x.grade_status]), [[10, "graded"], [4, "graded"], [2, "ungraded"]]);
  const rep = async (id: number) => ok200(await W("de", "diagReport", { attempt_id: id })), st = async () => ok200(await W("de", "diagStats", { paper_id: p.pid }));
  // 고치기 전: 평균 (10+4+2)/3 = 5.3 · 가상끝둘 상위 1/3 = 34%. 고친 뒤: (10+4)/2 = 7 · 1/2 = 51%
  const x = await rep(b), s = await st();
  eq([x.all_avg.total, x.overall.pct, x.overall.population], [7, 51, 2]);
  eq([s.total.avg, s.graded, s.ungraded, s.total.max, s.total.other_max], [7, 2, 1, 10, 0], "통계와 같은 평균");
  eq((await rep(c)).overall.population, 2, "채점 중인 응시의 성적표도 견주는 것은 끝난 응시");
  // 작문을 채점하면 모집단에 들어온다
  await handScore(c, w, 1); eq([(await rep(b)).overall.population, (await rep(b)).all_avg.total, (await st()).total.avg], [3, 17 / 3, 5.7]);
  // 배점을 고친 뒤 본 응시와 섞임: 몇 번을 불러도 지금 만점
  await fixQ(p.pid, w, { score: 6 });
  await sitOn(p.pid, "가상새배점", full, 6);
  for (let i = 0; i < 3; i++) eq(await st().then((t) => [t.total.max, t.total.other_max, t.graded]), [12, 3, 4]);
}});

// 성적표 아래 글 · 성적표 목록 아래 글이 말하는 기준과 셈이 쓰는 학생이 같은지(목록 147번). 글만 바뀌거나 셈만 바뀌면 진다
Deno.test({ name: "⑫-2 성적표의 'N명 기준' 글과 셈: 채점이 끝난 학생만 · 전체 평균은 0점도 넣음 · 백분위는 0점을 빼고 셈", ...opts, fn: async () => {
  const p = await paper("가상 기준 시험지"), [l, r, w, g] = p.q;
  await sitOn(p.pid, "가상기준열", { [l]: "2", [r]: "apple", [w]: "가상 글", [g]: "1,3" }, 4); // 10
  const b = await sitOn(p.pid, "가상기준넷", { [l]: "2", [w]: "가상 글" }, 2); // 4
  const z = await sitOn(p.pid, "가상기준영", { [l]: "1", [w]: "가상 글" }, 0); // 0점, 채점은 끝남
  const u = await sitOn(p.pid, "가상기준아직", { [l]: "2", [w]: "가상 글" }, null); // 채점 중(부분 점수 2)
  eq((await Promise.all([b, z, u].map(att))).map((x) => [x.total, x.grade_status]), [[4, "graded"], [0, "graded"], [2, "ungraded"]]);
  const x = ok200(await W("de", "diagReport", { attempt_id: b }));
  // 셈이 실제로 쓰는 학생: 채점 중을 넣었으면 4명 · 평균 16/4, 0점을 뺐으면 평균 14/2. 백분위는 0점을 빼면 1/2 → 51, 넣으면 1/3 → 34
  const calc = { done: x.overall.population === 3, avg0: x.all_avg.total === 14 / 3, pct0: x.overall.pct === 51 ? "뺌" : x.overall.pct === 34 ? "넣음" : `모름(${x.overall.pct})` };
  eq(calc, { done: true, avg0: true, pct0: "뺌" }, "셈");
  for (const [f, mark] of [["report_sheet.ts", "백분위·전체 평균은"], ["report.ts", "고르기는 목록만 거릅니다."]]) {
    const src = await Deno.readTextFile(new URL(`../../web/src/areas/diag/${f}`, import.meta.url));
    const line = src.split("\n").find((t) => t.includes(mark) && !/^\s*(\/\/|\*|\/\*)/.test(t)) ?? "";
    eq({ done: line.includes("이 시험지의 채점이 끝난 학생"), avg0: !/전체 평균은 0점|0점을 빼고 평균/.test(line), pct0: line.includes("백분위는 0점을 빼고 셈") ? "뺌" : "넣음" }, calc, `${f} 의 글이 셈과 다름: ${line.trim().slice(0, 160)}`);
  }
}});

Deno.test({ name: "⑬ 학급 이름을 고치면 학급 평균을 새 이름으로 복사(추천 학급이 틀어지지 않음 · 지난 성적표의 학급 평균도 그대로) · 맞바꾸기 · 새 이름에 전에 넣어 둔 평균이 있으면 덮어쓰지 않고 먼저 알림 · 지난 응시의 학급 이름은 그대로", ...opts, fn: async () => {
  const p = await paper("가상 학급 이름 시험지"), G = "중1", z = { reading: 0, writing: 0, vocab: 0, grammar: 0 };
  const cls = async () => ok200(await W("owner", "diagClasses")).grades.find((g: J) => g.grade === G) as J | undefined;
  const save = async (rows: J[], more: J = { avg_seen: "" }) => ok200(await W("owner", "diagClassesSave", { grade: G, stamp: (await cls())?.stamp ?? "0", rows, ...more }));
  const avg = async () => Object.fromEntries(ok200(await W("de", "diagClassAvg")).avgs.filter((a: J) => a.grade === G).map((a: J) => [a.class_name, a.total]));
  const put = async (rows: [string, number][]) => ok200(await W("de", "diagClassAvgSave", { grade: G, stamp: ok200(await W("de", "diagClassAvg")).stamps[G], rows: rows.map(([class_name, total]) => ({ class_name, listening: total, ...z, total })) }));
  await save([{ name: "가상갑" }, { name: "가상을" }]); await put([["가상갑", 8], ["가상을", 3]]);
  const id = ok200(await W("de", "diagManualSave", { client_key: key(), paper_id: p.pid, values: { taker_name: "가상이름바꿈", grade: G, class_name: "가상갑", test_date: "2026-12-01", mode: "sections", sections: { Listening: 2, Reading: 3, Writing: 3, Grammar: 0 }, items: {} } })).id;
  // 갑 응시자의 실제 평균(6)이 넣어 둔 평균(8)과 달라야, 지난 성적표가 넣어 둔 평균을 계속 쓰는지 보인다
  ok200(await W("de", "diagManualSave", { client_key: key(), paper_id: p.pid, values: { taker_name: "가상둘째", grade: G, class_name: "가상갑", test_date: "2026-12-01", mode: "sections", sections: { Listening: 2, Reading: 2, Writing: 0, Grammar: 0 }, items: {} } }));
  const rep = async () => { const x = ok200(await W("de", "diagReport", { attempt_id: id })); return [x.attempt.total, x.recommend, x.class_avg?.total ?? null]; };
  // 지난 성적표에 보이는 평균들: 학급 평균 · 평균 차이(AI 코멘트가 쓰는 값, 넣어 둔 8 − 실제 6 = 2) · 전체 평균
  const old = async () => { const x = ok200(await W("de", "diagReport", { attempt_id: id })); return { chosen: x.chosen, class_avg: x.class_avg, shifts: x.shifts, all: x.all_avg }; }, was = await old();
  eq([was.chosen, was.class_avg.total, was.shifts.total], ["가상갑", 8, 2]); eq(await rep(), [8, "가상갑", 8]);
  const [a, b] = (await cls())!.rows as J[];
  // 고치기 전: 평균이 옛 이름에 남아 추천이 가상을(평균 3)로 틀어짐
  eq((await save([{ id: a.id, name: "가상정" }, { id: b.id, name: "가상을" }])).avg_ask, undefined, "부딪힘이 없으면 묻지 않음");
  eq([await rep(), await avg()], [[8, "가상정", 8], { 가상갑: 8, 가상정: 8, 가상을: 3 }], "옛 이름의 평균은 남음");
  eq((await sql`select class_name from assess.attempts where id = ${id}`)[0].class_name, "가상갑", "지난 응시의 학급 이름은 그대로");
  eq(await old(), was, "지난 성적표의 학급 평균 · 평균 차이도 고치기 전과 같음");
  // 맞바꾸기 · 이어 바꾸기: 평균이 학급을 따라감(옛 이름 가상갑은 남음)
  await save([{ id: a.id, name: "가상을" }, { id: b.id, name: "가상정" }]); eq(await avg(), { 가상갑: 8, 가상을: 8, 가상정: 3 });
  await save([{ id: a.id, name: "가상정" }, { id: b.id, name: "가상무" }]); eq(await avg(), { 가상갑: 8, 가상을: 8, 가상정: 8, 가상무: 3 });
  // 뺀 학급의 평균이 남아 있는 이름으로: 저장하지 않고 두 평균을 줌 → 보인 것을 보내면 저장하되 덮어쓰지 않음
  await save([{ id: a.id, name: "가상정" }]);
  const rows = [{ id: a.id, name: "가상무" }], q = await save(rows);
  eq(q.avg_ask.map((c: J) => [c.from, c.to, c.now.total, c.kept.total, c.now.listening]), [["가상정", "가상무", 8, 3, 8]]);
  eq([q.need_ack, (await cls())!.rows.map((r: J) => r.name)], [true, ["가상정"]], "묻는 동안은 저장하지 않음 · 저장 안 됨 표시(need_ack)");
  // 묻는 사이 평균이 바뀌면 다시 묻는다
  await put([["가상무", 4]]); const q2 = await save(rows, { avg_seen: q.avg_sig }); eq([q2.avg_ask[0].kept.total, q2.need_ack], [4, true]);
  eq((await save(rows, { avg_seen: q2.avg_sig })).need_ack, undefined, "보고 저장됨"); eq([(await cls())!.rows.map((r: J) => r.name), await avg()], [["가상무"], { 가상갑: 8, 가상을: 8, 가상정: 8, 가상무: 4 }]);
  // 알림을 모르는 옛 화면(avg_seen 없음): 전처럼 저장되고 있던 평균은 덮어쓰지 않음
  await save([{ id: a.id, name: "가상정" }], {}); eq([(await cls())!.rows.map((r: J) => r.name), await avg()], [["가상정"], { 가상갑: 8, 가상을: 8, 가상정: 8, 가상무: 4 }]);
  // 새 이름의 평균이 지금과 같으면 묻지 않음
  { const r = await save([{ id: a.id, name: "가상갑" }]); eq([r.avg_ask, r.need_ack], [undefined, undefined]); }
  eq((await rep())[1], "가상갑");
}});

Deno.test({ name: "⑬-2 학급 이름을 고칠 때 옛 이름으로 적힌 응시의 배정 반: 건수를 주고 저장 전에 물음 · [함께 바꾸기]만 새 이름(성적표도) · [그대로 두기] · 0건 · 옛 화면 · 다른 학년 · 다른 작업공간 · 삭제한 응시 · 맞바꾸기 · 그사이 는 응시 · 권한 · 바뀐 내역", ...opts, fn: async () => {
  const p = await paper("가상 배정 반 시험지"), G = "초5";
  const cls = async () => ok200(await W("owner", "diagClasses")).grades.find((g: J) => g.grade === G) as J;
  const save = async (rows: J[], more: J = { avg_seen: "", took: "ask" }, who = "owner") => ok200(await W(who, "diagClassesSave", { grade: G, stamp: (await cls())?.stamp ?? "0", rows, ...more }));
  const put = async (taker_name: string, class_name: string, grade = G) => ok200(await W("de", "diagManualSave", { client_key: key(), paper_id: p.pid, values: { taker_name, grade, class_name, test_date: "2026-12-01", mode: "sections", sections: { Listening: 2, Reading: 1, Writing: 1, Grammar: 0 }, items: {} } })).id as number;
  const row = async (id: number) => { const [r] = await sql`select class_name, ver, updated_by from assess.attempts where id = ${id}`; return r as J; };
  const on = async (...ids: number[]) => { const out: string[] = []; for (const id of ids) out.push((await row(id)).class_name as string); return out; };
  const names = async () => (await cls()).rows.map((r: J) => r.name);
  const logs = async () => (await sql`select email, area, workspace_id, detail from core.audit_log where action = '진단 응시의 배정 반 함께 바꿈' order by id`).map((r) => ({ ...r })) as J[];
  await save([{ name: "가상별" }, { name: "가상달" }, { name: "가상빈" }]);
  const [A, B, C] = (await cls()).rows as J[], rest = (a: string, b: string, c = "가상빈") => [{ id: A.id, name: a }, { id: B.id, name: b }, { id: C.id, name: c }];
  const a1 = await put("가상하나", "가상별"), a2 = await put("가상둘", "가상별"), b1 = await put("가상셋", "가상달"), other = await put("가상넷", "가상별", "초6"), gone = await put("가상다섯", "가상별");
  await sql`update assess.attempts set grade_at = '초 5학년' where id = ${a2}`; // 옛 자료의 학년 꼴
  ok200(await W("de", "diagAttemptDelete", { id: gone, ver: (await row(gone)).ver }));
  // 다른 작업공간의 같은 학년 · 같은 이름
  const [x] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title) values ('weiz', 'diag', 2026, '가상 다른 곳') returning id`;
  const far = Number((await sql`insert into assess.attempts (assessment_id, taker_name, grade_at, class_name, status) values (${x.id}, '가상먼곳', ${G}, '가상별', 'submitted') returning id`)[0].id);
  // 응시가 없는 학급 · 이름은 그대로 두고 차례 · 미달반만 바꿈: 묻지 않음
  eq((await save(rest("가상별", "가상달", "가상빈둘"))).took_ask, undefined, "0건"); eq((await save([...rest("가상별", "가상달", "가상빈둘")].reverse())).took_ask, undefined, "차례만");
  await save(rest("가상별", "가상달"));
  // 물음: 저장하지 않고 건수(지금 학년 꼴이 다른 것도 셈 · 삭제한 것 · 다른 학년 · 다른 작업공간은 안 셈)
  const q = await save(rest("가상해", "가상달"));
  eq([q.need_ack, q.took_ask, q.took_can], [true, [{ from: "가상별", to: "가상해", n: 2, codes: 0 }], true]); eq(await names(), ["가상별", "가상달", "가상빈"], "묻는 동안은 저장하지 않음");
  // 묻는 사이 응시가 늘면 [함께 바꾸기]는 다시 묻는다
  const a3 = await put("가상여섯", "가상별"), q2 = await save(rest("가상해", "가상달"), { avg_seen: "", took: "move", took_seen: q.took_sig });
  eq([q2.took_ask, await names(), await on(a1, a3)], [[{ from: "가상별", to: "가상해", n: 3, codes: 0 }], ["가상별", "가상달", "가상빈"], ["가상별", "가상별"]]);
  // 함께 바꾸기: 그 응시의 글자만. 성적표의 배정 반도 새 이름
  const was = await row(a1), sent = { avg_seen: "", took: "move", took_seen: q2.took_sig }, done = await save(rest("가상해", "가상달"), sent);
  eq([done.need_ack, done.grades.find((g: J) => g.grade === G).rows.map((r: J) => [r.name, r.taken])], [undefined, [["가상해", 3], ["가상달", 1], ["가상빈", 0]]]);
  eq(await on(a1, a2, a3), ["가상해", "가상해", "가상해"]); eq(await on(b1, other, gone, far), ["가상달", "가상별", "가상별", "가상별"], "다른 학급 · 다른 학년 · 삭제한 것 · 다른 작업공간은 그대로");
  eq([(await row(a1)).ver, (await row(a1)).updated_by], [was.ver + 1, "owner@test.kr"], "그 응시를 고치던 화면이 옛 반으로 덮지 않게 판을 올림");
  { const r = ok200(await W("de", "diagReport", { attempt_id: a1 })); eq([r.attempt.class_name, r.chosen], ["가상해", "가상해"], "성적표"); }
  eq(await logs(), [{ email: "owner@test.kr", area: "scores_diag", workspace_id: "yonsei", detail: { grade: G, from: "가상별", to: "가상해", count: 3, attempt_id: [a1, a2, a3] } }]);
  // 그대로 두기: 이름만 바뀌고 응시 · 바뀐 내역은 그대로
  const kept = await save(rest("가상산", "가상달"), { avg_seen: "", took: "keep" });
  eq([kept.need_ack, await names(), await on(a1, a2, a3), (await logs()).length], [undefined, ["가상산", "가상달", "가상빈"], ["가상해", "가상해", "가상해"], 1]);
  // 맞바꾸기: 한 번에 바꿔 섞이지 않음
  await save(rest("가상해", "가상달")); const q3 = await save(rest("가상달", "가상해"));
  eq(q3.took_ask, [{ from: "가상해", to: "가상달", n: 3, codes: 0 }, { from: "가상달", to: "가상해", n: 1, codes: 0 }]);
  await save(rest("가상달", "가상해"), { avg_seen: "", took: "move", took_seen: q3.took_sig }); eq(await on(a1, a2, a3, b1), ["가상달", "가상달", "가상달", "가상해"]); eq((await logs()).length, 3);
  // 묻기를 모르는 옛 화면(took 없음): 전처럼 저장만
  eq([(await save(rest("가상강", "가상해"), { avg_seen: "" })).need_ack, await on(a1)], [undefined, ["가상달"]]); await save(rest("가상달", "가상해"), {});
  // 문제은행 관리만 있는 분: 온라인 진단 편집 권한이 없어 응시는 못 바꾼다 — 건수는 알리고, 보낸 것이 맞아도 바꾸지 않음
  await Wd.login("dg-bb@test.kr"); ok200(await call({ action: "userSave", token: Wd.T.owner, email: "dg-bb@test.kr", name: "가상관리", status: "approved", memberships: [{ workspace_id: "yonsei", area: "bank", role: "admin", center_ids: null }] })); Wd.T.bb = await Wd.login("dg-bb@test.kr");
  const q4 = await save(rest("가상들", "가상해"), undefined, "bb"); eq([q4.took_ask, q4.took_can], [[{ from: "가상달", to: "가상들", n: 3, codes: 0 }], false]);
  eq([(await save(rest("가상들", "가상해"), { avg_seen: "", took: "move", took_seen: q4.took_sig }, "bb")).need_ack, await on(a1), await names()], [true, ["가상달"], ["가상달", "가상해", "가상빈"]]);
  eq([(await save(rest("가상들", "가상해"), { avg_seen: "", took: "keep" }, "bb")).need_ack, await on(a1), await names()], [undefined, ["가상달"], ["가상들", "가상해", "가상빈"]]);
}});

Deno.test({ name: "⑬-3 학급 이름을 고칠 때 아직 쓰지 않은 입장 코드의 학급도: 건수를 응시와 나란히 · [함께 바꾸기]면 그 코드로 시작한 응시도 새 이름 · [그대로 두기] · 쓴 코드 · 못 쓰게 한 코드 · 기한 지난 코드 · 다른 학년은 그대로 · 묻는 사이 학생이 시작하면 다시 물음", ...opts, fn: async () => {
  const p = await paper("가상 입장 코드 반 시험지"), G = "초4";
  const cls = async () => ok200(await W("owner", "diagClasses")).grades.find((g: J) => g.grade === G) as J;
  const save = async (to: string, more: J = { took: "ask" }) => ok200(await W("owner", "diagClassesSave", { grade: G, stamp: (await cls()).stamp, rows: [{ id: (await cls()).rows[0].id, name: to }], avg_seen: "", ...more }));
  const codes = async (...ids: number[]) => { const r = await sql`select id::int as id, class_name from assess.diag_sessions where id = any(${ids}::bigint[])`; return ids.map((i) => r.find((x) => x.id === i)!.class_name); };
  const start = async (c: J, name: string) => { ok200(await call({ action: "diagStart", code: c.code, name }, "10.9.8.7")); return (await sql`select a.id::int as id, a.class_name from assess.attempts a join assess.diag_sessions s on s.attempt_id = a.id where s.id = ${c.id}`)[0] as J; };
  ok200(await W("owner", "diagClassesSave", { grade: G, stamp: "0", rows: [{ name: "가상솔" }] }));
  const a = await issue(p.pid, "가상코드하나", G, "가상솔"), b = await issue(p.pid, "가상코드둘", G, "가상솔"), used = await issue(p.pid, "가상코드셋", G, "가상솔"), off = await issue(p.pid, "가상코드넷", G, "가상솔"), late = await issue(p.pid, "가상코드다섯", G, "가상솔"), far = await issue(p.pid, "가상코드여섯", "초3", "가상솔");
  const sat = await start(used, "가상코드셋"); ok200(await W("de", "diagSessionRevoke", { id: off.id })); await sql`update assess.diag_sessions set code_expires_at = now() - interval '1 hour' where id = ${late.id}`;
  const q = await save("가상참"); eq([q.need_ack, q.took_ask], [true, [{ from: "가상솔", to: "가상참", n: 1, codes: 2 }]]);
  // 묻는 사이 한 학생이 시작함 → 그 코드는 응시 쪽으로 옮겨 세고 다시 묻는다
  const sat2 = await start(b, "가상코드둘"), q2 = await save("가상참", { took: "move", took_seen: q.took_sig }); eq(q2.took_ask, [{ from: "가상솔", to: "가상참", n: 2, codes: 1 }]);
  eq((await save("가상참", { took: "move", took_seen: q2.took_sig })).need_ack, undefined);
  eq(await codes(a.id, b.id, used.id, off.id, late.id, far.id), ["가상참", "가상솔", "가상솔", "가상솔", "가상솔", "가상솔"], "아직 쓰지 않은 코드만");
  eq((await sql`select class_name from assess.attempts where id = any(${[sat.id, sat2.id]}::bigint[])`).map((r) => r.class_name), ["가상참", "가상참"]);
  eq((await start(a, "가상코드하나")).class_name, "가상참", "그 코드로 시작한 응시의 배정 반");
  eq((await sql`select email, area, detail from core.audit_log where action = '진단 입장 코드의 학급 함께 바꿈'`).map((r) => ({ ...r })), [{ email: "owner@test.kr", area: "scores_diag", detail: { grade: G, from: "가상솔", to: "가상참", count: 1, id: [a.id] } }]);
  // 응시 없이 코드만 있어도 묻고, 그대로 두면 코드도 그대로
  await sql`update assess.attempts set deleted_at = now() where assessment_id = (select assessment_id from bank.papers where id = ${p.pid})`;
  const c = await issue(p.pid, "가상코드일곱", G, "가상참"); eq((await save("가상들")).took_ask, [{ from: "가상참", to: "가상들", n: 0, codes: 1 }]);
  eq([(await save("가상들", { took: "keep" })).need_ack, await codes(c.id)], [undefined, ["가상참"]]);
}});

Deno.test({ name: "닫기", ...opts, fn: async () => { await sql.end(); } });
