// 붙여 넣은 시험지 글 나누기(web/src/areas/diag/bank/parse.ts, 대조서 B-24) 시험 — DB 가 필요 없다. 글은 모두 지어낸 가상 문항.
import { deepStrictEqual as eq, strictEqual } from "node:assert";
import { answerOf, parsePaste } from "../../web/src/areas/diag/bank/parse.ts";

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

Deno.test("빈 글·문항 없는 글", () => {
  eq(parsePaste(""), { bundles: [], questions: [] });
  eq(parsePaste("가상 글만 있음\n둘째 줄").questions, []);
});
