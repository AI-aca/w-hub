// 시간표 · 진도를 열면 지금 자리부터 보이게 하는 셈(순수 함수 — DB 없이 시험, tests/server/open_at_test.ts)
interface Ses { on_date: string; kind: string; week_label: string; cells: { subject_id: number | null }[] }

/** 지난 회차를 숨길까. pick = 사람이 [지난 회차 숨기기]를 눌러 정한 것(null = 아직 안 정함).
 *  안 정했으면 지난 회차와 남은 회차(오늘 포함)가 둘 다 있을 때만 숨긴다 — 끝난 학기는 모두 보인다 */
export function pastHidden(pick: boolean | null, dates: readonly string[], today: string): boolean {
  return pick ?? (dates.some((d) => d < today) && dates.some((d) => d >= today));
}

/** 진도 주차마다 그 분야(수학 · 과학) 수업의 첫날 · 끝날. 주차 이름이 같은 수업 회차로 찾고, 수업이 없는 주차는 빈 글 */
export function weekSpans<W extends { label: string }>(weeks: readonly W[], sessions: readonly Ses[], inCat: (subjectId: number) => boolean): (W & { from: string; to: string })[] {
  return weeks.map((w) => {
    const days = sessions.filter((s) => s.kind === "class" && s.week_label.trim() === w.label.trim() && s.cells.some((c) => c.subject_id != null && inCat(c.subject_id))).map((s) => s.on_date).sort();
    return { ...w, from: days[0] ?? "", to: days.at(-1) ?? "" };
  });
}
