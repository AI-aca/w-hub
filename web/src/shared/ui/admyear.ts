// 입시 학년도 고르기(항목 117 2절 표 20): 입시 학년도를 넣는 칸은 모두 이 고르기 하나로(숫자 칸을 쓰지 않음).
//   고를 값 = 올해 학년도(3월 기준 — shared/core/grade.ts gradeYear)부터 3년 뒤까지 + 그 화면 자료에 이미 있는 학년도 + 지금 값.
//   이미 저장된 학년도가 범위 밖이어도 고르기에 남아 그대로 고칠 수 있다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { gradeYear } from "../core/grade";

const ok = (v: unknown): v is string | number => v != null && /^\d{4}$/.test(String(v).trim());

/** 고를 학년도(오래된 것부터) */
export function admYears(have: readonly unknown[] = [], cur: unknown = ""): string[] {
  const s = new Set<string>();
  const y = gradeYear();
  for (let i = 0; i <= 3; i++) s.add(String(y + i));
  for (const h of [...have, cur]) if (ok(h)) s.add(String(h).trim());
  return [...s].sort();
}

/** 학생 학년으로 정한 입시 학년도 처음 값(항목 117 2절 표 30): 중1 입학 연도 + 3(중3 = 다음 학년도 입시).
 *  학년을 모르거나 이미 중3 을 지났으면(고·졸업) 다음 학년도 */
export function admYearOf(entryYear: number | null | undefined): string {
  const next = gradeYear() + 1;
  return String(entryYear != null && entryYear + 3 >= next ? entryYear + 3 : next);
}

/** 보고 있는 명단(view)과 다른 학년도로 들어갈 때 넣기 전에 알림(찾기 시험 여섯째 3절). 명단이 '관리 중 전체'(view 빈 값)거나 같으면 없음. who = 문장의 임자말("가상가 학생은") */
export const admYearAway = (view: string | undefined, year: string, who: string): TemplateResult | typeof nothing => (view && year && view !== year
  ? html`<div class="callout al-in" role="status" data-testid="year-away" style="margin:8px 0"><span>${who} <b>${year}학년도</b> 입시 명단에 들어갑니다. 지금 보는 ${view}학년도 명단에는 나오지 않습니다.</span></div>` : nothing);

/** 입시 학년도 고르기 칸. blank = 빈 값 선택지 글자(없으면 빈 값을 고를 수 없음) */
export function admYearSel(o: { value: string; onChange: (v: string) => void; have?: readonly unknown[]; label?: string; blank?: string; disabled?: boolean; style?: string; cls?: string; suffix?: string; bad?: boolean }): TemplateResult {
  const ys = admYears(o.have, o.value);
  return html`<select class=${o.cls ?? "sel"} aria-label=${o.label ?? "입시 학년도"} style=${o.style ?? ""} ?disabled=${o.disabled} aria-invalid=${o.bad ? "true" : nothing} .value=${live(o.value)}
    @change=${(e: Event) => o.onChange((e.target as HTMLSelectElement).value)}>
    ${o.blank != null ? html`<option value="" ?selected=${!o.value}>${o.blank}</option>` : nothing}
    ${ys.map((y) => html`<option value=${y} ?selected=${y === o.value}>${y}${o.suffix ?? "학년도"}</option>`)}</select>`; // suffix: 화면 조건 줄과 같은 글이 필요하면 '학년도 입시'
}
