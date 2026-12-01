// 내신 계산 파일 하나(서버·화면이 같이 쓴다 — 화면은 web/src/shared/core/naesin_calc.ts 가 이 파일을 다시 내보낸다).
// 원본 wnaesin index.html(de72860)의 계산을 W-HUB 칸 이름으로 옮긴 것. 원본 함수는 tests/server/wnaesin/calc_original.js 에
// 손대지 않고 떼어 두었고, tests/server/naesin_calc_test.ts 가 무작위 자료로 둘을 비교한다(차이 0).
// 대조표 번호: 53_5단계_내신분석_원본대조표.md §3 (C-01·C-02·C-03·C-04·C-10·C-14·C-15·C-16·C-17 일부·C-18·C-21).
// 평균 표시는 한 가지(f1, Q-07 확정 — 원본 입력 화면의 toFixed 는 쓰지 않는다. '일부러 다름' C-05).

export type Period = "중간" | "기말";
export const PERIODS: Period[] = ["중간", "기말"];
export const STATUSES = ["정상", "미응시", "특강신청", "휴회", "기타"] as const; // 원본 R_STATUS(L2119)
export const GRADES = ["중1", "중2", "중3", "고1", "고2", "고3"] as const;
export type Band = "" | "만점" | "90점대" | "80점대" | "70점대" | "70점 미만";
export const BANDS: Band[] = ["만점", "90점대", "80점대", "70점대", "70점 미만"];

/** 시험 이름(원본 rExamName L2123): 2026학년도 1학기 중간고사 */
export const examName = (y: number, sem: number, p: string): string => `${y}학년도 ${sem}학기 ${p}고사`;
/** 짧은 이름(rShort L2124): 26-1 중간 */
export const examShort = (y: number, sem: number, p: string): string => `${String(y).slice(2)}-${sem} ${p}`;
/** 회차 순서(rOrd L2125, C-18): 학년도×10 + 학기×2 + (기말이면 1) */
export const examOrder = (y: number, sem: number, p: string): number => y * 10 + sem * 2 + (p === "기말" ? 1 : 0);
/** 중간/기말 글자 정리(normTerm L1522) */
export const normPeriod = (t: string): Period | null => (/기말/.test(t) ? "기말" : /중간/.test(t) ? "중간" : null);

/** 이름 뒤 번호 나누기(rSplit L2127, C-10): '김가현2'·'김가현(2)' → ['김가현', 2]. 공백은 지움. 1~2자리 숫자만 번호 */
export function splitName(v: unknown): [string, number] {
  const t = String(v || "").replace(/\s+/g, "");
  const m = t.match(/^(.*?)(?:\((\d{1,2})\)|(\d{1,2}))$/);
  return m && m[1] ? [m[1], Number(m[2] ?? m[3])] : [t, 0];
}
/** 이름 표시(rDisp L2126): 번호가 있으면 이름 뒤에 붙임 */
export const nameDisp = (name: string, no: number | string | null | undefined): string => `${name}${Number(no) ? `${no}` : ""}`;

/** 점수 글자 검사(L2512 조건, C-01): 빈칸이 아니고 '0~3자리 정수(.한 자리)'가 아니거나 100 초과면 틀림. 앞뒤 공백도 틀림(서버는 먼저 공백을 지운다) */
export const scoreBad = (v: string): boolean => v !== "" && !(/^\d{1,3}(\.\d)?$/.test(v) && Number(v) <= 100);

/** 점수 범위(rBand L2128, C-02) */
export function band(sc: number | string | null | undefined): Band {
  if (sc === null || sc === "" || sc === undefined) return "";
  const n = Number(sc);
  return n >= 100 ? "만점" : n >= 90 ? "90점대" : n >= 80 ? "80점대" : n >= 70 ? "70점대" : "70점 미만";
}

/** 점수: 서버는 숫자·빈 값만 주지만, 입력 중인 화면 글자('')가 들어와도 원본처럼 빈칸으로 본다(검수 L-3) */
export interface ScoreRow { score: number | string | null; status: string }
/** 통계에 넣는 점수(rValid L2131, C-03): 점수가 있고(빈 값·빈 글자 아님) 상태가 정상(빈칸 = 정상) */
export const isValid = (r: ScoreRow): boolean => r.score !== null && r.score !== "" && r.score !== undefined && (r.status || "정상") === "정상";

export interface Stat { n: number; all: number; avg: number | null; full: number; p90: number; max: number | null; min: number | null }
/** 요약(rStat L2596, C-04): 응시 n·입력 all·평균·만점 수·90점 이상 수·최고·최저 */
export function stat(rows: ScoreRow[]): Stat {
  const v = rows.filter(isValid).map((r) => Number(r.score));
  const n = v.length, sum = v.reduce((a, b) => a + b, 0);
  return { n, all: rows.length, avg: n ? sum / n : null, full: v.filter((x) => x >= 100).length, p90: v.filter((x) => x >= 90).length,
    max: n ? Math.max(...v) : null, min: n ? Math.min(...v) : null };
}
/** 소수 한 자리 표시(f1 L2601). 빈 값은 '-' */
export const f1 = (x: number | null | undefined): string => (x === null || x === undefined ? "-" : (Math.round(x * 10) / 10).toString());
/** 비율 표시(pc L2602): a÷b 를 % 소수 한 자리. b=0 이면 '-' */
export const pc = (a: number, b: number): string => (b ? Math.round(a * 1000 / b) / 10 + "%" : "-");

/** 이름 가림(maskName L2133, C-21): 번호 꼬리·공백 지움. 1자 김O · 2자 김O · 3자 김O현 · 4자 이상 첫·끝만. 한글이 아니면 첫 글자 뒤 전부 O */
export function maskName(name: string): string {
  const n = String(name || "").replace(/\(\d+\)$/, "").replace(/\d+$/, "").replace(/\s+/g, "");
  const c = [...n];
  if (c.length <= 1) return c.length ? c[0] + "O" : "";
  if (!/^[가-힣]+$/.test(n)) return c[0] + "O".repeat(c.length - 1);
  if (c.length === 2) return c[0] + "O";
  if (c.length === 3) return c[0] + "O" + c[2];
  return c[0] + "O".repeat(c.length - 2) + c[c.length - 1];
}

/** 교육과정(curOf L1206, C-14): 학년도 − 학년 ≥ 2024 이면 22개정 */
export const curOf = (year: number, grade: number): "22개정" | "15개정" => (Number(year) - Number(grade) >= 2024 ? "22개정" : "15개정");
/** 단원 이름에서 [중2]·(22개정) 떼기(cleanUnit L1544) */
export const cleanUnit = (u: string): string => String(u || "").replace(/^\[[^\]]+\]\s*/, "").replace(/\s*\((15|22)개정\)$/, "");
/** 난이도 단계 0(가장 어려움)~4(가장 쉬움)(diffRank L1546, C-16): 첫 글자 먼저, 아니면 선택 목록 순서 */
export function diffRank(v: string, order: string[] = []): number {
  const k = ({ "특": 0, "상": 1, "중": 3, "하": 4, "유": 1, "무": 3 } as Record<string, number>)[String(v || "").trim()[0]];
  if (k !== undefined) return k;
  const i = order.indexOf(v);
  return i < 0 ? 4 : Math.min(4, Math.round(i * 4 / Math.max(order.length - 1, 1)));
}
/** 난이도 보정(normValue L1523, C-15): basic 형식 과목의 난이도 '특별' → '특상' */
export const normValue = (layout: string, field: string, v: string): string =>
  layout === "basic" && field === "difficulty" && v === "특별" ? "특상" : v;

// ---- 우수자(명예의 전당, rHonorData L2732, C-21) ----
export type HonorGroup = "중1" | "중2" | "중3" | "고등";
export const HONOR_GROUPS: HonorGroup[] = ["중1", "중2", "중3", "고등"];
export interface HonorRow extends ScoreRow { semester: number; period: string; level: string; grade: number; school_name: string; name: string }
/** 그 시험(학기·중간/기말)의 유효 점수 ≥ 기준을 묶음(중1·중2·중3·고등)으로, 점수 내림차순 → 학교 → 이름 */
export function honorGroups<T extends HonorRow>(rows: T[], sem: number, period: string, cut: number, on: Record<HonorGroup, boolean>): [HonorGroup, T[]][] {
  const sel = rows.filter((r) => r.semester === sem && r.period === period && isValid(r) && Number(r.score) >= cut);
  const g: Record<HonorGroup, T[]> = { 중1: [], 중2: [], 중3: [], 고등: [] };
  for (const r of sel) { const k = (r.level === "고" ? "고등" : `중${r.grade}`) as HonorGroup; g[k]?.push(r); }
  for (const k of HONOR_GROUPS) g[k].sort((a, b) => Number(b.score) - Number(a.score) || a.school_name.localeCompare(b.school_name) || a.name.localeCompare(b.name));
  return HONOR_GROUPS.filter((k) => on[k] && g[k].length).map((k) => [k, g[k]]);
}
/** 두 단 나누기(L2741~L2742): 줄 수+2 가 적은 쪽(같으면 왼쪽)에 묶음을 넣음 */
export function honorCols<T>(groups: [HonorGroup, T[]][]): [HonorGroup, T[]][][] {
  const cols: [HonorGroup, T[]][][] = [[], []], h = [0, 0];
  for (const [k, v] of groups) { const c = h[0] <= h[1] ? 0 : 1; cols[c].push([k, v]); h[c] += v.length + 2; }
  return cols;
}

// ---- W-HUB 칸 ↔ 원본 칸 ----
/** 학년 글자 '중2' → 학교급 '중'·학년 2 */
export function gradeParts(g: string): { level: string; grade: number } | null {
  const m = /^(중|고)([123])$/.exec(g);
  return m ? { level: m[1], grade: Number(m[2]) } : null;
}
/** 지금 학년도(1월 기준, 한국 시간, 57번 5절 4) */
export const thisSchoolYear = (now = new Date()): number => Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(now));
