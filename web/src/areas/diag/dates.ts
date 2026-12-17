// 온라인 진단 화면들이 함께 쓰는 응시 날짜 규칙(채점 관리 · 응시 기록 · 성적표). 모두 한국 날짜 기준 — 이 PC 의 시간대와 상관없이 같은 응시는 같은 해·같은 '최근'.
//   응시일(test_date, 날짜 글자) 그대로 → 없으면 제출 시각 → 없으면 시작 시각을 한국 시각의 날짜로. 서버 통계(areas/diag/stats.ts 의 year)와 같은 차례(test_date → 제출).
//   원본: 응시 연도 = 응시일의 해 · 최근 1개월 = 오늘에서 달을 하나 뺀 날 이후(날짜가 없으면 뺌).

const SEOUL = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
/** 시각 → 한국 날짜 'YYYY-MM-DD'(못 읽으면 "") */
export const seoulDay = (d: Date): string => (Number.isNaN(d.getTime()) ? "" : SEOUL.format(d));

export interface DatedRow { test_date?: string | null; submitted_at?: string | null; started_at?: string | null }
/** 응시 날짜(한국 'YYYY-MM-DD', 없으면 "") */
export function diagDay(r: DatedRow): string {
  if (r.test_date && /^\d{4}-\d{2}-\d{2}/.test(String(r.test_date))) return String(r.test_date).slice(0, 10);
  const at = r.submitted_at || r.started_at;
  return at ? seoulDay(new Date(at)) : "";
}
/** 응시 연도('YYYY', 없으면 "") */
export const diagYear = (r: DatedRow): string => diagDay(r).slice(0, 4);
/** 목록의 응시 연도들(새 해 먼저) */
export const diagYears = (rows: DatedRow[]): string[] => [...new Set(rows.map(diagYear).filter((y) => /^\d{4}$/.test(y)))].sort((a, b) => b.localeCompare(a));
/** 응시 날짜가 한 달 안(한국 날짜로 오늘에서 달을 하나 뺀 날 이후). now 는 시험용 */
export function diagRecent(r: DatedRow, now: Date = new Date()): boolean {
  const d = diagDay(r);
  if (!d) return false;
  const ago = new Date(now.getTime());
  ago.setMonth(ago.getMonth() - 1);
  return d >= seoulDay(ago);
}
