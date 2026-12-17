// HWPX 시험지 작성기(web/src/shared/core/hwpx) 시험 — DB 없음. 가상의 시험지 자료만 쓴다(실제 학생·학교·기관 자료 없음).
//   1) LaTeX → 한글 수식 변환(분수·근호·지수·첨자·기호·특수문자·환경·한글 글자) — 기대값은 원본 latex_hwp.py 의 규칙을 손으로 따라가 적은 것
//   2) 수식 크기 계산(eq_measure) — 기대값은 원본 eq_measure.py 의 계산을 손으로 따라가 적은 것
//   3) 가상 시험지로 .hwpx 를 만들고 다시 열어 mimetype·필수 파일·BinData·XML 잘 짜임·그림 참조·문항 수·표시 옵션을 확인
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert";
import { buildExamHwpx, buildHwpx, checkHwpx, eqMeasure, latexToHwp, xmlError, zipRead, type HwpxDoc } from "../../supabase/functions/api/lib/hwpx/index.ts";
import { unzip } from "../../web/src/shared/core/xlsx_read.ts";

Deno.test("LaTeX → 한글 수식: 분수·근호·지수·첨자", () => {
  const cases: [string, string][] = [
    ["\\frac{a}{b}+\\sqrt{2}", "{a} over {b} + sqrt {2}"],
    ["\\dfrac{1}{x}", "{1} over {x}"],
    ["\\sqrt[3]{x^2+1}", "root {3} of {x ^{2} +1}"],
    ["x^2", "x ^{2}"],
    ["a_{n+1}=2a_n", "a _{n+1} =2a _{n}"],
    ["\\log_{2} 8", "log _{2} 8"],
    ["f'(x)=3x^2-2", "f ' (x)=3x ^{2} -2"],
    ["\\left( \\frac{1}{2} \\right)^{n}", "left ( {1} over {2} right ) ^{n}"],
  ];
  for (const [src, want] of cases) strictEqual(latexToHwp(src), want, src);
});

Deno.test("LaTeX → 한글 수식: 큰 연산자·기호·특수문자·환경·한글", () => {
  const cases: [string, string][] = [
    ["\\lim_{x\\to 0}\\frac{\\sin x}{x}=1", "lim from {x -> 0} {sin x} over {x} =1"],
    ["\\sum_{k=1}^{n} k^2", "sum from {k=1} to {n} k ^{2}"],
    ["\\int_{0}^{1} f(x)\\,dx", "int from {0} to {1} f(x) dx"],
    ["\\overline{AB}=3", "overline {AB} =3"],
    ["\\angle ABC=90^\\circ", "angle ABC=90 DEG"],
    ["\\vec{a}\\cdot\\vec{b}", "vec {a} cdot vec {b}"],
    ["x \\le 3 \\text{ 또는 } x\\ge 5", 'x le 3 " 또는 " x ge 5'],
    ["10\\text{cm}", "10 rm {cm}"],
    ["\\{1,2\\}", "lbrace 1,2 rbrace"],
    ["50\\%", "50 %"],
    ["a \\pm b \\neq c", "a +- b != c"],
    ["A \\cap B = \\emptyset", "A cap B = emptyset"],
    ["\\alpha+\\Omega", "alpha + OMEGA"],
    ["\\binom{n}{r}", "left ( matrix{n # r} right )"],
    ["\\begin{cases} x+y=3 \\\\ x-y=1 \\end{cases}", "cases{x+y=3 # x-y=1}"],
    ["\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}", "pmatrix{1 & 2 # 3 & 4}"],
    ["\\begin{array}{cc}1&2\\\\3&4\\end{array}", "matrix{1 & 2 # 3 & 4}"],
    ["a는 양수", 'a "는 양수"'],
    ["\\displaystyle \\frac{1}{2}", "{1} over {2}"],
    ["\\left. x \\right|", ". x right LINE"], // 원본 그대로: \left. 는 버리고 점은 글자로 남는다
    ["\\mathrm{d}x", "rm {d} x"],
    ["", ""],
  ];
  for (const [src, want] of cases) strictEqual(latexToHwp(src), want, src);
  strictEqual(latexToHwp(null), "");
});

Deno.test("수식 크기 계산(eq_measure)", () => {
  deepStrictEqual(eqMeasure("x"), [600, 975, 86]);
  deepStrictEqual(eqMeasure("x", 20), [1200, 1950, 86]);
  deepStrictEqual(eqMeasure("{a} over {b}"), [1025, 2250, 66]);
  deepStrictEqual(eqMeasure("x ^{2}"), [978, 1216, 89]);
  deepStrictEqual(eqMeasure("1+2"), [2155, 975, 86]);
  deepStrictEqual(eqMeasure("sqrt {2}"), [1370, 1125, 88]);
  deepStrictEqual(eqMeasure('"가"'), [1050, 975, 86]);
  // 모양이 이상해도 멈추지 않는다
  for (const s of ["{", "}", "over", "cases{", "left ( x", "matrix{1 & # }", "^", "_{"]) {
    const [w, h, b] = eqMeasure(s);
    ok(w >= 1 && h >= 1 && b >= 0 && b <= 100, s);
  }
});

Deno.test("XML 잘 짜임 검사기 자체", () => {
  strictEqual(xmlError('<?xml version="1.0"?><a x="1"><b/>글 &amp; &#45;</a>'), null);
  for (const bad of ["<a><b></a></b>", "<a>", '<a x="1" x="2"/>', "<a x=1/>", "<a>&</a>", "<a/><b/>", "글", '<a x="<"/>']) ok(xmlError(bad), bad);
});

// 가상 1×1 PNG(투명 점 하나)
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const png = Uint8Array.from(atob(PNG_B64), (c) => c.charCodeAt(0));

function sample(extra: Partial<HwpxDoc> = {}): HwpxDoc {
  return {
    title: "가상 1학기 중간고사 수학 (견본)",
    columns: 2,
    date: "2099-01-01",
    brand: "가상학원 시험센터",
    brand_mark: "SAMPLE",
    questions: [
      { number: "1", points: "3점", tag: "다항식 · 난이도 하", passage: { head: "[1~2] 다음 글을 읽고 물음에 답하시오.", lines: ["가상의 공통 지문 첫 줄 $x+1$", "둘째 줄"] }, blocks: [
        { type: "text", text: "$\\frac{1}{2}+\\sqrt{2}\\times\\sqrt{8}$ 의 값은? <u>밑줄 친 부분</u>을 보라." },
        { type: "choices", items: ["$\\frac{5}{2}$", "$\\frac{7}{2}$", "$\\frac{9}{2}$", "$\\frac{11}{2}$", "$\\frac{13}{2}$"] }] },
      { number: "2", points: "4.5", tag: "원 · 난이도 상", blocks: [
        { type: "text", text: "그림과 같이 원 $O$ 의 지름 $\\overline{AB}$ 의 길이가 $10$ 일 때, 옳은 것만을 <보기>에서 고른 것은?" },
        { type: "figure", png, w: 1, h: 1, dpi: 200, name: "dot.png" },
        { type: "box", title: "<보기>", lines: ["ㄱ. 반지름의 길이는 $5$ 이다.", "ㄴ. 넓이는 $25\\pi$ 이다.", "ㄷ. $\\angle ACB=90^\\circ$ 이다."] },
        { type: "choices", items: ["① ㄱ", "② ㄴ", "③ ㄱ, ㄴ", "④ ㄴ, ㄷ", "⑤ ㄱ, ㄴ, ㄷ"] }] },
      { number: "3", tag: "함수 · 난이도 중", blocks: [
        { type: "text", text: "다음 표는 $x$ 와 $y$ 의 관계이다. 기호 $\\circ$ 와 \\times 도 쓴다." },
        { type: "table", rows: [["(단위: 개)", ""], ["$x$", "1", "2", "3"], ["$y$", "2", "4", "6"]] },
        { type: "figure", png: PNG_B64, w: 2, h: 2 },
        { type: "text", text: "연립방정식 $\\begin{cases} x+y=3 \\\\ x-y=1 \\end{cases}$ 의 해를 구하시오." }] },
    ],
    answers: [{ number: "1", answer: "③" }, { number: "2", answer: "⑤" }],
    ...extra,
  };
}

const dec = new TextDecoder();
const part = (bytes: Uint8Array, name: string) => {
  const it = zipRead(bytes).find((x) => x.name === name);
  ok(it && it.data, `없는 파일 ${name}`);
  return dec.decode(it.data);
};

Deno.test("가상 시험지 → .hwpx: ZIP 모양·필수 파일·XML·그림·문항 수", async () => {
  const doc = sample();
  const bytes = buildExamHwpx(doc);
  const items = zipRead(bytes);
  strictEqual(items[0].name, "mimetype");
  strictEqual(items[0].method, 0);
  strictEqual(items[0].extraLen, 0);
  strictEqual(dec.decode(bytes.subarray(30, 38)), "mimetype"); // 파일 맨 앞 머리 바로 뒤
  strictEqual(dec.decode(bytes.subarray(38, 38 + 19)), "application/hwp+zip");
  const names = items.map((x) => x.name);
  for (const n of ["META-INF/container.xml", "Contents/header.xml", "Contents/section0.xml", "Contents/content.hpf", "version.xml", "settings.xml"]) ok(names.includes(n), n);
  deepStrictEqual(names.filter((n) => n.startsWith("BinData/")), ["BinData/image1.png", "BinData/image2.png"]);
  for (const it of items) {
    ok(it.crcOk, `CRC ${it.name}`);
    if (/\.(xml|hpf|rdf)$/.test(it.name)) strictEqual(xmlError(dec.decode(it.data!)), null, it.name);
  }
  deepStrictEqual(items.find((x) => x.name === "BinData/image1.png")!.data, png);
  const r = checkHwpx(bytes, 3);
  deepStrictEqual([r.ok, r.errors, r.questions, r.bins], [true, [], 3, 2]);

  // 다른 읽기 도구(xlsx_read 의 unzip, 브라우저 내장 압축 풀기 사용)로도 같은 내용이 열린다
  const z = unzip(bytes);
  deepStrictEqual(z.names, names);
  strictEqual(dec.decode((await z.get("Contents/section0.xml"))!), part(bytes, "Contents/section0.xml"));

  const sec = part(bytes, "Contents/section0.xml"), hpf = part(bytes, "Contents/content.hpf"), head = part(bytes, "Contents/header.xml");
  ok(hpf.includes("<opf:title>가상 1학기 중간고사 수학 (견본)</opf:title>"));
  ok(hpf.includes('<opf:item id="image1" href="BinData/image1.png" media-type="image/png" isEmbeded="1"/>'));
  ok(hpf.includes('content="text">시험지 한글 변환<'));
  ok(head.includes('<hh:borderFills itemCnt="13">') && head.includes('<hh:charProperties itemCnt="26">') && head.includes('<hh:paraProperties itemCnt="32">'));
  // 문항 번호 01·02·03, 배점, 2단
  for (const n of ["01", "02", "03"]) ok(sec.includes(`<hp:run charPrIDRef="11"><hp:t>${n}</hp:t></hp:run>`), n);
  ok(sec.includes("<hp:t>3</hp:t></hp:run><hp:run charPrIDRef=\"16\"><hp:t>점</hp:t>"));
  ok(sec.includes("<hp:t>4.5</hp:t>"));
  ok(sec.includes('colCount="2"'));
  // 수식 개체(분수·근호), 밑줄, <보기>, 선택지 번호를 한 번만, 공통 지문, 표 · 단위 주석, 기호만 있는 수식은 글자로
  ok(sec.includes("<hp:script>{1} over {2} + sqrt {2} times sqrt {8}</hp:script>"));
  ok(sec.includes("<hp:script>cases{x+y=3 # x-y=1}</hp:script>"));
  ok(sec.includes('<hp:run charPrIDRef="25"><hp:t>밑줄 친 부분</hp:t></hp:run>'));
  ok(sec.includes("<hp:t>보 기</hp:t>"));
  ok(sec.includes("<hp:t>③ </hp:t></hp:run><hp:run charPrIDRef=\"0\"><hp:t>ㄱ, ㄴ</hp:t>"));
  ok(!sec.includes("① ①"));
  ok(sec.includes("<hp:t>[1~2] 다음 글을 읽고 물음에 답하시오.</hp:t>") && sec.includes("<hp:t>가상의 공통 지문 첫 줄 </hp:t>"));
  ok(sec.includes("<hp:t>(단위: 개)</hp:t>"));
  ok(sec.includes('rowCnt="2" colCnt="4"'));
  ok(sec.includes("<hp:t> 와 </hp:t>") && sec.includes("<hp:t>◦</hp:t>") && sec.includes("도 쓴다."));
  ok(sec.includes(" 와 × 도 쓴다."));
  ok(sec.includes('binaryItemIDRef="image1"') && sec.includes('binaryItemIDRef="image2"'));
  // 단원 · 난이도 표시(켬): 태그 글자와 정보 줄의 하 · 중 · 상
  ok(sec.includes("<hp:t>다항식 · 난이도 하</hp:t>"));
  ok(sec.includes('<hp:t>하 </hp:t></hp:run><hp:run charPrIDRef="24"><hp:t>1</hp:t>'));
  // 기관 이름은 자료로 받은 것만(머리 · 꼬리)
  ok(sec.includes("<hp:t>SAMPLE  </hp:t>") && sec.includes("<hp:t>가상학원 시험센터</hp:t>"));
  ok(sec.includes("<hp:t>SAMPLE 가상학원 시험센터 · 가상 1학기 중간고사 수학 (견본)</hp:t>"));
  // 정답표
  ok(sec.includes("<hp:t>정답</hp:t>") && sec.includes("<hp:t>1. ③</hp:t>"));
  // 미리 보기 글
  ok(part(bytes, "Preview/PrvText.txt").startsWith("1. $\\frac{1}{2}"));
});

Deno.test("표시 옵션: 단원·난이도 끔, 1단, 이름 칸 끔, 기관 이름 없음, 시험지형(exam2)", () => {
  const off = buildExamHwpx(sample({ show_tags: false, columns: 1, name_box: false, brand: undefined, brand_mark: undefined }));
  const sec = part(off, "Contents/section0.xml");
  ok(!sec.includes("난이도"));
  ok(!sec.includes('colCount="2"'));
  ok(!sec.includes("점 수"));
  ok(sec.includes("<hp:t>가상 1학기 중간고사 수학 (견본)</hp:t></hp:run>"));
  ok(!sec.includes("SAMPLE") && !sec.includes("가상학원"));

  const exam = buildExamHwpx(sample({ layout: "exam2" }));
  const r = checkHwpx(exam, 3);
  ok(r.ok, r.errors.join(" / "));
  const es = part(exam, "Contents/section0.xml");
  strictEqual((es.match(/paraPrIDRef="24"/g) || []).length, 3); // 문항마다 칸 하나

  // 같은 자료 → 같은 바이트(개체 번호를 파일마다 처음부터 매김)
  deepStrictEqual(buildHwpx(sample()), buildHwpx(sample()));
  // 문항 없음 · 제목 없음도 만들어진다
  const empty = buildExamHwpx({});
  ok(checkHwpx(empty, 0).ok);
  ok(part(empty, "Contents/content.hpf").includes("<opf:title>시험지</opf:title>"));
});

Deno.test("검사기가 깨진 파일을 잡는다", () => {
  const bytes = buildHwpx(sample());
  // 문항 수가 다르면
  ok(!checkHwpx(bytes, 4).ok);
  // 내용 한 바이트를 바꾸면 CRC
  const broken = bytes.slice();
  const items = zipRead(broken);
  const sec = items.find((x) => x.name === "Contents/section0.xml")!;
  broken[sec.localOffset + 30 + "Contents/section0.xml".length + 10] ^= 1;
  ok(checkHwpx(broken).errors.some((e) => e.startsWith("CRC")));
  // ZIP 이 아니면
  ok(!checkHwpx(new Uint8Array([1, 2, 3])).ok);
  throws(() => zipRead(new Uint8Array(30)));
});
