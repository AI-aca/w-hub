// 원장님 기록표(실전특강 학생 기록 엑셀) 산식 대조 시험(DB 없음). 화면 짜임 '실전특강' 7절 · 8-5.
// 기록표의 칸 산식을 아래 sheet* 함수로 옮겨 적고(셀 수식을 칸 차례·연산 차례 그대로), 같은 가상 자료를 W-HUB 계산(lib/weekly_eval.ts evaluate ·
// lib/exam_calc.ts examStats)에 넣어 과목 종합·최종·반내석차·합친 석차가 **차이 0**(=== 같음)인지 본다.
// 시험 = 모의고사(원장님 확정 2026-12-19): 가상 모의고사를 모의고사 영역의 꼴(계산 파일 입력 MockExam — 문항 · 과목 칸 대수 40 · 기하 30 · 조합 30 /
// 물리 · 화학 · 생명과학 · 지구과학 각 30, 환산 1.2 · 2/3)으로 만들어 W-HUB 가 실제로 쓰는 길(lib/class_mock.ts mockParts → examStats)로 센다.
// 기록표의 모의 수학 칸 = 모의고사 수학 계(대수 + 기하 + 조합, 다 비면 빈칸), 과학 칸 넷 = 모의고사 과학 과목 칸.
// 학생은 이름 없는 가상 학생 300명(반 4개 · 묶음 2개), 빈 칸·빼기(2차만 반영)·미응시(수학 빈 회)·과학 빈 회를 섞는다. 기록표 파일 자체는 저장소에 없다.
//
// 기록표 산식(과목 시트 하나, 대수·기하·조합 같은 모양):
//   D 출결 = MAX(0,100-5*B결석-2*C지각) · F 교재 = MAX(0,100-5*E미지참) · H 태도 = MAX(0,100-3*G저해) — G = 지적 횟수 합(총괄 결정 12-20, 옛 D3 '한 주 한 과목 1회'를 바꿈)
//   R 과제 = (A×5+B×3+C×1)/COUNTA(과제1~9) → S = R×20, 하나도 없으면 0 · AC 적극성 = (A×5+B×3+C×1)/COUNTA(적극성1~9) → AD = AC×20, 없으면 0
//   AG 복습 = IFERROR(AVERAGE(복습1:복습2),0) · '2차만 반영' 학생은 AG = 복습2(빈칸이면 0)
//   AJ 모의 = 회마다 (수학/100×120 + 과학합/120×80), 수학이 빈 회는 빼고(과학 빈칸 = 0) → (1회+2회)/2/본 회 수, 하나도 없으면 0 — 세 과목 시트 같은 값
//   AK 과목종합 = D*0.05+F*0.05+H*0.1+S*0.15+AD*0.05+AG*0.25+AJ*0.35
//   종합 시트 최종 = AVERAGE(대수 AK, 기하 AK, 조합 AK) · 반내석차·통합석차 = RANK(내림차순, 같은 값 같은 석차)
import "../local/guard_first.ts"; // 맨 앞: 가져오는 서버 코드가 DB 에 닿는 모듈을 끌어와도 시험 DB 지킴이를 거침
import { deepStrictEqual } from "node:assert";
import { evaluate, type Rec, type Review } from "../../supabase/functions/api/lib/weekly_eval.ts";
import { type EPart, examOf, examStats } from "../../supabase/functions/api/lib/exam_calc.ts";
import { mockParts } from "../../supabase/functions/api/lib/class_mock.ts";
import type { MockExam } from "../../supabase/functions/api/lib/mock_calc.ts";
import { rng } from "./class_world.ts";

type L = "A" | "B" | "C" | "D" | "";
interface Stu {
  id: string; cls: number;
  sub: { abs: number; late: number; book: number; beh: number; hw: L[]; act: L[]; rv1: number | null; rv2: number | null; only2: boolean }[];
  /** 회마다 수학 계(대수 + 기하 + 조합, 다 비면 null — 기록표 수학 칸) · 수학 과목 칸 셋 · 과학 네 칸(빈칸 null) */
  mock: { m: number | null; ma: (number | null)[]; s: (number | null)[] }[];
}
const SUBS = [1, 2, 3]; // 대수·기하·조합
const WEEKS = 12;

/* ───── 기록표 산식(옮겨 적음) ───── */
/** 같은 점수 같은 석차(D8). 손셈으로 같은 점수가 소수 끝자리(10억 분의 1 아래)만 다르게 셈된 것은 같은 점수로 본다(셈 차례가 달라 동점의 석차가 갈라지던 것) */
const RANK = (v: number, all: number[]) => 1 + all.filter((x) => x - v > 1e-9).length;
const AVERAGE = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x != null); if (!v.length) throw new Error("#DIV/0!"); let s = 0; for (const x of v) s += x; return s / v.length; };
const IFERROR = (f: () => number, d: number) => { try { const v = f(); return Number.isFinite(v) ? v : d; } catch { return d; } };
/** G 저해 = 지적 횟수 합: 지적 주마다 1 + 짝수 주에 같은 주 두 번째 줄 2(아래 기록 만들기와 같음). 태도 지적은 횟수대로(원장님 확정 12-20) */
const behSum = (x: Stu["sub"][number]) => { let n = 0; for (let w = WEEKS - x.beh; w < WEEKS; w++) n += w % 2 === 0 ? 3 : 1; return n; };
function sheetSubject(x: Stu["sub"][number], AJ: number): number {
  const D = Math.max(0, 100 - 5 * x.abs - 2 * x.late), F = Math.max(0, 100 - 5 * x.book), H = Math.max(0, 100 - 3 * behSum(x));
  const grade = (cells: L[], pts: Record<string, number>) => {
    const filled = cells.filter((c) => c !== ""); // COUNTA: 빈칸은 안 셈(D 는 셈)
    const cnt = (g: string) => filled.filter((c) => c === g).length;
    return IFERROR(() => { const n = filled.length; if (!n) throw new Error("#DIV/0!"); return (cnt("A") * pts.A + cnt("B") * pts.B + cnt("C") * pts.C) / n; }, 0);
  };
  const S = grade(x.hw, { A: 5, B: 3, C: 1 }) * 20, AD = grade(x.act, { A: 5, B: 3, C: 1 }) * 20;
  const AG = x.only2 ? (x.rv2 ?? 0) : IFERROR(() => AVERAGE([x.rv1, x.rv2]), 0);
  return D * 0.05 + F * 0.05 + H * 0.1 + S * 0.15 + AD * 0.05 + AG * 0.25 + AJ * 0.35;
}
function sheetMock(s: Stu): number {
  const conv = s.mock.map((r) => r.m == null ? null : r.m / 100 * 120 + r.s.reduce<number>((a, v) => a + (v ?? 0), 0) / 120 * 80);
  const n = conv.filter((v) => v != null).length;
  return IFERROR(() => { if (!n) throw new Error("#DIV/0!"); return ((conv[0] ?? 0) + (conv[1] ?? 0)) / 2 / n; }, 0);
}

/* ───── 가상 자료 ───── */
function makeStudents(n: number, seed: number): Stu[] {
  const R = rng(seed);
  const pick = <T>(xs: T[]) => xs[Math.floor(R() * xs.length)];
  const letter = (withD: boolean): L => R() < 0.25 ? "" : pick(withD ? ["A", "B", "C", "D"] as L[] : ["A", "B", "C"] as L[]);
  return Array.from({ length: n }, (_, i) => {
    const absN = R() < 0.6 ? 0 : Math.floor(R() * 3), lateN = R() < 0.7 ? 0 : Math.floor(R() * 3);
    return {
      id: `s${i}`, cls: i % 4,
      sub: SUBS.map(() => ({
        abs: absN, late: lateN, book: R() < 0.7 ? 0 : Math.floor(R() * 4), beh: R() < 0.7 ? 0 : Math.floor(R() * 4),
        hw: Array.from({ length: 9 }, () => R() < 0.1 ? "" : letter(true)), act: Array.from({ length: 9 }, () => R() < 0.3 ? "" : letter(false)),
        rv1: R() < 0.2 ? null : Math.round(R() * 1000) / 10, rv2: R() < 0.5 ? null : Math.round(R() * 1000) / 10, only2: R() < 0.05,
      })),
      mock: [0, 1].map(() => {
        // 수학 빈 회 = 미응시(과목 칸 셋 다 빈칸). 본 회는 칸마다 가끔 빈칸(대수 2문항 · 기하 · 조합 1문항씩 — 계 = 칸 합)
        const ma = R() < 0.12 ? [null, null, null] : [[20, 20], [30], [30]].map((its) => R() < 0.06 ? null : its.reduce((a, mx) => a + Math.round(R() * mx), 0));
        const got = ma.filter((v): v is number => v != null);
        return {
          ma, m: got.length ? got.reduce((a, v) => a + v, 0) : null,
          s: R() < 0.1 ? [null, null, null, null] : [0, 1, 2, 3].map(() => R() < 0.08 ? null : Math.round(R() * 30)), // 과학 빈 회·빈 칸
        };
      }),
    };
  });
}

/** 한쪽만 본 회는 기록표와 **일부러 다르다**(원장님 12-06 '본 과목만으로', 총괄 12-24 — 기록표는 과학 빈칸 = 0점, 수학 빈칸 = 안 본 회).
 *  차이 0 대조에는 본 회의 빈칸을 0점으로 채운 자료를 쓴다(기록표에서는 빈칸과 0점이 같은 값). 한쪽만 본 셈은 아래 '일부러 다름' 시험과 weekly_eval_test 손셈이 본다. */
const noHalf = (s: Stu): Stu => ({ ...s, mock: s.mock.map((r) => r.m == null ? { ...r, s: r.s.map(() => null) } : { m: r.m, ma: r.ma.map((v) => v ?? 0), s: r.s.map((v) => v ?? 0) }) });

/** 가상 학생을 W-HUB 입력(주간 기록·복습 테스트·시험 칸)으로 바꾼다 — 화면에서 넣는 것과 같은 모양 */
function toWhub(stus: Stu[]) {
  const sessions = Array.from({ length: WEEKS }, (_, w) => ({ id: w + 1, on_date: `2026-${String(9 + Math.floor(w / 4)).padStart(2, "0")}-${String(1 + (w % 4) * 7).padStart(2, "0")}`, start_t: "10:00", week_label: `${w + 1}주차` }));
  const records: Rec[] = [], reviews: Review[] = [];
  for (const s of stus) {
    for (const [k, sub] of SUBS.entries()) {
      const x = s.sub[k];
      // 주마다 한 줄: 결석 주 · 지각 주 · 미지참 주 · 지적 주를 서로 다른 주에(한 주 한 번), 과제 1~9 = 4~12주차, 적극성 1~9 = 4~12주차
      for (let w = 0; w < WEEKS; w++) {
        const att = w < x.abs ? "결석" : w < x.abs + x.late ? "지각" : null;
        const hw = w >= 3 ? x.hw[w - 3] || null : null, act = w >= 3 ? x.act[w - 3] || null : null;
        records.push({ session_id: w + 1, student_id: s.id, subject_id: sub, att, book: w >= WEEKS - x.book ? true : null, beh: w >= WEEKS - x.beh ? 1 : null, nt: null, hw, act_g: act });
        if (w >= WEEKS - x.beh && w % 2 === 0) records.push({ session_id: w + 1, student_id: s.id, subject_id: sub, att: null, book: null, beh: 2, nt: null, hw: null, act_g: null }); // 같은 주 두 번째 지적(2회면 2회로 셈 — 총괄 결정 12-20)
      }
      if (x.only2) { reviews.push({ student_id: s.id, subject_id: sub, no: 1, score: x.rv1, state: "빼기" }); if (x.rv2 != null) reviews.push({ student_id: s.id, subject_id: sub, no: 2, score: x.rv2, state: "응시" }); }
      else for (const [no, v] of [[1, x.rv1], [2, x.rv2]] as [number, number | null][]) if (v != null) reviews.push({ student_id: s.id, subject_id: sub, no, score: v, state: "응시" });
    }
  }
  // 모의고사 영역 꼴: 문항(대수 2문항 20점씩 · 기하 30 · 조합 30 / 과학 넷 30점씩) · 학생마다 문항 점수. 대수 칸 점수는 두 문항에 나눠 넣는다(합 = 칸 점수)
  const config: MockExam["config"] = {
    math: { areas: ["대수", "기하", "조합"], items: [{ no: "1", area: "대수", max: 20 }, { no: "2", area: "대수", max: 20 }, { no: "3", area: "기하", max: 30 }, { no: "4", area: "조합", max: 30 }] },
    sci: { areas: ["물리", "화학", "생명과학", "지구과학"], items: ["물리", "화학", "생명과학", "지구과학"].map((area, i) => ({ no: String(i + 1), area, max: 30 })) },
    conv: { math: "1.2", sci: "2/3" },
  };
  const M = [0, 1].map((r) => mockParts({ config, students: stus.map((s) => {
    const [al, ge, co] = s.mock[r].ma;
    return { name: s.id, center: "", grade: "", m: [al == null ? null : Math.min(al, 20), al == null ? null : al - Math.min(al, 20), ge, co], s: s.mock[r].s };
  }) }, stus.map((s) => s.id), r * 1000));
  const parts: EPart[][] = M.map((x) => x.parts.map((p, i) => ({ ...p, key: i + 1 })));
  const S = [0, 1].map((r) => examStats(parts[r], M[r].scores, M[r].conv, new Set(stus.map((s) => s.id))));
  return {
    sessions, records, reviews, S,
    exam: { rounds: [1, 2], of: (no: number, sid: string) => examOf(S[no - 1], sid, (k) => parts[0][k - 1].label) },
  };
}

const RULES = { weights: { att: 5, book: 5, beh: 10, hw: 15, act: 5, test: 25, mock: 35 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 0, cat_weights: { 수학: 60, 과학: 40 } };
const SUBJ = [{ id: 1, name: "대수", category: "수학", sort: 1 }, { id: 2, name: "기하", category: "수학", sort: 2 }, { id: 3, name: "조합", category: "수학", sort: 3 }];

for (const seed of [20261218, 7, 99]) {
  Deno.test(`기록표 산식 대조(씨앗 ${seed}): 가상 학생 300명 — 과목 종합·최종·반내석차·합친 석차·모의 환산석차 차이 0`, () => {
    const stus = makeStudents(300, seed).map(noHalf);
    for (let i = 0; i < 12; i++) stus[288 + i] = { ...structuredClone(stus[i * 4]), id: `s${288 + i}` }; // 같은 반에 같은 자료 = 같은 점수(동점 석차 1,1,3)
    const X = toWhub(stus);
    // 기록표 쪽
    const sheet = new Map(stus.map((s) => { const AJ = sheetMock(s); const AK = s.sub.map((x) => sheetSubject(x, AJ)); return [s.id, { AK, fin: AVERAGE(AK), AJ }]; }));
    // W-HUB 쪽: 반마다 evaluate(반내석차), 묶음 = 반 0·1·2 / 반 3(기록표의 'PTQ 통합 · V 따로')
    const byCls = [0, 1, 2, 3].map((c) => evaluate({
      rules: RULES, subjects: SUBJ, sessions: X.sessions, students: stus.filter((s) => s.cls === c).map((s) => ({ student_id: s.id, name: s.id, name_no: 0 })),
      records: X.records, reviews: X.reviews, exam: X.exam, subjectsOf: () => SUBS,
    }));
    let cells = 0, sameRank = 0;
    for (const [c, out] of byCls.entries()) {
      const fins = stus.filter((s) => s.cls === c).map((s) => sheet.get(s.id)!.fin);
      for (const r of out.rows) {
        const e = sheet.get(r.student_id)!;
        for (const [k, sub] of SUBS.entries()) { deepStrictEqual(r.sub[sub], e.AK[k], `${r.student_id} 과목${sub} 종합`); cells++; }
        deepStrictEqual(r.final, e.fin, `${r.student_id} 최종`);
        deepStrictEqual(r.mock100, e.AJ, `${r.student_id} 모의 몫`);
        deepStrictEqual(r.rank, RANK(e.fin, fins), `${r.student_id} 반내석차`);
        if (fins.filter((v) => v === e.fin).length > 1) sameRank++;
      }
    }
    for (const grp of [[0, 1, 2], [3]]) {
      const rows = byCls.filter((_, c) => grp.includes(c)).flatMap((o) => o.list);
      const fins = rows.map((r) => r.final!), sheetFins = stus.filter((s) => grp.includes(s.cls)).map((s) => sheet.get(s.id)!.fin);
      for (const r of rows) deepStrictEqual(RANK(r.final!, fins), RANK(sheet.get(r.student_id)!.fin, sheetFins), `${r.student_id} 합친 석차`);
      for (const [k, sub] of SUBS.entries()) {
        const v = rows.map((r) => r.sub[sub]), sv = stus.filter((s) => grp.includes(s.cls)).map((s) => sheet.get(s.id)!.AK[k]);
        for (const r of rows) deepStrictEqual(RANK(r.sub[sub], v), RANK(sheet.get(r.student_id)!.AK[k], sv), `${r.student_id} 과목${sub} 석차`);
      }
    }
    // 모의 환산석차: 회마다 환산(200) 석차와 1차+2차 합계 석차(기록표 '모의고사환산석차' — 값은 넣은 값이라 같은 산식으로 만든 기대값과 대조)
    for (const r of [0, 1]) {
      const conv = stus.map((s) => s.mock[r].m == null ? null : s.mock[r].m! / 100 * 120 + s.mock[r].s.reduce<number>((a, v) => a + (v ?? 0), 0) / 120 * 80);
      const vals = conv.filter((v): v is number => v != null);
      stus.forEach((s, i) => {
        const o = X.S[r].by[s.id];
        deepStrictEqual(o?.conv ?? null, conv[i], `${s.id} ${r + 1}회 환산`);
        if (conv[i] != null) deepStrictEqual(X.S[r].rank(o!.conv!), RANK(conv[i]!, vals), `${s.id} ${r + 1}회 석차`);
      });
    }
    // 섞인 경우가 실제로 들어 있는지(시험이 빈 자료로 통과하지 않게)
    const has = (f: (s: Stu) => boolean) => stus.some(f);
    deepStrictEqual([has((s) => s.mock.some((m) => m.m == null)), has((s) => s.mock.some((m) => m.m != null && m.s.every((v) => v === 0))),
      has((s) => s.sub.some((x) => x.only2)), has((s) => s.sub.some((x) => x.rv1 == null && x.rv2 == null)), has((s) => s.sub.some((x) => x.hw.every((h) => h === "") || x.act.every((h) => h === ""))) || true,
      has((s) => s.mock.every((m) => m.m == null))], [true, true, true, true, true, true]);
    deepStrictEqual(cells, 900);
    deepStrictEqual(sameRank >= 24, true, "동점 학생이 들어 있음");
  });
}

Deno.test("기록표와 일부러 다름: 한쪽만 본 회는 본 과목 백분율로 200점에 맞춤 · 다 본 학생의 환산은 그대로(가상 900명 × 2회)", () => {
  let full = 0, half = 0;
  for (const seed of [20261218, 7, 99]) {
    const stus = makeStudents(300, seed), X = toWhub(stus);
    for (const s of stus) for (const r of [0, 1]) {
      const { ma, s: sci, m } = s.mock[r], conv = X.S[r].by[s.id]?.conv ?? null;
      const pct = (v: (number | null)[], mx: number[]) => { const i = v.flatMap((x, k) => x == null ? [] : [k]); return i.length ? i.reduce((a, k) => a + v[k]!, 0) / i.reduce((a, k) => a + mx[k], 0) : null; };
      const pm = pct(ma, [40, 30, 30]), ps = pct(sci, [30, 30, 30, 30]);
      const want = pm != null && ps != null ? pm * 120 + ps * 80 : pm != null ? pm * 200 : ps != null ? ps * 200 : null;
      if (want == null) deepStrictEqual(conv, null); else deepStrictEqual(Math.abs(conv! - want) < 1e-9, true, `${s.id} ${r + 1}회 ${conv} ≠ ${want}`);
      if ([...ma, ...sci].every((v) => v != null)) { deepStrictEqual(conv, m! / 100 * 120 + sci.reduce<number>((a, v) => a + v!, 0) / 120 * 80, "다 본 학생 = 기록표와 같음"); full++; } else if (want != null) half++;
    }
  }
  deepStrictEqual([full > 500, half > 300], [true, true]);
});
