// 시험지 AI 분석 — 확정 전에 시험지와 견주어 볼 곳(lib/exam_ai_look.ts). DB 없음, 가상의 시험 글만.
//   실제 시험지에서 나온 틀린 꼴마다 하나(밑줄 빠짐 · 밑줄 친 수 모자람 · 표로 들어온 선지 · 부호 빠진 선지 · 기호 차례 · 상자 뒤 그림)와, 뜨지 않아야 할 꼴.
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { lookChecks } from "../../supabase/functions/api/lib/exam_ai_look.ts";
import { type Blk, docBlocks, transcriptItems } from "../../supabase/functions/api/lib/exam_ai_qs.ts";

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

// ---- 영어 시험지(지은 시험지를 실제 AI 로 돌려 나온 꼴) ----
const pick = five("ⓐ", "ⓑ", "ⓒ", "ⓓ", "ⓔ");
Deno.test("영어 공통 지문: 뒤 문항도 같은 지문의 밑줄을 본다 · ⓐ~ⓔ · (a)~(e) 개수 · 발문 밑줄은 지문 밑줄로 세지 않음", () => {
  const sh = (t: string) => [{ applies_to: "11~13", blocks: [{ type: "box", title: "", lines: [t] }] }];
  const qs = [q("11", text("윗글의 제목은?"), words), q("12", text("윗글의 밑줄 친 ⓐ~ⓒ 중, 대상이 같은 것은?"), pick), q("13", text("윗글의 밑줄 친 ⓐ~ⓒ 중, 가리키는 것이 <u>다른</u> 것은?"), pick), q("14", text("밑줄 친 부분은?"), words)];
  deepStrictEqual(of(qs, sh("ⓐ <u>him</u> and ⓑ <u>him</u> or <u>ⓒ you</u>")), { underline: ["14번"] }, "범위 밖 14번만");
  deepStrictEqual(of(qs, sh("ⓐ <u>him</u> and ⓑ <u>him</u> or ⓒ you")), { underline: ["12번", "13번", "14번"] });
  deepStrictEqual(of([q("1", text("밑줄 친 (a)~(c) 중, 쓰임이 <u>어색한</u> 것은?"), { type: "box", title: "", lines: ["(a) <u>feeds</u> (b) <u>trapped</u> (c) smaller"] }, words)]), { underline: ["1번"] });
});
Deno.test("영어 밑줄: 어색한 · 틀린 부분 · 선지 일부만 밑줄 · 지문의 ㉠ 말을 다시 적은 곳", () => {
  const u = (...x: string[]) => five(...x), sh = [{ applies_to: "서술형 3~4", blocks: [text("They buy ㉠ <u>their food</u>.")] }];
  deepStrictEqual(of([
    q("1", text("흐름상 어색한 것은?"), pick),
    q("2", text("밑줄 친 부분의 쓰임이 같은 것은?"), u("<u>to be</u> a", "<u>to see</u> b", "<u>to go</u> c")),
    q("3", text("밑줄 친 부분의 쓰임이 같은 것은?"), u("<u>to be</u> a", "to see b", "<u>to go</u> c")),
    q("4", text("제목은?"), words),
    q("서술형 2", text("틀린 부분을 두 군데 찾아 고치시오.")),
    q("서술형 3", text("What do they do with ㉠ their food?")),
    q("서술형 4", text("What do they do with <u>㉠ their food</u>?")),
  ], sh), { underline: ["1번", "3번", "서술형 2", "서술형 3"] });
  const lost = (own: string, t: string) => of([q("서술형 3", text(own)), q("1", text("제목은?"), words)], [{ applies_to: "서술형 3", blocks: [text(t)] }]);
  deepStrictEqual(lost("What do they do with ㉠ their food?", "They buy ㉠ their food."), { underline: ["서술형 3"] }, "지문과 문항에서 둘 다 빠짐");
  deepStrictEqual(lost("㉠에 들어갈 말을 쓰시오.", "㉠은 산소이다. ⓐ their food"), {}, "우리말 기호 · 문항이 다시 적지 않은 구절은 아님");
});
Deno.test("영어 선지: 답 번호 ①~⑤ 가 묶음 지문 속에 있으면 '들어갈 곳' 문항은 알리지 않음 · 같은 묶음의 다른 문항은 선지가 빠지면 그대로 알림", () => {
  const sh = [{ applies_to: "[2~4]", blocks: [text("다음 글을 읽고 물음에 답하시오."), { type: "box", title: "", lines: ["Mina found it. ( ① ) She took <u>ⓑ it</u> out. ( ② ) A bird sat. ( ③ ) She smiled. ( ④ ) It was old. ( ⑤ ) So."] }] }];
  const ask = (...three: unknown[]) => of([q("1", text("제목은?"), words), q("2", text("윗글의 밑줄 친 ⓑ <u>it</u>이 가리키는 것은?"), ...three),
    q("3", text("주어진 문장이 들어가기에 가장 적절한 곳은?"), { type: "box", title: "", lines: ["The bird did not fly."] }), q("4", text("빈칸에 들어갈 말은?"), words), q("5", text("요지는?"), words)], sh);
  deepStrictEqual(ask(words), {}, "묶음의 둘째 문항(지문은 앞 문항에 붙어 있음)");
  deepStrictEqual(ask(), { choices: ["2번"] }, "가리키는 것을 묻는 문항의 선지가 빠진 것은 알림");
});
Deno.test("영어 선지: 답 번호가 지문 속에 있으면 선지 없음 · 빈 선지를 알리지 않음, 그 밖의 빈 선지는 알림 · (A)-(B) 차례", () => {
  const empty = five("", "", "", "", ""), pass = "One. ① It is. ② You can. ③ Some do. ④ In all. ⑤ So.";
  deepStrictEqual(of([
    q("1", text("흐름과 관계 <u>없는</u> 문장은?"), { type: "box", title: "", lines: [pass] }),
    q("2", text("주어진 문장이 들어가기에 알맞은 곳은?"), text("A. ( ① ) B. ( ② ) C. ( ③ ) D. ( ④ ) E. ( ⑤ )"), empty),
    q("3", text("알맞은 것은?"), empty),
    q("4", text("밑줄 친 부분에 들어갈 말은? <u>빈칸</u>"), text("① apple\n② pear\n③ fig\n④ plum\n⑤ lime")),
    q("5", text("이어질 순서는?"), five("(A) – (C) – (B)", "(B) – (A) – (C)", "(C) – (B) – (A)")),
    q("6", text("제목은?"), words), q("7", text("주제는?"), words), q("8", text("요지는?"), words),
  ]), { choices: ["3번", "4번"], order: ["5번"] });
  const bs = (...x: unknown[]) => x.map((b) => ({ ...(b as Blk), page: "f1p1" })), kinds = (b: ReturnType<typeof bs>) => docBlocks(b, () => 0).map((x) => x.type);
  deepStrictEqual(kinds(bs(text("들어가기에 알맞은 곳은?"), text("A ( ① ) B ( ② ) C ( ③ ) D ( ④ ) E ( ⑤ )"), empty)), ["text", "text"], "한글 파일에 빈 ①~⑤ 줄을 넣지 않음");
  deepStrictEqual(kinds(bs(text("들어가기에 알맞은 곳은?"), text("A ( ① ) B ( ② ) C ( ③ ) D ( ④ ) E ( ⑤ )"), five("①", "②", "③", "④", "⑤"))), ["text", "text"], "글 자리에 기호를 되풀이한 것도");
  deepStrictEqual(kinds(bs(text("알맞은 것은?"), empty)), ["text", "choices"], "그 밖의 빈 선지는 그대로");
});

Deno.test("알림 글: 종류마다 한 줄, '확인해 주세요' · 번호 없는 문항은 몇 번째인지 · 빈 원문은 없음", () => {
  const got = look([q("", text("옳지 않은 것은?"), words), q("2", text("옳지 않은 것은?"), words)]);
  strictEqual(got.length, 1);
  ok(got[0].text.startsWith("밑줄: 1번째 문항(번호 없음), 2번 — ") && got[0].text.endsWith("확인해 주세요"), got[0].text);
  deepStrictEqual(lookChecks([]), []);
});
