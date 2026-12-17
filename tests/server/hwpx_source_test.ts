// 한글 파일 본문을 시험지 원문으로 만들기(독립 점검 Rvk98 꼭 고칠 것 1·10·11, 좋은 7·8·9) — DB 없음, 가상의 시험지만.
//   원본 작성기에 없는 것(원장님 지시문의 새 원문 꼴: 쪽 종류 · 공통 자료 shared · 인쇄된 선지 기호 labels · 그림 선지 choice_label)과
//   내려받기 전에 알릴 것(바꾸지 못한 수식 — 문항 번호와 명령)을 본다. 원본과 같아야 하는 것은 hwpx_ref_test.ts 가 본다.
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { buildExamHwpx, buildExamHwpxReport, type HwpxBlock, type HwpxDoc, latexToHwpChecked, sourceQuestion, zipRead } from "../../supabase/functions/api/lib/hwpx/index.ts";
import { docBlocks, transcriptItems } from "../../supabase/functions/api/lib/exam_ai_qs.ts";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const dec = new TextDecoder();
const body = (bytes: Uint8Array) => dec.decode(zipRead(bytes).find((x) => x.name === "Contents/section0.xml")!.data!);
const texts = (xml: string) => [...xml.matchAll(/<hp:t>([^<]*)<\/hp:t>/g)].map((m) => m[1]);
const scripts = (xml: string) => [...xml.matchAll(/<hp:script>([^<]*)<\/hp:script>/g)].map((m) => m[1]);
const fig = (): HwpxBlock => ({ type: "figure", png: PNG, w: 300, h: 200, dpi: 200 });
const q = (number: string, blocks: unknown[], extra: Record<string, unknown> = {}) => ({ number, continued: false, points: "", answer: "", blocks, ...extra });

/** 쪽 원문 → 작성기 문서(그림은 모두 1×1 PNG 로 잘렸다고 봄). 그림 자리마다 (쪽, box) 를 돌려준다 */
function docOf(pages: { page_key: string; t: unknown }[]): { doc: HwpxDoc; figs: { page: string; box: number[] }[] } {
  const figs: { page: string; box: number[] }[] = [];
  const questions = transcriptItems(pages).map((it, i) => {
    const pre = it.shared.map((s) => ({ applies_to: s.applies_to, blocks: docBlocks(s.blocks, (f) => figs.push(f) - 1) }));
    return sourceQuestion({ row_id: i, points: it.points, pre, blocks: docBlocks(it.blocks, (f) => figs.push(f) - 1) }, { number: it.number }, () => fig());
  });
  return { doc: { title: "가상", show_tags: false, questions }, figs };
}

Deno.test("원문 문항: 정답해설·표지·빈쪽의 문항은 빼고, 번호가 빈 조각·이어진 조각은 앞 문항에(뒤쪽 그림 포함)", () => {
  const items = transcriptItems([
    { page_key: "p1", t: { kind: "표지", exam_title: "가상 시험", questions: [q("1", [{ type: "text", text: "표지 글" }])] } },
    { page_key: "p2", t: { kind: "시험문항", questions: [q("1", [{ type: "text", text: "첫 문항" }]), q("2", [{ type: "text", text: "둘째" }, { type: "figure", box: [500, 0, 900, 500] }])] } },
    { page_key: "p3", t: { kind: "시험문항", questions: [q("", [{ type: "figure", box: [0, 0, 300, 500] }, { type: "text", text: "이어짐" }]), q("3", [{ type: "text", text: "셋째" }])] } },
    { page_key: "p4", t: { kind: "정답해설", questions: [q("1", [{ type: "text", text: "③" }]), q("2", [{ type: "text", text: "⑤" }])] } },
    { page_key: "p5", t: { kind: "빈쪽", questions: [] } },
  ]);
  deepStrictEqual(items.map((x) => x.number), ["1", "2", "3"], "정답표·표지의 1·2 가 문항으로 들어가지 않음");
  deepStrictEqual(items[1].pages, ["p2", "p3"]);
  deepStrictEqual(items[1].blocks.filter((b) => b.type === "figure").map((b) => b.page), ["p2", "p3"], "이어진 문항의 뒤쪽 그림도 그 문항에(꼭 고칠 것 11)");
  strictEqual(items[1].id, "p2#2", "이어진 문항은 첫 조각 id");
});

Deno.test("공통 자료(shared): 인쇄된 범위의 첫 문항 앞에 한 번, 공통 그림도 한글 파일에(꼭 고칠 것 11)", () => {
  const shared = { applies_to: "[1~2]", blocks: [{ type: "text", text: "[1~2] 다음 그래프를 보고 물음에 답하시오." }, { type: "figure", box: [100, 100, 400, 900] }] };
  const { doc, figs } = docOf([
    { page_key: "p1", t: { kind: "시험문항", shared: [shared], questions: [q("1", [{ type: "text", text: "기울기는?" }]), q("2", [{ type: "text", text: "넓이는?" }])] } },
    { page_key: "p2", t: { kind: "시험문항", shared: [shared], questions: [q("", [{ type: "text", text: "(단, 단위는 생략)" }], { continued: true })] } },
  ]);
  strictEqual(doc.questions!.length, 2);
  strictEqual(doc.questions![0].pre!.length, 2, "같은 공통 자료를 두 쪽에 적어도 한 번만");
  strictEqual(doc.questions![1].pre!.length, 0);
  deepStrictEqual(figs, [{ page: "p1", box: [100, 100, 400, 900] }]);
  const xml = body(buildExamHwpx(doc)), t = texts(xml);
  ok(t.indexOf("[1~2] 다음 그래프를 보고 물음에 답하시오.") < t.indexOf("01"), "공통 지문이 1번 번호보다 앞");
  strictEqual((xml.match(/<hp:pic /g) || []).length, 1, "공통 그림이 들어감");
  ok(t.includes("(단, 단위는 생략)"), "이어진 조각 글");
});

Deno.test("선지: 인쇄된 기호(labels)를 한 번만 · 빈 선지는 뒤 기호를 당기지 않음 · 1.5 를 자르지 않음 · 그림 선지 기호(좋은 9)", () => {
  const doc: HwpxDoc = { show_tags: false, questions: [
    { number: "1", blocks: [{ type: "choices", labels: ["ㄱ", "ㄴ", "ㄷ"], items: ["ㄱ 사과", "배", "감"] }] },
    { number: "2", blocks: [{ type: "choices", items: ["1.5", "", "3.5"] }] },
    { number: "3", blocks: [{ type: "text", text: "알맞은 그림은?" }, { ...fig(), label: "①" }, { ...fig(), label: "②" }] },
  ] };
  const t = texts(body(buildExamHwpx(doc)));
  ok(t.includes("ㄱ ") && t.includes("사과") && !t.includes("ㄱ 사과"), "기호 ㄱ 한 번");
  strictEqual(t.filter((x) => x === "① ").length, 1, "① 은 2번 문항(기호 없는 선지)에만 — 1번에 덧붙이지 않음");
  ok(t.includes("1.5") && t.includes("③ ") && !t.includes("② "), "빈 둘째 선지 뒤는 ③ 그대로");
  ok(t.indexOf("①") < t.indexOf("②"), "그림 선지 기호가 그림 앞 줄에 차례대로");
});

Deno.test("표: 빈 줄을 지우지 않음 · 가운데 '자료 A' 줄은 표에 · 첫 줄 (단위: …) 만 표 위로 · 대각선은 table_diag 일 때만(좋은 9)", () => {
  const rows = [["(단위: 명)", "", ""], ["구분", "남", "여"], ["", "", ""], ["자료 A", "", ""], ["합계", "3", "4"]];
  const xml = body(buildExamHwpx({ show_tags: false, questions: [{ number: "1", blocks: [{ type: "table", rows }] }] }));
  ok(/<hp:tbl [^>]*rowCnt="4" colCnt="3"/.test(xml), "빈 줄·자료 A 줄을 남겨 4줄(단위 줄만 뺌)");
  ok(texts(xml).includes("(단위: 명)"));
  const head = [["온도\n물질", "A"], ["물", "1"]];
  ok(!/borderFillIDRef="5"/.test(body(buildExamHwpx({ questions: [{ number: "1", blocks: [{ type: "table", rows: head }] }] }))), "기본은 대각선 없음");
  ok(/borderFillIDRef="5"/.test(body(buildExamHwpx({ table_diag: true, questions: [{ number: "1", blocks: [{ type: "table", rows: head }] }] }))), "table_diag 면 원본처럼 대각선");
});

Deno.test("수식: 부정·부등호·집합·분수·근호·벡터·행렬·연립식·극한 · 모르는 명령은 원래 글로 남기고 문항 번호와 함께 알림(꼭 고칠 것 10, 좋은 7·8)", () => {
  const conv: [string, string][] = [
    [String.raw`x \notin A`, "x notin A"], [String.raw`x \not\in A`, "x notin A"], [String.raw`a \not= b`, "a != b"], [String.raw`A \not\subset B`, "A ⊄ B"],
    [String.raw`a \neq b`, "a != b"], [String.raw`x \le 3`, "x le 3"], [String.raw`x \geq -1`, "x ge -1"], [String.raw`x \nleq 2`, "x ≰ 2"],
    [String.raw`A \cup B`, "A cup B"], [String.raw`A \subsetneq B`, "A ⊊ B"], [String.raw`\emptyset`, "emptyset"], [String.raw`\mathbb{R}`, "ℝ"],
    [String.raw`\frac{a}{b}`, "{a} over {b}"], [String.raw`\sqrt[3]{x}`, "root {3} of {x}"],
    [String.raw`\vec{a}`, "vec {a}"], [String.raw`\overrightarrow{AB}`, "vec {AB}"], [String.raw`\overleftrightarrow{AB}`, "dyad {AB}"], [String.raw`\overline{AB}`, "overline {AB}"],
    [String.raw`\begin{pmatrix} 1 & 0 \\ 0 & 1 \end{pmatrix}`, "pmatrix{1 & 0 # 0 & 1}"],
    [String.raw`\begin{cases} x+y=3 \\ x-y=1 \end{cases}`, "cases{x+y=3 # x-y=1}"],
    [String.raw`\lim_{x \to 0} \frac{\sin x}{x}`, "lim from {x -> 0} {sin x} over {x}"],
  ];
  for (const [src, want] of conv) deepStrictEqual(latexToHwpChecked(src), { script: want, bad: [] }, src);
  for (const [src, bad] of [[String.raw`A \not\perp B`, ["\\not \\perp"]], [String.raw`\mathbb{K}`, ["\\mathbb{K}"]], [String.raw`\mathcal{F}`, ["\\mathcal{F}"]], [String.raw`\frac{\foo{x}}{2}`, ["\\foo"]]] as [string, string[]][]) {
    deepStrictEqual(latexToHwpChecked(src).bad, bad, src);
  }
  const { bytes, issues } = buildExamHwpxReport({ show_tags: false, questions: [
    { number: "1", blocks: [{ type: "text", text: String.raw`$x \not\in A$ 이다.` }] },
    { number: "서답형 2", blocks: [{ type: "text", text: String.raw`$\boxed{3}$ 와 $\frac{1}{2}$ 와 $\mathbb{K}$` }] },
  ] });
  deepStrictEqual(issues, [{ number: "서답형 2", kind: "math", text: String.raw`\boxed{3}`, why: ["\\boxed"] }, { number: "서답형 2", kind: "math", text: String.raw`\mathbb{K}`, why: ["\\mathbb{K}"] }]);
  const xml = body(bytes);
  deepStrictEqual(scripts(xml), ["x notin A", "{1} over {2}"], "바꾼 수식만 수식 개체로");
  ok(texts(xml).includes(String.raw`$\boxed{3}$`) && texts(xml).includes(String.raw`$\mathbb{K}$`), "바꾸지 못한 수식은 원래 글 그대로");
});

Deno.test("원문 블록 정리: 끝 선지가 비고 내용이 뒤 글로 떨어졌으면 합침(원본 tidy_blocks) · 정답·모르는 종류는 뺌", () => {
  const out = docBlocks([
    { type: "text", text: "고르시오.", page: "p1" }, { type: "choices", labels: ["①", "②"], items: ["가", ""], page: "p1" }, { type: "text", text: "나", page: "p1" },
    { type: "answer", text: "②", page: "p1" }, { type: "figure", box: [0, 0, 2000, 10], page: "p1" },
  ], () => 0);
  deepStrictEqual(out, [{ type: "text", text: "고르시오." }, { type: "choices", labels: ["①", "②"], items: ["가", "나"] }], "위치가 틀린 그림도 뺌");
});
