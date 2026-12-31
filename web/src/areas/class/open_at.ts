// 시간표 · 진도를 열면 지금 자리부터 보이게 하는 셈(순수 함수 — DB 없이 시험, tests/server/open_at_test.ts)
interface Ses { on_date: string; kind: string; week_label: string; cells: { subject_id: number | null }[] }

/** 지난 회차를 숨길까. pick = 사람이 [지난 회차 숨기기]를 눌러 정한 것(null = 아직 안 정함).
 *  안 정했으면 지난 회차와 남은 회차(오늘 포함)가 둘 다 있을 때만 숨긴다 — 끝난 학기는 모두 보인다 */
export function pastHidden(pick: boolean | null, dates: readonly string[], today: string): boolean {
  return pick ?? (dates.some((d) => d < today) && dates.some((d) => d >= today));
}

/** 수업 날 토막 [처음, 끝] */
export type Span = [string, string];
/** 날짜 글(YYYY-MM-DD)에 n 일 더하기 · 그 주 월요일 */
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const monday = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
/** 날짜들을 토막으로. 같은 주차 이름이 멀리 떨어진 두 수업에 적혀 있으면 처음 ~ 끝이 그 사이의 다른 주를 모두 덮으므로, 날 사이가 7일을 넘으면 나눈다
 *  (총괄 지시 12-29 — 서버 lib/week_days.ts spansOf 와 같은 셈) */
export function daySpans(dates: readonly string[]): Span[] {
  const out: Span[] = [];
  for (const d of [...new Set(dates)].sort()) { const last = out.at(-1); if (last && d <= addDays(last[1], 7)) last[1] = d; else out.push([d, d]); }
  return out;
}
export const hit = (L: readonly Span[], d: string) => L.some(([a, b]) => a <= d && d <= b);
const hitCal = (L: readonly Span[], d: string) => L.some(([a, b]) => monday(a) <= d && d <= addDays(monday(b), 6));

/** 지금 주: 오늘이 든 주(수업 날짜 토막) → 오늘이 든 달력 주(월~일 — 주말 수업 주의 평일도 그 주, 항목 117 A37) → 오늘 앞에 가장 늦게 시작한 주 → 첫 주 */
export function nowOf<W>(ws: readonly W[], spans: (w: W) => readonly Span[], d: string): W | undefined {
  const began = (w: W) => spans(w).filter(([a]) => a <= d).at(-1)?.[0] ?? "";
  return ws.find((w) => hit(spans(w), d)) ?? ws.find((w) => hitCal(spans(w), d))
    ?? ws.filter(began).sort((x, y) => began(x).localeCompare(began(y))).at(-1) ?? ws[0];
}
/** nowOf 가 고른 주에 붙일 말: 이번 주(달력 월~일)에 든 수업 주면 '이번 주', 이번 주에 수업이 없으면 '마지막 수업 주'(지난 주) · '첫 수업 주'(아직 시작 전). 수업 날이 없으면 빈 글 */
export function wordOf(spans: readonly Span[], d: string): string {
  const a = spans[0]?.[0];
  if (!a) return "";
  return hit(spans, d) || hitCal(spans, d) ? "이번 주" : a > d ? "첫 수업 주" : "마지막 수업 주";
}

/** 진도 주차 하나의 그 분야(수학 · 과학) 수업 날 토막. 주차 이름이 같은 수업 회차로 찾는다 — 다른 분야만 있는 회차 · 휴강은 빼고, 수업이 없는 주차는 빈 목록 */
export function catSpans(label: string, sessions: readonly Ses[], inCat: (subjectId: number) => boolean): Span[] {
  return daySpans(sessions.filter((s) => s.kind === "class" && s.week_label.trim() === label.trim() && s.cells.some((c) => c.subject_id != null && inCat(c.subject_id))).map((s) => s.on_date));
}
