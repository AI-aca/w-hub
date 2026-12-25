// 시험지 AI 분석 — 확정 전에 시험지와 견주어 볼 곳(lib/exam_ai_look.ts). DB 없음, 가상의 시험 글만.
//   실제 시험지에서 나온 틀린 꼴마다 하나(밑줄 빠짐 · 밑줄 친 수 모자람 · 표로 들어온 선지 · 부호 빠진 선지 · 기호 차례 · 상자 뒤 그림)와, 뜨지 않아야 할 꼴.
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { lookChecks } from "../../supabase/functions/api/lib/exam_ai_look.ts";
import { transcriptItems } from "../../supabase/functions/api/lib/exam_ai_qs.ts";

const text = (t: string) => ({ type: "text", text: t });
const five = (...items: string[]) => ({ type: "choices", labels: ["①", "②", "③", "④", "⑤"].slice(0, items.length), items });
const words = five("사과", "배", "감", "귤", "밤");
const q = (number: string, ...blocks: unknown[]) => ({ number, continued: false, points: "4", answer: "", blocks });
const look = (questions: unknown[], shared: unknown[] = []) => lookChecks(transcriptItems([{ page_key: "f1p1", t: { kind: "시험문항", shared, questions } }]));
const of = (questions: unknown[], shared: unknown[] = []) => Object.fromEntries(look(questions, shared).map((x) => [x.kind, x.numbers]));

Deno.test("밑줄: 부정 낱말 발문에 밑줄 표시가 없으면 알림, 있거나 설명 글이면 알리지 않음", () => {
  deepStrictEqual(of([
    q("1", text("과일에 대한 설명으로 옳지 않은 것은?"), words),
    q("2", text("과일에 대한 설명으로 옳지 <u>않은</u> 것은?"), words),
    q("3", text("값이 될 수 없는 것은?"), words),
    q("4", text("나머지 넷과 다른 하나는?"), words),
    q("5", text("표는 서로 다른 과일의 무게를 나타낸 것이다. 씨가 없는 과일은 빼고 잰다. 옳은 것은?"), words),
    q("6", text("옳은 것은?"), five("씨가 없는 것이다.", "배이다.", "감이다.")),
  ]), { underline: ["1번", "3번", "4번"] });
});

Deno.test("밑줄 친 ㉠~㉢: 본문·공통 자료의 밑줄 수가 모자라면 알림", () => {
  const sh = (t: string) => [{ applies_to: "1", blocks: [text(t)] }];
  const ask = q("1", text("밑줄 친 ㉠~㉢에 대한 설명으로 옳은 것은?"), words);
  deepStrictEqual(of([ask], sh("<u>㉠ 사과</u>와 <u>㉡ 배</u>, ㉢ 감이 있다.")), { underline: ["1번"] });
  deepStrictEqual(of([ask], sh("<u>㉠ 사과</u>와 <u>㉡ 배</u>, <u>㉢ 감</u>이 있다.")), {});
  deepStrictEqual(of([q("2", text("밑줄 친 부분을 고친 것은? 사과가 맛있다."), words)]), { underline: ["2번"] });
});

Deno.test("선지: 선지로 안 들어옴 · 같은 선지 둘 · 번호 차례 · 수 크기 차례(부호 빠짐)", () => {
  deepStrictEqual(of([
    q("1", text("알맞게 나눈 것은?"), { type: "table", rows: [["", "가", "나"], ["①", "ㄱ", "ㄴ"], ["②", "ㄴ", "ㄱ"]] }),
    q("2", text("값은?"), five("16", "-8", "13", "22", "47")),
    q("3", text("값은?"), five("$-16$", "$-8$", "$13$", "$22$", "$47$")),
    q("4", text("값은?"), five("9개", "7개", "5개", "3개", "1개")),
    q("5", text("고른 것은?"), five("ㄱ", "ㄴ", "ㄱ", "ㄷ", "ㄱ, ㄴ")),
    q("6", text("고른 것은?"), { type: "choices", labels: ["①", "③", "②"], items: ["사과", "배", "감"] }),
    q("7", text("알맞은 그림은?"), { type: "figure", box: [100, 100, 200, 200], choice_label: "①" }),
    q("서답형 1", text("까닭을 쓰시오.")),
  ]), { choices: ["1번", "2번", "5번", "6번"] });
  deepStrictEqual(of([q("1", text("까닭을 쓰시오.")), q("2", text("값을 구하시오."))]), {}, "고르는 문항이 없는 시험지에서는 '선지 없음'을 보지 않음");
});

Deno.test("기호 차례: ㉠-㉡-㉢ · (가)→(나)→(다) 를 늘어놓은 선지만", () => {
  deepStrictEqual(of([
    q("1", text("순서로 옳은 것은?"), five("㉠ - ㉡ - ㉢", "㉡ - ㉠ - ㉢", "㉢ - ㉡ - ㉠")),
    q("2", text("순서로 옳은 것은?"), five("(가)→(나)→(다)", "$(나) \\rightarrow (가) \\rightarrow (다)$", "(다)→(나)→(가)")),
    q("3", text("모두 고른 것은?"), five("ㄱ", "ㄱ, ㄴ", "ㄱ, ㄴ, ㄷ")),
  ]), { order: ["1번", "2번"] });
});

Deno.test("그림 자리: <보기> 가 아닌 상자 뒤 그림 · 선지 뒤 그림만", () => {
  const fig = { type: "figure", box: [100, 100, 300, 400], choice_label: "" }, box = (title: string) => ({ type: "box", title, lines: ["글"] });
  deepStrictEqual(of([
    q("1", text("다음은 보고서이다."), box("[실험 방법]"), fig, words),
    q("2", text("그림을 보자."), fig, text("옳은 것은?"), box("<보 기>"), words),
    q("3", text("그림을 보자."), fig, text("개수는?"), box(""), words),
    q("4", text("옳은 것은?"), words, fig),
  ]), { figure: ["1번", "4번"] });
});

Deno.test("알림 글: 종류마다 한 줄, '확인해 주세요' · 번호 없는 문항은 몇 번째인지 · 빈 원문은 없음", () => {
  const got = look([q("", text("옳지 않은 것은?"), words), q("2", text("옳지 않은 것은?"), words)]);
  strictEqual(got.length, 1);
  ok(got[0].text.startsWith("밑줄: 1번째 문항(번호 없음), 2번 — ") && got[0].text.endsWith("확인해 주세요"), got[0].text);
  deepStrictEqual(lookChecks([]), []);
});
