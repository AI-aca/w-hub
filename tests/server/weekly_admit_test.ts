// 커트라인·1지망 판단·리포트 계산 단위 시험(DB 없음). 숫자는 손으로 계산한 값(문서 50 규칙).
// 참고사이트 admission·recommend·mockStats·fuSummary 와의 대조는 무작위 자료 10묶음(약 12만 건)으로 따로 함.
import { deepStrictEqual } from "node:assert";
import { admission, cutBySchool, gapOf, grpOf, GROUPS, isSchool, mathBySchool, pvOf, recommend, schoolInRow, SCHOOL_NAMES, SCHOOL_WORDS, SCHOOLS, schoolOf } from "../../supabase/functions/api/lib/weekly_admit.ts";
import { fuSummary, mockStats, mockTable, pctOf, roundSubjects, sg, sumPct, vsCut } from "../../supabase/functions/api/lib/weekly_report.ts";
import { pvPaper, pvSpan } from "../../supabase/functions/api/lib/mock_full.ts";
import { fix1, gapDigits, lineGap } from "../../supabase/functions/api/lib/round1.ts";
import { type EPart, type EScore, examOf, examStats } from "../../supabase/functions/api/lib/exam_calc.ts";
import type { Row, Subject, Trend } from "../../supabase/functions/api/lib/weekly_eval.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

Deno.test("학교·그룹: 8개 학교가 4개 그룹에, 부산은 이름에만 붙음", () => {
  eq(SCHOOLS.length, 8); eq(GROUPS.length, 4);
  eq([grpOf("서울과학고"), grpOf("한국과학영재학교"), grpOf("대구과학고"), grpOf("세종과학예술영재학교"), grpOf("광주과학고"), grpOf("없는학교"), grpOf("")], [0, 0, 1, 2, 3, null, null]);
  eq([isSchool("경기과학고"), isSchool("경기"), isSchool("")], [true, false, false]);
});

Deno.test("판단 경계: 손셈으로 딱 0 · −10 · −20 은 소수 계산 오차가 있어도 그 칸 · 0.1 아래는 다음 칸", () => {
  // 세 회 점수(수학 · 과학)와 그 환산에서 정한 만큼 뺀 커트라인. 손셈(정수)으로 차이가 정확히 off 점
  const P = [[41.5, 85.9], [64.3, 47.1], [95.1, 55.9]], conv = (m: number, s: number) => (Math.round(m * 10) * 12 + Math.round(s * 10) * 8) / 100;
  for (const [off, pv] of [[0.1, "안전"], [0, "안전"], [-0.1, "근접"], [-10, "근접"], [-10.1, "소신"], [-20, "소신"], [-20.1, "도전"]] as [number, string][]) {
    for (const n of [1, 2, 3]) {
      const xs = P.slice(0, n), trend = xs.map(([m, s], i) => ({ round: i + 1, math: m, sci: s, comp: m * 1.2 + s * 0.8 }));
      const cut = Object.fromEntries(xs.map(([m, s], i) => [i + 1, { 0: Number((conv(m, s) - off).toFixed(2)) }]));
      eq(admission(trend, cut, ["가상"])[0].pv, pv, `차이 ${off} · ${n}회`);
    }
  }
  eq([gapOf(100, 100), gapOf(90.00000000000001, 100), gapOf(89.9, 100) < -10], [0, -10, true]);
});
Deno.test("안전선과의 차이 글: 0.0 으로 보이는 차이는 같음 · 모자람 · 넘음을 말로 적어 판단과 어긋나 보이지 않음(틀139)", () => {
  // 세 회 모두 환산 160점(수학 85 × 1.2 + 과학 72.5 × 0.8). 커트라인 = 160 − 차이
  const trend = [1, 2, 3].map((round) => ({ round, math: 85, sci: 72.5, comp: 85 * 1.2 + 72.5 * 0.8 }));
  for (const [off, pv, text] of [[0, "안전", "0.0"], [-0.03, "근접", "0.1 미만 모자람"], [0.03, "안전", "0.1 미만 넘음"], [-0.2, "근접", "−0.2"]] as [number, string, string][]) {
    const cut = Object.fromEntries([1, 2, 3].map((n) => [n, { 0: Number((160 - off).toFixed(2)) }])), a = admission(trend, cut, ["가상"])[0];
    eq([fix1(a.stu), a.pv, lineGap(a.m)], ["160.0", pv, text], `차이 ${off}`);
  }
  eq([lineGap(null), lineGap(0.049), lineGap(0.05), lineGap(-0.05), lineGap(-0.049), lineGap(12.34)], ["-", "0.1 미만 넘음", "+0.1", "−0.1", "0.1 미만 모자람", "+12.3"]);
  // 판단의 경계(−10 · −20) 바로 아래: 경계로 보이지 않을 때까지 자리를 늘림. 경계와 같거나 위면 한 자리
  eq([-10, -9.97, -10.03, -10.0033, -10.05, -20, -20.004, -19.96, 10.03].map((m) => [lineGap(m), pvOf(m)]), [["−10.0", "근접"], ["−10.0", "근접"], ["−10.03", "소신"], ["−10.003", "소신"], ["−10.1", "소신"], ["−20.0", "소신"], ["−20.004", "도전"], ["−20.0", "소신"], ["+10.0", "안전"]]);
  eq([0, 0.03, -0.03, -0.004, -10.03, -9.97, 5].map(gapDigits), [1, 2, 2, 3, 2, 1, 1], "엑셀 칸의 자릿수");
  // 한 자리로 적은 글이 판단의 경계로 보이는데 판단은 그 아래인 값이 하나도 없음(0.001점 간격으로 모두)
  for (let i = -25000; i <= 5000; i++) { const m = i / 1000, t = lineGap(m), n = Number(t.replace("−", "-")); if (!Number.isNaN(n)) eq(pvOf(n), pvOf(m), `${m} → ${t}`); }
});
Deno.test("리포트 글의 안전선 차이도 표와 같은 값: 같음 · 바로 위 · 바로 아래 · −10.03", () => {
  const at = (m: number) => vsCut({ gi: 0, gname: "가상", cut: 150, stu: 150 + m, m, pv: pvOf(m) }, "가상과학고").replace(/^.*실적 기준\)/, "");
  eq([0, 0.03, -0.03, -10.03, 2.5].map(at), ["과 같습니다.", " 바로 위입니다.", " 바로 아래입니다.", "과의 차이는 −10.03점입니다.", "과의 차이는 +2.5점입니다."]);
});
Deno.test("판단 구간: 0 이상 안전, −10 이상 근접, −20 이상 소신, 그 아래 도전(경계 포함)", () => {
  eq([0, 12, -0.1, -10, -10.1, -20, -20.1, -300].map((m) => pvOf(m)), ["안전", "안전", "근접", "근접", "소신", "소신", "도전", "도전"]);
  eq(pvOf(null), null);
});

Deno.test("안전은 환산 총점과 수학 환산을 함께 넘을 때(원장님 답 01-03, 모의고사 성적표와 같은 뜻): 수학만 모자라면 근접 · 수학 커트라인이 없는 회와 학교는 총점만 · 차이 숫자는 그대로", () => {
  const top = () => 120, t = (round: number, math: number | null, sci: number) => ({ round, math, sci, comp: (math ?? 0) * 1.2 + sci * 0.8 });
  const one = (trend: Trend[], cut: (number | null)[], math: (number | null)[]) => admission(trend, Object.fromEntries(cut.map((v, i) => [i + 1, { 0: v }])), ["가상"], { cut: Object.fromEntries(math.map((v, i) => [i + 1, { 0: v }])), top })[0];
  // 수학 75(환산 90) · 과학 100(환산 80) = 170. 안전선 160
  const a = one([t(1, 75, 100)], [160], [96]); eq([a.m, a.pv, a.math], [10, "근접", { cut: 96, stu: 90, m: -6 }], "총점 +10 · 수학 −6");
  for (const line of [90, 80, null]) { const b = one([t(1, 75, 100)], [160], [line]); eq([b.m, b.pv, "math" in b], [10, "안전", false], `수학 안전선 ${line}`); }
  // 총점이 모자란 학생은 수학과 상관없이 전과 같은 판단이고 칸도 늘지 않음
  for (const [off, pv] of [[170.1, "근접"], [180.1, "소신"], [190.1, "도전"]] as const) { const b = one([t(1, 75, 100)], [off], [96]); eq([b.pv, "math" in b], [pv, false]); }
  // 여러 회: 총점과 같은 회들의 평균끼리, 수학 커트라인을 적지 않은 회는 수학만 뺌(1회 환산 90 · 2회 102 · 3회 84)
  const three = [t(1, 75, 100), t(2, 85, 100), t(3, 70, 100)];
  eq([one(three, [160, 160, 160], [96, 96, null]).pv, one(three, [160, 160, 160], [96, 96, 96]).math!.m], ["안전", -4], "1 · 2회 평균 96 = 안전선 96 / 세 회 평균 92");
  eq(one(three, [160, null, 160], [96, 130, 84]).math, { cut: 90, stu: 87, m: -3 }, "총점 안전선이 없는 회의 수학은 보지 않음");
  // 손셈으로 딱 같으면 소수 끝자리 오차가 있어도 안전 · 수학을 안 본 회는 0점
  eq(one([t(1, 41.5, 100), t(2, 64.3, 100), t(3, 95.1, 100)], [100, 100, 100], [49.8, 77.16, 114.12]).pv, "안전");
  eq(one([t(1, null, 100)], [80], [1]).math, { cut: 1, stu: 0, m: -1 });
  // 수학 칸을 넘기지 않으면(옛 부름) 총점만
  eq(admission([t(1, 75, 100)], { 1: { 0: 160 } }, ["가상"])[0].pv, "안전");
  // 우리 판단: 수학만 모자란 학교는 '안전인 첫 학교'가 아님. 안전이 없으면 전처럼 차이가 가장 큰 학교
  const g = (gi: number, m: number, short = false) => ({ gi, gname: String(gi), cut: 100, stu: 100 + m, m, pv: short ? "근접" : pvOf(m), ...(short ? { math: { cut: 60, stu: 55, m: -5 } } : {}) });
  eq([recommend([g(0, 20, true), g(1, 3)])!.gi, recommend([g(0, 2, true), g(1, -3)])!.gi, recommend([g(0, 2, true), g(1, 8, true)])!.gi], [1, 0, 1]);
});
Deno.test("수학 커트라인도 학교마다 그 줄 하나의 값: 적지 않았거나 줄이 둘 이상이면 없음", () => {
  const rows = [{ name: "서울, 경기", math: 96, sci: 60, total: null }, { name: "광주", math: null, sci: null, total: 150 }, { name: "인천", math: 90, sci: 60, total: null }, { name: "인천, 부산", math: 80, sci: 60, total: null }];
  eq(mathBySchool(rows), { 0: 96, 1: 96, 2: 80, 3: null, 4: null, 5: null, 6: null, 7: null });
});
Deno.test("리포트 글: 안전선의 뜻은 최근 5개년 2단계 지필 통과 실적 기준 · 수학만 모자라면 총평과 차트 아래 글 · 풀이 글이 그 까닭을 적음", () => {
  const h = { gi: 0, gname: "서울과학고", cut: 160, stu: 170, m: 10, pv: "근접", math: { cut: 96, stu: 90, m: -6 } };
  eq(vsCut(h, "서울과학고"), " 1지망 서울과학고의 합격 안전선(최근 5개년 2단계 지필 통과 실적 기준)과의 차이는 +10.0점입니다. 수학 환산은 안전선 96.0점보다 6.0점 모자랍니다.");
  eq(vsCut({ ...h, math: { cut: 96, stu: 95.97, m: -0.03 } }, "서울과학고").split(". ")[1], "수학 환산은 안전선 96.0점보다 0.1점 미만 모자랍니다.");
  eq(pvPaper([]), "안전: 안전선 이상(환산 총점과 수학 환산 모두) · 근접: −10점 이내 · 소신: −20점 이내 · 도전: 그 아래. 총점은 넘고 수학만 모자라면 근접입니다.");
});

Deno.test("만점이 200 이 아닌 회: 근접 · 소신의 폭(10 · 20점)을 그 회 만점에 맞춤 · 차이 숫자는 그대로 · 같은 백분율이면 같은 판단", () => {
  const one = (full: number, stu: number, cut: number) => {
    const a = admission([{ round: 1, math: null, sci: null, comp: stu * full / 100, ...(full === 200 ? {} : { full }) }], { 1: { 0: cut * full / 100 } }, ["가상"])[0];
    return [Math.round(a.m! * 1e6) / 1e6, a.pv, a.full];
  };
  // 안전선 80%. 학생 80 · 75 · 74.9 · 70 · 69.9%
  eq([80, 75, 74.9, 70, 69.9].map((s) => one(200, s, 80)), [[0, "안전", undefined], [-10, "근접", undefined], [-10.2, "소신", undefined], [-20, "소신", undefined], [-20.2, "도전", undefined]]);
  eq([80, 75, 74.9, 70, 69.9].map((s) => one(240, s, 80)), [[0, "안전", 240], [-12, "근접", 240], [-12.24, "소신", 240], [-24, "소신", 240], [-24.24, "도전", 240]]);
  eq([80, 75, 74.9, 70, 69.9].map((s) => one(120, s, 80)[1]), ["안전", "근접", "소신", "소신", "도전"]);
  // 만점이 섞인 두 회(200 · 240): 폭은 만점의 평균 220 → 11 · 22점
  const mix = (gap: number) => admission([{ round: 1, math: null, sci: null, comp: 150 }, { round: 2, math: null, sci: null, comp: 150, full: 240 }], { 1: { 0: 150 + gap }, 2: { 0: 150 + gap } }, ["가상"])[0].pv;
  eq([mix(11), mix(11.1), mix(22), mix(22.1)], ["근접", "소신", "소신", "도전"]);
  // 안전선이 없는 회의 만점은 폭에 들지 않음
  eq(admission([{ round: 1, math: null, sci: null, comp: 140 }, { round: 2, math: null, sci: null, comp: 150, full: 240 }], { 1: { 0: 150.5 } }, ["가상"])[0].pv, "소신");
});
Deno.test("만점이 200 인 시험은 한 점도 안 달라짐: 환산 · 차이 · 판단이 폭을 맞추기 전 셈(늘 0 · −10 · −20)과 소수 끝자리까지 같음 — 무작위 4000명", () => {
  // 바꾸기 전 셈 그대로(통합본 56495fac2 의 pvOf · gapOf · admission · 환산)
  const OLD = [[0, "안전"], [-10, "근접"], [-20, "소신"], [-1e9, "도전"]] as const, avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const oldOf = (trend: Trend[], cut: Record<number, Record<number, number | null>>, gi: number) => {
    const rs = trend.filter((t) => cut[t.round] != null).slice(-3).filter((t) => cut[t.round][gi] != null);
    if (!rs.length) return { cut: null, stu: null, m: null, pv: null };
    const c = avg(rs.map((t) => cut[t.round][gi] as number)), s = avg(rs.map((t) => t.comp)), d = s - c, m = OLD.find(([b]) => Math.abs(d - b) < 1e-9)?.[0] ?? d;
    return { cut: c, stu: s, m, pv: OLD.find((p) => m >= p[0])![1] };
  };
  let z = 20270101; const rnd = () => (z = (z * 1103515245 + 12345) % 2147483648) / 2147483648; // 늘 같은 무작위
  // 수학 둘 + 과학 둘(만점 200 이 되는 배점과 비율 셋), 수학만 · 과학만인데 환산 만점이 200 인 시험
  const KINDS = [[[50, 50, 60, 60], 1.2, 2 / 3], [[40, 60, 50, 50], 1.2, 0.8], [[30, 70, 20, 80], 1, 1], [[40, 60, 0, 0], 2, 2 / 3], [[0, 0, 30, 70], 1.2, 2]] as [number[], number, number][];
  const seen: Record<string, number> = {}; let edge = 0;
  for (let k = 0; k < 4000; k++) {
    const trend: Trend[] = [], cut: Record<number, Record<number, number | null>> = {}, off = [0, -10, -20][k % 3], exact = k % 4 === 0;
    for (let no = 1; no <= 1 + Math.floor(rnd() * 5); no++) {
      const [max, km, ks] = KINDS[Math.floor(rnd() * KINDS.length)];
      const parts = max.flatMap((m, i): EPart[] => m ? [{ id: i + 1, key: i + 1, label: `칸${i}`, category: i < 2 ? "수학" : "과학", max: m, sort: i }] : []);
      const got = parts.map((p): EScore => ({ part_id: p.id, student_id: "a", score: Math.round(rnd() * p.max! * 10) / 10, state: "응시", class_id: 1 }));
      const S = examStats(parts, got, { km, ks }, null), o = examOf(S, "a", String);
      if (!o || o === "skip") throw new Error("환산이 없음");
      eq([S.top, S.full, "full" in o, "even" in o], [undefined, undefined, false, false], "만점 200 인 회에는 만점을 따로 싣지 않음");
      const of = (sci: boolean) => { const ps = parts.filter((p) => (p.category === "과학") === sci); return ps.length ? [got.filter((x) => ps.some((p) => p.id === x.part_id)).reduce((a, x) => a + x.score!, 0), ps.reduce((a, p) => a + p.max!, 0)] : null; };
      const m = of(false), s = of(true), A = (m?.[1] ?? 0) * km, B = (s?.[1] ?? 0) * ks;
      eq(o.comp, m && s ? m[0] / m[1] * A + s[0] / s[1] * B : (m ?? s)![0] / (m ?? s)![1] * 200, `${k} ${no}회 환산`);
      trend.push({ round: no, math: o.math, sci: o.sci, comp: o.comp });
      if (rnd() < 0.9) cut[no] = { 0: rnd() < 0.1 ? null : exact ? Number((o.comp - off).toFixed(6)) : Math.round((o.comp + (rnd() - 0.4) * 60) * 10) / 10, 1: exact ? o.comp - off : null };
    }
    const now = admission(trend, cut, ["가상 1", "가상 2"]);
    for (const a of now) {
      eq({ cut: a.cut, stu: a.stu, m: a.m, pv: a.pv }, oldOf(trend, cut, a.gi), `${k} 그룹 ${a.gi}`);
      eq("full" in a, false); seen[String(a.pv)] = (seen[String(a.pv)] ?? 0) + 1; if (a.m === 0 || a.m === -10 || a.m === -20) edge++;
    }
  }
  if (["안전", "근접", "소신", "도전"].some((w) => !(seen[w] > 200)) || edge < 300) throw new Error(`견준 판단이 적음: ${JSON.stringify(seen)} · 경계 ${edge}`);
});
Deno.test("판단 풀이 글: 200점 만점은 전과 같은 글자 · 만점이 다르면 그 폭 · 줄마다 만점이 다르면 만점의 5% · 10%", () => {
  const w = (...fs: (number | undefined)[]) => pvPaper(fs.map((full) => ({ m: -1, ...(full ? { full } : {}) })));
  eq([w(undefined, undefined), w(240), w(186.7), w(undefined, 240), pvPaper([])], ["안전: 안전선 이상(환산 총점과 수학 환산 모두) · 근접: −10점 이내 · 소신: −20점 이내 · 도전: 그 아래. 총점은 넘고 수학만 모자라면 근접입니다.", "안전: 안전선 이상(환산 총점과 수학 환산 모두) · 근접: −12점 이내 · 소신: −24점 이내 · 도전: 그 아래. 총점은 넘고 수학만 모자라면 근접입니다.",
    "안전: 안전선 이상(환산 총점과 수학 환산 모두) · 근접: −9.3점 이내 · 소신: −18.7점 이내 · 도전: 그 아래. 총점은 넘고 수학만 모자라면 근접입니다.", "안전: 안전선 이상(환산 총점과 수학 환산 모두) · 근접: 만점의 5% 이내 · 소신: 만점의 10% 이내 · 도전: 그 아래. 총점은 넘고 수학만 모자라면 근접입니다.", "안전: 안전선 이상(환산 총점과 수학 환산 모두) · 근접: −10점 이내 · 소신: −20점 이내 · 도전: 그 아래. 총점은 넘고 수학만 모자라면 근접입니다."]);
  eq(pvSpan([{ m: -3, full: 240 }, { m: null }, null]), { near: "12점", far: "24점", pct: false }, "판단이 없는 줄은 세지 않음");
});

Deno.test("커트라인 판단: 커트라인이 있는 최근 3회만, 그룹마다 값이 있는 회차만 평균", () => {
  const trend = [1, 2, 3, 4, 5].map((round, i) => ({ round, math: 0, sci: 0, comp: 100 + 10 * i })); // 100,110,120,130,140
  // 회차 1은 커트라인 줄 없음, 2~5 있음 → 최근 3회 = 3·4·5. 그룹0 = 3:100, 4:빈 칸, 5:120 → 값 있는 3·5 만
  const cut = { 2: { 0: 90 }, 3: { 0: 100 }, 4: { 0: null, 1: 150 }, 5: { 0: 120 } };
  const a = admission(trend, cut);
  eq(a[0].rounds, [3, 5]); eq([a[0].cut, a[0].stu, a[0].m, a[0].pv], [110, 130, 20, "안전"]);
  eq(a[1].rounds, [4]); eq([a[1].cut, a[1].stu, a[1].m, a[1].pv], [150, 130, -20, "소신"]);
  eq([a[2].cut, a[2].stu, a[2].m, a[2].pv], [null, null, null, null]);
  eq(admission(trend, {}).every((x) => x.cut == null), true, "커트라인이 하나도 없으면 전부 빈 판단");
  eq(admission([], cut).every((x) => x.cut == null), true, "모의 종합이 없으면 빈 판단");
});

Deno.test("우리 판단: 안전인 첫 그룹, 없으면 차이가 가장 큰 그룹, 값이 없으면 null", () => {
  const g = (gi: number, m: number | null) => ({ gi, gname: GROUPS[gi], cut: m == null ? null : 100, stu: m == null ? null : 100 + m, m, pv: pvOf(m) });
  eq(recommend([g(0, -5), g(1, 3), g(2, 8), g(3, null)])!.gi, 1, "안전인 첫 그룹");
  eq(recommend([g(0, -30), g(1, -5), g(2, -12), g(3, null)])!.gi, 1, "차이가 가장 큰(가장 가까운) 그룹");
  eq(recommend([g(0, null), g(1, null), g(2, null), g(3, null)]), null);
});

Deno.test("상위 %: 석차(같은 점수는 같은 석차) ÷ 인원, 소수 첫째 자리(문서 61 1-5). 부호 문구", () => {
  eq([pctOf([10, 20, 30], 30), pctOf([10, 20, 30], 20), pctOf([10, 20, 30], 10), pctOf([20, 20], 20), pctOf([], 5)], [33.3, 66.7, 100, 50, null], "상위 % = 석차 ÷ 인원(같은 점수는 같은 석차), 작을수록 잘함 — 문서 61 1-5");
  eq([sg(3), sg(-3.04), sg(0), sg(null)], ["+3.0", "−3.0", "+0.0", ""]);
});

Deno.test("모의 성적표: 본 과목만으로 합계(원장님 2026-12-06), 만점이 모두 있어야 환산(60:40 → 120+80)", () => {
  const subjects = [{ id: 1, name: "대수", category: "수학", sort: 1 }, { id: 2, name: "기하", category: "수학", sort: 2 }, { id: 3, name: "물리", category: "과학", sort: 3 }];
  const recs = [
    { student_id: "a", subject_id: 1, value: 30 }, { student_id: "a", subject_id: 2, value: 30 }, { student_id: "a", subject_id: 3, value: 24 },
    { student_id: "b", subject_id: 1, value: 20 }, { student_id: "b", subject_id: 3, value: 15 }, // b 는 기하 결석(출결 '결석') → 대수만으로 수학 합계
    { student_id: "z", subject_id: 1, value: 40 }, // 수강생 아님 → 무시
  ];
  const S = mockStats({ students: ["a", "b"], subjects, recs, max: { 1: 40, 2: 30, 3: 30 }, cw: { m: 60, s: 40 }, abs: [{ student_id: "b", subject_id: 2 }] });
  // 결석 표시가 없으면 b 의 기하 빈칸은 '입력 전': 수학 합계·총점·환산·석차 없음(전 규칙과 같음), 과학 합계는 나옴(검수 M-1)
  const P = mockStats({ students: ["a", "b"], subjects, recs, max: { 1: 40, 2: 30, 3: 30 }, cw: { m: 60, s: 40 } });
  eq([P.by.b.ms, P.by.b.ss, P.by.b.tot, P.by.b.conv, P.by.b.wait, P.by.b.miss, P.cnt, P.wait], [undefined, 15, undefined, undefined, [2], undefined, 1, [{ student_id: "b", ids: [2] }]]);
  eq([S.mx, S.sx, S.cnt], [70, 30, 2]);
  eq([S.by.a.ms, S.by.a.ss, S.by.a.tot], [60, 24, 84]);
  // 환산: 수학 60/70×100×1.2 = 102.857…, 과학 24/30×100×0.8 = 64 → 166.857…
  const cm = 60 / 70 * 100 * 1.2;
  eq(Math.abs(S.by.a.cm! - cm) < 1e-9 && Math.abs(S.by.a.cs! - 64) < 1e-9 && Math.abs(S.by.a.conv! - (cm + 64)) < 1e-9, true);
  eq([S.by.b.ms, S.by.b.mx, S.by.b.tot, S.by.b.tx, S.by.b.conv, S.by.b.miss, S.by.b.part], [20, 40, 35, 70, 100, [2], { m: true, s: false }], "기하를 안 본 학생: 대수 20/40 = 50%, 물리 15/30 = 50% → 환산 60 + 40 = 100, '일부 과목'");
  eq([S.ms.vals, S.ms.avg, S.ss.vals, S.tot.vals], [[60], 60, [24, 15], [84]], "원점수 합계의 평균은 그 갈래 과목을 다 본 학생끼리(과학은 둘 다 다 봄)");
  eq([sumPct(S, S.by.b, "ms"), sumPct(S, S.by.a, "ms"), sumPct(S, S.by.b, "ss")], [100, 100, 100], "상위 %: 일부 과목 b 는 수학 백분율(85.7%·50% 중 2등 = 100%), 다 본 a 는 다 본 학생끼리 원점수(1명 중 1등 = 100%, 전과 같음), 과학은 원점수");
  eq(S.sub[1].vals, [30, 20], "과목 평균·상위 %는 그 과목 점수가 있는 학생 전체");
  eq([S.rank(S.by.a.conv!), S.rank(100)], [1, 2]);
  // 만점이 하나라도 없으면 환산 없음(합계는 있음)
  const N = mockStats({ students: ["a"], subjects, recs, max: { 1: 40, 2: null, 3: 30 }, cw: { m: 60, s: 40 } });
  eq([N.mx, N.by.a.ms, N.by.a.conv], [null, 60, undefined]);
  // 비율을 바꾸면 환산 비율도 같이: 50:50 → 100 + 100
  const H = mockStats({ students: ["a"], subjects, recs, max: { 1: 40, 2: 30, 3: 30 }, cw: { m: 50, s: 50 } });
  eq(Math.abs(H.by.a.cs! - 24 / 30 * 100) < 1e-9, true);
});

Deno.test("사후관리 한 줄: 1차는 없음, 지난 기간 안의 기록만 종류별 횟수(정해진 순서)", () => {
  const wins = [{ k: 1, upto: "2027-01-16", from: "2027-01-16", to: "2027-02-06", label: "1/16 ~ 2/6" }, { k: 2, upto: "2027-02-06", from: "2027-02-06", to: "2027-07-01", label: "2/6 ~ 6/30" }];
  const f = (d: string, kind: string, s = "a") => ({ student_id: s, on_date: d, kind });
  const L = [f("2027-01-20", "학부모 상담"), f("2027-01-21", "보충수업"), f("2027-01-22", "보충수업"), f("2027-02-06", "기타"), f("2027-01-15", "기타"), f("2027-01-30", "학생 상담", "b")];
  eq(fuSummary("a", 1, wins, L), null);
  eq(fuSummary("a", 2, wins, L), "지난 리포트 이후(1/16 ~ 2/6) 학원에서 보충수업 2회, 학부모 상담 1회를 진행했습니다.", "끝 날짜는 포함하지 않고, 시작 날짜는 포함");
  eq(fuSummary("c", 2, wins, L), null, "기록이 없으면 한 줄도 없음");
  eq(fuSummary("a", 3, wins, L), "지난 리포트 이후(2/6 ~ 6/30) 학원에서 기타 1회를 진행했습니다.", "3차는 2차 기간");
  eq(fuSummary("a", 4, wins, L), null, "없는 기간");
});

Deno.test("문서 61 1-3 반마다 과목(원장님 2026-12-06): 학생마다 자기 반이 본 과목으로 합계·만점·환산, 석차는 모두 함께 환산 점수로", () => {
  const subjects = [{ id: 1, name: "대수", category: "수학", sort: 1 }, { id: 2, name: "정수", category: "수학", sort: 2 }, { id: 3, name: "물리", category: "과학", sort: 3 }];
  // A반(a1·a2)만 정수를 봄, B반(b1)은 대수·물리만
  const recs = [["a1", 30, 15, 24], ["a2", 20, 10, 18], ["b1", 35, null, 27]].flatMap(([sid, x, y, z]) =>
    [[1, x], [2, y], [3, z]].filter(([, v]) => v != null).map(([subject_id, value]) => ({ student_id: sid as string, subject_id: subject_id as number, value: value as number })));
  const cls = { a1: 1, a2: 1, b1: 2 };
  const R = roundSubjects(subjects, { a1: { 1: 1, 2: 1, 3: 1 }, b1: { 1: 1, 3: 1 } }, cls);
  eq([R.used.map((s) => s.name), R.of("a2").map((s) => s.name), R.of("b1").map((s) => s.name), R.mixed], [["대수", "정수", "물리"], ["대수", "정수", "물리"], ["대수", "물리"], { m: true, s: false }]);
  const S = mockStats({ students: ["a1", "a2", "b1"], subjects, recs, max: { 1: 40, 2: 20, 3: 30 }, cw: { m: 60, s: 40 }, cls });
  const r1 = (v: number | undefined) => v == null ? v : Math.round(v * 10) / 10;
  eq([S.by.a1.ms, S.by.a1.mx, S.by.b1.ms, S.by.b1.mx, S.by.b1.sx], [45, 60, 35, 40, 30], "B반 학생은 대수만으로 수학 합계 35/40 — 빈칸 없음");
  eq(["a1", "a2", "b1"].map((k) => r1(S.by[k].conv)), [154, 108, 177], "환산 = 수학 백분율 × 1.2 + 과학 백분율 × 0.8");
  eq([S.cnt, S.rank(S.by.b1.conv!), S.rank(S.by.a1.conv!), S.rank(S.by.a2.conv!)], [3, 1, 2, 3], "석차는 세 명 모두 함께, 환산 점수로");
  eq([S.ms.avg, S.ss.avg, S.tot.avg, S.mixed], [null, 23, null, { m: true, s: false }], "만점이 다른 수학 합계·총점 평균은 비움, 과학은 그대로");
  eq([sumPct(S, S.by.b1, "ms"), sumPct(S, S.by.a1, "ms"), sumPct(S, S.by.a2, "ms"), sumPct(S, S.by.a1, "ss")], [33.3, 66.7, 100, 66.7], "수학 합계 상위 %는 만점 대비 백분율(87.5·75·50)로");
  eq(S.groups, [{ key: "1", ids: [1, 2, 3] }, { key: "2", ids: [1, 3] }]);
  // 반 정보를 주지 않으면 회차 하나로: b1 의 정수 빈칸은 결석 표시가 있으면 '안 봄'(본 과목만, 환산은 반 정보가 있을 때와 같음), 없으면 '입력 전'(전 규칙)
  const O = mockStats({ students: ["a1", "a2", "b1"], subjects, recs, max: { 1: 40, 2: 20, 3: 30 }, cw: { m: 60, s: 40 }, abs: [{ student_id: "b1", subject_id: 2 }] });
  eq([O.by.b1.ms, O.by.b1.miss, r1(O.by.b1.conv), O.cnt, O.mixed, O.ms.avg], [35, [2], 177, 3, { m: false, s: false }, 37.5]);
  const Q = mockStats({ students: ["a1", "a2", "b1"], subjects, recs, max: { 1: 40, 2: 20, 3: 30 }, cw: { m: 60, s: 40 } });
  eq([Q.by.b1.ms, Q.by.b1.wait, Q.cnt], [undefined, [2], 2]);
  eq([S.by.b1.miss, S.by.b1.wait], [undefined, undefined], "반 정보가 있으면 B반이 안 본 정수는 결석도 입력 전도 아님");
});

Deno.test("문서 61 1-3 모든 반이 같은 과목을 본 회차는 반 정보를 줘도 값이 전과 똑같음(무작위 300회차)", () => {
  const subjects = [{ id: 1, name: "대수", category: "수학", sort: 1 }, { id: 2, name: "기하", category: "수학", sort: 2 }, { id: 3, name: "정수", category: "수학", sort: 3 }, { id: 4, name: "물리", category: "과학", sort: 4 }, { id: 5, name: "화학", category: "과학", sort: 5 }];
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let t = 0; t < 300; t++) {
    const took = subjects.filter((s, i) => i === 0 || i === 3 || rnd() < 0.6); // 이 회차에 모든 반이 본 과목
    const n = 2 + Math.floor(rnd() * 12), cls: Record<string, number> = {}, recs: { student_id: string; subject_id: number; value: number }[] = [];
    for (let i = 0; i < n; i++) {
      const sid = `s${i}`; cls[sid] = i % 3; // 반 3개, 반마다 첫 학생은 모든 과목을 봄
      for (const s of took) if (i < 3 || rnd() < 0.85) recs.push({ student_id: sid, subject_id: s.id, value: Math.round(rnd() * 400) / 10 });
    }
    const max = Object.fromEntries(subjects.map((s) => [s.id, rnd() < 0.05 ? null : 20 + Math.floor(rnd() * 3) * 10]));
    const cw = { m: 50 + Math.floor(rnd() * 3) * 5, s: 40 };
    const A = mockStats({ students: Object.keys(cls), subjects, recs, max, cw }), B = mockStats({ students: Object.keys(cls), subjects, recs, max, cw, cls });
    eq(B.mixed, { m: false, s: false });
    const pick = (S: typeof A) => JSON.stringify({ by: Object.fromEntries(Object.entries(S.by).map(([k, o]) => [k, [o.ms, o.ss, o.tot, o.cm, o.cs, o.conv, o.mx, o.sx]])), mx: S.mx, sx: S.sx, cnt: S.cnt, used: S.used,
      avg: [S.ms.avg, S.ss.avg, S.tot.avg, S.conv.avg, S.cm.avg, S.cs.avg], rank: S.conv.vals.map((v) => S.rank(v)), pct: Object.values(S.by).map((o) => [sumPct(S, o, "ms"), sumPct(S, o, "ss"), sumPct(S, o, "tot"), o.ms != null ? pctOf(S.ms.vals, o.ms) : null]) });
    eq(pick(B), pick(A), `회차 ${t}`);
  }
});

/** 바꾸기 전(main 12dda44) mockStats 의 학생별 계산을 그대로 옮긴 것 — '모든 과목을 다 본 학생은 값이 전과 같음'을 고정하는 기준(문서 61 1-3-3). 고치지 않는다. */
function oldMock(p: Parameters<typeof mockStats>[0]) {
  const order = [...p.students], ids = new Set(order), known = new Set(p.subjects.map((s) => s.id));
  const got: Record<string, Record<string | number, number>> = {};
  for (const x of p.recs) if (ids.has(x.student_id) && known.has(x.subject_id) && Number.isFinite(x.value)) (got[x.student_id] = got[x.student_id] ?? {})[x.subject_id] = x.value;
  const R = roundSubjects(p.subjects, got as Record<string, Record<number, number>>, p.cls);
  const by: Record<string, Record<string | number, number | null | undefined>> = {};
  for (const sid of order) if (got[sid]) by[sid] = { ...got[sid] };
  const sumMax = (xs: Subject[]) => xs.every((s) => p.max[s.id] != null) ? xs.reduce((a, s) => a + p.max[s.id]!, 0) : null;
  const fm = 2 * p.cw.m / (p.cw.m + p.cw.s), fs = 2 * p.cw.s / (p.cw.m + p.cw.s);
  for (const [sid, o] of Object.entries(by)) {
    const mine = R.of(sid), math = mine.filter((s) => s.category === "수학"), sci = mine.filter((s) => s.category === "과학");
    const omx = sumMax(math), osx = sumMax(sci), v = (s: Subject) => o[s.id] as number;
    o.mx = omx; o.sx = osx;
    if (math.length && math.every((s) => o[s.id] != null)) o.ms = math.reduce((a, s) => a + v(s), 0);
    if (sci.length && sci.every((s) => o[s.id] != null)) o.ss = sci.reduce((a, s) => a + v(s), 0);
    const ms = o.ms as number | undefined, ss = o.ss as number | undefined;
    if (ms != null && omx) o.pm = ms / omx * 100;
    if (ss != null && osx) o.ps = ss / osx * 100;
    if (ms != null && ss != null) {
      o.tot = ms + ss;
      if (omx && osx) { o.cm = ms / omx * 100 * fm; o.cs = ss / osx * 100 * fs; o.conv = o.cm + o.cs; o.pt = o.tot / (omx + osx) * 100; }
    }
  }
  return { by, mixed: R.mixed };
}

Deno.test("문서 61 1-3-3 본 과목만: 다 본 학생·입력 전 학생은 값이 전과 똑같음, 결석생은 본 과목만으로(무작위 600회차, 반마다 과목 다름 + 결석·입력 전)", () => {
  const subjects = [{ id: 1, name: "대수", category: "수학", sort: 1 }, { id: 2, name: "기하", category: "수학", sort: 2 }, { id: 3, name: "정수", category: "수학", sort: 3 }, { id: 4, name: "물리", category: "과학", sort: 4 }, { id: 5, name: "화학", category: "과학", sort: 5 }];
  let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const K = ["ms", "ss", "tot", "cm", "cs", "conv", "mx", "sx", "pm", "ps", "pt"];
  let full = 0, part = 0, none = 0, waitN = 0;
  for (let t = 0; t < 600; t++) {
    const nc = 1 + Math.floor(rnd() * 3), took = Array.from({ length: nc }, () => subjects.filter((_, i) => i === 0 || i === 3 || rnd() < 0.55)); // 반마다 본 과목
    const n = 2 + Math.floor(rnd() * 12), cls: Record<string, number> = {}, recs: { student_id: string; subject_id: number; value: number }[] = [];
    const abs: { student_id: string; subject_id: number }[] = [];
    for (let i = 0; i < n; i++) {
      const sid = `s${i}`, c = i % nc; cls[sid] = c;
      const absent = i >= nc && rnd() < 0.35; // 반마다 첫 학생은 다 봄(반 과목이 정해지게), 그다음은 35% 가 빈칸 있음
      const marked = rnd() < 0.75; // 빈칸의 75% 학생은 출결 '결석'(안 봄), 나머지는 결석 표시 없음(입력 전)
      for (const s of took[c]) {
        if (!absent || rnd() < 0.5) recs.push({ student_id: sid, subject_id: s.id, value: Math.round(rnd() * 400) / 10 });
        else if (marked) abs.push({ student_id: sid, subject_id: s.id });
      }
    }
    const max = Object.fromEntries(subjects.map((s) => [s.id, rnd() < 0.05 ? null : 20 + Math.floor(rnd() * 3) * 10]));
    const cw = { m: 50 + Math.floor(rnd() * 3) * 5, s: 40 };
    for (const useCls of [true, false]) {
      const p = { students: Object.keys(cls), subjects, recs, max, cw, cls: useCls ? cls : undefined };
      const O = oldMock(p);
      // 결석 표시가 없으면 빈칸은 모두 '입력 전' → 모든 학생이 바꾸기 전과 똑같다
      const Z = mockStats(p);
      for (const [sid, o] of Object.entries(Z.by)) eq(K.map((k) => (o as Record<string, unknown>)[k]), K.map((k) => O.by[sid][k]), `회차 ${t} ${sid} 결석 표시 없음`);
      const N = mockStats({ ...p, abs });
      eq(Object.keys(N.by), Object.keys(O.by));
      for (const [sid, o] of Object.entries(N.by)) {
        const mine = N.of(sid), taken = mine.filter((id) => o[id] != null);
        if (o.wait) { // 입력 전: 총점·환산·석차 없음. 결석 과목이 섞이지 않았으면 전과 같음
          waitN++;
          eq([o.tot, o.conv], [undefined, undefined], `회차 ${t} ${sid} 입력 전`);
          if (!o.miss) eq(K.map((k) => (o as Record<string, unknown>)[k]), K.map((k) => O.by[sid][k]), `회차 ${t} ${sid} 입력 전 = 전 규칙`);
          continue;
        }
        if (!o.miss) { // 다 본 학생: 열한 값 모두 전과 같음
          full++;
          eq(K.map((k) => (o as Record<string, unknown>)[k]), K.map((k) => O.by[sid][k]), `회차 ${t} ${sid} 다 본 학생`);
          continue;
        }
        part++;
        // 결시 있는 학생: 본 과목만으로 합계, 백분율은 본 과목 만점 대비, 환산은 갈래 백분율 × 비율(한 갈래를 통째로 안 봤으면 본 갈래 × 2)
        const cat = (c: string) => taken.filter((id) => subjects.find((s) => s.id === id)!.category === c);
        const tm = cat("수학"), ts = cat("과학"), sum = (xs: number[]) => xs.reduce((a, id) => a + o[id], 0), mxOf = (xs: number[]) => xs.reduce((a, id) => a + max[id]!, 0);
        eq([o.ms, o.ss], [tm.length ? sum(tm) : undefined, ts.length ? sum(ts) : undefined], `회차 ${t} ${sid} 합계`);
        const allMax = mine.every((id) => max[id] != null), both = mine.some((id) => id <= 3) && mine.some((id) => id >= 4);
        const pm = tm.length && allMax ? sum(tm) / mxOf(tm) * 100 : null, ps = ts.length && allMax ? sum(ts) / mxOf(ts) * 100 : null;
        const fm = 2 * cw.m / (cw.m + cw.s), fs = 2 * cw.s / (cw.m + cw.s);
        const want = !both || !allMax ? undefined : pm != null && ps != null ? pm * fm + ps * fs : pm != null ? pm * 2 : ps! * 2;
        eq(o.conv == null ? undefined : Math.round(o.conv * 1e9), want == null ? undefined : Math.round(want * 1e9), `회차 ${t} ${sid} 환산`);
        if (o.conv != null) eq(N.rank(o.conv) >= 1, true, "석차에 들어감");
      }
      // 합계 원점수 평균·모음(다 본 학생끼리)은 전과 같음 — 결석생은 빠지고, 입력 전 학생의 다 채운 갈래 합계는 전처럼 들어감
      const oc = (k: string) => Object.entries(O.by).filter(([sid]) => !N.by[sid].miss).map(([, o]) => o[k]).filter((v) => v != null);
      const ocM = (k: string, c: "m" | "s") => Object.entries(O.by).filter(([sid]) => !N.by[sid].part?.[c]).map(([, o]) => o[k]).filter((v) => v != null);
      eq([N.ms.vals, N.ss.vals, N.tot.vals], [ocM("ms", "m"), ocM("ss", "s"), oc("tot")], `회차 ${t} 합계 모음`);
      eq(N.cnt, Object.values(N.by).filter((o) => o.conv != null).length, "석차 인원 = 환산이 있는 학생(입력 전 빠짐)");
      none += Object.keys(cls).length - Object.keys(N.by).length;
    }
  }
  eq(full > 2000 && part > 300 && waitN > 100 && none > 50, true, `다 본 ${full} · 일부 ${part} · 입력 전 ${waitN} · 점수 없음 ${none}`);
});

Deno.test("문서 61 1-3-3 본 과목만(손 계산): 결석 1과목 · 수학 전부 결석 · 과학 전부 결석 · 전 과목 결석 · 반마다 과목 다름 + 결석 · 입력 전", () => {
  const subjects = [{ id: 1, name: "대수", category: "수학", sort: 1 }, { id: 2, name: "정수", category: "수학", sort: 2 }, { id: 3, name: "물리", category: "과학", sort: 3 }];
  // A반(a1~a4)은 대수·정수·물리, B반(b1·b2)은 대수·물리. 만점 대수 40 · 정수 20 · 물리 30, 비율 60:40(1.2 · 0.8)
  // null = 결석(출결 '결석'), undefined = 결석 표시 없는 빈칸(입력 전). a6 는 물리 입력 전, a7 은 아무것도 입력 전
  const rows: [string, number, (number | null | undefined)[]][] = [["a1", 1, [36, 16, 27]], ["a2", 1, [30, null, 24]], ["a3", 1, [null, null, 21]], ["a4", 1, [30, 12, null]], ["b1", 2, [32, undefined, 24]], ["b2", 2, [28, undefined, null]], ["a5", 1, [null, null, null]],
    ["a6", 1, [38, 18, undefined]], ["a7", 1, [undefined, undefined, undefined]]];
  const recs = rows.flatMap(([sid, , v]) => v.map((x, i) => x == null ? null : { student_id: sid, subject_id: i + 1, value: x }).filter((x) => x != null));
  const abs = rows.flatMap(([sid, , v]) => v.map((x, i) => x === null ? { student_id: sid, subject_id: i + 1 } : null).filter((x) => x != null));
  const cls = Object.fromEntries(rows.map(([sid, c]) => [sid, c]));
  const S = mockStats({ students: rows.map((r) => r[0]), subjects, recs, max: { 1: 40, 2: 20, 3: 30 }, cw: { m: 60, s: 40 }, cls, abs });
  const r2 = (v: number | undefined) => v == null ? v : Math.round(v * 100) / 100;
  const g = (sid: string) => { const o = S.by[sid]; return [o.ms, o.ss, o.tot, o.tx, r2(o.conv), o.miss]; };
  eq(g("a1"), [52, 27, 79, 90, 176, undefined], "다 봄: 52/60 × 120 = 104 + 27/30 × 80 = 72 → 176");
  eq(g("a2"), [30, 24, 54, 70, 154, [2]], "정수 결시: 대수 30/40 = 75% × 1.2 = 90 + 물리 80% × 0.8 = 64 → 154");
  eq(g("a3"), [undefined, 21, 21, 30, 140, [1, 2]], "수학 전부 결시: 물리 70% × 2 = 140");
  eq(g("a4"), [42, undefined, 42, 60, 140, [3]], "과학 전부 결시: 수학 42/60 = 70% × 2 = 140");
  eq(g("b1"), [32, 24, 56, 70, 160, undefined], "B반은 정수를 안 본 반 → 결시 아님: 80% × 1.2 + 80% × 0.8 = 160");
  eq(g("b2"), [28, undefined, 28, 40, 140, [3]], "반마다 과목 다름 + 결시: B반 b2 물리 결시 → 대수 70% × 2 = 140");
  eq(S.by.a5, undefined, "전 과목 결석: 성적표 줄 없음(빈칸), 석차·인원에서 빠짐");
  eq([S.by.a6.ms, S.by.a6.ss, S.by.a6.tot, S.by.a6.conv, S.by.a6.wait, S.by.a6.miss], [56, undefined, undefined, undefined, [3], undefined], "입력 도중(a6 물리 빈칸, 결석 아님): 수학 합계만, 총점·환산·석차는 채울 때까지 없음");
  eq(S.wait, [{ student_id: "a6", ids: [3] }, { student_id: "a7", ids: [1, 2, 3] }], "입력 전 2명(점수가 하나도 없는 a7 도), 결석만 있는 a5 는 아님");
  eq([S.cnt, S.rank(176), S.rank(160), S.rank(154), S.rank(140)], [6, 1, 2, 3, 4], "석차: 일부 과목 학생도 함께, 입력 전 학생은 빠짐, 같은 점수는 같은 석차");
  eq([S.by.a3.cm, r2(S.by.a3.cs), r2(S.by.a4.cm), S.by.a4.cs], [undefined, 56, 84, undefined], "환산 수학·과학 칸은 본 갈래만(안 본 갈래는 빈칸)");
  // 리포트 성적표: 총점 만점은 본 과목 만점, 안 본 과목 이름
  const row = { student_id: "a2", raw: { 1: { 1: 30, 3: 24 } } } as unknown as Row;
  const T = mockTable(row, 1, 1, subjects, () => S, () => "7/24")[0];
  eq([T.miss, T.rows.find((x) => x.label === "총점")!.c, T.rows.find((x) => x.label === "수학 합계")!.c.avg], [["정수"], { v: 54, max: 70, avg: null, pct: sumPct(S, S.by.a2, "tot") }, null], "일부 과목 학생의 합계 칸에는 다 본 학생끼리의 평균을 보이지 않음");
});

Deno.test("커트라인 = 모의고사 커트라인 줄, 학교 단위로 잇기(총괄 결정 12-19): 줄 이름의 학교 글자 · 맞는 줄이 없거나 둘 이상이면 커트라인 없음", () => {
  eq([SCHOOL_NAMES.length, Object.keys(SCHOOL_WORDS).sort(), schoolOf("대구과학고"), schoolOf("없는학교"), schoolOf("")], [8, [...SCHOOL_NAMES].sort(), 4, null, null]);
  eq([SCHOOL_WORDS["대구과학고"], SCHOOL_WORDS["한국과학영재학교"]], [["대구"], ["KSA", "한과영", "부산"]], "기본 = 학교 이름 앞 두 글자, 다른 글자로 적히는 학교만 따로");
  const row = (name: string, math: number | null, sci: number | null, total: number | null = null) => ({ name, math, sci, total });
  // 묶음이 다른 두 시험(실서버 줄 이름 꼴): 대전이 셋째 줄 / 둘째 줄
  const a = cutBySchool([row("서울, 경기, KSA", 90, 60), row("인천, 대구", 80, 50), row("광주, 대전", 70, 40)]);
  eq(SCHOOL_NAMES.map((_, i) => a[i]), [150, 150, 150, 130, 130, 110, null, 110], "값 = 수학 + 과학(환산 눈금) · 이름에 없는 학교는 없음");
  const b = cutBySchool([row("서울, 경기, 한과영", 90, 60), row("인천, 대구, 대전", 80, 50), row("광주", null, null, 100)]);
  eq(SCHOOL_NAMES.map((_, i) => b[i]), [150, 150, 150, 130, 130, 130, null, 100], "한과영도 같은 학교, 수학 · 과학이 다 비면 total");
  // 맞는 줄이 없음(경기 없음) · 둘 이상(서울이 두 줄) → 값을 지어내지 않음
  const c = cutBySchool([row("서울, KSA", 90, 60), row("서울, 인천", 80, 50)]);
  eq([c[0], c[1], c[2], c[3], c[7]], [null, null, 150, 130, null], "서울 두 줄 = 없음, 경기 줄 없음 = 없음, 광주 줄 없음 = 없음");
  // 판단: 커트라인 없는 학교는 판단 칸이 비고, 그 회는 그 학교 평균에서 빠짐
  const trend = [1, 2].map((round, i) => ({ round, math: 0, sci: 0, comp: 140 + 10 * i }));
  const adm = admission(trend, { 1: c, 2: a }, SCHOOL_NAMES);
  eq([adm[0].rounds, adm[0].cut, adm[1].rounds, adm[2].rounds, adm[2].cut], [[2], 150, [2], [1, 2], 150]);
  eq([adm.length, adm[0].gname], [8, "서울과학고"]);
  eq(admission(trend, { 1: c }, SCHOOL_NAMES)[0].pv, null, "그 회에 서울 커트라인이 없으면 판단 없음");
});

/** 일곱째 학교의 짧은 이름(학교 이름은 weekly_admit.ts 한 곳에만 적는다) */
const SJW = SCHOOL_NAMES[6].slice(0, 2);
/** 줄 이름 하나에 이어지는 학교들(cutBySchool 과 schoolInRow 가 같아야 함) */
const linked = (name: string) => {
  const c = cutBySchool([{ name, math: 90, sci: 60, total: null }]), a = SCHOOL_NAMES.filter((_, i) => c[i] === 150);
  eq(SCHOOL_NAMES.filter((s) => schoolInRow(s, name)), a, `두 함수가 같음: ${name}`);
  return a;
};
Deno.test("커트라인 줄 이름: 쓰고 있는 쉼표 묶음 다섯 가지는 그대로 이어짐(KSA 포함) · 두 짜임 모두 여덟 학교가 한 줄에만", () => {
  const [SE, GG, KS, IC, DG, DJ, SJ, GJ] = SCHOOL_NAMES;
  eq(["서울, 경기, KSA", "인천, 대구, 대전", `광주, ${SJW}`, `인천, 대구, 대전, ${SJW}`, "광주"].map(linked), [[SE, GG, KS], [IC, DG, DJ], [SJ, GJ], [IC, DG, DJ, SJ], [GJ]]);
  const of = (o: Record<string, number>) => { const c = cutBySchool(Object.entries(o).map(([name, total]) => ({ name, math: null, sci: null, total }))); return SCHOOL_NAMES.map((_, i) => c[i]); };
  eq(of({ "서울, 경기, KSA": 150, "인천, 대구, 대전": 130, [`광주, ${SJW}`]: 120 }), [150, 150, 150, 130, 130, 130, 120, 120]);
  eq(of({ "서울, 경기, KSA": 150, [`인천, 대구, 대전, ${SJW}`]: 130, "광주": 110 }), [150, 150, 150, 130, 130, 130, 130, 110]);
  eq(of({ "경기": 150, "경기과학고": 140 })[1], 150, "짧은 이름의 줄이 있으면 이어지던 값 그대로");
  eq(of({ "경기과학고": 150, "경기과학고등학교": 140 })[1], null, "다 적은 줄이 둘이면 잇지 않음");
});
Deno.test("커트라인 줄 이름: 학교 이름을 다 적어도 이어짐 · 비슷한 다른 학교와 모호한 이름은 잇지 않음", () => {
  for (const s of SCHOOL_NAMES) eq(linked(s), [s], s);
  for (const [name, i] of [["경기과학고등학교", 1], ["경기 과학고", 1], ["서울과고", 0], ["대구영재고", 4], ["대전과학영재학교", 5], ["광주과학고등학교", 7], ["인천영재학교", 3], [`${SJW}과학예술영재고`, 6], [`${SJW}영재학교`, 6], ["한국과학영재학교(부산)", 2], ["한국 과학 영재학교", 2], ["부산영재학교", 2]] as [string, number][]) eq(linked(name), [SCHOOL_NAMES[i]], name);
  eq(linked("서울과학고, 경기과학고등학교 · 한국과학영재학교"), SCHOOL_NAMES.slice(0, 3));
  for (const name of [`${SJW}과학고`, "인천과학고", "부산과학고", "부산일과학고", "경기북과학고", "대구일과학고", "인천진산과학고", "대전동신과학고", "한성과학고", "과학고", "영재학교", "과학영재학교", "경기도", "서울대", "가상이름", ""]) eq(linked(name), [], name || "(빈 이름)");
});
