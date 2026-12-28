// 8-B 서버 시험: 온라인 진단 AI 지시문(areas/diag/prompts.ts · lib/diag_ai.ts diagAiOff).
//   ① 권한: 성적·온라인 진단 관리만(편집·보기·문제은행만은 거절) ② 처음엔 4개 모두 '아직 없음' · 채점 목록·한 응시에 AI 를 못 쓰는 까닭(키 없음 → 지시문 없음 → 빈 글)
//   ③ 저장(빈 글·답 모양 이름 없음·같은 글·옛 base 거절) · 버전 이력 · 옛 버전 보기 · 되돌리기(새 버전) · 감사 기록에 글 없음
//   ④ 같은 순간(race): 저장 두 창 · 되돌리기 두 창 — 하나만, 버전 번호 겹침 없음.
// 로컬 Postgres(db_reset 뒤) + 가짜 구글·가짜 파일 저장소·가짜 AI. 자료는 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq, ok } from "node:assert";
import { race } from "./race.ts";
import { type J, no, ok200, opts, world, WS } from "./diag_world.ts";

const Wd = await world(8107, 8108);
const { sql, call, W, login, accounts, paper, begin, T } = Wd;
const P: J = {};
const cur = async (k = "grade") => ok200(await W("da", "diagPromptGet", { key: k })).current as number;

Deno.test({ name: "준비: 계정(관리 하나 더) · 시험지 · 제출한 응시 하나", ...opts, fn: async () => {
  await accounts("dp");
  const em = "dp-da@test.kr";
  await login(em); // 처음 로그인 = 승인 대기 사용자
  ok200(await call({ action: "userSave", token: T.owner, email: em, name: "가상da", status: "approved", memberships: [{ workspace_id: WS, area: "scores_diag", role: "admin", center_ids: null }] }), "관리 계정");
  T.da = await login(em);
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  await sql`delete from ai.prompts where workspace_id = ${WS} and area = 'diag'`;
  Object.assign(P, await paper("가상 지시문 시험지"));
  const b = await begin(P.pid, "가상지시문", "중2");
  ok200(await call({ action: "diagSubmit", session: b.session, answers: { [P.q[0]]: "2", [P.q[2]]: "가상 작문" } }));
  P.a = b.attempt;
}});

Deno.test({ name: "① 권한: 관리만(편집·보기·문제은행만·작업공간 A 거절)", ...opts, fn: async () => {
  for (const u of ["de", "dv", "be"]) {
    for (const a of ["diagPrompts", "diagPromptGet", "diagPromptSave", "diagPromptRestore"]) no(await W(u, a, { key: "grade", content: "가상 score", base: 0 }), 403, `${u} ${a}`);
  }
  no(await call({ action: "diagPrompts", token: T.wz, ws: "weiz" }), 403, "작업공간 A");
  ok200(await W("owner", "diagPrompts"), "원장");
}});

Deno.test({ name: "② 처음: 4개 모두 아직 없음 · 채점 화면의 까닭(키 없음 → 지시문 없음 → 빈 글)", ...opts, fn: async () => {
  const l = ok200(await W("da", "diagPrompts"));
  eq(l.prompts.map((p: J) => [p.key, p.version]), [["common", 0], ["grade", 0], ["overall", 0], ["section", 0], ["q_analyze", 0], ["q_choices", 0], ["q_model", 0], ["q_refine", 0]]);
  eq(l.ai_ready, false);
  ok(!JSON.stringify(l).includes("test-key"), "키 값은 보내지 않음");
  const g0 = ok200(await W("da", "diagPromptGet", { key: "grade" }));
  eq([g0.version, g0.current, g0.content, g0.history], [0, 0, "", []]);
  no(await W("da", "diagPromptGet", { key: "nope" }), 400);
  const off = async () => ok200(await W("de", "diagGradeList", { paper_id: P.pid })).ai_off as string;
  ok((await off()).includes("AI 키가 아직 없어"), "키 없음");
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`;
  ok((await off()).includes("AI 지시문(주관형 채점)이 아직 없어"), "지시문 없음");
  ok(ok200(await W("de", "diagGradeGet", { attempt_id: P.a })).ai_off.includes("온라인 진단 설정 › AI 지시문"), "한 응시 창에도");
  eq(ok200(await W("da", "diagPrompts")).ai_ready, true);
}});

Deno.test({ name: "③ 저장 · 이력 · 옛 버전 · 되돌리기 · 감사 기록에 글 없음", ...opts, fn: async () => {
  const save = (b: J) => W("da", "diagPromptSave", { key: "grade", ...b });
  eq(no(await save({ content: "  ", base: 0 }), 400).error, "지시문 내용을 넣으세요.");
  ok(no(await save({ content: "가상 채점 지시(답 모양 없음)", base: 0 }), 400).error.includes("score"), "답 모양 이름 없음");
  ok(no(await W("da", "diagPromptSave", { key: "section", content: "가상 comment 하나", base: 0 }), 400).error.includes("comments"), "영역별은 comments");
  ok(no(await save({ content: "가상 첫째 {\"score\": 0}", note: "가".repeat(201), base: 0 }), 400).error.includes("고친 까닭은 200자까지"), "틀105: 넘친 까닭을 자르지 않음");
  eq(ok200(await save({ content: "가상 첫째 {\"score\": 0}", note: "가상 처음", base: 0 })).version, 1);
  eq(no(await save({ content: "가상 옛 base {\"score\": 0}", base: 0 }), 409).code, "conflict");
  eq(no(await save({ content: "가상 첫째 {\"score\": 0}", base: 1 }), 400).error, "바뀐 내용이 없습니다.");
  eq(ok200(await save({ content: "가상 둘째 {\"score\": 0}", base: 1 })).version, 2);
  eq(ok200(await W("de", "diagGradeList", { paper_id: P.pid })).ai_off, "", "지시문이 생기면 까닭 없음");
  const g = ok200(await W("da", "diagPromptGet", { key: "grade" }));
  eq([g.version, g.current, g.content, g.history.map((h: J) => [h.version, h.by_name])], [2, 2, "가상 둘째 {\"score\": 0}", [[2, "가상da"], [1, "가상da"]]]);
  eq(ok200(await W("da", "diagPromptGet", { key: "grade", version: 1 })).content, "가상 첫째 {\"score\": 0}", "옛 버전 글 보기");
  no(await W("da", "diagPromptGet", { key: "grade", version: 9 }), 404);
  eq(no(await W("da", "diagPromptRestore", { key: "grade", base: 1 }), 409).code, "conflict");
  const r = ok200(await W("da", "diagPromptRestore", { key: "grade", base: 2 }));
  eq([r.version, r.from], [3, 1]);
  eq(ok200(await W("da", "diagPromptGet", { key: "grade" })).content, "가상 첫째 {\"score\": 0}", "되돌린 글이 지금 버전");
  eq((await W("da", "diagPromptRestore", { key: "common", base: 0 })).json.error, "되돌릴 이전 버전이 없습니다.");
  eq(ok200(await W("da", "diagPrompts")).prompts.find((p: J) => p.key === "grade").version, 3);
  const logs = await sql`select action, detail::text as d from core.audit_log where area = 'scores_diag' and action like '진단 AI 지시문%' order by id`;
  eq(logs.map((x) => x.action), ["진단 AI 지시문 저장", "진단 AI 지시문 저장", "진단 AI 지시문 되돌리기"]);
  ok(logs.every((x) => !x.d.includes("가상 첫째") && !x.d.includes("가상 둘째")), "감사 기록에 지시문 글 없음");
}});

Deno.test({ name: "④ 같은 순간: 저장 두 창 · 되돌리기 두 창 — 하나만, 버전 겹침 없음", ...opts, fn: async () => {
  const vers = async () => (await sql`select version from ai.prompts where workspace_id = ${WS} and area = 'diag' and key = 'grade' order by version`).map((r) => r.version as number);
  await race(["diagPromptSave"], { rounds: 3, ok: 1, setup: () => cur(),
    calls: ["가", "나"].map((v) => (base: number) => W("da", "diagPromptSave", { key: "grade", content: `가상 동시 ${base} ${v} score`, base })),
    check: async (rs, base) => { eq(rs.find((x) => x.status !== 200)!.json.code, "conflict"); eq(await cur(), base + 1, "버전 하나만 늘어남"); } });
  await race(["diagPromptRestore"], { rounds: 3, ok: 1, setup: () => cur(),
    calls: [1, 2].map(() => (base: number) => W("da", "diagPromptRestore", { key: "grade", base })),
    check: async (_, base) => { eq(await cur(), base + 1); const v = await vers(); eq(new Set(v).size, v.length, "버전 번호 겹침 없음"); } });
}});

Deno.test({ name: "닫기", ...opts, fn: async () => { await sql.end(); } });
