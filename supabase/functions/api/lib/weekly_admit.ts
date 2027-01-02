// 커트라인·1지망 판단(순수 함수). 참고사이트 SCHOOLS·GROUPS·admission·recommend·pvOf 와 같은 규칙 — 문서 50 대조표.
// 모의 종합(200점)의 최근 3회 평균을, 그 회차에 커트라인(합격 안전선 = 최근 5개년 2단계 지필 통과 실적 기준)이 입력된 학교(또는 그룹)별 안전선 평균과 비교한다.
// '안전' = 환산 총점과 수학 환산을 함께 넘을 때(원장님 답 01-03 — 모의고사 성적표 mock_calc.ts cutsPassed 와 같은 뜻). 총점은 넘고 수학만 모자라면 '근접'. 수학 커트라인을 적지 않은 회는 총점만 본다.
// 커트라인 = 모의고사 쪽 assess.cutoffs 하나(총괄 결정 12-19). 그 줄 이름(예: "서울, 경기, KSA")은 시험마다 묶음이 달라(같은 도시가 회마다 다른 묶음에 듦)
//   묶음 번호로 잇지 않고 **학교 단위**로 잇는다: 학교마다 그 회 커트라인 줄 가운데 이름에 그 학교 글자(SCHOOL_WORDS — 이 파일 한 곳)가 든 줄 하나의 값.
//   맞는 줄이 없거나 둘 이상이면 값을 지어내지 않는다(null = 커트라인 없음, 그 회는 판단에서 빠짐). 실전특강 class.cutlines(옛 4묶음 GROUPS)는 지우지 않되 셈이 읽지 않는다.
import { FULL, spanAt } from "./mock_full.ts";
import { R9 } from "./round1.ts";
import { mean, type Trend } from "./weekly_eval.ts";

/** 영재학교와 커트라인 그룹(원본 상수 그대로). [학교, 그룹 번호] */
export const SCHOOLS: readonly (readonly [string, number])[] = [
  ["서울과학고", 0], ["경기과학고", 0], ["한국과학영재학교", 0],
  ["인천과학예술영재학교", 1], ["대구과학고", 1],
  ["대전과학고", 2], ["세종과학예술영재학교", 2],
  ["광주과학고", 3],
];
export const GROUPS = ["서울·경기·한과영", "인천·대구", "대전·세종", "광주"] as const;
export const schoolLabel = (n: string) => n === "한국과학영재학교" ? n + "(부산)" : n;
export const grpOf = (sch: string | null | undefined): number | null => SCHOOLS.find((s) => s[0] === sch)?.[1] ?? null;
export const isSchool = (n: string) => SCHOOLS.some((s) => s[0] === n);
/** 학교 → 모의고사 커트라인 줄 이름에 쓰는 글자. 학교와 줄 이름을 잇는 표는 이 한 곳에만 둔다.
 *  기본 = 학교 이름 앞 두 글자(도시 이름, 예: 대구과학고 → 대구). 다른 글자로 적히는 학교만 MORE_WORDS 에 적는다 */
const MORE_WORDS: Record<string, readonly string[]> = { 한국과학영재학교: ["KSA", "한과영", "부산"] };
export const SCHOOL_WORDS: Record<string, readonly string[]> = Object.fromEntries(SCHOOLS.map(([s]) => [s, MORE_WORDS[s] ?? [s.slice(0, 2)]]));
/** 1지망 판단의 줄 = 학교(SCHOOLS 차례) */
export const SCHOOL_NAMES: readonly string[] = SCHOOLS.map((s) => s[0]);
export const schoolOf = (sch: string | null | undefined): number | null => { const i = SCHOOL_NAMES.indexOf(sch ?? ""); return i < 0 ? null : i; };
/** 커트라인 줄 이름의 글자들(쉼표 · 가운뎃점 · 빗금 · 띄어쓰기로 나눔) */
const wordsOf = (name: string) => name.split(/[,·/\s]+/).map((w) => w.trim()).filter(Boolean);
/** 학교 이름을 다 적은 줄도 잇는다(총괄 12-29): 짧은 글자 + 그 학교 갈래의 꼬리가 통째로 맞을 때만. 앞 글자만 보고 짐작하지 않는다 —
 *  인천과학고 · 부산과학고 · 경기북과학고는 이름이 비슷한 다른 학교라 잇지 않는다(그래서 꼬리는 갈래마다 다르다) */
const GIFTED = ["영재학교", "영재고", "영재고등학교", "과학영재학교", "과학영재고", "과학영재고등학교"];
const SCI_TAILS = ["과학고", "과학고등학교", "과고", ...GIFTED], ART_TAILS = ["과학예술영재학교", "과학예술영재고", "과학예술영재고등학교", ...GIFTED];
const FULL_NAMES: Record<string, ReadonlySet<string>> = Object.fromEntries(SCHOOLS.map(([s]) => [s, new Set(
  s === "한국과학영재학교" ? ["한국", "부산", "KSA"].flatMap((w) => GIFTED.map((t) => w + t)).flatMap((n) => [n, `${n}(부산)`, `${n}(KSA)`])
    : (s.endsWith("과학고") ? SCI_TAILS : ART_TAILS).map((t) => s.slice(0, 2) + t))]));
const byWord = (school: string, name: string) => wordsOf(name).some((w) => (SCHOOL_WORDS[school] ?? []).includes(w));
/** 빈칸으로 나눈 글자 하나, 또는 쉼표 사이를 빈칸 없이 붙인 글('경기 과학고' · '한국 과학 영재학교') */
const byFull = (school: string, name: string) => [...wordsOf(name), ...name.split(/[,·/]+/).map((w) => w.replace(/\s+/g, ""))].some((w) => !!FULL_NAMES[school]?.has(w));
/** 학교가 그 커트라인 줄(이름)에 드는가 — 11월 진단의 줄(그룹) 표 '지망' 칸 */
export const schoolInRow = (school: string, name: string) => byWord(school, name) || byFull(school, name);
interface CutRow { name: string; math: number | null; sci: number | null; total: number | null }
/** 학교 번호 → 그 학교의 줄 하나에서 읽은 값. 맞는 줄이 없거나 둘 이상이면 null.
 *  짧은 이름의 줄이 있으면 그 줄로만 본다(다 적은 이름의 줄이 더해져도 이어지던 결과가 바뀌지 않게) */
const bySchool = (rows: CutRow[], val: (r: CutRow) => number | null): Record<number, number | null> => Object.fromEntries(SCHOOL_NAMES.map((sch, i) => {
  const short = rows.filter((r) => byWord(sch, r.name)), hit = short.length ? short : rows.filter((r) => byFull(sch, r.name));
  return [i, hit.length === 1 ? val(hit[0]) : null];
}));
/** 한 회 모의고사 커트라인 줄들 → 학교 번호 → 값(환산 눈금: 수학 + 과학 — 모의고사 계산 파일과 같음, 둘 다 비면 total) */
export const cutBySchool = (rows: CutRow[]) => bySchool(rows, (r) => r.math != null || r.sci != null ? (r.math ?? 0) + (r.sci ?? 0) : r.total);
/** 같은 줄의 수학 커트라인(환산 눈금). 적지 않았으면 null */
export const mathBySchool = (rows: CutRow[]) => bySchool(rows, (r) => r.math);

/** 커트라인 표: 모의 회차 → 그룹 번호 → 값(빈 칸 null). 회차 키가 있으면 '그 회차에 커트라인 줄이 있음'(원본 cut[회차]). */
export type Cut = Record<number, Record<number, number | null>>;

/** 안전선과의 차이(점) → 판단. 0 이상 안전 · −10 이상 근접 · −20 이상 소신 · 그 아래 도전.
 *  10 · 20점은 200점 만점일 때의 폭(만점의 5% · 10%)이라, 판단에 쓴 회의 만점(여러 회면 평균)이 다르면 같은 비율로 늘이고 줄인다(만점 240 이면 12 · 24점). 차이 숫자는 그대로 */
const PVL: readonly (readonly [number, string])[] = [[0, "안전"], [-10, "근접"], [-20, "소신"], [-1e9, "도전"]];
export const pvOf = (m: number | null, full = FULL): string | null => m == null ? null : PVL.find((p) => m >= spanAt(p[0], full))![1];

/** 학생 평균 − 안전선 평균. 손셈으로 딱 0 · −10 · −20 인 차이가 소수 계산 오차(−0.00000000000003)로 한 칸 아래 판단이 되지 않게 경계 값으로 맞춘다
 *  (전에는 안전선과 딱 같은 학생 열에 하나쯤이 '안전' 대신 '근접' — 12-25 경계값 확인). 경계가 아닌 값은 그대로 */
export const gapOf = (stu: number, cut: number, full = FULL): number => { const m = stu - cut; return PVL.map(([b]) => spanAt(b, full)).find((b) => Math.abs(m - b) < 1e-9) ?? m; };

/** 수학 커트라인 표와 그 회 수학 환산 만점(추이의 수학은 100점 기준이라 환산으로 되돌린다) */
export interface MathLine { cut: Cut; top: (round: number) => number }
/** 수학 환산이 안전선에 모자란 만큼 */
export interface MathShort { cut: number; stu: number; m: number }
/** 수학 환산 평균이 수학 안전선 평균보다 모자라면 그 값, 넘거나 같으면 null. 수학 안전선을 적지 않은 회는 빼고, 하나도 없으면 null(총점만 봄). 견줌은 소수 끝자리 오차를 걷어 낸 값으로 */
export function mathShort(xs: { t: Trend; line: number | null | undefined }[], top: MathLine["top"]): MathShort | null {
  const L = xs.filter((x) => x.line != null);
  if (!L.length) return null;
  const cut = R9(mean(L.map((x) => x.line!))!), stu = R9(mean(L.map((x) => (x.t.math ?? 0) / 100 * top(x.t.round)))!), m = R9(stu - cut);
  return m < 0 ? { cut, stu, m } : null;
}
/** 총점의 판단에 수학을 함께 본 것: 총점으로 '안전'인데 수학이 모자라면 '근접'. math 칸은 그때만 싣는다 */
export const judge = (m: number, full: number, short: () => MathShort | null): { pv: string; math?: MathShort } => {
  const pv = pvOf(m, full)!, math = pv === "안전" ? short() : null;
  return math ? { pv: "근접", math } : { pv };
};

/** part: 판단에 쓴 회차 중 '일부 과목'(안 본 과목을 0점으로 센) 회차 — 화면이 표시한다(검수 M-2) */
export interface Adm { gi: number; gname: string; cut: number | null; stu: number | null; m: number | null; pv: string | null; rounds?: number[]; part?: number[]; /** 판단에 쓴 회의 환산 만점 평균(200 이 아닐 때만) */ full?: number; /** 총점은 넘었는데 수학 환산이 모자라 안전이 아닌 때만 */ math?: MathShort }
/** 판단에 쓴 회들의 환산 만점 평균 */
export const fullMean = (ts: Trend[]): number => mean(ts.map((t) => t.full ?? FULL)) ?? FULL;

/** 학생의 모의 종합 추이에서 커트라인이 있는 최근 3회를 골라 그룹마다 비교 */
export function admission(trend: Trend[], cut: Cut, names: readonly string[] = GROUPS, math?: MathLine): Adm[] {
  const rounds = trend.filter((t) => cut[t.round] != null).slice(-3);
  return names.map((gname, gi) => {
    const rs = rounds.filter((t) => cut[t.round][gi] != null);
    if (!rs.length) return { gi, gname, cut: null, stu: null, m: null, pv: null };
    const c = mean(rs.map((t) => cut[t.round][gi] as number))!, s = mean(rs.map((t) => t.comp))!, full = fullMean(rs), m = gapOf(s, c, full);
    const part = rs.filter((t) => t.part).map((t) => t.round);
    return { gi, gname, cut: c, stu: s, m, ...judge(m, full, () => math ? mathShort(rs.map((t) => ({ t, line: math.cut[t.round]?.[gi] })), math.top) : null), rounds: rs.map((t) => t.round), ...(part.length ? { part } : {}), ...(full === FULL ? {} : { full }) };
  });
}

/** 우리 판단: 안전(차이 ≥ 0 이고 수학도 넘음)인 첫 그룹, 없으면 차이가 가장 큰(가장 가까운) 그룹 */
export function recommend(adm: Adm[]): Adm | null {
  const ok = adm.filter((a) => a.m != null && a.m >= 0 && !a.math);
  if (ok.length) return ok[0];
  const c = adm.filter((a) => a.m != null).sort((a, b) => R9(b.m!) - R9(a.m!));
  return c[0] ?? null;
}
