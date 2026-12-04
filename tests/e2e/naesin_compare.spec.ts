// 5-C 원본 대조(브라우저 없이 Node 에서): 원본 wnaesin '성적 결과' 화면 함수(tests/server/wnaesin/result_original.js — 원본 줄을 그대로 떼어 옴)를
// 대역(가짜 화면·그래프)으로 돌린 결과와 W-HUB 계산 파일·그리기를 무작위 자료로 비교해 차이 0 인지 본다. 화면 시험 묶음에 들어 있어 verify·CI 에서 같이 돈다.
//   ① 통계: 요약 5칸 글자 · 점수 범위 그래프 값 · 학교·학년별 표 · 담당자별 표(원본 rRenderStats)
//   ② 학교별 추이: 회차 이름 · 평균/90점 이상 그래프의 선 이름·값·센터 전체 점선 · 회차별 표(rRenderTSchool)
//   ③ 학생별 추이: 학생 고르기 목록·이름 검색 목록 글자 · 학교 표(회차·점수·색·작은 그래프 좌표·직전 대비 글자·↑↓) · 한 학생 표·그래프 값(rRenderTStudent)
//   ④ 우수자 이미지: 그림 HTML 구조(태그·class·글자)가 원본 rHonorHtml 과 같음(이름 가림·실명·문구 기본값·두 단)
// 자료는 원본 키(학교+이름+번호+입학기준연도)와 W-HUB 키(명부 학생 번호)가 같은 사람을 가리키게 만든다(진학·전학으로 갈리는 '일부러 다름'은 따로 시험).
// 씨앗(seed)은 SEEDS, 건수는 NAESIN_CMP_CASES(기본 씨앗당 150 → 세 씨앗 450 자료 × 네 화면).
// 동점 씨앗(TIE_SEEDS, 검수 L-1): 점수를 동점·반올림 경계 값(84.5·89.5·90.5·99.5·0.5·79.9·80.1·95 등)에서만 뽑고, 한 학생이 같은 점수를 이어 받는 경우
//   ('직전 대비 →')·학교 14곳(8곳 자르기 동률)·학생 1~3명/20~120명 묶음·담당자 글자 정렬(Kim/kim/ㄱ/1반/10반/2반)을 넣는다.
import { expect, test } from "@playwright/test";
import * as O0 from "../server/wnaesin/result_original.js";
import * as W from "../../web/src/shared/core/naesin_calc";
import { honorPaper, statsBody } from "../../web/src/areas/scores/naesin/result_view";
import { ser, tokens } from "./mock_tokens";

// deno-lint-ignore no-explicit-any
const O: any = O0;
// deno-lint-ignore no-explicit-any
type J = any;
const SEEDS = [20261204, 6262, 17];
const TIE_SEEDS = [777, 31337, 4242, 99];
const CASES = Number(process.env.NAESIN_CMP_CASES ?? 150);
function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const SCHOOLS = ["청라중", "가람중", "해송중", "푸른중", "A중", "청라고", "푸른고", "송도고", "가람고", "해송중학교"];
const HAN = "김이박최정강조윤장임한오서신권황안송류홍가나다라마바사아자차카타파하현준서연민지";
const STATUSES = ["", "정상", "정상", "정상", "정상", "미응시", "특강신청", "휴회", "기타"];
const SCHOOLS_T = [...SCHOOLS, "새솔중", "새솔고", "한빛중학교", "한빛고등학교"];
const TIE_SCORES = [84.5, 89.5, 90.5, 99.5, 0.5, 79.9, 80.1, 95, 95, 95, 100, 100, 90, 90, 80, 85, 69.9, 70.1];
const TEACHERS_T = ["", "Kim", "kim", "ㄱ", "1반", "10반", "2반", "김", "김(수학)"];
const TEACHERS = ["", "", "김T", "이T", "박", "김", "김(수학)", "김!", "B반", "a", "(미입력)", "가 나", "김&이"];
const dec = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, n: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" }[n]!));
const strip = (s: string) => dec(s.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

/** 무작위 센터·과목 자료: 학생 6~60명(학교·이름·번호·입학기준연도 고정, 80% 명부·20% 명부 밖), 학년도 2023~2027 회차 일부에 응시 줄.
 *  점수 빈칸·0·100·경계·소수 한 자리, 상태 다섯 가지와 빈칸, 학년이 입학기준연도와 맞지 않는 줄, 한 회차 두 줄(상세 과목), 0줄 자료 */
function make(r: () => number, tie = false) {
  const schools = tie ? SCHOOLS_T : SCHOOLS;
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const tieScore = (fixed: number | null): number | null => (r() < 0.05 ? null : fixed !== null && r() < 0.8 ? fixed : pick(TIE_SCORES));
  const score = (): number | null => { const x = r(); return x < 0.1 ? null : x < 0.25 ? pick([0, 100, 90, 80, 70, 89.9, 99.9, 69.9]) : x < 0.55 ? int(40, 100) : Math.round((60 + r() * 40) * 10) / 10; };
  const name = () => { let n = Array.from({ length: int(1, 4) }, () => pick([...HAN])).join(""); if (r() < 0.04) n = pick(["Kim", "A", "lee"]); return n; };
  const size = tie ? (r() < 0.4 ? int(1, 3) : int(20, 120)) : r() < 0.05 ? 0 : int(6, 60);
  const people = Array.from({ length: size }, (_, i) => {
    const school = pick(schools), lvl = /고(등학교)?$/.test(school) ? "고" : "중";
    return { school, level: lvl, name: r() < 0.08 && i ? "" : name(), no: r() < 0.1 ? int(1, 3) : 0, entry: int(2020, 2026), roster: r() < 0.8, fixed: tie && r() < 0.5 ? pick(TIE_SCORES) : null };
  }).map((p, i) => ({ ...p, name: p.name || `동명${i % 3}` }));
  const ords: [number, number, string][] = [];
  for (let y = 2023; y <= 2027; y++) for (const s of [1, 2]) for (const t of ["중간", "기말"]) if (r() < 0.5) ords.push([y, s, t]);
  const rows: J[] = [];
  for (const [y, s, t] of ords) for (const p of people) {
    if (r() > 0.55) continue;
    let g = y - p.entry;
    if (g < 1 || g > 3) { if (r() < 0.85) continue; g = int(1, 3); }
    const reps = r() < 0.05 ? 2 : 1;
    for (let k = 0; k < reps; k++) rows.push({ year: y, semester: s, term: t, school_name: p.school, level: p.level, grade: g, student_name: p.name, name_no: p.no,
      entry_year: y - g, score: tie ? tieScore(p.fixed) : score(), status: tie && r() < 0.6 ? "정상" : pick(STATUSES), teacher: pick(tie ? TEACHERS_T : TEACHERS), achievement: r() < 0.1 ? pick(["A", "B", "C"]) : "",
      rank_grade: r() < 0.1 ? String(int(1, 9)) : "", memo: r() < 0.08 ? pick(["결석", "재시험 <확인>", "a&b"]) : "" });
  }
  // 원본 줄 순서가 서로 다를 수 있음(동점 학교·사람 순서) — W-HUB 도 같은 배열 순서를 받는다
  for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
  const sid = new Map<string, string | null>();
  const keyO = (x: J) => `${x.school_name}|${x.student_name}|${x.name_no}|${x.entry_year}`;
  for (const p of people) for (let e = 2015; e <= 2030; e++) sid.set(`${p.school}|${p.name}|${p.no}|${e}`, p.roster ? `stu-${p.school}-${p.name}-${p.no}-${e}` : null);
  const toW = (x: J): W.QRow => ({ school_year: x.year, semester: x.semester, period: x.term, school_id: schools.indexOf(x.school_name) + 1, school_name: x.school_name, level: x.level,
    grade: x.grade, student_id: sid.get(keyO(x)) ?? null, name: x.student_name, name_no: x.name_no, score: x.score, status: x.status, teacher_name: x.teacher,
    achievement: x.achievement, rank_grade: x.rank_grade, memo: x.memo });
  return { rows, wrows: rows.map(toW), pick, int, schools };
}
/** 원본 HTML 의 표들: 표마다 tbody 줄 × 칸 글자 */
const tablesOf = (h: string): string[][][] => [...h.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].map((m) => [...m[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((tr) => [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => strip(c[1]))));
const setOf = (x: J): string[] => (x.borderDash?.length ? ["dash"] : []);

let compared = 0, sameDiff = 0;
for (const [seed, tie] of [...SEEDS.map((x) => [x, false] as const), ...TIE_SEEDS.map((x) => [x, true] as const)]) {
  test(`원본 통계·학교별 추이·학생별 추이·우수자와 차이 0 (${tie ? "동점 " : ""}씨앗 ${seed}, ${CASES}건)`, async () => {
    const r = rng(seed);
    for (let n = 0; n < CASES; n++) {
      const { rows, wrows, pick, int, schools } = make(r, tie);
      const at = `씨앗 ${seed} ${n}`;
      const Y = pick([2024, 2025, 2026, 2027]), sem = int(1, 2), term = pick(["중간", "기말"]);
      const lvl = pick(["", "", "중", "고"]), grade = pick([0, 0, 1, 2, 3]);
      const sname = r() < 0.5 ? "" : pick(schools.filter((s) => !lvl || (lvl === "고") === /고(등학교)?$/.test(s)));
      const sid = sname ? schools.indexOf(sname) + 1 : 0;
      Object.assign(O.S, { year: Y, subject: "수학", role: "owner" });
      Object.assign(O.R, { sem, term, school: sname, level: lvl, grade, person: null, allKey: "", allRows: null });
      O.NAME.rn = pick(["청라센터", "와이즈만 영재교육 청라센터", "A&B 학원"]);
      const yRows = rows.filter((x) => x.year === Y), yW = wrows.filter((x) => x.school_year === Y);
      const f = { sem, period: term, school: sid, grade, level: lvl };

      // ① 통계
      O.OUT.charts = []; O.R.yearRows = yRows; O.rRenderStats();
      const h = O.OUT.html.rSt as string, v = W.statsView(yW, f);
      expect([...h.matchAll(/<div class="rkpi"><b>(.*?)<\/b><span>(.*?)<\/span><\/div>/g)].map((m) => [dec(m[1]), dec(m[2])]), `${at} 요약`).toEqual(v.kpi);
      const tb = tablesOf(h);
      expect(tb[0], `${at} 학교·학년별`).toEqual(v.bySchool.length ? v.bySchool : [["기록이 없습니다"]]);
      expect(tb[1], `${at} 담당자별`).toEqual(v.byTeacher);
      if (Number(v.kpi[0][0])) expect(O.OUT.charts[0].data.datasets[0].data, `${at} 점수 범위`).toEqual(v.bands.map((b) => b[1]));
      else expect(O.OUT.charts.length).toBe(0);
      const sb = ser(statsBody(v, "수학", "", true));
      for (const [b, s] of v.kpi) { expect(sb).toContain(`>${ser(b)}<`); expect(sb).toContain(ser(s)); }

      // ② 학교별 추이
      O.OUT.charts = []; O.DATA.all = rows; O.R.allKey = ""; await O.rRenderTSchool();
      const t = W.schoolTrend(wrows, { school: sid, schoolName: sname, grade, level: lvl });
      if (!t.labels.length) { expect(O.OUT.charts.length, `${at} 추이 없음`).toBe(0); expect(O.OUT.html.rTs).toContain("기록이 없습니다"); }
      else {
        const [c1, c2] = O.OUT.charts;
        expect(c1.data.labels, `${at} 회차`).toEqual(t.labels);
        expect(c1.data.datasets.map((d: J) => [d.label, d.data, setOf(d)]), `${at} 평균 선`).toEqual(t.avg.map((s) => [s.label, s.data, s.center ? ["dash"] : []]));
        expect(c2.data.datasets.map((d: J) => [d.label, d.data]), `${at} 90점 이상 선`).toEqual(t.p90.map((s) => [s.label, s.data]));
        expect(tablesOf(O.OUT.html.rTs)[0], `${at} 회차별 표`).toEqual(t.table);
      }

      // ③ 학생별 추이 — 학교 표
      O.OUT.charts = []; O.R.allKey = ""; O.R.person = null; await O.rRenderTStudent();
      let hp = O.OUT.html.rTp as string;
      const people = W.peopleOf(wrows, Y), inSchool = W.inSchoolOf(people, sid, grade), list = inSchool.length ? inSchool : people;
      const opts = [...hp.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)];
      expect(opts.map((m) => dec(m[2])), `${at} 학생 고르기`).toEqual([`학생 선택 (${list.length}명)`, ...list.map((p) => `${p.name} (${p.school} ${W.gradeTxt(p)})`)]);
      expect([...hp.split("<datalist")[1].split("</datalist>")[0].matchAll(/<option value="([^"]*)">/g)].map((m) => dec(m[1])), `${at} 이름 검색 목록`).toEqual(people.map((p) => `${p.name} · ${p.school} ${W.gradeTxt(p)}`));
      if (sname) {
        const st = W.schoolTable(wrows, inSchool, sid);
        const ths = [...hp.matchAll(/<th>([^<]*)<\/th>/g)].map((m) => m[1]);
        expect(ths, `${at} 학교 표 머리`).toEqual(["이름", "학년", ...st.labels, "추이", "직전 대비"]);
        const trs = [...hp.split("<tbody>")[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
        expect(trs.length).toBe(st.lines.length);
        trs.forEach((tr, i) => {
          const L = st.lines[i], tds = [...tr.matchAll(/<td( class="([^"]*)")?>([\s\S]*?)<\/td>/g)];
          expect(strip(tds[0][3]), `${at} 이름 ${i}`).toBe(L.name);
          expect(strip(tds[1][3])).toBe(L.grade);
          expect(tds.slice(2, 2 + L.cells.length).map((c) => [strip(c[3]), c[2] ?? ""]), `${at} 점수 ${i}`).toEqual(L.cells.map((c) => [c.text, c.tone === "full" ? "sc100" : c.tone === "p90" ? "sc90" : ""]));
          expect(tds[2 + L.cells.length][3].match(/points="([^"]*)"/)?.[1] ?? "", `${at} 작은 그래프 ${i}`).toBe(L.spark);
          const d = tds[3 + L.cells.length];
          if (L.diff.text === "→") sameDiff++;
          expect([strip(d[3]), d[2] ?? ""], `${at} 직전 대비 ${i}`).toEqual([L.diff.text, L.diff.dir > 0 ? "up" : L.diff.dir < 0 ? "dn" : ""]);
        });
      }
      // ③ 학생별 추이 — 한 학생(원본 사람 목록과 순서가 같으므로 같은 자리의 사람)
      const oPeople = opts.length ? [...hp.split("<datalist")[1].split("</datalist>")[0].matchAll(/<option value="([^"]*)">/g)] : [];
      expect(oPeople.length).toBe(people.length);
      if (people.length) {
        const i = int(0, people.length - 1);
        const oKey = [...new Map(rows.map((x) => [O.pKey(x), x])).keys()][i];
        O.OUT.charts = []; O.R.person = oKey; await O.rRenderTStudent(); hp = O.OUT.html.rTp;
        const pv = W.personView(wrows, people[i].key);
        const body = hp.split("<tbody>").pop()!;
        const trs = [...body.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td( class="([^"]*)")?>([\s\S]*?)<\/td>/g)]);
        expect(trs.map((tds) => tds.map((c) => strip(c[3]))), `${at} 한 학생 표`).toEqual(pv.cells);
        expect(trs.map((tds) => tds[2][2] ?? ""), `${at} 한 학생 점수 색`).toEqual(pv.tones.map((x) => (x === "full" ? "sc100" : x === "p90" ? "sc90" : "")));
        const ch = O.OUT.charts[0];
        expect([ch.data.labels, ch.data.datasets[0].data, ch.data.datasets[1].data, ch.data.datasets[1].label], `${at} 한 학생 그래프`).toEqual([pv.labels, pv.score, pv.avg, "같은 학교·학년 평균"]);
      }

      // ④ 우수자 이미지(그림 HTML 구조·글자)
      const cut = pick([90, 100]), on = { 중1: r() < 0.85, 중2: r() < 0.85, 중3: r() < 0.85, 고등: r() < 0.85 };
      const tx = { t1: r() < 0.3 ? "맨 위 <글>" : "", t2a: r() < 0.3 ? "가운데" : "", t2b: r() < 0.3 ? "우수&상" : "", t3: r() < 0.3 ? "리본" : "" };
      Object.assign(O.HO, { cut, groups: on, ...tx });
      for (const real of [false, true]) {
        const want = tokens(O.rHonorHtml("dark", real));
        const hv = W.honorView(yW, sem, term, cut, on, real);
        const got = tokens(ser(honorPaper("dark", W.honorTexts(O.NAME.rn, Y, sem, term, tx), O.NAME.rn, hv.groups, hv.cols, "WREATH"))).map((x) => (x === "<div.cols.one" ? "<div.cols" : x === "<span.s2" ? "<span" : x)); // 한 단 class·긴 학교 이름 작은 글자(일부러 다름 #9)
        expect(got, `${at} 우수자 ${real ? "실명" : "가림"}`).toEqual(want);
      }
      compared++;
    }
  });
}

test("대조 건수", () => { console.log(`[내신 결과 대조] 씨앗 ${SEEDS.join(",")} · 동점 씨앗 ${TIE_SEEDS.join(",")} · 자료 ${compared}건 × 네 화면 · 차이 0 · 직전 대비 → ${sameDiff}칸`); expect(compared).toBe((SEEDS.length + TIE_SEEDS.length) * CASES); expect(sameDiff).toBeGreaterThan(50); });

test("일부러 다름: 명부 학생 번호로 이음 — 중3 → 고1 진학·전학한 학생도 한 사람(원본은 학교+이름+번호+입학기준연도라 두 사람)", () => {
  const base = { semester: 1, period: "중간", status: "정상", teacher_name: "", achievement: "", rank_grade: "", memo: "", name: "가나", name_no: 0 };
  const rows: W.QRow[] = [
    { ...base, school_year: 2025, school_id: 1, school_name: "청라중", level: "중", grade: 3, student_id: "s1", score: 90 },
    { ...base, school_year: 2026, school_id: 2, school_name: "청라고", level: "고", grade: 1, student_id: "s1", score: 80 },
  ];
  const p = W.peopleOf(rows, 2026);
  expect(p.length).toBe(1);
  expect([p[0].school, W.gradeTxt(p[0])]).toEqual(["청라고", "1학년"]); // 마지막 줄의 학교·학년
  expect(W.personView(rows, p[0].key).score).toEqual([90, 80]);
  // 명부 밖 보존용 줄은 원본처럼 학교+이름+번호+입학기준연도
  const keep = rows.map((x) => ({ ...x, student_id: null }));
  expect(W.peopleOf(keep, 2026).length).toBe(2);
  const orig = keep.map((x) => ({ school_name: x.school_name, student_name: x.name, name_no: x.name_no, entry_year: x.school_year - x.grade }));
  expect(new Set(orig.map(O.pKey)).size).toBe(2);
});
