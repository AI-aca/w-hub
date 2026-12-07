// 6-2 계산 대조 시험이 같이 쓰는 무작위 가상 자료 만들기(시험 없음). 학생·학교·문장 모두 지어낸 것.
import type { Scoring } from "../../../supabase/functions/api/lib/admission_score.ts";

export function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** 같은 씨앗이면 어느 실행 환경에서나 같은 순서로 섞기(Fisher–Yates). sort(() => r() - 0.5) 는 정렬 방식에 따라 결과가 달라져 쓰지 않는다 */
export function shuffleBy<T>(a: T[], r: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
type J = Record<string, unknown>;
const TERMS = ["1-1", "1-2", "2-1", "2-2", "3-1"];
const WORDS = ["가상탐구반", "모의수학회", "빛실험", "가상과학반", "별관측", "로봇", "교과우수상", "가상 교과상", "과학발명", "수학퍼즐", "토론", "독서", "봉사", "가", "AB", "BC"];

export function makeExtract(r: () => number, sciSafe: boolean): J {
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)], int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const term = () => (r() < 0.75 ? pick(TERMS) : r() < 0.5 ? "" : pick(["1학년 2학기", "3-2", "2-1, 2-2"]));
  const grade = () => pick(["A", "B", "C", "D", "E", "A", "A", "B+", "누락", "a", "P", ""]);
  const list = (gen: () => string, max = 8) => { const n = int(0, max); const out: string[] = []; for (let i = 0; i < n; i++) out.push(r() < 0.25 && out.length ? pick(out) : gen()); return out; };
  const word = () => pick(WORDS) + (r() < 0.6 ? "" : String(int(1, 9)));
  const gradeStr = () => `${term()} ${pick(["수학", "과학", "국어", "영어", "사회", ""])} ${grade()}`.trim();
  // 칸 하나를 이상하게(없앰·null·글자·숫자 섞인 목록) — sciSafe 면 하지 않음(원본 과학고가 오류를 내는 모양)
  const weird = (v: unknown): unknown => {
    if (sciSafe || r() > 0.06) return v;
    return pick([undefined, null, "가상 글자", 7, [1, 2, "가상"], {}]);
  };
  const keyed = (keys: string[], f: () => J) => {
    const o: J = {};
    for (const k of keys) if (r() < 0.7) o[k] = sciSafe ? f() : r() < 0.05 ? null : f();
    if (!sciSafe && r() < 0.1) o[pick(["1학년", "4", "2-3"])] = f();
    return o;
  };
  const termKeys = sciSafe ? TERMS : TERMS.concat(["2학년 1학기"]), yearKeys = ["1", "2", "3"];
  const d: J = {
    mathGrades: weird(list(gradeStr, 6)), sciGrades: weird(list(gradeStr, 6)),
    gradeDropsExtracted: weird({ korEng: list(gradeStr, 4), socHisInfo: list(gradeStr, 4), moralTech: list(gradeStr, 3) }),
    mathSciClubsExtracted: weird(list(word)), totalAwardsExtracted: weird(list(word, 9)), mathSciAwardsExtracted: weird(list(word, 5)),
    mathResearchExtracted: weird(list(word)), sciResearchExtracted: weird(list(word)), mathSciBooksExtracted: weird(list(word)),
    mathSeteukExtracted: weird(keyed(termKeys, () => ({ deepArr: list(word, 3), basicArr: list(word, 3), negativeArr: list(word, 2) }))),
    sciSeteukExtracted: weird(keyed(termKeys, () => ({ deepArr: list(word, 3), basicArr: list(word, 3), negativeArr: list(word, 2) }))),
    mathSciBehaviorExtracted: weird(keyed(yearKeys, () => ({ giftedArr: list(word, 2), excellentArr: list(word, 2) }))),
    careerGoalsExtracted: weird(list(word, 3)), interestMentionsExtracted: weird(list(word, 18)),
    mathRecommendExtracted: weird(keyed(termKeys, () => ({ topRecArr: list(word, 2), goodRecArr: list(word, 2) }))),
    sciRecommendExtracted: weird(keyed(termKeys, () => ({ topRecArr: list(word, 2), goodRecArr: list(word, 2) }))),
    infoRecommendExtracted: weird(keyed(termKeys, () => ({ topRecArr: list(word, 2), goodRecArr: list(word, 2) }))),
    studyAttitudeExtracted: weird(keyed(yearKeys, () => ({ proactiveArr: list(word, 2), sincereArr: list(word, 2) }))),
    groupProjectsExtracted: weird(list(word)), logicDebatesExtracted: weird(list(word)), helpSharingExtracted: weird(list(word)),
    leadershipExtracted: weird(list(word)), ruleComplianceExtracted: weird(list(word)),
    attendanceExtracted: weird({ unexcusedAbsences: r() < 0.7 ? 0 : int(0, 3), unexcusedLates: r() < 0.7 ? 0 : int(0, 3),
      unexcusedEarlyLeaves: r() < 0.8 ? undefined : int(0, 2), otherAbsences: r() < 0.5 ? 0 : sciSafe ? int(0, 6) : pick([int(0, 6), "2"]) }),
    generalBooksExtracted: weird(list(word, 12)),
    volunteerHoursExtracted: weird(list(() => String(pick([0, 5, 19, 20, 21, 29, 30, 31, 45])), 4).map(Number)),
    artsSportsExtracted: weird(list(word, 4)), leadershipRolesExtracted: weird(list(word, 6)),
    peerRelationsExtracted: weird(keyed(yearKeys, () => ({ altruisticArr: list(word, 1), friendlyArr: list(word, 2) }))),
    negativeCharacterExtracted: weird({ fatalArr: r() < 0.9 ? [] : list(word, 1), highArr: list(word, 2), midArr: list(word, 2), lowArr: list(word, 3) }),
    allGrades: weird(list(() => "", 14).map(() => ({
      term: r() < 0.9 ? pick(TERMS) : pick([" 2-1 ", "", "1학기"]),
      subject: pick(["수학", "과학", "국어", "영어", "사회", "역사", "물리학", "생명과학", "음악", "미술", "체육", "기술·가정", "한문", "중국어", "정보", "지구과학", ""]),
      grade: pick(["A", "A", "A", "B", "B", "C", "D", "E", "b", "B+", "P", "", "가"]),
    }))),
  };
  return d;
}
export function makeScoring(r: () => number): Scoring | undefined {
  if (r() < 0.4) return undefined;
  const n = 2 + Math.floor(r() * 4), mins: number[] = [];
  let m = 280 + Math.floor(r() * 80);
  for (let i = 0; i < n - 1; i++) { mins.push(m); m -= 1 + Math.floor(r() * 40); }
  return { target: 250 + Math.floor(r() * 120), cutoffs: [...mins.map((x, i) => ({ min: x, label: `가상 구간 ${i}` })), { min: -Infinity, label: "나머지" }] };
}
