// 품질 A3 — 개발 때 만든 대조(naesin_compare·paper_compare·naesin_calc_test)와 따로 만든 자료로 원본 wnaesin 과 다시 견준다(브라우저 없이 Node).
// 개발 때 자료와 다른 점: ① 실제 센터 규모(학교 6~14곳·학생 30~250명·4개 학년도 회차 거의 전부) ② 점수가 한쪽에 몰리거나(80~100)
//   같은 점수가 아주 많거나(100·95·90·85.5·79.5) 거의 모두 미응시인 시험 ③ 같은 이름이 많은 이름 묶음(2~3글자, 글자 6개) ④ 줄 순서를
//   무작위로 섞지 않고 서버(naesinQuery)가 주는 순서(회차 → 학교 → 학년 → 이름 → 번호)로 ⑤ 응시자가 0명인 학교·학년 고르기.
// 견주는 것(차이 0):
//   ① 통계(요약 5칸·점수 범위·학교·학년별·담당자별) ② 학교별 추이(그래프 선·값·회차별 표) ③ 학생별 추이(학생 목록·학교 표·한 학생 표·그래프)
//   ④ 우수자 이미지(그림 태그·글자, 이름 가림·실명) ⑤ 출제 통계 그래프 6개(값·순서·상위 9 + 기타·막대 15)
//   ⑥ 성적 입력 아래 요약(입력·응시·만점·90점 이상 — 원본 줄을 이번에 처음 떼어 옴. 평균은 '일부러 다름' C-05: 원본 toFixed 와 W-HUB f1 가
//      다른 경우만 따로 세고, 그 경우가 모두 반올림 방식 차이(0.1)인지 본다)
//   ⑦ 존칭·오타 고침 적용(원본 L1315~L1316, 이번에 처음) ⑧ 리포트·우수자 파일 이름(원본 L1735·L1742·L2809·L2820, 이번에 처음)
// 씨앗 A3_SEEDS 고정(같은 씨앗 = 같은 자료), 건수 A3_CASES(기본 씨앗당 40).
import { expect, test } from "@playwright/test";
import * as R0 from "../server/wnaesin/result_original.js";
import * as P0 from "../server/wnaesin/paper_original.js";
import * as A0 from "../server/wnaesin/a3_original.js";
import * as W from "../../web/src/shared/core/naesin_calc";
import * as PW from "../../web/src/shared/core/paper_calc";
import { honorPaper } from "../../web/src/areas/scores/naesin/result_view";
import { safeName } from "../../web/src/shared/core/pdf";
import { ser, tokens } from "./mock_tokens";

// deno-lint-ignore no-explicit-any
type J = any;
const O: J = R0, P: J = P0, A: J = A0;
const SEEDS = [7001, 424242, 20261212];
const CASES = Number(process.env.A3_CASES ?? 40);
function rng(seed: number) { // xorshift32 — 개발 때 대조(mulberry32)와 다른 생성기
  let x = (seed >>> 0) || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}
const POOL = ["새솔중", "한빛중", "가온중", "나래중", "바른중", "다온고", "한결고", "누리중", "새빛고", "하람중", "미르고", "온누리중학교", "푸름고등학교", "은빛중"];
const SYL = "가나다라마바";
const TEACH = ["", "", "가T", "나T", "Lee", "lee", "다 T", "(미입력)", "가T(수학)"];
const dec = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, n: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" }[n]!));
const strip = (s: string) => dec(s.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const tablesOf = (h: string): string[][][] => [...h.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].map((m) => [...m[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((tr) => [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => strip(c[1]))));

function world(r: () => number) {
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const schools = POOL.slice().sort(() => r() - 0.5).slice(0, int(6, 14));
  const lvOf = (s: string) => (/고(등학교)?$/.test(s) ? "고" : "중");
  const people = Array.from({ length: int(30, 250) }, () => ({
    school: pick(schools), name: Array.from({ length: int(2, 3) }, () => pick([...SYL])).join(""), no: r() < 0.12 ? int(1, 3) : 0, entry: int(2021, 2026), roster: r() < 0.85,
  }));
  // 같은 학교·이름·번호·입학기준연도면 한 사람(원본 키). 명부 여부도 그 사람마다 하나로 — 명부 학생과 명부 밖 줄이 같은 키인 경우는
  // W-HUB 가 일부러 두 사람으로 보는 곳(53번 17절, naesin_compare '일부러 다름' 시험)이라 이 대조에서는 만들지 않는다.
  const roster = new Map<string, boolean>();
  for (const p of people) { const k = `${p.school}|${p.name}|${p.no}|${p.entry}`; if (!roster.has(k)) roster.set(k, p.roster); p.roster = roster.get(k)!; }
  const rows: J[] = [];
  for (let y = 2023; y <= 2026; y++) for (const s of [1, 2]) for (const t of ["중간", "기말"]) {
    if (r() < 0.2) continue;
    const mode = pick(["high", "high", "ties", "sparse", "wide"]);
    const sc = (): number | null => {
      if (mode === "sparse" && r() < 0.85) return null;
      if (mode === "ties") return pick([100, 100, 95, 90, 90, 85.5, 79.5, 0]);
      if (mode === "high") return Math.min(100, Math.round((80 + r() * 21) * 10) / 10);
      return r() < 0.08 ? null : Math.round(r() * 1000) / 10;
    };
    for (const p of people) {
      const g = y - p.entry;
      if (g < 1 || g > 3 || r() < 0.15) continue;
      rows.push({ year: y, semester: s, term: t, school_name: p.school, level: lvOf(p.school), grade: g, student_name: p.name, name_no: p.no, entry_year: y - g,
        score: sc(), status: mode === "sparse" && r() < 0.5 ? "미응시" : pick(["", "", "정상", "정상", "정상", "미응시", "특강신청", "휴회", "기타"]), teacher: pick(TEACH),
        achievement: r() < 0.05 ? pick(["A", "B"]) : "", rank_grade: r() < 0.05 ? String(int(1, 9)) : "", memo: r() < 0.04 ? "가상 비고" : "", roster: p.roster });
    }
  }
  // 서버 순서: 회차 → 학교(목록 순서) → 학년 → 이름 → 번호
  const ord = (x: J) => W.examOrder(x.year, x.semester, x.term);
  rows.sort((a, b) => ord(a) - ord(b) || schools.indexOf(a.school_name) - schools.indexOf(b.school_name) || a.grade - b.grade || a.student_name.localeCompare(b.student_name) || a.name_no - b.name_no);
  const toW = (x: J): W.QRow => ({ school_year: x.year, semester: x.semester, period: x.term, school_id: schools.indexOf(x.school_name) + 1, school_name: x.school_name, level: x.level, grade: x.grade,
    student_id: x.roster ? `s-${x.school_name}-${x.student_name}-${x.name_no}-${x.entry_year}` : null, name: x.student_name, name_no: x.name_no, score: x.score, status: x.status,
    teacher_name: x.teacher, achievement: x.achievement, rank_grade: x.rank_grade, memo: x.memo });
  return { rows, wrows: rows.map(toW), schools, pick, int, lvOf };
}

let compared = 0, avgDiff = 0, avgSame = 0, fixes = 0, names = 0, charts = 0;
for (const seed of SEEDS) {
  test(`A3 따로 만든 자료: 통계·추이·우수자·출제 통계·입력 요약·고침 적용·파일 이름이 원본과 차이 0 (씨앗 ${seed}, ${CASES}건)`, async () => {
    const r = rng(seed);
    for (let n = 0; n < CASES; n++) {
      const { rows, wrows, schools, pick, int, lvOf } = world(r);
      const at = `씨앗 ${seed} #${n}`;
      for (let k = 0; k < 3; k++) {
        const Y = pick([2023, 2024, 2025, 2026]), sem = int(1, 2), term = pick(["중간", "기말"]);
        const lvl = pick(["", "", "중", "고"]), grade = pick([0, 0, 1, 2, 3]);
        const cand = schools.filter((s) => !lvl || lvOf(s) === lvl);
        const sname = r() < 0.4 || !cand.length ? "" : pick(cand), sid = sname ? schools.indexOf(sname) + 1 : 0;
        Object.assign(O.S, { year: Y, subject: "수학", role: "owner" });
        Object.assign(O.R, { sem, term, school: sname, level: lvl, grade, person: null, allKey: "", allRows: null });
        O.NAME.rn = "가상 센터";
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
        // ② 학교별 추이
        O.OUT.charts = []; O.DATA.all = rows; O.R.allKey = ""; await O.rRenderTSchool();
        const t = W.schoolTrend(wrows, { school: sid, schoolName: sname, grade, level: lvl });
        if (t.labels.length) {
          const [c1, c2] = O.OUT.charts;
          expect(c1.data.labels, `${at} 회차`).toEqual(t.labels);
          expect(c1.data.datasets.map((d: J) => [d.label, d.data, d.borderDash?.length ? 1 : 0]), `${at} 평균 선`).toEqual(t.avg.map((s) => [s.label, s.data, s.center ? 1 : 0]));
          expect(c2.data.datasets.map((d: J) => [d.label, d.data]), `${at} 90점 이상 선`).toEqual(t.p90.map((s) => [s.label, s.data]));
          expect(tablesOf(O.OUT.html.rTs)[0], `${at} 회차별 표`).toEqual(t.table);
        } else expect(O.OUT.charts.length).toBe(0);
        // ③ 학생별 추이
        O.OUT.charts = []; O.R.allKey = ""; O.R.person = null; await O.rRenderTStudent();
        let hp = O.OUT.html.rTp as string;
        const people = W.peopleOf(wrows, Y), inSchool = W.inSchoolOf(people, sid, grade), list = inSchool.length ? inSchool : people;
        const opts = [...hp.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)];
        expect(opts.map((m) => dec(m[2])), `${at} 학생 고르기`).toEqual([`학생 선택 (${list.length}명)`, ...list.map((p) => `${p.name} (${p.school} ${W.gradeTxt(p)})`)]);
        if (sname) {
          const st = W.schoolTable(wrows, inSchool, sid);
          const trs = [...hp.split("<tbody>")[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td( class="([^"]*)")?>([\s\S]*?)<\/td>/g)]);
          expect(trs.map((tds) => tds.map((c) => strip(c[3]))), `${at} 학교 표 글자`).toEqual(st.lines.map((L) => [L.name, L.grade, ...L.cells.map((c) => c.text), "", L.diff.text]));
          expect(trs.map((tds) => tds.slice(2, -2).map((c) => c[2] ?? "")), `${at} 학교 표 색`).toEqual(st.lines.map((L) => L.cells.map((c) => (c.tone === "full" ? "sc100" : c.tone === "p90" ? "sc90" : ""))));
          expect(trs.map((tds) => tds.at(-2)![3].match(/points="([^"]*)"/)?.[1] ?? ""), `${at} 작은 그래프`).toEqual(st.lines.map((L) => L.spark));
        }
        if (people.length) {
          const i = int(0, people.length - 1);
          const oKey = [...new Map(rows.map((x) => [O.pKey(x), x])).keys()][i];
          O.OUT.charts = []; O.R.person = oKey; await O.rRenderTStudent(); hp = O.OUT.html.rTp;
          const pv = W.personView(wrows, people[i].key);
          const trs = [...hp.split("<tbody>").pop()!.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td( class="([^"]*)")?>([\s\S]*?)<\/td>/g)]);
          expect(trs.map((tds) => tds.map((c) => strip(c[3]))), `${at} 한 학생 표`).toEqual(pv.cells);
          const ch = O.OUT.charts[0];
          expect([ch.data.labels, ch.data.datasets[0].data, ch.data.datasets[1].data], `${at} 한 학생 그래프`).toEqual([pv.labels, pv.score, pv.avg]);
        }
        // ④ 우수자 이미지
        const cut = pick([90, 100]), on = { 중1: r() < 0.9, 중2: r() < 0.9, 중3: r() < 0.9, 고등: r() < 0.9 };
        Object.assign(O.HO, { cut, groups: on, t1: "", t2a: "", t2b: "", t3: "" });
        for (const real of [false, true]) {
          const th = pick(["dark", "light"] as const); // 흰 배경·검은 배경 둘 다 원본·W-HUB 에 같은 값으로
          const want = tokens(O.rHonorHtml(th, real));
          const hv = W.honorView(yW, sem, term, cut, on, real);
          const got = tokens(ser(honorPaper(th, W.honorTexts(O.NAME.rn, Y, sem, term, { t1: "", t2a: "", t2b: "", t3: "" }), O.NAME.rn, hv.groups, hv.cols, "WREATH")))
            .map((x) => (x === "<div.cols.one" ? "<div.cols" : x === "<span.s2" ? "<span" : x)); // 한 단 class·긴 학교 이름 작은 글자(일부러 다름 #9, naesin_compare 와 같음)
          expect(got, `${at} 우수자 ${real ? "실명" : "가림"}`).toEqual(want);
        }
        // ⑥ 성적 입력 아래 요약: 그 시험·학교·학년의 줄(저장된 줄) + 아직 저장 안 된 새 줄(원본은 id 없는 줄을 셈에서 뺌, W-HUB 는 새 줄을 따로 둠)
        const vis = W.qFilter(yW, f);
        const news = Array.from({ length: int(0, 3) }, () => ({ id: 0, f: { score: String(int(0, 100)), status: "" } }));
        const oSum = A.inputSum([...vis.map((x, j) => ({ id: j + 1, f: { score: x.score === null ? "" : String(x.score), status: x.status } })), ...news]) as string;
        const nums = [...oSum.matchAll(/<b>([^<]*)<\/b>/g)].map((m) => m[1]);
        const st = W.stat(vis);
        expect([nums[0], nums[1], nums[3], nums[4]], `${at} 입력 요약`).toEqual([`${st.all}`, `${st.n}`, `${st.full}`, `${st.p90}`]);
        const mine = st.n ? W.f1(st.avg) : "-";
        if (nums[2] === mine || (nums[2] === "-" && mine === "-") || Number(nums[2]) === Number(mine)) avgSame++;
        else { // 일부러 다름 C-05: 원본 (합÷n).toFixed(1) 과 W-HUB round(평균×10)÷10 의 반올림 차이만 허용
          avgDiff++;
          expect(nums[2], `${at} 원본 평균`).toBe(st.avg!.toFixed(1));
          expect(Math.abs(Number(nums[2]) - Number(mine)), `${at} 평균 차이`).toBeCloseTo(0.1, 6);
          // 0.1 차이는 평균의 소수 둘째 자리가 정확히 5(.x5 경계)일 때만 — 그 밖의 0.1 차이는 반올림 방식 차이가 아니므로 실패
          expect(Math.abs(((st.avg! * 10) % 1) - 0.5), `${at} .x5 경계(평균 ${st.avg})`).toBeLessThan(1e-9);
        }
      }
      // ⑤ 출제 통계 그래프(문항이 많고 값이 많이 겹치거나 아주 여러 가지)
      const lv = pick(["중", "고"]), lay = pick(["basic", "english"]);
      const many = Array.from({ length: int(0, 40) }, (_, i) => `값${i}`);
      const qs = Array.from({ length: int(0, 400) }, (_, i) => Object.fromEntries(PW.QF.map((fl) => [fl, fl === "no" ? String(i + 1) : r() < 0.1 ? "" : r() < 0.5 && many.length ? pick(many) : pick(["상", "중", "하", "유", "무", "객관식", "특상"])])));
      const rs = PW.statsOf(int(0, 9), qs);
      const order = ["특상", "상", "중", "하", "유", "무"].filter(() => r() < 0.7);
      Object.assign(P.S, { region: "가상", subject: "과목", level: lv, codes: order.flatMap((nm, i) => [{ kind: "difficulty", subject: "과목", level: lv, name: nm, sort: i, region: "가상" }, { kind: "variant", subject: "과목", level: lv, name: nm, sort: i, region: "가상" }]),
        subjects: [{ name: "과목", layout: lay, region: "가상", active: true }] });
      Object.assign(P.OUT, { stats: rs, charts: [] });
      P.OUT.el = { stLevel: { value: lv }, stSchool: { value: "" }, stGrade: { value: "" }, stSem: { value: "" }, stTerm: { value: "" } };
      await P.loadStats();
      const mc = PW.statsCharts(rs, lay, lv, (kd) => (kd === "difficulty" || kd === "variant" ? order : []));
      expect(P.OUT.charts.map((x: J) => [x.type, x.data, x.total]), `${at} 출제 통계 그래프`).toEqual(rs.total ? mc.map((x) => [x.t, x.data, rs.total]) : []);
      charts += mc.length;
      // ⑦ 고침 적용
      for (let k = 0; k < 8; k++) {
        const text = Array.from({ length: int(0, 12) }, () => pick(["가", "나", "다", " ", "입니다", "했읍니다", "ab", "."])).join("");
        const wrong = r() < 0.2 ? "없는말" : text.slice(int(0, Math.max(0, text.length - 1)), int(0, text.length)) || "가";
        const right = pick(["", "고침", "했습니다", "가"]);
        expect(PW.applyFix(text, wrong, right), `${at} 고침 '${text}' '${wrong}'`).toBe(A.spApply(text, { wrong, right }));
        fixes++;
      }
      // ⑧ 파일 이름(리포트 PNG·PDF: 원본 이름 = W-HUB 이름 바탕 + 확장자. W-HUB 는 끝에 _흰배경/_검은배경을 더 붙임 — 일부러 다름 #9)
      const S2 = { year: int(2022, 2030), grade: int(1, 3), sem: int(1, 2), term: pick(["중간", "기말"]), subject: pick(["수학", "영어", "과학 A"]) };
      const sc = r() < 0.1 ? null : { name: pick([...POOL, "가/나:중", "A*B|중"]) };
      const base = PW.reportFileBase(S2.year, sc?.name ?? "", S2.grade, S2.sem, S2.term, S2.subject);
      expect(`${base}.png`, `${at} 리포트 PNG 이름`).toBe(A.reportPngName(S2, sc));
      expect(`${base}.pdf`, `${at} 리포트 PDF 이름`).toBe(A.reportPdfName(S2, sc));
      // 우수자 이미지: 바탕 이름은 honor.ts L81 이 원본 L2809 와 같은 글자(코드 확인) — 여기서는 못 쓰는 글자 바꾸기·끝 글자(shared/core/pdf safeName)를 원본 L2820 과 견줌
      for (const label of ["흰배경", "검은배경"]) {
        const hb = `${S2.year}학년도_${S2.sem}학기_${S2.term}_내신우수_${S2.subject}${sc?.name ?? ""}`;
        expect(safeName(`${hb}_${label}.png`), `${at} 우수자 이름`).toBe(A.honorName({ year: S2.year, subject: `${S2.subject}${sc?.name ?? ""}` }, { sem: S2.sem, term: S2.term }, label));
      }
      names++;
      compared++;
    }
  });
}

test("A3 대조 건수", () => {
  console.log(`[A3 따로 만든 대조] 씨앗 ${SEEDS.join(",")} · 자료 ${compared}건(자료마다 시험·조건 3가지) · 차이 0 · 입력 요약 평균 같음 ${avgSame} / 반올림 방식만 다름(C-05) ${avgDiff} · 고침 적용 ${fixes} · 출제 통계 그래프 ${charts} · 파일 이름 ${names}`);
  expect(compared).toBe(SEEDS.length * CASES);
});
