// 실전특강 시험(= 모의고사, 점수는 모의고사 영역) 회차 계산(순수 함수, DB 없음). 기준 = 원장님 기록표(화면 짜임 '실전특강' 7절, 총괄 결정 D4·D5·D6·D8·D11).
// 시험 한 회 = 칸 여럿(모의고사 과목 칸: 대수·기하·조합 · 물리·화학·생명과학·지구과학 …, lib/class_mock.ts mockParts). 학생마다:
//   수학 합 / 수학 만점 × A + 과학 합 / 과학 만점 × B = 환산. A·B = 만점 × 모의고사 환산 비율(config.conv 수학 1.2 · 과학 2/3 → 120 · 80, 기록표와 같은 꼴).
//   수학 칸에 점수가 하나도 없거나(빈칸·미응시) 어느 칸이든 '빼기'면 그 회는 '안 본 회'(환산·석차 없음). 과학 칸이 비면 과학 0점(기록표 N(빈칸)=0).
//   그 회에 과학 칸이 아예 없으면 수학 백분율 × 2, 수학 칸이 없으면 과학 백분율 × 2(기록표에 없는 경우 — 일부러 정함).
// 석차 = 같은 점수 같은 석차(1,1,3). 기준 인원 = rank_basis 'course'(특강 수강생만) · 'all'(점수가 있는 응시자 전체).
// 결과는 옛 성적표 계산(lib/weekly_report.ts MockS)과 같은 모양이라 성적표·리포트·엑셀 백업이 그대로 읽는다. 칸 번호 = 학기 안 칸 이름 번호(key).
import { R9, rankAmong as rankIn } from "./round1.ts";
import type { MockS, MockStat, MockSum } from "./weekly_report.ts";

export interface EPart { id: number; key: number; label: string; category: string; max: number; sort: number }
export type EState = "응시" | "미응시" | "빼기";
export interface EScore { part_id: number; student_id: string; score: number | null; state: EState; class_id: number | null }
export interface ExamS extends MockS {
  /** 학생 → 그 시험 날의 반(점수 칸에 적힌 반) */
  cls: Record<string, number | null>;
  /** '빼기' 회(셈에서 뺌) 학생 */
  skip: Set<string>;
  /** 석차·평균에 드는 학생(기준 인원 안, 환산 있음) */
  ranked: Set<string>;
}

const mean = (a: number[]): number | null => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
/** 같은 점수 같은 석차: 1 + 나보다 높은 점수 수 */
export { rankIn };

/** 한 회차 계산. basis: 석차 기준 인원(null = 점수가 있는 응시자 전체). conv: 모의고사 환산 비율(수학 km · 과학 ks) */
export function examStats(parts: EPart[], scores: EScore[], conv: { km: number; ks: number }, basis: Set<string> | null): ExamS {
  const P = [...parts].sort((a, b) => a.sort - b.sort || a.id - b.id);
  const byId = new Map(P.map((p) => [p.id, p]));
  const math = P.filter((p) => p.category === "수학"), sci = P.filter((p) => p.category === "과학");
  const mxAll = math.length ? math.reduce((a, p) => a + p.max, 0) : null, sxAll = sci.length ? sci.reduce((a, p) => a + p.max, 0) : null;
  // 100 × 1.2 · 120 × 2/3 을 120 · 80 으로(소수 끝 자리 흔들림 없이 기록표와 같은 수)
  const A = R9((mxAll ?? 0) * conv.km), B = R9((sxAll ?? 0) * conv.ks);
  const raw = new Map<string, Map<number, EScore>>();
  for (const x of scores) {
    if (!byId.has(x.part_id)) continue;
    const m = raw.get(x.student_id) ?? new Map<number, EScore>();
    raw.set(x.student_id, m);
    m.set(x.part_id, x);
  }
  const by: Record<string, MockSum> = {}, cls: Record<string, number | null> = {}, skip = new Set<string>(), ranked = new Set<string>();
  for (const [sid, m] of raw) {
    const o = {} as MockSum;
    let anyVal = false;
    for (const p of P) { const x = m.get(p.id); if (x && x.score != null && x.state !== "미응시") { o[p.key] = x.score; anyVal = true; } }
    const marks = [...m.values()];
    cls[sid] = marks.find((x) => x.class_id != null)?.class_id ?? null;
    if (!anyVal && !marks.some((x) => x.state !== "응시")) continue; // 빈 줄(점수도 표시도 없음)
    by[sid] = o;
    const val = (p: EPart) => { const x = m.get(p.id); return x && x.score != null && x.state !== "미응시" ? x.score : null; };
    const miss = P.filter((p) => val(p) == null).map((p) => p.key);
    if (miss.length) { o.miss = miss; o.part = { m: math.some((p) => val(p) == null), s: sci.some((p) => val(p) == null) }; }
    if (marks.some((x) => x.state === "빼기")) { skip.add(sid); continue; }
    const tookM = math.some((p) => val(p) != null), tookS = sci.some((p) => val(p) != null);
    if (math.length ? !tookM : !tookS) continue; // 안 본 회
    o.mx = mxAll; o.sx = sxAll;
    if (math.length) { o.ms = math.reduce((a, p) => a + (val(p) ?? 0), 0); o.pm = o.ms / mxAll! * 100; }
    if (sci.length) { o.ss = sci.reduce((a, p) => a + (val(p) ?? 0), 0); o.ps = o.ss / sxAll! * 100; }
    o.tot = (o.ms ?? 0) + (o.ss ?? 0); o.tx = (mxAll ?? 0) + (sxAll ?? 0); o.pt = o.tot / o.tx * 100;
    if (math.length && sci.length) { o.cm = o.ms! / mxAll! * A; o.cs = o.ss! / sxAll! * B; o.conv = o.ms! / mxAll! * A + o.ss! / sxAll! * B; }
    else if (math.length) { o.cm = o.ms! / mxAll! * 200; o.conv = o.cm; }
    else { o.cs = o.ss! / sxAll! * 200; o.conv = o.cs; }
    if (basis == null || basis.has(sid)) ranked.add(sid);
  }
  const R = [...ranked];
  const col = (k: string | number): number[] => R.map((sid) => (by[sid] as Record<string | number, number>)[k]).filter((v): v is number => v != null && Number.isFinite(v));
  const stat = (k: string | number): MockStat => { const v = col(k); return { avg: mean(v), vals: v }; };
  const rk = col("conv");
  const max: Record<number, number | null> = Object.fromEntries(P.map((p) => [p.key, p.max]));
  const S: ExamS = {
    max, mx: mxAll, sx: sxAll, by, sub: {}, ms: stat("ms"), ss: stat("ss"), tot: stat("tot"), conv: stat("conv"), cm: stat("cm"), cs: stat("cs"),
    cnt: rk.length, rank: (v: number) => rankIn(rk, v), used: P.map((p) => p.key), of: () => P.map((p) => p.key),
    mixed: { m: false, s: false }, groups: [], pm: stat("pm"), ps: stat("ps"), pt: stat("pt"), wait: [], cls, skip, ranked,
  };
  for (const p of P) S.sub[p.key] = stat(p.key);
  return S;
}

/** 그 회 과목 칸 이름 → 만점 대비 100점(점수가 있는 칸만). 환산이 없는 회(과학만 본 회)도 준다. '빼기' 회 · 줄이 없으면 null */
export function areasOf(S: ExamS, sid: string, nameOf: (key: number) => string): Record<string, number> | null {
  const o = S.by[sid];
  if (!o || S.skip.has(sid)) return null;
  const areas: Record<string, number> = {};
  for (const [k, mx] of Object.entries(S.max)) { const v = o[Number(k)]; if (v != null && mx) areas[nameOf(Number(k))] = v / mx * 100; }
  return areas;
}

/** 시험 한 회의 학생 값(평가 계산 evaluate 의 추이 한 칸). skip = '빼기' 회 */
/** areas = 그 회 과목 칸 이름 → 만점 대비 100점(점수가 있는 칸만) — 과정 설정 '모의 몫 = 과목마다'(mock_mode subject)가 쓴다 */
export interface ExamOf { math: number | null; sci: number | null; comp: number; part?: string[] | null; areas?: Record<string, number> }
export function examOf(S: ExamS, sid: string, nameOf: (key: number) => string): ExamOf | "skip" | null {
  if (S.skip.has(sid)) return "skip";
  const o = S.by[sid];
  if (!o || o.conv == null) return null;
  const areas = areasOf(S, sid, nameOf) ?? {};
  return { math: o.pm ?? null, sci: o.ps ?? null, comp: o.conv, part: o.miss ? o.miss.map(nameOf) : null, areas };
}
