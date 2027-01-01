// 4-C 원본 대조(브라우저 없이 Node 에서): 원본 wmock 함수(tests/server/wmock/report_original.js — 원본 줄을 그대로 떼어 옴)와 W-HUB 화면 코드를
// 무작위 자료로 비교해 차이 0 인지 본다. 화면 시험 묶음(npm run test:e2e)에 들어 있어 verify·CI 에서 같이 돈다.
//   ① 성적표 2쪽: 글자·표 구조(태그·class·rowspan/colspan·칸 글자)가 원본 reportHtml+reportPage2 와 같음, 그래프 값이 원본 drawChart 와 같음
//   ② 성적표 평균 칩: 원본 L1698~L1701 과 같은 칩·켜짐/꺼짐·안내 글
//   ③ 학생별 성적 추이: 표(원본 L1521~L1524)·그래프 값(L1535~L1541) — 원본은 이름+센터, W-HUB 는 학생 번호로 묶음(자료는 둘이 같게 만듦)
//   ④ 엑셀 가져오기 해석: 원본 parseTool(오류 글자 포함), ⑤ 내보내기 → 엑셀 파일 → 읽기 → 해석이 원래 시험과 같음(압축·공유 글자 파일 포함)
// 씨앗(seed)은 SEEDS, 건수는 MOCK_CMP_CASES(기본 씨앗당 60 시험 × 학생 3명 × 평균 2가지 = 성적표 비교 360번, 세 씨앗 1,080번). 그리기 비교는 lit-html 템플릿을 글자로 펼쳐(ser) 원본 HTML 과 같은 규칙(tokens)으로 자른다.
import { expect, test } from "@playwright/test";
import * as O0 from "../server/wmock/report_original.js";
import * as W from "../../web/src/shared/core/mock_calc";
import { avgBar, chartData, reportPages } from "../../web/src/areas/scores/report_view";
import { type TExam, trendChart, trendRows, trendTable } from "../../web/src/areas/scores/trend_view";
import { parseTool, toolSheets } from "../../web/src/areas/scores/tool";
import { readXlsx, XLSX_LIMIT } from "../../web/src/shared/core/xlsx_read";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";
import { orgFree, perSubject, reportOff, SEEN, ser, tableTokens, tokens, trendOff } from "./mock_tokens";

// deno-lint-ignore no-explicit-any
const O: any = O0;
// deno-lint-ignore no-explicit-any
type J = any;
const SEEDS = [20261130, 4242, 77];
const CASES = Number(process.env.MOCK_CMP_CASES ?? 60);
function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const MA = ["기하", "조합", "대수", "정수", "확률"], SA = ["물리", "화학", "생명과학", "지구과학", "융합"];
const CENTERS = ["송도", "청라", "달빛(지역)", "세종", "대치"];
/** 무작위 시험: 영역 1~5·문항 0~40(많으면 2쪽 표가 여러 개)·배점 0/0.5/소수 · 미응시·0점·동점·한 과목만 · 학년 섞임(10명 넘는 학년 포함) · 커트라인 0~5줄 */
function makeExam(r: () => number, people: { name: string; center: string }[], round: number) {
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const subj = (pool: string[]) => {
    const areas = pool.slice(0, int(1, pool.length));
    const n = r() < 0.06 ? 0 : int(1, 40);
    return { areas, items: Array.from({ length: n }, (_, i) => ({ no: r() < 0.2 ? `${int(1, 9)}-${i + 1}` : String(i + 1), area: pick(areas), max: pick([0, 0.5, 1, 2, 2.5, 3, 4, 5, 7.5, 10, 1.3]) })) };
  };
  const math = subj(MA), sci = subj(SA);
  const score = (max: number) => { const x = r(); return x < 0.12 ? null : x < 0.2 ? 0 : x < 0.45 ? Math.min(max, pick([0, 1, 2, 2.5, 3])) : Math.round(r() * max * 2) / 2; };
  const big = pick(W.GRADES);
  const students = people.filter(() => r() < 0.85).map((p) => {
    const only = r(), none = r() < 0.06; // none = 응시 줄만 있고 점수가 하나도 없음
    return { name: p.name, center: p.center, grade: r() < 0.45 ? big : pick(["", "초6", "중1", "중2", "중3"]),
      m: math.items.map((it) => (none || only < 0.08 ? null : score(it.max))), s: sci.items.map((it) => (none || only > 0.92 ? null : score(it.max))) };
  });
  const cut = () => (r() < 0.3 ? null : Math.round(r() * 1200) / 10);
  const cutoffs = Array.from({ length: int(0, 5) }, (_, i) => ({ name: pick(["서울, 경기, KSA", "인천, 대구, 대전", "광주, 세종", `줄${i}`]), math: cut(), sci: cut() }));
  return { year: 2028, round, config: { title: pick(["가상 전국 모의고사", "가상 11.07 모의고사", "1학년 11.21 형성평가"]), math, sci, conv: { math: pick(["1.2", "1", "0.8"]), sci: pick(["2/3", "0.5", "1"]) }, cutoffs }, students };
}
const peopleOf = (r: () => number, n: number) => Array.from({ length: n }, (_, i) => ({ name: `학생${i}${r() < 0.1 ? " " : ""}`.trim(), center: CENTERS[Math.floor(r() * CENTERS.length)] }));

/** 일부러 다름(총괄 결정 12-25): 화면에 적는 인원은 점수가 하나라도 있는 학생 수 (안내 줄 · 평균 칩 · 10명 미만 규칙) → 원본에는 점수가 하나도 없는 줄을 뺀 응시 명단과 그 수(N)를 준다 */
const scored = (k: J): J => ({ ...k, N: k.cols.tot.n });

let compared = 0;
for (const seed of SEEDS) {
  test(`성적표 2쪽·그래프·평균 칩이 원본과 같음 (씨앗 ${seed}, ${CASES}건)`, () => {
    test.setTimeout(180_000);
    const r = rng(seed);
    for (let n = 0; n < CASES; n++) {
      const ex = makeExam(r, peopleOf(r, 5 + Math.floor(r() * 50)), 1 + (n % 9));
      // 일부러 다름(총괄 결정 12-22 판단 5): W-HUB 성적표는 값이 하나도 없는 커트라인 줄을 싣지 않는다 → 원본에는 그 줄을 뺀 시험을 준다(값 있는 줄은 그대로 대조)
      const exO = { ...ex, config: { ...ex.config, cutoffs: ex.config.cutoffs.filter((c) => c.math != null || c.sci != null) } };
      const k = W.calc(structuredClone(ex) as W.MockExam), ko = scored(O.calc(structuredClone(exO)));
      const exS = { ...exO, students: exO.students.filter((_, i) => ko.rows[i].tot != null) }; // 이름 없는 학생이 없는 자료라 줄 차례가 같다
      if (!k.N) continue;
      for (const i of [0, k.N - 1, Math.floor(r() * k.N)]) {
        const modes: [string, string[]][] = [["default", []], ["pick", ["all", ...W.GRADES].filter(() => r() < 0.5)]];
        for (const [mode, sel] of modes) {
          O.S.avgMode = mode === "default" ? "default" : "custom"; O.S.avgSel = sel; O.S.stu = i;
          const AVS = W.avgList(ex as W.MockExam, k, i, mode as "default" | "pick", sel);
          const who = { year: ex.year, round: ex.round, title: ex.config.title, name: k.rows[i].name, center: k.rows[i].center, logo: "LOGO", org: "가상 작업공간" };
          const want = reportOff(orgFree(tokens(O.reportHtml(exS, ko, i), true)), ex.config), got = orgFree(tokens(ser(reportPages(ex as W.MockExam, k, i, AVS, who))));
          expect(got, `씨앗 ${seed} ${n} 학생 ${i} ${mode} 성적표`).toEqual(want);
          O.drawChart({ querySelector: () => ({ parentElement: { clientHeight: 0 } }) }, ko, i, exS);
          const cd = chartData(k, i, AVS);
          expect(cd.labels).toEqual(O.CAP.chart.data.labels);
          // 일부러 다름(총괄 결정 12-25): 원본은 점수 없음을 0 으로, W-HUB 는 null('-', 막대 없음) — 나머지 값은 같음
          // 일부러 다름(12-31): 반올림은 표와 같은 것(f1) — 원본 그래프는 따로 반올림해 40.45 같은 평균이 표보다 0.1 낮다. 원본 값 = 그 셈 값을 그대로 반올림한 것인지도 함께 본다
          const src = [[k.max.cm, k.max.cs, k.max.ct], ...AVS.map((x) => [x.A.cm, x.A.cs, x.A.ct]), [k.rows[i].cm, k.rows[i].cs, k.rows[i].conv]];
          expect(cd.sets.map((d) => d.label)).toEqual(O.CAP.chart.data.datasets.map((d: J) => d.label));
          expect(src.map((l) => l.map((v) => Math.round((v ?? 0) * 10) / 10))).toEqual(O.CAP.chart.data.datasets.map((d: J) => d.data));
          expect(cd.sets.map((d) => d.data.map((v) => (v == null ? "-" : v.toFixed(1)))), "그래프 = 표에 적는 글자").toEqual(src.map((l) => l.map(W.f1)));
          expect(cd.sets.at(-1)!.data.map((v) => v == null)).toEqual([k.rows[i].cm, k.rows[i].cs, k.rows[i].conv].map((v) => v == null));
          expect(tokens(ser(avgBar(ex as W.MockExam, k, i, { mode: mode as "default" | "pick", sel }, () => {}))), `씨앗 ${seed} ${n} 평균 칩`).toEqual(tokens(O.avgBarOrig(exS, ko)));
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(CASES);
    expect(Math.min(SEEN.off, SEEN.kept), "문항이 없는 과목의 '-' 와 안 본 과목의 '미응시'를 둘 다 견줌").toBeGreaterThan(0);
  });

  test(`학생별 성적 추이 표·그래프 값이 원본과 같음 (씨앗 ${seed})`, () => {
    test.setTimeout(180_000);
    const r = rng(seed + 1);
    for (let n = 0; n < Math.ceil(CASES / 3); n++) {
      const people = peopleOf(r, 3 + Math.floor(r() * 40)).map((p, i) => ({ ...p, name: `학생${i}` })); // 이름+센터 = 한 사람(원본 묶음 기준과 학생 번호가 같게)
      const exams = Array.from({ length: 1 + Math.floor(r() * 6) }, (_, j) => makeExam(r, people, j + 1)).filter((e) => e.students.length);
      const orig = exams.map((ex) => ({ round: ex.round, ex, k: perSubject(O.calc(structuredClone(ex))) }));
      const mine: TExam[] = exams.map((ex, j) => {
        const k = W.calc(structuredClone(ex) as W.MockExam);
        return { id: j, round: ex.round, title: ex.config.title, ex: ex as W.MockExam, k, idx: new Map(ex.students.map((s, i) => [`${s.name}|${s.center}`, i])) };
      });
      for (const p of people) {
        const o = O.trendOrig(orig, `${p.name}\u0001${p.center}`), rows = trendRows(mine, `${p.name}|${p.center}`);
        expect(tableTokens(ser(trendTable(rows))), `씨앗 ${seed} ${n} ${p.name} 추이 표`).toEqual(trendOff(tableTokens(o.table), exams.filter((ex) => ex.students.some((s) => s.name === p.name && s.center === p.center)).map((ex) => ex.config)));
        if (!rows.length) continue;
        for (const [g] of o.G) for (const t of ["점수", "석차", "백분위"]) {
          const a = o.chart(g, t), b = trendChart(rows, g, t);
          expect([b.raw, b.maxY], `씨앗 ${seed} ${n} ${p.name} ${g} ${t}`).toEqual([a.raw, t === "석차" ? Math.max(1, a.maxY) : a.maxY]); // 그 과목을 아무도 안 봤으면 눈금은 1까지
          for (const y of a.raw) if (y != null) expect(b.fmt(y)).toBe(a.fmt(y));
        }
        compared++;
      }
    }
  });

  test(`엑셀 가져오기 해석이 원본 parseTool 과 같음 (씨앗 ${seed})`, () => {
    const r = rng(seed + 2);
    const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
    for (let n = 0; n < CASES * 2; n++) {
      const nm = Math.floor(r() * 12), ns = Math.floor(r() * 12), gap = r() < 0.7 ? 1 : 0, cM = 3, cEndM = cM + nm, cS = cEndM + gap + (r() < 0.2 ? 1 : 0), cEnd = cS + ns;
      const w = cEnd + 3, blank = () => Array(w).fill("");
      const A = [blank(), blank(), blank(), blank(), blank(), blank()];
      if (r() < 0.5) A[0][cEnd + 1] = "자동 산출"; if (r() < 0.1) A[0][cS + 1] = "자동 산출 값";
      if (r() > 0.05) A[1][cM] = pick(["수학", " 수학 "]); if (r() > 0.05) A[1][cS] = "과학";
      if (gap && r() < 0.8) A[1][cEndM] = "이름"; if (r() < 0.6) A[1][cEnd] = pick(["영역별 점수", "자동 계산"]);
      const no = (i: number) => pick<string | number>([String(i + 1), i + 1, `${i + 1}-1`, 46023 + i, "46023", " 3 ", ""]);
      const area = () => pick(["기하", "기", "조", "대수", "물", "화학", "생", "지구", "정수", " 융합 ", ""]);
      for (let c = cM; c < cEndM; c++) { A[2][c] = no(c); A[3][c] = area(); A[4][c] = pick<string | number>([1, 2.5, "3", "", "x", 0]); }
      for (let c = cS; c < cEnd; c++) { A[2][c] = no(c); A[3][c] = area(); A[4][c] = pick<string | number>([1, 2.5, "3", "", 4]); }
      const nStu = Math.floor(r() * 15);
      for (let s = 0; s < nStu; s++) {
        const row = blank();
        row[0] = s + 1; row[1] = pick([`학생${s}`, ` 학생${s} `, "", `홍 길동${s}`]); row[2] = pick(["송도", "청라센터", " 달빛 ", "", "센터"]);
        for (let c = 0; c < w; c++) if (c >= cM) row[c] = c === cEndM ? row[1] : pick<string | number>([1, 0, 2.5, "3", "1,000", "", "abc", 7]);
        A.push(row);
      }
      const RP = r() < 0.15 ? null : [[pick(["2028학년도 영재학교 대비", "", "가상학원"])], [pick(["가상 전국 모의고사 [3차] 결과표", "결과표", "제목"])], [r() < 0.3 ? "2027 학년도" : ""], []];
      if (RP) for (let c = 0; c < 4; c++) RP.push(["", "", "", "", "", pick(["서울, 경기, KSA", "", "광주"]), "", pick(["점수", "백분위"]), pick<string | number>([120.5, "", "88"]), pick<string | number>([70, ""])]);
      const inName = pick(["[3차] 성적입력", "3차 성적입력", "성적입력", "[12차]성적입력"]), file = pick(["2028학년도 모의.xlsx", "모의 4차.xlsx", "x.xlsx"]);
      const names = [inName, ...(RP ? ["[3차] 성적표 출력"] : [])];
      const wb = { SheetNames: names, Sheets: Object.fromEntries(names.map((nn) => [nn, { aoa: nn === inName ? A : RP }])) };
      let want: J, got: J;
      try { want = O.parseTool(wb, file); } catch (e) { want = { error: String((e as Error).message) }; }
      try { got = parseTool(names.map((nn) => ({ name: nn, rows: nn === inName ? A : RP! })), file); } catch (e) { got = { error: String((e as Error).message) }; }
      // 일부러 다름: 제목이 없을 때 원본은 기관 이름을 박은 제목, W-HUB 는 비워 두고 서버가 작업공간 이름으로 채움(mockImportCheck)
      if ((got as { config?: { title?: string } }).config?.title === "" && (want as { config?: { title?: string } }).config) { (want as { config: { title: string } }).config.title = ""; }
      expect(got, `씨앗 ${seed} ${n} 해석`).toEqual(want);
    }
  });
}

test("내보내기 → 엑셀 파일 → 읽기 → 해석: 원래 시험과 같음(문항번호 1-1·소수·빈칸·0점·커트라인)", async () => {
  const r = rng(99);
  for (let n = 0; n < 30; n++) {
    const ex = makeExam(r, peopleOf(r, 30).map((p, i) => ({ ...p, name: `학생${i}` })), 1 + n % 9);
    const items = { math: ex.config.math.items.map((x) => ({ ...x, area: "기하" })), sci: ex.config.sci.items.map((x) => ({ ...x, area: "물리" })) };
    const src = { year: ex.year, round: ex.round, title: ex.config.title, items, cutoffs: ex.config.cutoffs.filter((c) => c.name), rows: ex.students.map((s) => ({ name: s.name, center: s.center, m: s.m, s: s.s })) };
    const p = parseTool(await readXlsx(xlsxBytes(toolSheets(src))), "내보낸 파일.xlsx");
    expect([p.year, p.round, p.config.title]).toEqual([src.year, src.round, src.title]);
    expect(p.config.math.items).toEqual(items.math);
    expect(p.config.sci.items).toEqual(items.sci);
    expect(p.config.cutoffs).toEqual(src.cutoffs);
    expect(p.students.map((s) => ({ name: s.name, center: s.center, m: s.m, s: s.s }))).toEqual(src.rows.filter((x) => x.name));
  }
});

test("내보내기 → 다시 읽기: 영역 이름을 바꾼 시험도 그 이름 그대로 · 옛 양식(학생 번호 칸 없음)은 전처럼 첫 글자로", async () => {
  const src = { year: 2077, round: 1, title: "가상", items: { math: [{ no: "1", area: "대수와 함수", max: 10 }, { no: "2", area: "기본 도형", max: 10 }, { no: "3", area: "", max: 5 }], sci: [{ no: "1", area: "물리", max: 10 }] }, cutoffs: [], rows: [{ name: "가상학생", center: "가상", m: [1, 2, null], s: [3] }] };
  const sheets = await readXlsx(xlsxBytes(toolSheets(src))), p = parseTool(sheets, "가상.xlsx").config;
  expect([p.math.items, p.math.areas, p.sci.areas]).toEqual([src.items.math, ["대수와 함수", "기본 도형"], ["물리", "화학", "생명과학", "지구과학"]]);
  for (const r of sheets[0].rows) r.forEach((x, i) => { if (String(x).startsWith("학생 번호")) r[i] = ""; });
  const q = parseTool(sheets, "가상.xlsx").config;
  expect([q.math.items.map((x) => x.area), q.math.areas]).toEqual([["대수", "기하", ""], ["기하", "조합", "대수"]]);
});

test("엑셀 읽기: 압축(deflate)·공유 글자·서식 글자·참거짓·수식 결과 글자·빈 줄", async () => {
  const enc = new TextEncoder();
  const deflate = async (s: string) => new Uint8Array(await new Response(new Blob([enc.encode(s)]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  const files = [
    ["xl/workbook.xml", `<workbook xmlns:r="r"><sheets><sheet name="[2차] 성적입력" sheetId="1" r:id="rId7"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<Relationships><Relationship Id="rId7" Target="worksheets/sheet9.xml"/></Relationships>`],
    ["xl/sharedStrings.xml", `<sst><si><t>수학</t></si><si><r><t>홍</t></r><r><t xml:space="preserve">길동</t></r><rPh><t>ホン</t></rPh></si><si><t>A&amp;B &lt;1&gt;</t></si></sst>`],
    ["xl/worksheets/sheet9.xml", `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>2.5</v></c></row><row r="3"><c r="B3" t="s"><v>1</v></c><c r="D3" t="b"><v>1</v></c><c r="E3" t="str"><v>식 결과</v></c><c r="F3" t="s"><v>2</v></c><c r="G3" t="inlineStr"><is><t>인라인</t></is></c></row></sheetData></worksheet>`],
  ] as const;
  const parts: number[] = [], central: number[] = [];
  const u16 = (v: number) => [v & 255, (v >> 8) & 255], u32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const [name, text] of files) {
    const data = await deflate(text), nb = enc.encode(name), off = parts.length;
    parts.push(...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(enc.encode(text).length), ...u16(nb.length), ...u16(0), ...nb, ...data);
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(enc.encode(text).length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off), ...nb);
  }
  const cdOff = parts.length;
  const all = new Uint8Array([...parts, ...central, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length - 0), ...u16(files.length), ...u32(central.length), ...u32(cdOff), ...u16(0)]);
  const sh = await readXlsx(all);
  expect(sh).toEqual([{ name: "[2차] 성적입력", rows: [["수학", "", 2.5, "", "", "", ""], ["", "", "", "", "", "", ""], ["", "홍길동", "", true, "식 결과", "A&B <1>", "인라인"]] }]);
  await expect(readXlsx(new Uint8Array([1, 2, 3]))).rejects.toThrow("엑셀(.xlsx) 파일이 아닙니다");
});

test("엑셀 읽기 한도(검수 L-2): 큰 파일·크게 풀리는 파일·큰 줄 번호·많은 칸은 읽지 않고 알림, 고른 탭만 품, 빈 서식 줄·칸은 내용 있는 줄까지만(4-D)", async () => {
  const enc = new TextEncoder();
  const deflate = async (b: Uint8Array) => new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  const zipOf = async (files: [string, Uint8Array][]) => {
    const parts: Uint8Array[] = [], central: number[] = [];
    const u16 = (v: number) => [v & 255, (v >> 8) & 255], u32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    let off = 0;
    for (const [name, raw] of files) {
      const data = await deflate(raw), nb = enc.encode(name);
      const head = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(raw.length), ...u16(nb.length), ...u16(0), ...nb]);
      parts.push(head, data);
      central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(raw.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off), ...nb);
      off += head.length + data.length;
    }
    const tail = new Uint8Array([...central, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(central.length), ...u32(off), ...u16(0)]);
    const out = new Uint8Array(off + tail.length); let p = 0;
    for (const x of [...parts, tail]) { out.set(x, p); p += x.length; }
    return out;
  };
  const book = (sheets: string[]) => [
    ["xl/workbook.xml", enc.encode(`<workbook xmlns:r="r"><sheets>${sheets.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`)],
    ["xl/_rels/workbook.xml.rels", enc.encode(`<Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`)],
  ] as [string, Uint8Array][];
  const sheet = (rows: string) => enc.encode(`<worksheet><sheetData>${rows}</sheetData></worksheet>`);
  // 줄 번호 1,048,576(엑셀 마지막 줄) 칸 하나 → 호출 한도 오류 없이 '줄 넘음' 알림
  await expect(readXlsx(await zipOf([...book(["[1차] 성적입력"]), ["xl/worksheets/sheet1.xml", sheet(`<row r="1048576"><c r="A1048576"><v>1</v></c></row>`)]]))).rejects.toThrow("줄 10,000줄 넘음");
  await expect(readXlsx(await zipOf([...book(["s"]), ["xl/worksheets/sheet1.xml", sheet(`<row r="1"><c r="ZZZ1"><v>1</v></c></row>`)]]))).rejects.toThrow("칸 1,000칸 넘음");
  await expect(readXlsx(await zipOf([...book(["s"]), ["xl/worksheets/sheet1.xml", sheet(Array.from({ length: 2100 }, (_, i) => `<row r="${i + 1}"><c r="ALL${i + 1}"><v>1</v></c></row>`).join(""))]]))).rejects.toThrow("2,000,000칸 넘음");
  // 작게 압축됐지만 60MB 로 풀리는 공유 글자 → 풀다가 멈추고 알림
  const bomb = await zipOf([...book(["s"]), ["xl/sharedStrings.xml", new Uint8Array(60 * 1024 * 1024).fill(32)], ["xl/worksheets/sheet1.xml", sheet("")]]);
  expect(bomb.length).toBeLessThan(200_000);
  await expect(readXlsx(bomb)).rejects.toThrow("풀린 크기 50MB 넘음");
  await expect(readXlsx(new Uint8Array(21 * 1024 * 1024))).rejects.toThrow("파일 20MB 넘음");
  // 고른 탭만 푼다: 다른 탭이 한도를 넘어도 '성적입력' 탭만 고르면 읽힘
  const two = await zipOf([...book(["[1차] 성적입력", "큰 탭"]), ["xl/worksheets/sheet1.xml", sheet(`<row r="1"><c r="A1"><v>7</v></c></row>`)], ["xl/worksheets/sheet2.xml", sheet(`<row r="99999"><c r="A99999"><v>1</v></c></row>`)]]);
  expect(await readXlsx(two, (n) => n.includes("성적입력"))).toEqual([{ name: "[1차] 성적입력", rows: [[7]] }]);
  await expect(readXlsx(two)).rejects.toThrow("큰 탭 탭 줄");
  // 4-D: 서식만 남은 빈 줄이 1만 줄 넘게(엑셀 마지막 줄까지)·빈칸이 1,000칸 밖까지 딸려 있어도 내용이 있는 줄까지만 읽음(한도는 그대로)
  const blankTail = Array.from({ length: 12000 }, (_, i) => `<row r="${i + 4}" s="2" customFormat="1"><c r="A${i + 4}" s="2"/><c r="B${i + 4}" s="2"><v></v></c></row>`).join("")
    + `<row r="1048576" s="2"><c r="A1048576" s="2"/><c r="XFD1048576" s="2"/></row>`;
  const styled = await zipOf([...book(["[1차] 성적입력"]), ["xl/worksheets/sheet1.xml", sheet(`<row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c><c r="ZZZ1" s="2"/></row>`
    + `<row r="2"/><row r="3"><c r="A3"><v>3</v></c><c r="C3" s="2"/></row>` + blankTail)]]);
  expect(styled.length).toBeLessThan(XLSX_LIMIT.fileBytes);
  expect(await readXlsx(styled)).toEqual([{ name: "[1차] 성적입력", rows: [[1, 2, ""], ["", "", ""], [3, "", ""]] }]);
  // 한도 밖이라도 값이 있으면 그대로 읽지 않고 알림
  await expect(readXlsx(await zipOf([...book(["s"]), ["xl/worksheets/sheet1.xml", sheet(`<row r="1"><c r="A1"><v>1</v></c></row>` + `<row r="4" s="2"><c r="A4" s="2"/></row>` + `<row r="12000"><c r="B12000" t="inlineStr"><is><t>x</t></is></c></row>`)]]))).rejects.toThrow("줄 10,000줄 넘음");
  await expect(readXlsx(await zipOf([...book(["s"]), ["xl/worksheets/sheet1.xml", sheet(`<row r="1"><c r="A1"><v>1</v></c><c r="ZZZ1"><v>0</v></c></row>`)]]))).rejects.toThrow("칸 1,000칸 넘음");
});
