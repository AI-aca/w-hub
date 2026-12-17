// 붙여 넣은 시험지 글 나누기(web/src/areas/diag/bank/parse.ts, 대조서 B-24) 시험 — DB 가 필요 없다. 글은 모두 지어낸 가상 문항.
import { deepStrictEqual as eq, strictEqual } from "node:assert";
import { answerLine, answerOf, parsePaste } from "../../web/src/areas/diag/bank/parse.ts";

Deno.test("문항·보기·정답: 원본 규칙(1. · ① 보기 · 보기 둘 이상 = 객관형) + 정답 줄", () => {
  const r = parsePaste([
    "1. 가상 낱말의 뜻으로 알맞은 것은?",
    "① 가상 하나 ② 가상 둘",
    "③ 가상 셋",
    "④ 가상 넷",
    "정답: ③",
    "2. 빈칸에 들어갈 말을 쓰세요.",
    "The cat sat on the ___.",
    "정답: mat, rug",
    "Q3) Choose all that fit.",
    "(A) red (B) blue",
    "(C) green",
    "답 A, C",
  ].join("\n"));
  eq(r.questions.map((q) => [q.no, q.title, q.choices, q.answer, q.passage]), [
    ["1", "가상 낱말의 뜻으로 알맞은 것은?", ["가상 하나", "가상 둘", "가상 셋", "가상 넷"], "3", ""],
    ["2", "빈칸에 들어갈 말을 쓰세요.", [], "mat, rug", "The cat sat on the ___."],
    ["3", "Choose all that fit.", ["red", "blue", "green"], "1,3", ""],
  ]);
  eq(r.bundles, []);
});

Deno.test("질문 잇기·문항 안 지문: 80자 · '?' · ':' 뒤 줄은 지문 · 보기 다음 줄은 앞 보기에 이음", () => {
  const r = parsePaste("1. 다음 글의\n주제로 알맞은 것은?\n가상 지문 첫 줄\n가상 지문 둘째 줄\n① 가상 가\n이어지는 글\n② 가상 나");
  eq(r.questions[0].title, "다음 글의 주제로 알맞은 것은?");
  eq(r.questions[0].passage, "가상 지문 첫 줄\n가상 지문 둘째 줄");
  eq(r.questions[0].choices, ["가상 가 이어지는 글", "가상 나"]);
});

Deno.test("보기 '1)' 은 차례가 맞을 때만 보기 · 아니면 새 문항", () => {
  const r = parsePaste("1. 가상 질문 하나?\n1) 가상 가\n2) 가상 나\n3) 가상 다\n2) 가상 질문 둘\n① 하나 ② 둘");
  eq(r.questions.map((q) => [q.no, q.choices.length]), [["1", 3], ["2", 2]]);
});

Deno.test("묶음 지문: 첫 문항 앞 글 · [1~3] 머리는 그 번호 문항만", () => {
  const r = parsePaste([
    "가상 앞 지문입니다.",
    "1. 가상 질문 하나?",
    "① 가 ② 나",
    "[2~3] 다음 가상 글을 읽고 물음에 답하시오.",
    "가상 묶음 지문",
    "2. 가상 질문 둘?",
    "① 가 ② 나",
    "3. 가상 질문 셋?",
    "① 가 ② 나",
    "4. 가상 질문 넷?",
    "① 가 ② 나",
  ].join("\n"));
  eq(r.bundles.map((b) => [b.title, b.body, b.from, b.to]), [["", "가상 앞 지문입니다.", null, null], ["다음 가상 글을 읽고 물음에 답하시오.", "가상 묶음 지문", 2, 3]]);
  eq(r.questions.map((q) => [q.no, q.bundle]), [["1", 0], ["2", 1], ["3", 1], ["4", 0]]);
});

Deno.test("정답 읽기: 동그라미·괄호·알파벳·숫자 · 범위 밖 무시 · 주관형은 글 그대로", () => {
  strictEqual(answerOf("②, ④", 5), "2,4");
  strictEqual(answerOf("(3)", 5), "3");
  strictEqual(answerOf("b d", 4), "2,4");
  strictEqual(answerOf("9", 4), "");
  strictEqual(answerOf("①③", 4), "1,3");
  strictEqual(answerOf(" went ", 0), "went");
});

/** 영어 지문·한국어 글에서 흔한, 정답이 아닌 줄 20가지(검수 Rv279 중간 2 — 전에는 Another·Answer·답 으로 시작하면 정답으로 먹혀 말없이 빠졌다) */
const NOT_ANSWER = [
  "Another student said that the bus was late.",
  "Answer the following question.",
  "Answer the questions below in English.",
  "Answers may vary depending on the reader.",
  "Answering the phone, she smiled at her mother.",
  "Ansel took a photo of the old bridge.",
  "Answer A is wrong because the verb is plural.",
  "Answer (1) is the best choice for the blank.",
  "Answer 1 of the 3 questions you like.",
  "ANSWER KEY is on the last page.",
  "Answer bad news with a calm voice.",
  "Ans was the name of the little dog.",
  "Answer. That is all I can say.",
  "답하시오.",
  "답장을 보내지 못했다.",
  "답답한 마음이 들었다.",
  "정답을 고르시오.",
  "정답이 아닌 것은?",
  "정답률은 가상 50%였다.",
  "답 1번 문항을 먼저 보세요.",
];
const ANSWER_OK: [string, string][] = [
  ["정답: ③", "③"], ["정답 ③", "③"], ["답 A, C", "A, C"], ["Answer: went", "went"], ["Ans. 2, 4", "2, 4"], ["답) ②④", "②④"], ["Answers: b d", "b d"], ["정답：(3)", "(3)"],
];

Deno.test("정답 줄: 줄 전체 꼴(정답 표시 + 구분 글자 + 답)만 · 흔한 지문 줄 20가지는 정답이 아님", () => {
  for (const l of NOT_ANSWER) strictEqual(answerLine(l), null, l);
  for (const [l, want] of ANSWER_OK) strictEqual(answerLine(l), want, l);
  strictEqual(NOT_ANSWER.length, 20);
});

Deno.test("정답 줄이 아닌 줄은 지문·보기에 남는다 · 정답으로 읽은 줄은 원문째 · [정답 줄 아님]으로 되돌림", () => {
  // 객관형: 지문 안의 20줄이 모두 지문에 남고 정답은 아래 정답 줄에서
  const text = ["1. 가상 글의 주제로 알맞은 것은?", ...NOT_ANSWER, "① 가상 가 ② 가상 나 ③ 가상 다", "정답: ②"].join("\n");
  const r = parsePaste(text);
  eq(r.questions.length, 1);
  eq(r.questions[0].passage.split("\n"), NOT_ANSWER);
  eq([r.questions[0].answer, r.questions[0].answerLine, r.questions[0].answerAt], ["2", "정답: ②", NOT_ANSWER.length + 2]);
  // 보기 번호로 읽히지 않는 "Answer: …" 대화 줄은 객관형의 정답이 아님
  const d = parsePaste("1. 가상 대화의 내용과 맞는 것은?\n① 가상 가 ② 가상 나\nAnswer: I think the museum opens at nine.\n정답: ①");
  eq([d.questions[0].answer, d.questions[0].answerLine], ["1", "정답: ①"]);
  // 주관형: "Answer: …" 대화 줄을 정답으로 읽으면 미리 보기에 원문째 보이고, [정답 줄 아님]이면 그 자리에 글로 돌아감
  const t2 = "1. 가상 대화를 읽고 물음에 답하세요.\nQuestion: Where is Tom?\nAnswer: He is at home.\nWhy is he at home?";
  const p = parsePaste(t2);
  eq([p.questions[0].answer, p.questions[0].answerLine, p.questions[0].passage], ["He is at home.", "Answer: He is at home.", "Question: Where is Tom?\nWhy is he at home?"]);
  const back = parsePaste(t2, new Set([p.questions[0].answerAt]));
  eq([back.questions[0].answer, back.questions[0].answerLine, back.questions[0].passage], ["", "", "Question: Where is Tom?\nAnswer: He is at home.\nWhy is he at home?"]);
});

Deno.test("빈 글·문항 없는 글", () => {
  eq(parsePaste(""), { bundles: [], questions: [] });
  eq(parsePaste("가상 글만 있음\n둘째 줄").questions, []);
});
