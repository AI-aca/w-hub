// 온라인 진단 › 시험지·문항 관리에 더한 서버 동작 시험(대조서 B-24 · S-16~S-18 · 문항·묶음 되살리기). 자료는 모두 지어낸 가상 자료.
//   한꺼번에 더하기(bankQuestionBulk): 권한 · 한 트랜잭션(하나라도 틀리면 0건) · 서식 거름 · 묶음 연결 · 다시 보내기 · 같은 순간 둘.
// 로컬 Postgres(db_reset 뒤) + 가짜 구글·가짜 파일 저장소.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq } from "node:assert";
import { race, same } from "./race.ts";
import { AI, type J, no, ok200, opts, world } from "./diag_world.ts";

const Wd = await world(8109, 8110);
const { sql, W, key, accounts, paper } = Wd;
const R = 3;
const QV = (o: J = {}): J => ({ section: "Reading", qtype: "객관형", difficulty: "중", score: 1, title_html: "가상 질문", choices: ["가", "나"], answer: "1", ...o });
const nos = async (pid: number) => (await sql`select no, title_html from bank.questions where paper_id = ${pid} order by no`).map((r) => [r.no, r.title_html]);
const newPaper = async (name: string) => (await paper(name, 30)).pid as number;

Deno.test({ name: "준비: 계정", ...opts, fn: async () => { await accounts("dpp"); } });

Deno.test({ name: "한꺼번에 더하기: 맨 뒤부터 번호 · 묶음 연결 · 서식 거름 · 문항 없는 묶음은 안 만듦 · 권한", ...opts, fn: async () => {
  const pid = await newPaper("가상 한꺼번에 A");
  const before = (await nos(pid)).length;
  const body = {
    paper_id: pid, client_key: key(),
    bundles: [{ title: "<b>가상 묶음</b><script>x</script>", body_html: "가상 지문" }, { title: "쓰지 않는 묶음", body_html: "" }],
    questions: [
      { values: QV({ title_html: "가상 <u>밑줄</u><img src=x onerror=alert(1)>" }), bundle: 0 },
      { values: QV({ title_html: "가상 둘", qtype: "주관형", choices: [], answer: "went" }), bundle: 0 },
      { values: QV({ title_html: "가상 셋" }), bundle: null },
    ],
  };
  no(await W("dv", "bankQuestionBulk", body), 403, "진단 보기");
  no(await W("de", "bankQuestionBulk", body), 403, "진단 편집(문제은행 없음)");
  const r = ok200(await W("be", "bankQuestionBulk", body));
  eq(r.added, 3);
  eq((await nos(pid)).slice(before), [[before + 1, "가상 <u>밑줄</u>"], [before + 2, "가상 둘"], [before + 3, "가상 셋"]]);
  const bs = await sql`select id::int as id, title, linked_nos from bank.bundles where paper_id = ${pid} and title like '%가상 묶음%'`;
  eq(bs.map((b) => [b.title, b.linked_nos]), [["<b>가상 묶음</b>", `${before + 1}, ${before + 2}`]]);
  eq((await sql`select count(*)::int as n from bank.bundles where paper_id = ${pid} and title = '쓰지 않는 묶음'`)[0].n, 0);
  // 같은 열쇠로 다시 보내면 더하지 않음
  eq(ok200(await W("be", "bankQuestionBulk", body)).again, true);
  eq((await nos(pid)).length, before + 3);
}});

Deno.test({ name: "한꺼번에 더하기: 하나라도 틀리면 아무것도 더하지 않음(몇째 문항인지 알림) · 한도 · 없는 묶음 차례", ...opts, fn: async () => {
  const pid = await newPaper("가상 한꺼번에 B");
  const n0 = (await nos(pid)).length;
  const bad = no(await W("be", "bankQuestionBulk", { paper_id: pid, client_key: key(), questions: [{ values: QV() }, { values: QV({ section: "Speaking" }) }] }), 400);
  eq(String(bad.error ?? bad.message ?? JSON.stringify(bad)).includes("2번째 문항"), true, JSON.stringify(bad));
  no(await W("be", "bankQuestionBulk", { paper_id: pid, client_key: key(), questions: [{ values: QV(), bundle: 3 }], bundles: [] }), 400, "없는 묶음 차례");
  no(await W("be", "bankQuestionBulk", { paper_id: pid, client_key: key(), questions: [] }), 400, "빈 목록");
  no(await W("be", "bankQuestionBulk", { paper_id: pid, client_key: key(), questions: Array.from({ length: 201 }, () => ({ values: QV() })) }), 400, "201문항");
  eq((await nos(pid)).length, n0, "아무것도 더하지 않음");
}});

Deno.test({ name: "경합: 한꺼번에 더하기 둘(다른 열쇠) → 번호 빈틈 없음 · 같은 열쇠 둘 → 한 번만", ...opts, fn: async () => {
  await race(["bankQuestionBulk"], {
    rounds: R, setup: async () => await newPaper(`가상 경합 ${Date.now()}`), statuses: [200, 200],
    calls: same(2, (pid: number, i) => W("be", "bankQuestionBulk", { paper_id: pid, client_key: key(), questions: [{ values: QV({ title_html: `가상 ${i}-1` }) }, { values: QV({ title_html: `가상 ${i}-2` }) }] })),
    check: async (_rs, pid) => { const ns = (await nos(pid)).map((x) => x[0]); eq(ns, ns.map((_, i) => i + 1)); },
  });
  await race(["bankQuestionBulk"], {
    rounds: R, setup: async () => ({ pid: await newPaper(`가상 경합 열쇠 ${Date.now()}`), k: key() }), statuses: [200, 200],
    calls: same(2, (s: J) => W("be", "bankQuestionBulk", { paper_id: s.pid, client_key: s.k, questions: [{ values: QV({ title_html: "가상 같은 열쇠" }) }] })),
    check: async (_rs, s) => eq((await sql`select count(*)::int as n from bank.questions where paper_id = ${s.pid} and title_html = '가상 같은 열쇠'`)[0].n, 1),
  });
}});

Deno.test({ name: "문항 보조 AI: 편집만 · 키·지시문 없으면 까닭 · 4종 제안 모양 · 저장하지 않음 · 못 읽으면 까닭", ...opts, fn: async () => {
  const pid = await newPaper("가상 AI 도움");
  const values = { section: "Reading", qtype: "객관형", difficulty: "중", title_html: "가상 <u>질문</u>", passage_html: "Tom go to school yesterday.", choices: [] };
  const ai = (kind: string, who = "be", v: J = values) => W(who, "bankQuestionAi", { kind, paper_id: pid, values: v });
  no(await ai("q_analyze", "dv"), 403, "보기 권한");
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  eq(no(await ai("q_analyze"), 409).code, "ai_off");
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`;
  eq(no(await ai("q_analyze"), 409).code, "prompt_missing");
  no(await ai("q_refine", "be", { ...values, passage_html: "" }), 400, "다듬을 지문 없음");
  no(await ai("q_nope"), 400);
  for (const k of ["q_analyze", "q_choices", "q_model", "q_refine"]) {
    await sql`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('yonsei', 'diag', ${k}, 1, ${"가상 지시문 " + k}, 'owner@test.kr')`;
  }
  await sql`insert into bank.settings (workspace_id, sub_types, updated_by) values ('yonsei', ${sql.json({ Reading: ["가상 주제"] })}, 'owner@test.kr')
    on conflict (workspace_id) do update set sub_types = excluded.sub_types`;
  const before = await sql`select count(*)::int as n, max(updated_at) as u from bank.questions where paper_id = ${pid}`;
  AI.calls.length = 0;
  AI.reply = { difficulty: "상", sub_type: "가상 주제", keywords: "가상, 키워드" };
  eq(ok200(await ai("q_analyze")).suggest, { difficulty: "상", sub_type: "가상 주제", sub_type_known: true, keywords: "가상, 키워드" });
  const sent = AI.calls.at(-1) ?? "";
  eq([sent.includes("가상 지시문 q_analyze"), sent.includes("\"question\":\"가상 질문\""), sent.includes("가상 주제")], [true, true, true], sent.slice(0, 300));
  AI.reply = { difficulty: "아주 어려움", sub_type: "목록 밖", keywords: "" };
  eq(ok200(await ai("q_analyze")).suggest, { difficulty: "", sub_type: "목록 밖", sub_type_known: false, keywords: "" }, "난이도는 다섯 중 하나만");
  AI.reply = { answer: "went", wrong: ["goes", "going", "went", "go"] };
  eq(ok200(await ai("q_choices")).suggest, { answer: "went", wrong: ["goes", "going", "go"] }, "정답과 같은 오답은 뺌");
  AI.reply = { answer: "Tom went to school yesterday." };
  eq(ok200(await ai("q_model")).suggest, { answer: "Tom went to school yesterday." });
  AI.reply = { text: "Tom went to school yesterday." };
  eq(ok200(await ai("q_refine")).suggest, { text: "Tom went to school yesterday." });
  AI.reply = { 다른: "모양" };
  eq(no(await ai("q_refine"), 409).code, "ai_empty");
  AI.reply = null;
  eq(await sql`select count(*)::int as n, max(updated_at) as u from bank.questions where paper_id = ${pid}`, before, "아무것도 저장하지 않음");
}});

Deno.test({ name: "닫기", ...opts, fn: async () => { await sql.end(); } });
