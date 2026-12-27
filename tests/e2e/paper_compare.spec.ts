// 5-D 원본 대조(브라우저 없이 Node 에서): 원본 내신 사이트 '문항 분석' 화면 함수(tests/server/wnaesin/paper_original.js — 원본 줄을 그대로 떼어 옴)를
// 대역(가짜 화면·그래프)으로 돌린 결과와 W-HUB 계산 파일(shared/core/paper_calc)·그리기(areas/analysis/paper_view)를 무작위 자료로 비교해 차이 0 인지 본다.
//   ① 문항 리포트: 화면 카드(.rs)·저장 그림(rp-*)의 태그·class·글자 · 도넛 SVG(조각 길이·색·가운데 숫자) · 표 열 너비(colW) — 과목 형식 2·학교급 2·교육과정 15/22
//   ② 출제 통계: 그래프 6개의 종류·항목·값(상위 9+기타, 막대 15, 난이도·변형 순서) · 저장 그림 태그·글자·도넛 · 파일 이름
//   ③ 엑셀 업로드: 제목 줄 찾기·필수 열·지금 시험 행만·표 아래 총평/작성자(extractExam) · CSV/TSV 나누기 · 학기 글자 · 적용 때 난이도 보정
//   ④ 일괄 가져오기: 파일 구분(classify)·묶기(buildImport: 시험·문항·총평·건너뛴 행·새 학교)
//   ⑤ 문항 입력: 새 줄(addRows) · 단원 목록(unitOptions) · 필수 열(upRequired) · 입력 칸(layout) · 존칭·오타 대상(spellTargets)·앞뒤 글자(spCtx)
// 씨앗(seed)은 SEEDS, 건수는 PAPER_CMP_CASES(기본 씨앗당 120 → 세 씨앗 360 자료).
import { expect, test } from "@playwright/test";
import * as O0 from "../server/wnaesin/paper_original.js";
import * as W from "../../web/src/shared/core/paper_calc";
import { reportExport, reportScreen, statsImage } from "../../web/src/areas/analysis/paper_view";
import { ser, tokens } from "./mock_tokens";

// deno-lint-ignore no-explicit-any
const O: any = O0;
// deno-lint-ignore no-explicit-any
type J = any;
const SEEDS = [20261204, 5150, 42];
const CASES = Number(process.env.PAPER_CMP_CASES ?? 120);
function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const SUBJECTS = [{ name: "수학", layout: "basic" }, { name: "과학", layout: "basic" }, { name: "영어", layout: "english" }];
const SCHOOLS = ["다래중", "가람중", "해송중학교", "다래고", "푸른고등학교", "A&B중"];
const WORDS = ["함수", "다항식", "방정식", "확률과 통계", "빈칸 추론", "어법", "<b>굵게</b>", "\"따옴표\"", "a & b", "긴 단원 이름이 아주 길게 이어지는 경우 (부록)", "ㄱ·ㄴ"];
// 단원 이름 — 일부러 다름(걷기 (다) 총괄 msg_2e9e8eb39a46): 원본은 리포트·통계 그림의 단원을 줄여(cleanUnit — 학년 머리·개정 뗌) 보였고 W-HUB 는 출제 통계 화면과 같은 꼴 그대로.
//   두 쪽 글자를 같은 cleanUnit 으로 줄인 뒤 비교한다(그 밖의 글자는 그대로 차이 0)
const utk = (h: string) => tokens(h).map((t) => W.cleanUnit(t));
const svgs = (h: string) => [...h.matchAll(/<svg\b[\s\S]*?<\/svg>/g)].map((m) => m[0].replace(/\s+/g, " ").replace(/\s*\/>/g, "/>").trim());
const cols = (h: string) => [...h.matchAll(/<col(?: style="width:(\d+)px")?>/g)].map((m) => m[1] ?? "");
// 화면 표 열 너비 — 일부러 다름(총괄 msg_14fc9f317c60): 원본 너비에서 번호 72px, 짧은 열은 최소 104px(영어 출처 96px). 원본 계산 colW 는 최소를 넘으면 그대로라 max(원본, 새 최소) 와 같다
const screenCols = (o: string[], eng: boolean) => o.map((w, i) => (i === 0 ? "72" : w && String(Math.max(Number(w), (eng ? [0, 104, 104, 96, 104] : [0, 104, 104, 104])[i] ?? 0))));

function world(r: () => number) {
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const subj = pick(SUBJECTS), level = pick(["중", "고"] as const), grade = int(1, 3), year = int(2022, 2030), sem = int(1, 2), term = pick(["중간", "기말"]);
  const codes: J[] = [];
  const add = (kind: string, lv: string, names: string[]) => names.forEach((name, i) => codes.push({ region: "청라", kind, subject: subj.name, level: lv, name, sort: i }));
  for (const lv of ["중", "고"]) {
    add("form", lv, ["객관식", "서술형", "단답형"].slice(0, int(0, 3)));
    add("qtype", lv, Array.from({ length: int(0, 9) }, (_, i) => `유형${i}${pick(["", " (심화)", "&"])}`));
    add("source", lv, ["교과서", "모의고사", "부교재", "외부"].slice(0, int(0, 4)));
    add("difficulty", lv, r() < 0.5 ? ["특상", "상", "중상", "중", "하"].slice(0, int(0, 5)) : ["상(예외/변형)", "중(기본 응용)", "하(단순 암기)", "기타 난도", "보통"].slice(0, int(0, 5)));
    add("variant", lv, ["유", "무", "유(변형)"].slice(0, int(0, 3)));
    const units: string[] = [];
    for (let g = 1; g <= 3; g++) for (const cur of ["15개정", "22개정"]) for (let k = 0; k < int(0, 3); k++) units.push(`[${lv}${g}] ${pick(WORDS)}${k} (${cur})`);
    add("unit", lv, units.sort(() => r() - 0.5));
  }
  const codesOf = (kind: string, lv: string = level) => codes.filter((c) => c.kind === kind && c.level === lv).map((c) => c.name);
  const val = (kind: string) => { const x = r(); const l = codesOf(kind); return x < 0.15 ? "" : x < 0.75 && l.length ? pick(l) : x < 0.85 ? pick(WORDS) : kind === "difficulty" ? pick(["특별", "상", "중", "하", "유일", "무난"]) : `${pick(WORDS)}${int(0, 30)}`; };
  const q = (i: number): W.Question => ({
    no: r() < 0.1 ? pick(["", "서1", "1-2", "05"]) : String(i + 1), form: val("form"), source: val("source"), qtype: val("qtype"), unit: val("unit"), difficulty: val("difficulty"),
    variant: val("variant"), content: r() < 0.2 ? "" : Array.from({ length: int(1, 6) }, () => pick(WORDS)).join(" "), note: r() < 0.7 ? "" : pick(WORDS),
  });
  const qs = Array.from({ length: r() < 0.08 ? 0 : int(1, r() < 0.2 ? 80 : 30) }, (_, i) => q(i));
  const center = r() < 0.5 ? "" : pick(["다래 가상학원 수학·과학", "A&B 학원"]);
  const schools = SCHOOLS.map((name, i) => ({ id: i + 1, region: "청라", name, level: /고(등학교)?$/.test(name) ? "고" : "중", active: r() < 0.9, sort: i }));
  const school = pick(schools.filter((s) => s.level === level).length ? schools.filter((s) => s.level === level) : schools);
  Object.assign(O.S, { region: "청라", subject: subj.name, level, schoolId: school.id, grade, sem, term, year, statYear: year, rows: [], codes,
    subjects: SUBJECTS.map((s) => ({ ...s, region: "청라", active: true })), schools, regions: [{ name: "청라", center_name: center }] });
  return { r, pick, int, subj, level, grade, year, sem, term, codes, codesOf, qs, school, schools, q };
}

for (const seed of SEEDS) {
  test(`원본 문항 분석(리포트·출제 통계·업로드·가져오기·입력)과 차이 0 (씨앗 ${seed}, ${CASES}건)`, async () => {
    const r = rng(seed);
    for (let c = 0; c < CASES; c++) {
      const w = world(r), at = `씨앗 ${seed} #${c}`;
      const codes = (k: W.CodeKind) => w.codesOf(k);
      // ① 문항 리포트
      const exam = r() < 0.15 ? null : { comment: r() < 0.3 ? "" : `  ${w.pick(WORDS)}\n둘째 줄 & <i>  `, author: r() < 0.4 ? "" : w.pick(["김T", "A&B"]) };
      O.OUT.el = {};
      O.renderReport(exam, w.qs);
      const oScreen = O.OUT.el.reportPaper.innerHTML, oExport = O.S.rpExport;
      const v = W.reportView(w.qs, w.subj.layout, w.level, w.year, w.grade, codes);
      const h = { school: w.school.name, grade: w.grade, sem: w.sem, period: w.term, year: w.year, subject: w.subj.name, center: O.centerName(), comment: exam?.comment ?? "", author: exam?.author ?? "" };
      const myScreen = ser(reportScreen(v, w.qs, h)), myExport = ser(reportExport(v, w.qs, h));
      expect(utk(myScreen), `${at} 리포트 화면`).toEqual(utk(oScreen));
      expect(utk(myExport), `${at} 리포트 저장 그림`).toEqual(utk(oExport));
      expect(svgs(myScreen), `${at} 리포트 화면 도넛`).toEqual(svgs(oScreen));
      expect(svgs(myExport), `${at} 리포트 그림 도넛`).toEqual(svgs(oExport));
      expect(cols(myScreen), `${at} 화면 열 너비(짧은 열만 일부러 넓힘)`).toEqual(screenCols(cols(oScreen), v.eng));
      expect(cols(myExport), `${at} 그림 열 너비`).toEqual(cols(oExport));

      // ② 출제 통계: 서버 집계(statsOf)는 원본 줄이 없어 같은 값을 두 쪽에 넣고, 화면 그래프·이미지 만들기를 비교
      const statLevel = w.pick(["중", "고"]);
      const rs = W.statsOf(w.int(0, 6), Array.from({ length: r() < 0.1 ? 0 : w.int(1, 300) }, (_, i) => w.q(i)));
      const args = { year: w.year, level: statLevel, school_id: r() < 0.5 ? null : w.school.id, grade: r() < 0.5 ? null : w.grade, semester: r() < 0.5 ? null : w.sem, term: r() < 0.5 ? null : w.term };
      Object.assign(O.OUT, { stats: rs, charts: [] });
      O.OUT.el = { stLevel: { value: statLevel }, stSchool: { value: args.school_id ? String(args.school_id) : "" }, stGrade: { value: args.grade ? String(args.grade) : "" },
        stSem: { value: args.semester ? String(args.semester) : "" }, stTerm: { value: args.term ?? "" } };
      await O.loadStats();
      const mine = W.statsCharts(rs, w.subj.layout, statLevel, (k) => w.codesOf(k, w.level)); // 원본: 난이도·변형 순서는 사이드바 학교급의 선택 목록(codesOf 기본값)
      expect(mine.map((x) => x.title), `${at} 그래프 제목`).toEqual([...O.OUT.el.stCharts.innerHTML.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]));
      expect(O.OUT.charts.map((x: J) => [x.type, x.data, x.total]), `${at} 그래프 값`).toEqual(rs.total ? mine.map((x) => [x.t, x.data, rs.total]) : []);
      O.S.lastStats = { r: rs, args };
      const sc = args.school_id ? w.school.name : "";
      const sv = W.statsImageView(rs, args, w.subj.layout, w.subj.name, sc, O.centerName(), (k) => w.codesOf(k, statLevel));
      const oImg = O.statsImageHtml(), myImg = ser(statsImage(sv, rs, w.year, w.subj.name, O.centerName()));
      // 일부러 다름(총괄 결정 12-25): 난이도(변형 유무)를 적지 않은 문항이 있으면 분포 아래 한 줄을 더함 → 그 줄만 빼고 대조하고, 줄은 따로 확인
      const line = /<p class="rp-base">(.*?)<\/p>/, wrote = (rs.by[sv.dkey] ?? []).filter((x: J) => x.name !== "(미입력)").reduce((t: number, x: J) => t + x.n, 0);
      expect(line.exec(myImg)?.[1] ?? "", `${at} 기준 줄`).toBe(wrote && wrote < rs.total ? `${sv.dkey === "variant" ? "변형 유무를" : "난이도를"} 적은 ${wrote}문항 기준(전체 ${rs.total}문항)` : "");
      expect(utk(myImg.replace(line, "")), `${at} 통계 그림`).toEqual(utk(oImg));
      expect(svgs(myImg), `${at} 통계 그림 도넛`).toEqual(svgs(oImg));
      const oName = `${args.year}학년도_${sc ? sc : O.RN() + "_전체"}_${args.grade ? args.grade + "학년" : "전학년"}${args.semester ? "_" + args.semester + "학기" : ""}${args.term ? "_" + args.term : ""}_${w.subj.name}_출제통계`;
      expect(W.statsFileBase(args, sc, O.centerName(), w.subj.name), `${at} 통계 파일 이름`).toBe(oName);

      // ③ 엑셀 업로드
      const sheets = makeSheets(w);
      const ctx = { layout: w.subj.layout, level: w.level, schoolName: w.school.name, grade: w.grade, year: w.year, sem: w.sem, period: w.term };
      const ox = O.extractExam(sheets.map((s) => ({ ...s, grid: s.grid.map((x) => [...x]) })));
      const { total, skips, rows: atRow, ...mx } = W.extractExam(sheets, ctx); // 셋은 W-HUB 에서 더한 것(빠지는 줄 알림, 12-28)
      expect(mx, `${at} 엑셀 읽기`).toEqual(ox);
      expect([mx.qs.length + skips.length, atRow.length], `${at} 넣는 문항 + 빠지는 줄 = 엑셀 줄`).toEqual([total, mx.qs.length]);
      expect(W.toQuestions(w.subj.layout, mx.qs), `${at} 적용`).toEqual(ox.qs.map((o: J) => Object.fromEntries(O.QF.map((f: string) => [f, O.normValue(w.subj.name, f, o[f] || "")]))));
      const text = csvOf(w, sheets[0].grid), D = r() < 0.5 ? "," : "\t";
      expect(W.parseDelimited(text.split(",").join(D), D), `${at} CSV`).toEqual(O.parseDelimited(text.split(",").join(D), D));
      for (const t of ["26년 1학기", "2026학년도 2학기", "25-2학기", "1학기", "2027 1 학기", "학기", "99년 2학기"]) expect(W.parseSem(t)).toEqual(O.parseSem(t));

      // ④ 일괄 가져오기
      const files = Array.from({ length: w.int(1, 4) }, (_, i) => { const g = importGrid(w); return { name: `${w.pick(["수학", "영어", "과학", "기타"])} 파일${i}`, subject: w.pick(SUBJECTS).name, kind: O.classify(g), grid: g }; });
      for (const f of files) expect(W.classify(f.grid), `${at} 파일 구분`).toBe(f.kind);
      O.setImFiles(files.map((f) => ({ ...f })));
      let ob: J, mb: J, oe = "", me = "";
      try { ob = O.buildImport(); } catch (e) { oe = String((e as Error).message); }
      try { mb = W.buildImport(files, new Set(w.schools.map((s) => s.name)), (s) => O.subjLayout(s)); } catch (e) { me = String((e as Error).message); }
      expect(mb?.whys.length, `${at} 건너뛴 줄마다 까닭`).toBe(mb?.skipped.length);
      if (mb) delete mb.whys;
      expect([me, mb], `${at} 가져오기 묶기`).toEqual([oe, ob]);

      // ⑤ 문항 입력
      const rows = w.qs.slice(0, w.int(0, 4)).map((x) => ({ ...x }));
      O.S.rows = rows.map((x) => ({ ...x })); O.addRows(w.int(1, 5), false);
      expect(W.addRows(rows.map((x) => ({ ...x })), O.S.rows.length - rows.length), `${at} 새 줄`).toEqual(O.S.rows);
      const units = w.codesOf("unit"), cur = r() < 0.3 ? "" : w.pick([...units, "[중9] 옛 단원", "목록 밖"]);
      const oOpts = [...O.unitOptions(O.sortUnits(units), cur).matchAll(/<option value="([^"]*)"/g)].map((m: J) => m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'"));
      expect(W.unitOptions(units, w.level, w.grade, w.year, cur), `${at} 단원 목록`).toEqual(oOpts);
      expect(W.uploadRequired(w.subj.layout, w.level), `${at} 필수 열`).toEqual(O.upRequired());
      expect(W.fieldsOf(w.subj.layout, w.level)).toEqual(O.layout(w.subj.name, w.level));
      expect(W.chartPlan(w.subj.layout, w.level)).toEqual(O.chartPlan(w.subj.name, w.level));
      const comment = w.pick(["", "  ", "총평입니다", "abc"]), memo = w.pick(["", "메모", "memo"]);
      O.S.rows = w.qs.map((x) => ({ ...x })); O.OUT.el = { inComment: { value: comment }, inMemo: { value: memo } };
      // 비고 칸 이름만 일부러 다름(이름 통일: '비고 (내부 메모)' → '비고')
      const ot = O.spellTargets().map((x: J) => ({ id: x.id === "inComment" ? "comment" : x.id === "inMemo" ? "memo" : x.id, text: x.text, label: x.label === "비고 (내부 메모)" ? "비고" : x.label, ...(x.honor === undefined ? {} : x.honor ? { honor: true } : {}) }));
      expect(W.spellTargets(w.qs, W.fieldsOf(w.subj.layout, w.level), comment, memo, new Set()).map((x) => ({ ...x, ...(x.honor === false ? { honor: undefined } : {}) })).map((x) => JSON.parse(JSON.stringify(x))), `${at} 존칭·오타 대상`).toEqual(ot);
      const tx = w.qs.map((x) => x.content).join(" ") || "가나다", wrong = r() < 0.2 ? "없는글" : tx.slice(w.int(0, Math.max(0, tx.length - 3)), w.int(1, 3) + w.int(0, tx.length));
      if (wrong) {
        const k = W.spellCtx(tx, wrong), e = O.esc;
        expect(k.found ? `${k.more0 ? "…" : ""}${e(k.pre)}<del>${e(wrong)}</del> → <ins>${e("고침")}</ins>${e(k.post)}${k.more1 ? "…" : ""}` : e(wrong), `${at} 앞뒤 글자`).toBe(O.spCtx(tx, wrong, "고침"));
      }
    }
  });
}

/** 업로드용 시트 1~3개: 제목 줄 위치(0~3)·열 순서·별칭·빠진 열·다른 시험 행·표 아래 총평/작성자 행·빈 줄 */
function makeSheets(w: ReturnType<typeof world>): { name: string; grid: string[][] }[] {
  const { r, pick, int } = w;
  const alias: Record<string, string[]> = { no: ["번호", "문항번호"], form: ["형태", "문항형태", "문제 형태"], source: ["출처"], qtype: ["유형"], unit: ["단원"], difficulty: ["난이도"],
    variant: ["변형 유무", "변형유무"], content: ["문항 내용", "세부내용"], note: ["비고", "비고(내부)"], school: ["학교"], semtext: ["학기"], term: ["중간/기말", "구분", "시험"], grade: ["학년"],
    author: ["작성자", "담당자"], comment: ["총평", "코멘트(학부모용)", "시험 특징"] };
  return Array.from({ length: int(1, 3) }, (_, si) => {
    const keys = Object.keys(alias).filter(() => r() < 0.8).sort(() => r() - 0.5);
    const head = keys.map((k) => pick(alias[k]));
    const grid: string[][] = Array.from({ length: int(0, 3) }, () => (r() < 0.5 ? [] : [pick(["시험 분석", "", "메모"])]));
    grid.push(head);
    for (let i = 0; i < int(0, 25); i++) {
      const q = w.q(i), same = r() < 0.8;
      const o: Record<string, string> = { ...q, school: same ? w.school.name : pick(SCHOOLS), semtext: same ? pick([`${w.year % 100}년 ${w.sem}학기`, `${w.year}학년도 ${w.sem}학기`, `${w.sem}학기`]) : `${w.year}년 ${3 - w.sem}학기`,
        term: same ? pick([w.term, `${w.term}고사`]) : (w.term === "중간" ? "기말" : "중간"), grade: same ? String(w.grade) : String((w.grade % 3) + 1), author: pick(["", "김T"]), comment: pick(["", "", "총평 칸"]) };
      grid.push(keys.map((k) => (r() < 0.05 ? "" : ` ${o[k] ?? ""} `)));
    }
    if (r() < 0.4) grid.push([]);
    if (r() < 0.4) grid.push([pick(["총평", "문항 분석 총평", "코멘트:"]), r() < 0.5 ? "아래 총평 글" : ""]);
    if (r() < 0.3) grid.push(["", "둘째 줄 총평"]);
    if (r() < 0.4) grid.push([pick(["작성자", "코멘트 작성자", "담당자"]), pick(["", "박T"])]);
    return { name: `시트${si}`, grid };
  });
}
function csvOf(w: ReturnType<typeof world>, grid: string[][]): string {
  return grid.map((row) => row.map((c) => (w.r() < 0.3 || /[",\n]/.test(c) ? `"${c.replace(/"/g, "\"\"")}"` : c)).join(",")).join(w.r() < 0.5 ? "\n" : "\r\n") + (w.r() < 0.5 ? "\n\n" : "");
}
/** 가져오기 파일 하나: 문항 파일(학교·학기·시험·학년·번호…) 또는 총평 파일(…·총평·작성자), 가끔 구분 못 하는 파일·잘못된 행 */
function importGrid(w: ReturnType<typeof world>): string[][] {
  const { r, pick, int } = w;
  const kind = pick(["q", "q", "c", "x"]);
  const head = kind === "x" ? ["이름", "점수"] : ["학교", "학기", pick(["중간/기말", "구분"]), "학년", ...(kind === "q" ? ["번호", "형태", "출처", "유형", "단원", "난이도", "변형 유무", "문항 내용", "비고"] : ["총평", ...(r() < 0.6 ? ["작성자"] : [])])];
  const grid = [head];
  for (let i = 0; i < int(0, 30); i++) {
    const q = w.q(i);
    const base = [r() < 0.05 ? "" : pick(SCHOOLS), pick(["26년 1학기", "2025학년도 2학기", "1학기", "학기"]), pick(["중간", "기말고사", "중간고사", "모의"]), pick(["1", "2", "3", "4", ""])];
    grid.push(kind === "q" ? [...base, q.no, q.form, q.source, q.qtype, q.unit, q.difficulty, q.variant, q.content, q.note] : kind === "c" ? [...base, pick(["총평 글", ""]), pick(["김T", ""])] : ["가", "90"]);
  }
  return grid;
}
