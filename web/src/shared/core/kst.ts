// 한국 날짜·시각 — 화면의 '오늘'은 이 한 곳에서 만든다. 서버(supabase/functions/api/areas/core/home.ts todayKST)와 같은 규칙:
//   UTC 시각 + 9시간의 날짜(한국은 일광 절약 시간이 없음). 브라우저의 지역 시간대는 쓰지 않는다 —
//   시간대가 다른 PC·시험 기계(UTC)에서 서버와 다른 날을 세면 홈 카드 수와 화면 수가 어긋난다(PR #305 CI, click_audit_fix 10-2).
const shift = (d: Date): Date => new Date(d.getTime() + 9 * 3600_000);
/** 한국 날짜 'YYYY-MM-DD' */
export const kstDay = (d: Date = new Date()): string => shift(d).toISOString().slice(0, 10);
/** 끝나는 때(그 순간부터 닫힘) → 열려 있는 마지막 한국 날짜. 3월 1일 0시에 끝나면 2월 28일(윤년 29일) */
export const lastDay = (end: string): string => kstDay(new Date(Date.parse(end) - 1));
/** 한국 연도 */
export const kstYear = (d: Date = new Date()): number => shift(d).getUTCFullYear();
/** 한국 달(1~12) */
export const kstMonth = (d: Date = new Date()): number => shift(d).getUTCMonth() + 1;
/** 파일 이름용 'YYYYMMDD'(한국 날짜) */
export const kstStamp = (d: Date = new Date()): string => kstDay(d).replace(/-/g, "");
/** 한국 시각 'HH:MM' */
export const kstHm = (d: Date = new Date()): string => shift(d).toISOString().slice(11, 16);
