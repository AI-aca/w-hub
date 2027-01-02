// 실전특강 시험(= 모의고사, 점수는 모의고사 영역) 회차 계산(순수 함수, DB 없음). 기준 = 원장님 기록표(화면 짜임 '실전특강' 7절, 총괄 결정 D4·D5·D6·D8·D11).
// 시험 한 회 = 칸 여럿(모의고사 과목 칸: 대수·기하·조합 · 물리·화학·생명과학·지구과학 …, lib/class_mock.ts mockParts). 학생마다:
//   수학 합 / 수학 만점 × A + 과학 합 / 과학 만점 × B = 환산. A·B = 만점 × 모의고사 환산 비율(config.conv 수학 1.2 · 과학 2/3 → 120 · 80, 기록표와 같은 꼴).
//   **안 본 과목(빈칸·미응시)은 0점으로 센다**(원장님 결정 12-29) — 과목 칸 · 합계 · 환산 · 석차 · 평균 모두. 수학을 안 보고 과학만 봤으면 수학이 0점이다(전에는 안 본 회).
//     한 과목도 안 봤거나 어느 칸이든 '빼기'면 그 회는 '안 본 회'(환산·석차 없음 — 셈에서 뺌).
//     그 회에 아무도 점수가 없는 과목은 안 본 것이 아니라 아직 넣기 전이라 과목 칸은 비워 둔다(합계 · 환산에는 전처럼 0). 수학을 아무도 안 넣은 회는 전처럼 환산을 내지 않는다.
//   그 회에 과학 칸이 아예 없으면 수학 환산만, 수학 칸이 없으면 과학 환산만(모의고사 종합성적과 같은 수 — 예: 108/120. 전에는 백분율 × 2 라 두 화면이 달랐다). 100점으로 바꾸는 셈은 그 회 만점(top)으로 나눠 전과 같다.
// 석차 = 같은 점수 같은 석차(1,1,3). 기준 인원 = rank_basis 'course'(특강 수강생만) · 'all'(점수가 있는 응시자 전체).
// 결과는 옛 성적표 계산(lib/weekly_report.ts MockS)과 같은 모양이라 성적표·리포트·엑셀 백업이 그대로 읽는다. 칸 번호 = 학기 안 칸 이름 번호(key).
import { R9, rankAmong as rankIn } from "./round1.ts";
import { FULL, fullOf } from "./mock_full.ts";
import { markOf, type MockS, type MockStat, type MockSum } from "./weekly_report.ts";

export interface EPart { id: number; key: number; label: string; category: string; max: number; sort: number }
export type EState = "응시" | "미응시" | "빼기";
export interface EScore { part_id: number; student_id: string; score: number | null; state: EState; class_id: number | null }
export interface ExamS extends MockS {
  /** 환산 만점이 200 이 아닌 시험의 만점(반올림하지 않은 수 — 100점으로 바꾸는 셈에 씀. 글에 적는 수는 full) */
  top?: number;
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

/** 한 회차 계산. basis: 석차 기준 인원(null = 점수가 있는 응시자 전체). conv: 모의고사 환산 비율(수학 km · 과학 ks), null = 비율이 잘못 저장된 시험 — 원점수 · 합계와 그 평균만 내고 환산 · 석차는 비운다(S.bad) */
export function examStats(parts: EPart[], scores: EScore[], conv: { km: number; ks: number } | null, basis: Set<string> | null): ExamS {
  const P = [...parts].sort((a, b) => a.sort - b.sort || a.id - b.id);
  const byId = new Map(P.map((p) => [p.id, p]));
  const math = P.filter((p) => p.category === "수학"), sci = P.filter((p) => p.category === "과학");
  const mxAll = math.length ? math.reduce((a, p) => a + p.max, 0) : null, sxAll = sci.length ? sci.reduce((a, p) => a + p.max, 0) : null;
  // 100 × 1.2 · 120 × 2/3 을 120 · 80 으로(소수 끝 자리 흔들림 없이 기록표와 같은 수)
  const A = R9((mxAll ?? 0) * (conv?.km ?? 0)), B = R9((sxAll ?? 0) * (conv?.ks ?? 0));
  const raw = new Map<string, Map<number, EScore>>();
  for (const x of scores) {
    if (!byId.has(x.part_id)) continue;
    const m = raw.get(x.student_id) ?? new Map<number, EScore>();
    raw.set(x.student_id, m);
    m.set(x.part_id, x);
  }
  const by: Record<string, MockSum> = {}, cls: Record<string, number | null> = {}, skip = new Set<string>(), ranked = new Set<string>(), counted: string[] = [];
  /** 이 회에 한 명이라도 점수가 있는 과목 칸(없으면 아직 넣기 전) */
  const open = new Set(scores.filter((x) => x.score != null && x.state !== "미응시").map((x) => x.part_id));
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
    if (!tookM && !tookS) continue; // 안 본 회
    const zero = P.filter((p) => val(p) == null && open.has(p.id)).map((p) => p.key);
    if (zero.length) o.zero = zero;
    if (math.length && !tookM && !math.some((p) => open.has(p.id))) continue; // 수학을 아무도 넣기 전
    o.mx = mxAll; o.sx = sxAll;
    if (math.length) { o.ms = math.reduce((a, p) => a + (val(p) ?? 0), 0); o.pm = o.ms / mxAll! * 100; }
    if (sci.length) { o.ss = sci.reduce((a, p) => a + (val(p) ?? 0), 0); o.ps = o.ss / sxAll! * 100; }
    o.tot = (o.ms ?? 0) + (o.ss ?? 0); o.tx = (mxAll ?? 0) + (sxAll ?? 0); o.pt = o.tot / o.tx * 100;
    if (basis == null || basis.has(sid)) counted.push(sid); // 원점수 · 합계의 평균과 상위 % 는 비율과 상관없이 낸다
    if (!conv) continue; // 비율 오류 — 환산과 그 석차 · 평균만 없음
    if (math.length && sci.length) { o.cm = o.ms! / mxAll! * A; o.cs = o.ss! / sxAll! * B; o.conv = o.ms! / mxAll! * A + o.ss! / sxAll! * B; }
    else if (math.length) { o.cm = o.ms! / mxAll! * A; o.conv = o.cm; }
    else { o.cs = o.ss! / sxAll! * B; o.conv = o.cs; }
    if (basis == null || basis.has(sid)) ranked.add(sid);
  }
  const col = (k: string | number): number[] => counted.map((sid) => (typeof k === "number" ? markOf(by[sid], k) : (by[sid] as Record<string, number>)[k])).filter((v): v is number => v != null && Number.isFinite(v));
  const stat = (k: string | number): MockStat => { const v = col(k); return { avg: mean(v), vals: v }; };
  const rk = col("conv"), full = fullOf(mxAll, sxAll, conv);
  const max: Record<number, number | null> = Object.fromEntries(P.map((p) => [p.key, p.max]));
  const S: ExamS = {
    max, mx: mxAll, sx: sxAll, by, sub: {}, ms: stat("ms"), ss: stat("ss"), tot: stat("tot"), conv: stat("conv"), cm: stat("cm"), cs: stat("cs"),
    cnt: rk.length, rank: (v: number) => rankIn(rk, v), used: P.map((p) => p.key), of: () => P.map((p) => p.key),
    mixed: { m: false, s: false }, groups: [], pm: stat("pm"), ps: stat("ps"), pt: stat("pt"), wait: [], cls, skip, ranked, basis: basis ? "course" : "all",
    ...(conv ? {} : { bad: true }), ...(full === FULL ? {} : { full, top: A + B }),
  };
  for (const p of P) S.sub[p.key] = stat(p.key);
  return S;
}

/** 환산 점수를 200점 만점으로 바꾼 값: 환산 ÷ 그 회 만점 × 200. 만점이 200 인 회는 받은 수 그대로(소수 끝자리까지). 모의 몫 · 경보처럼 100점(÷ 2)으로 바꿔 쓰는 셈만 읽는다 */
export const in200 = (S: Pick<ExamS, "top">, conv: number): number => S.top ? R9(conv / S.top * FULL) : conv;

/** 비율이 잘못된 회를 이 학생이 봤는가(점수는 있는데 환산만 없음 — 빼 둔 회 · 안 본 회는 아님) */
export const badTook = (S: ExamS, sid: string): boolean => !!S.bad && !S.skip.has(sid) && S.by[sid]?.tot != null;

/** 그 회 과목 칸 이름 → 만점 대비 100점(안 본 과목은 0, 아직 넣기 전인 칸은 없음). 환산이 없는 회(수학을 아무도 넣기 전)도 준다. '빼기' 회 · 줄이 없으면 null */
export function areasOf(S: ExamS, sid: string, nameOf: (key: number) => string): Record<string, number> | null {
  const o = S.by[sid];
  if (!o || S.skip.has(sid)) return null;
  const areas: Record<string, number> = {};
  for (const [k, mx] of Object.entries(S.max)) { const v = markOf(o, Number(k)); if (v != null && mx) areas[nameOf(Number(k))] = v / mx * 100; }
  return areas;
}

/** 시험 한 회의 학생 값(평가 계산 evaluate 의 추이 한 칸). skip = '빼기' 회 */
/** areas = 그 회 과목 칸 이름 → 만점 대비 100점(안 본 과목은 0) — 과정 설정 '모의 몫 = 과목마다'(mock_mode subject)가 쓴다 */
export interface ExamOf { math: number | null; sci: number | null; comp: number; part?: string[] | null; areas?: Record<string, number>; /** 만점이 200 이 아닌 회에만: 200점 만점으로 바꾼 환산(모의 몫 셈) · 그 회 만점(지원 판단의 폭) */ even?: number; full?: number }
export function examOf(S: ExamS, sid: string, nameOf: (key: number) => string): ExamOf | "skip" | null {
  if (S.skip.has(sid)) return "skip";
  const o = S.by[sid];
  if (!o || o.conv == null) return null;
  const areas = areasOf(S, sid, nameOf) ?? {};
  return { math: o.pm ?? null, sci: o.ps ?? null, comp: o.conv, part: o.miss ? o.miss.map(nameOf) : null, areas, ...(S.top ? { even: in200(S, o.conv), full: S.full } : {}) };
}
