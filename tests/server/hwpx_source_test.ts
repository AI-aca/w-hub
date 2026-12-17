// 한글 파일 본문을 시험지 원문으로 만들기(독립 점검 Rvk98 꼭 고칠 것 1·10·11, 좋은 7·8·9) — DB 없음, 가상의 시험지만.
//   원본 작성기에 없는 것(원장님 지시문의 새 원문 꼴: 쪽 종류 · 공통 자료 shared · 인쇄된 선지 기호 labels · 그림 선지 choice_label)과
//   내려받기 전에 알릴 것(바꾸지 못한 수식 — 문항 번호와 명령)을 본다. 원본과 같아야 하는 것은 hwpx_ref_test.ts 가 본다.
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { buildExamHwpx, buildExamHwpxReport, type HwpxBlock, type HwpxDoc, latexToHwpChecked, sourceQuestion, zipRead } from "../../supabase/functions/api/lib/hwpx/index.ts";
import { appliesKeys, docBlocks, readChecks, transcriptItems, transcriptLoose } from "../../supabase/functions/api/lib/exam_ai_qs.ts";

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

Deno.test("원문 문항: 정답해설·표지·빈쪽의 문항은 빼고, 이어진 조각(continued)은 앞 문항에(뒤쪽 그림 포함)", () => {
  const items = transcriptItems([
    { page_key: "p1", t: { kind: "표지", exam_title: "가상 시험", questions: [q("1", [{ type: "text", text: "표지 글" }])] } },
    { page_key: "p2", t: { kind: "시험문항", questions: [q("1", [{ type: "text", text: "첫 문항" }]), q("2", [{ type: "text", text: "둘째" }, { type: "figure", box: [500, 0, 900, 500] }])] } },
    { page_key: "p3", t: { kind: "시험문항", questions: [q("", [{ type: "figure", box: [0, 0, 300, 500] }, { type: "text", text: "이어짐" }], { continued: true }), q("3", [{ type: "text", text: "셋째" }])] } },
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
  ok(t.includes("ㄱ ") && t.includes("ㄱ 사과") && t.includes("배"), "선지 하나만 기호로 시작하면 떼지 않음(기호가 두 번 보여도 값은 그대로 — 검수 Hx7Q N1)");
  strictEqual(t.filter((x) => x === "① ").length, 1, "① 은 2번 문항(기호 없는 선지)에만 — 1번에 덧붙이지 않음");
  ok(t.includes("1.5") && t.includes("③ ") && t.filter((x) => x === "② ").length === 1, "빈 둘째 선지는 ② 빈 채로, 뒤는 ③ 그대로(검수 Hx7Q 꼭 4)");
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

Deno.test("원문 블록 정리: 끝 빈 선지는 빈 채로(뒤 글을 빨아들이지 않음 — 검수 Hx7Q 꼭 4) · 정답·모르는 종류는 뺌", () => {
  const out = docBlocks([
    { type: "text", text: "고르시오.", page: "p1" }, { type: "choices", labels: ["①", "②"], items: ["가", ""], page: "p1" }, { type: "text", text: "나", page: "p1" },
    { type: "answer", text: "②", page: "p1" }, { type: "figure", box: [0, 0, 2000, 10], page: "p1" },
  ], () => 0);
  deepStrictEqual(out, [{ type: "text", text: "고르시오." }, { type: "choices", labels: ["①", "②"], items: ["가", ""] }, { type: "text", text: "나" }], "위치가 틀린 그림도 뺌");
});

// ── 검수 Hx7Qm2Rk9Lw4Tz3 에서 돌린 입력(모두 시험으로 남김) ──
Deno.test("검수 Hx7Q 꼭 1·N1: 인쇄된 선지 기호는 모든 선지가 제 차례 기호+경계로 시작할 때만 뗀다", () => {
  const t = texts(body(buildExamHwpx({ show_tags: false, questions: [
    { number: "1", blocks: [{ type: "choices", labels: ["a", "b", "c"], items: ["apple", "banana", "cherry"] }] },
    { number: "2", blocks: [{ type: "choices", labels: ["1", "2", "3"], items: ["12", "20", "35"] }] },
    { number: "3", blocks: [{ type: "choices", labels: ["ㄱ", "ㄴ", "ㄷ"], items: ["ㄱ, ㄴ", "ㄴ. 배", "ㄷ) 감"] }] },
    { number: "4", blocks: [{ type: "choices", labels: ["①", "②"], items: ["①가", "② 나"] }] },
  ] })));
  for (const w of ["apple", "banana", "cherry", "12", "20", "35", "ㄱ, ㄴ", "ㄴ. 배", "ㄷ) 감", "가", "나"]) ok(t.includes(w), `그대로: ${w}`);
  for (const w of ["pple", "anana", "herry"]) ok(!t.includes(w), `잘리지 않음: ${w}`);
});

Deno.test("검수 Hx7Q 꼭 2: 번호가 비고 continued 가 아닌 문항은 앞 문항에 잇지 않고 따로 · 검수 화면에 '번호 없음'", () => {
  const page = { kind: "시험문항", questions: [q("1", [{ type: "text", text: "첫 문항" }]), q("", [{ type: "text", text: "둘째 발문" }, { type: "choices", items: ["가", "나"] }]), q("3", [{ type: "text", text: "셋째" }])] };
  const items = transcriptItems([{ page_key: "p1", t: page }]);
  deepStrictEqual(items.map((x) => [x.number, x.id]), [["1", "p1#1"], ["", "p1#2"], ["3", "p1#3"]]);
  strictEqual(items[0].blocks.length, 1, "1번 본문에 둘째 문항이 붙지 않음");
  ok(readChecks(page).some((x) => x.loose && x.reason.includes("번호를 읽지 못한 문항")));
  // 같은 번호가 이어지면(쪽 넘김) 잇는다
  const two = transcriptItems([{ page_key: "p1", t: { kind: "시험문항", questions: [q("5", [{ type: "text", text: "앞" }])] } }, { page_key: "p2", t: { kind: "시험문항", questions: [q("5", [{ type: "text", text: "뒤" }])] } }]);
  deepStrictEqual(two.map((x) => [x.number, x.blocks.length, x.pages]), [["5", 2, ["p1", "p2"]]]);
});

Deno.test("검수 Hx7Q 꼭 3: 공통 지문 범위를 칸 안 어디서든 · 같은 쪽 → 다음 쪽(앞 쪽은 안 봄) · 못 찾으면 붙이지 않고 알림", () => {
  deepStrictEqual(appliesKeys("18~20"), ["18", "19", "20"]);
  deepStrictEqual(appliesKeys("다음 글을 읽고 물음에 답하시오. [18~20]"), ["18", "19", "20"]);
  deepStrictEqual(appliesKeys("18 ~ 20번 지문"), ["18", "19", "20"]);
  deepStrictEqual(appliesKeys("[서답형 1~2]"), ["서답형1", "서답형2", "1", "2"]);
  deepStrictEqual(appliesKeys("3, 4"), ["3", "4"]);
  const sh = (applies_to: string, text: string) => ({ applies_to, blocks: [{ type: "text", text }] });
  const qs = ["16", "17", "18", "19", "20"].map((n) => q(n, [{ type: "text", text: `${n}번` }]));
  const where = (s: { applies_to: string; blocks: unknown[] }) => transcriptItems([{ page_key: "p1", t: { kind: "시험문항", shared: [s], questions: qs } }]).find((x) => x.shared.length)?.number;
  strictEqual(where(sh("18~20", "a")), "18");
  strictEqual(where(sh("다음 글을 읽고 물음에 답하시오. [18~20]", "b")), "18", "앞말이 있어도 18번");
  strictEqual(where(sh("18 ~ 20번 지문", "c")), "18");
  // 서답형 쪽의 '1~2' 는 같은 쪽 서답형 1 로(앞 쪽 객관식 1번이 아니라)
  const pages = [
    { page_key: "p1", t: { kind: "시험문항", questions: [q("1", [{ type: "text", text: "객관식 1" }])] } },
    { page_key: "p2", t: { kind: "시험문항", shared: [sh("1~2", "서답형 지문")], questions: [q("서답형 1", [{ type: "text", text: "s1" }]), q("서답형 2", [{ type: "text", text: "s2" }])] } },
  ];
  deepStrictEqual(transcriptItems(pages).map((x) => [x.number, x.shared.length]), [["1", 0], ["서답형 1", 1], ["서답형 2", 0]]);
  // 범위를 못 읽거나 그 문항이 없으면 어느 문항에도 붙이지 않고 알림(앞 쪽 문항에도 안 붙임)
  const lost = [
    { page_key: "p1", t: { kind: "시험문항", questions: [q("1", [{ type: "text", text: "1번" }])] } },
    { page_key: "p2", t: { kind: "시험문항", shared: [sh("위 글", "범위 없는 지문"), sh("1", "앞 쪽 문항 번호")], questions: [q("2", [{ type: "text", text: "2번" }])] } },
  ];
  ok(transcriptItems(lost).every((x) => !x.shared.length), "짐작해 붙이지 않음");
  deepStrictEqual(transcriptLoose(lost).map((x) => [x.page, x.number, x.loose]), [["p2", "공통 위 글", true], ["p2", "공통 1", true]]);
  // 다음 쪽 문항은 찾는다(지문이 쪽 끝, 문항이 다음 쪽)
  deepStrictEqual(transcriptItems([{ page_key: "p1", t: { kind: "시험문항", shared: [sh("[7~8]", "지문")], questions: [] } }, { page_key: "p2", t: { kind: "시험문항", questions: [q("7", []), q("8", [])] } }]).map((x) => x.shared.length), [1, 0]);
});

Deno.test("검수 Hx7Q 꼭 4: 끝 빈 선지는 빈 채로 — 뒤 글·빈 글을 빨아들이지 않음", () => {
  const P = (b: Record<string, unknown>) => ({ ...b, page: "p1" });
  deepStrictEqual(docBlocks([P({ type: "choices", items: ["가", "나", "다", "라", ""] }), P({ type: "text", text: "(단, 풀이 과정을 쓰시오.)" })], () => 0),
    [{ type: "choices", labels: [], items: ["가", "나", "다", "라", ""] }, { type: "text", text: "(단, 풀이 과정을 쓰시오.)" }]);
  deepStrictEqual(docBlocks([P({ type: "choices", items: ["가", ""] }), P({ type: "text", text: "" }), P({ type: "text", text: "" }), P({ type: "text", text: "다음 문단" })], () => 0),
    [{ type: "choices", labels: [], items: ["가", ""] }, { type: "text", text: "" }, { type: "text", text: "" }, { type: "text", text: "다음 문단" }]);
});

Deno.test("검수 Hx7Q 꼭 5: 뜻이 바뀌던 LaTeX — 괄호 명령은 바꾸고, 짝 없는 \\left. · \\_ \\# \\& · 빈 밑줄 · tabular 는 바꾸지 못함으로", () => {
  const good: [string, string][] = [
    [String.raw`\left\vert x \right\vert`, "left LINE x right LINE"],
    [String.raw`\left\Vert v \right\Vert`, "left DLINE v right DLINE"],
    [String.raw`\left\lbrace 1, 2 \right\rbrace`, "left lbrace 1, 2 right rbrace"],
    [String.raw`\left\lbrack a, b \right\rbrack`, "left [ a, b right ]"],
    [String.raw`\left| x \right|`, "left LINE x right LINE"],
    [String.raw`\left\{ \begin{array}{l} x+y=3 \\ x-y=1 \end{array} \right.`, "cases{x+y=3 # x-y=1}"],
    [String.raw`f(x)=\left\{ \begin{array}{ll} x & (x \ge 0) \\ -x & (x<0) \end{array} \right.`, "f(x)= cases{x & (x ge 0) # -x & (x<0)}"],
  ];
  for (const [src, want] of good) deepStrictEqual(latexToHwpChecked(src), { script: want, bad: [] }, src);
  const bad: [string, string[]][] = [
    [String.raw`\left. \frac{dy}{dx} \right|_{x=1}`, ["\\left."]],
    [String.raw`x = \_\_`, ["\\_"]], [String.raw`\# A`, ["\\#"]], [String.raw`a \& b`, ["\\&"]],
    [String.raw`\underline{\qquad}`, ["\\underline{}"]], [String.raw`\begin{tabular}{cc} a & b \end{tabular}`, ["\\begin{tabular}"]],
    [String.raw`\cancel{x}`, ["\\cancel"]], [String.raw`\boxed{3}`, ["\\boxed"]], [String.raw`\ce{물}`, ["\\ce{물}"]], [String.raw`\textcircled{99}`, ["\\textcircled{99}"]],
  ];
  for (const [src, why] of bad) deepStrictEqual(latexToHwpChecked(src).bad, why, src);
  // 그럴듯하게 바뀌던 것은 그대로
  for (const src of [String.raw`{}_{n}C_{r}`, String.raw`\binom{n}{r}`, String.raw`30^\circ`, String.raw`\text{cm}^2`, String.raw`\mathrm{H_2O}`, String.raw`\{1,2\}`, String.raw`\begin{aligned} a &= b \\ c &= d \end{aligned}`]) {
    deepStrictEqual(latexToHwpChecked(src).bad, [], src);
  }
});

Deno.test("검수 Hx7Q 나중 5: 글자 덩어리 속 한글 수식 낱말은 글자마다 띄움(LaTeX 에서 PI 는 P·I) · 함수 이름은 그대로", () => {
  deepStrictEqual(latexToHwpChecked(String.raw`\overline{PI}`).script, "overline {P I}");
  deepStrictEqual(latexToHwpChecked("pi r^2").script, "p i r ^{2}");
  deepStrictEqual(latexToHwpChecked("x in A").script, "x i n A");
  deepStrictEqual(latexToHwpChecked("AB+BC").script, "AB+BC");
  deepStrictEqual(latexToHwpChecked("sin x").script, "sin x");
});

Deno.test("검수 Hx7Q 나중 1·2·3: 뺀 쪽의 문항 · 자르기 · 선지 기호 수가 다름을 알림", () => {
  ok(readChecks({ kind: "표지", questions: [q("1", [{ type: "text", text: "표지 아래 1번" }])] }).some((x) => x.reason.includes("쪽 종류를 '표지'(으)로 읽어 이 쪽의 문항 1개")));
  const notes: string[] = [];
  const P = (b: Record<string, unknown>) => ({ ...b, page: "p1" });
  const out = docBlocks([
    P({ type: "table", rows: Array.from({ length: 70 }, () => ["a"]) }), P({ type: "text", text: "가".repeat(25000) }),
    P({ type: "choices", items: Array.from({ length: 25 }, (_, i) => String(i)) }), P({ type: "choices", labels: ["ㄱ", "ㄴ"], items: ["a", "b", "c"] }),
  ], () => 0, (w) => notes.push(w));
  strictEqual((out[0] as { rows: unknown[] }).rows.length, 60);
  deepStrictEqual(notes, ["표 줄 60개까지만 넣음", "글 20000자까지만 넣음", "선지 20개까지만 넣음", "선지 기호 2개와 항목 3개가 달라 ①… 로 넣음"]);
});

Deno.test("검수 Hx7Q 나중 4·6·7: 글 속 줄바꿈은 줄 나눔 · 보기 제목 띄어쓰기 남김 · '$5 and $10' 은 수식 아님", () => {
  const xml = body(buildExamHwpx({ show_tags: false, questions: [
    { number: "1", blocks: [{ type: "text", text: "첫 줄\n둘째 줄" }, { type: "box", title: "[실험 과정]", lines: ["가"] }, { type: "box", title: "<보기>", lines: ["나"] }, { type: "text", text: "It costs $5 and $10. $x^2$ 이다." }] },
  ] }));
  ok(xml.includes("첫 줄<hp:lineBreak/>둘째 줄"));
  ok(texts(xml).includes("실험 과정") && texts(xml).includes("보 기"));
  deepStrictEqual(scripts(xml), ["x ^{2}"], "돈 표시는 글, $x^2$ 만 수식");
});

Deno.test("검수 Hx7Q N1: 선지 기호 떼기는 선지 전체로 — 하나라도 어긋나면 하나도 떼지 않음 · 숫자·영문 답 선지는 그대로", () => {
  const t = (labels: string[] | undefined, items: string[]) => texts(body(buildExamHwpx({ show_tags: false, questions: [{ number: "1", blocks: [{ type: "choices", ...(labels ? { labels } : {}), items }] }] }))).join("|");
  for (const [labels, items] of [[["1", "2"], ["1.5", "2.5"]], [["1", "2", "3"], ["1 cm", "2 cm", "3 cm"]], [["A", "B"], ["A man is walking.", "Boys play."]], [["a", "b"], ["a dog", "b"]], [undefined, ["1", "1.5", "1 cm", "A man"]]] as [string[] | undefined, string[]][]) {
    const got = t(labels, items);
    for (const w of items) ok(got.includes(w), `그대로 ${w}: ${got}`);
  }
  // 모두 제 차례 기호로 시작하면 뗀다(1) 2) · A. B. · ①②)
  ok(!t(["1)", "2)"], ["1) 사과", "2) 배"]).includes("1) 사과") && t(["1)", "2)"], ["1) 사과", "2) 배"]).includes("사과"));
  ok(!t(["A", "B"], ["A. 사과", "B. 배"]).includes("A. 사과"));
  ok(!t(undefined, ["① 가", "② 나"]).includes("① 가") && t(undefined, ["① 가", "② 나"]).includes("가"));
  ok(!t(undefined, ["1) 가", "2) 나"]).includes("1) 가"));
  // 하나라도 어긋나면(둘째가 기호 없음) 하나도 떼지 않음
  ok(t(["A", "B"], ["A. 사과", "배"]).includes("A. 사과"));
  ok(t(undefined, ["① 가", "나"]).includes("① 가"));
});

Deno.test("검수 Hx7Q N2: 중·고등 시험지에 흔한 기호는 한글 수식으로(알림 없음)", () => {
  const conv: [string, string][] = [
    [String.raw`\overset{\frown}{AB}`, "arch {AB}"], [String.raw`\wideparen{AB}`, "arch {AB}"], [String.raw`\fallingdotseq`, "≒"], [String.raw`x \leqq 3`, "x ≦ 3"], [String.raw`x \geqq 3`, "x ≧ 3"],
    [String.raw`\boxed{\phantom{0}}`, "□"], [String.raw`\boxed{\quad}`, "□"], [String.raw`\textcircled{1}`, "①"], [String.raw`\textcircled{ㄱ}`, "㉠"], [String.raw`\textcircled{가}`, "㉮"],
    [String.raw`\rightleftharpoons`, "⇌"], [String.raw`\xrightarrow{\text{가열}}`, '{->} ^{"가열"}'], [String.raw`\xrightarrow[\text{촉매}]{\Delta}`, '{->} ^{DELTA} _{"촉매"}'],
    [String.raw`\ce{H2O}`, "rm {H _{2} O}"], [String.raw`\ce{2H2 + O2 -> 2H2O}`, "rm {2 H _{2} + O _{2} -> 2 H _{2} O}"], [String.raw`\ce{SO4^2-}`, "rm {S O _{4} ^{2-}}"],
    [String.raw`\ce{Na+ + Cl- -> NaCl(s)}`, "rm {Na ^{+} + Cl ^{-} -> Na Cl (s)}"], [String.raw`\ce{CH3COOH <=> CH3COO- + H+}`, "rm {C H _{3} C O O H ⇌ C H _{3} C O O ^{-} + H ^{+}}"], [String.raw`\nexists`, "∄"],
  ];
  for (const [src, want] of conv) deepStrictEqual(latexToHwpChecked(src), { script: want, bad: [] }, src);
});

Deno.test("검수 Hx7Q N3·N4: 괄호 붙은 번호에도 공통 지문 · 범위가 있으면 낱개 숫자는 열쇠가 아님 · 빈 기호 알림", () => {
  const items = transcriptItems([{ page_key: "p1", t: { kind: "시험문항", shared: [{ applies_to: "서답형 1~2", blocks: [{ type: "text", text: "지문" }] }], questions: [q("[서답형 1]", []), q("[서답형 2]", [])] } }]);
  deepStrictEqual(items.map((x) => x.shared.length), [1, 0]);
  ok(!appliesKeys("2023학년도 18~20").includes("2023") && appliesKeys("2023학년도 18~20").includes("18"), "2023 은 열쇠 아님");
  deepStrictEqual(appliesKeys("다음 표는 3개 지역의 인구이다. [18~19]"), ["18", "19"]);
  const n: string[] = [];
  docBlocks([{ type: "choices", labels: ["ㄱ", "", "ㄷ"], items: ["a", "b", "c"], page: "p1" }], () => 0, (w) => n.push(w));
  deepStrictEqual(n, ["선지 기호 일부가 비어 ①… 로 넣음"]);
});
