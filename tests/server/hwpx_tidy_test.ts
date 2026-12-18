// 실제 AI 시험 결함 1~3 회귀(DB 없음, 가상의 시험지만):
//   1) 문항 번호 끝 마침표('7.' · '서술형 1.') 정리 — 원문 문항·원문 검사(readChecks)·한글 파일 번호가 같은 번호로(③ 분석·q_map 잇기는 DB 모듈을 가져와 exam_ai_more_test.ts)
//   2) 본문 끝 배점 표기가 points 와 같으면 한글 파일에 한 번만(본문 중간 숫자·다른 수·points 없음은 그대로)
//   3) 빈칸 기호 앞뒤로 끊어 적은 수식('$(x-$②$)^2=$③')을 괄호 짝이 맞는 한 수식으로
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { buildExamHwpx, latexToHwpChecked, sourceQuestion, zipRead } from "../../supabase/functions/api/lib/hwpx/index.ts";
import { joinBlankMath } from "../../supabase/functions/api/lib/hwpx/runs.ts";
import { cleanNo, stripTailPoints } from "../../supabase/functions/api/lib/hwpx/tidy.ts";
import { docBlocks, readChecks, transcriptItems } from "../../supabase/functions/api/lib/exam_ai_qs.ts";

const dec = new TextDecoder();
const body = (bytes: Uint8Array) => dec.decode(zipRead(bytes).find((x) => x.name === "Contents/section0.xml")!.data!);
const texts = (xml: string) => [...xml.matchAll(/<hp:t>([^<]*)<\/hp:t>/g)].map((m) => m[1]);
const scripts = (xml: string) => [...xml.matchAll(/<hp:script>([^<]*)<\/hp:script>/g)].map((m) => m[1]);
const balanced = (s: string) => {
  let d = 0;
  for (const ch of s) { if (ch === "(") d++; else if (ch === ")" && --d < 0) return false; }
  return d === 0;
};
const q = (number: string, blocks: unknown[], extra: Record<string, unknown> = {}) => ({ number, continued: false, points: "", blocks, ...extra });
const txt = (text: string) => ({ type: "text", text });
const hwpxOf = (qs: { number: string; points?: string; text: string }[]) =>
  body(buildExamHwpx({ title: "가상", show_tags: false, questions: qs.map((x) => sourceQuestion({ row_id: 0, points: x.points ?? "", pre: [], blocks: [{ type: "text", text: x.text }] }, { number: x.number }, () => null)) }));

Deno.test("결함1 cleanNo: 끝 마침표·앞뒤 공백만 정리(숫자 소수점·괄호 번호는 그대로)", () => {
  deepStrictEqual(["7.", " 13. ", "서술형 1.", "서술형  1．", "7 .", "(1)", "[서답형 2]", "1.5", "7", ""].map(cleanNo),
    ["7", "13", "서술형 1", "서술형 1", "7", "(1)", "[서답형 2]", "1.5", "7", ""]);
});

Deno.test("결함1 원문 문항·원문 검사: '7.' 은 '7' 로, 다음 쪽의 '7' 은 같은 문항으로 이어짐", () => {
  const pages = [
    { page_key: "p1", t: { kind: "시험문항", questions: [q("6", [txt("여섯째")]), q("7.", [txt("일곱째 앞")], { points: "[4점]" })] } },
    { page_key: "p2", t: { kind: "시험문항", questions: [q("7", [txt("일곱째 뒤")]), q("서술형 1.", [txt("서술")])] } },
  ];
  const items = transcriptItems(pages);
  deepStrictEqual(items.map((x) => x.number), ["6", "7", "서술형 1"]);
  deepStrictEqual(items[1].pages, ["p1", "p2"]);
  const checks = readChecks({ kind: "시험문항", questions: [q("13.", [{ type: "choices", labels: ["①", "②"], items: ["a"] }])] });
  deepStrictEqual(checks.map((c) => c.number), ["13"]);
});

Deno.test("결함1 한글 파일 번호: '7.' 도 '7' 과 같은 서식(07)", () => {
  const xml = hwpxOf([{ number: "7.", text: "가상 일곱째" }, { number: "서술형 1.", text: "가상 서술" }]);
  const t = texts(xml);
  ok(t.includes("07"), "07 번호");
  ok(t.includes("서술형 1"), "서술형 1 번호");
  ok(!t.some((x) => /^(7|07|서술형 1)\.$/.test(x)), "마침표 붙은 번호 없음");
});

Deno.test("결함2 stripTailPoints: 끝 배점이 points 와 같을 때만 뺀다(경계)", () => {
  strictEqual(stripTailPoints("값은? [4점]", "4점"), "값은?");
  strictEqual(stripTailPoints("값은?(4점)  ", "[4점]"), "값은?");
  strictEqual(stripTailPoints("값은? [4.5점]", "4.5"), "값은?");
  strictEqual(stripTailPoints("값은? ［5점］", "5점"), "값은?");
  strictEqual(stripTailPoints("값은? [5점]", "4점"), "값은? [5점]", "다른 수는 그대로");
  strictEqual(stripTailPoints("값은? [4점]", ""), "값은? [4점]", "points 없으면 그대로");
  strictEqual(stripTailPoints("[4점] 짜리 문항의 값은?", "4점"), "[4점] 짜리 문항의 값은?", "중간은 그대로");
  strictEqual(stripTailPoints("철수는 4점을 받았다. 값은?", "4점"), "철수는 4점을 받았다. 값은?");
  strictEqual(stripTailPoints("합이 4점", "4점"), "합이 4점", "괄호 없는 끝 숫자는 그대로");
  strictEqual(stripTailPoints("$x=4$ 일 때 값은? [14점]", "4점"), "$x=4$ 일 때 값은? [14점]");
});

Deno.test("결함2 한글 파일: 본문 끝 [4점] 이 번호 줄 배점과 두 번 나오지 않음", () => {
  const xml = hwpxOf([{ number: "21", points: "4점", text: "다음 중 옳은 것은? [4점]" }, { number: "22", points: "4점", text: "철수는 4점을 받았다. 값은? [5점]" }]);
  const all = texts(xml).join("|");
  ok(!all.includes("[4점]"), "같은 배점 표기 없음");
  ok(all.includes("[5점]"), "다른 배점 표기는 남김");
  ok(all.includes("철수는 4점을 받았다"), "본문 중간 점수 표현 남김");
  // 원문 블록(docBlocks)을 거쳐도 같은 결과
  const blocks = docBlocks([{ type: "text", text: "값은? (4점)", page: "p1" }], () => 0);
  const xml2 = body(buildExamHwpx({ title: "가상", questions: [sourceQuestion({ row_id: 0, points: "[4점]", pre: [], blocks }, { number: "1" }, () => null)] }));
  ok(!texts(xml2).join("|").includes("(4점)"));
});

Deno.test("결함3 빈칸 기호 사이 수식: '$(x-$②$)^2=$③' → 괄호 짝 맞는 수식 하나", () => {
  strictEqual(joinBlankMath("$(x-$②$)^2=$③"), "$(x-②)^2=$③");
  strictEqual(joinBlankMath("$a$ ② $b$"), "$a$ ② $b$", "짝 맞는 수식은 그대로");
  strictEqual(joinBlankMath("$[a,$ ㉠ $]$"), "$[a, ㉠ ]$");
  strictEqual(joinBlankMath("$(x+$ ⓐ $)(x-$ □ $)$"), "$(x+ ⓐ )(x- □ )$", "여러 번 이어짐");
  strictEqual(joinBlankMath("$(a$ 그리고 $b)$"), "$(a$ 그리고 $b)$", "사이가 빈칸 기호가 아니면 그대로");
  strictEqual(joinBlankMath("$5 and $10"), "$5 and $10", "돈 표시는 그대로");
  deepStrictEqual(latexToHwpChecked("(x-②)^2="), { script: "(x-②) ^{2} =", bad: [] });
  const xml = hwpxOf([{ number: "13", text: "$x^2-6x+5=0$ 에서 $x^2-6x+$①$=-5+$①, $(x-$②$)^2=$③" }]);
  const ss = scripts(xml);
  ok(ss.includes("(x-②) ^{2} ="), ss.join(" / "));
  deepStrictEqual(ss.filter((s) => !balanced(s)), []);
  ok(texts(xml).some((x) => x.includes("③")));
});

Deno.test("검수 Rv292: 합친 수식 앞뒤 공백 정리 — 숫자로 시작해도 돈 표시로 풀리지 않음", () => {
  strictEqual(joinBlankMath("$2(x-$②$) $"), "$2(x-②)$");
  strictEqual(joinBlankMath("$ (x-$②$)^2 $"), "$(x-②)^2$");
  const ss = scripts(hwpxOf([{ number: "1", text: "값은 $2(x-$②$) $ 이다" }]));
  ok(ss.some((s) => s.includes("②")), ss.join(" / "));
  deepStrictEqual(ss.filter((s) => !balanced(s)), []);
});

Deno.test("검수 Rv292: 정답표 번호 '7.' 은 '7. ③'(마침표 두 번 없음), 번호 없으면 답만", () => {
  const xml = body(buildExamHwpx({ title: "가상", questions: [], answers: [{ number: "7.", answer: "③" }, { number: "서술형 1．", answer: "5" }, { number: "", answer: "②" }] }));
  const t = texts(xml);
  ok(t.includes("7. ③"), t.join("|"));
  ok(t.includes("서술형 1. 5"), t.join("|"));
  ok(t.includes("②"), t.join("|"));
  ok(!t.some((x) => /\.\s*\./.test(x) || x.includes("．.")), t.join("|"));
});
