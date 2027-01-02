// 모의면접 일정의 자료 모양 · 학생 이름 · 잡힌 일정 글 + 일정 표 아래 세 묶음(면접관별 인원 · 아직 안 잡힌 학생 · 학생 검색).
//   옛 외고 사이트(76b8f32) mock_iv.js renderBottom 288~303 · slotSummary 308~311 · renderSearch 312~317. 네 번째 상자 '확인 필요'는 화면 맨 위에 그대로 둔다.
//   학생 · 칸은 admMockGet 이 이미 보낸 것만 쓴다(서버 바뀜 없음). 작업공간 A 는 탭(영재학교 · 과학고)마다 따로 센다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import type { App } from "../../shell/app";
import { dayLabel } from "./fowords";
import { label } from "./state";

export interface Day { id: number; school_year: number; day_date: string; category: string; start_time: string; end_time: string; slot_minutes: number; breaks: string[]; interviewers: string[]; ver: number; times: string[] }
export interface Slot { id: number; day_id: number; slot_time: string; interviewer: string; student_id: string; round: number; ver: number }
export interface Stu { id: string; name: string; name_no: number; same_tag?: string; hidden: boolean; target_school: string; /** 참고용 학생(작업공간 B) — 새로 넣지 않음, 이미 든 칸은 그대로 보임 */ ref?: boolean; /** 옛 서버의 답(same_tag 가 없을 때)에서만 쓴다: 이름 · 번호가 같은 학생이 또 있을 때 현재 학교 · 센터 */ who?: string; other_center?: boolean; /** 작업공간 A: 영재학교 · 과학고 지원학교가 둘 다 없음(두 탭 모두에 나옴) */ undecided?: boolean }
export interface Resp { school_year: number; /** 서버가 돌려준 구분: 'gifted' 영재학교 · '' 과학고(작업공간 B 는 늘 '') */ kind: "" | "gifted"; days: Day[]; slots: Slot[]; students: Stu[]; schools: { school_name: string; actual_date: string; ver: number }[]; school_names: string[]; warnings: string[]; warn_cells: number[] }

export const stuName = (s: Stu | undefined) => (!s ? "(알 수 없는 학생)" : s.other_center ? "(다른 센터 학생)" : `${label(s)}${s.who && s.same_tag === undefined ? ` (${s.who})` : ""}${s.ref ? " (참고용)" : ""}${s.hidden ? " (숨김)" : ""}`);

/** 이 학년도 날짜들에 쓴 면접관 이름(먼저 나온 차례, 옛 knownInterviewers 345) */
export const knownWho = (d: Resp | null): string[] => [...new Set((d?.days ?? []).flatMap((x) => x.interviewers))];

/** 잡힌 칸 하나 + 그 날짜 */
export interface Got { s: Slot; date: string }
/** 학생 번호 → 잡힌 칸들(날짜 · 시각 차례) */
export function gotBy(d: Resp): Map<string, Got[]> {
  const date = new Map(d.days.map((x) => [x.id, x.day_date])), m = new Map<string, Got[]>();
  for (const s of d.slots) { const at = date.get(s.day_id); if (at) m.set(s.student_id, [...(m.get(s.student_id) ?? []), { s, date: at }]); }
  for (const a of m.values()) a.sort((p, q) => (p.date + p.s.slot_time).localeCompare(q.date + q.s.slot_time));
  return m;
}
/** '1차 10/5(목) 09:00 면접관 1' */
export const gotText = (g: Got) => `${g.s.round === 2 ? 2 : 1}차 ${dayLabel(g.date)} ${g.s.slot_time} ${g.s.interviewer}`;

/** 이 칸(날짜 · 시각)에 이 차수로 넣으면 알릴 것(옛 openCellModal 445~449). others = 그 학생의 다른 칸 */
export function slotAlerts(others: Got[], date: string, time: string, round: 1 | 2): string[] {
  const clash = others.filter((g) => g.date === date && g.s.slot_time === time), same = others.filter((g) => g.s.round === round);
  return [...(clash.length ? [`같은 시간에 ${clash.map((g) => g.s.interviewer).join(", ")} 칸에도 들어가 있습니다.`] : []),
    ...(same.length ? [`이미 ${round}차가 잡혀 있습니다(${same.map((g) => gotText(g).slice(3)).join(" · ")}).`] : [])];
}
/** 고르지 않았을 때의 차수(서버 autoRound 와 같은 규칙): 다른 칸에 1차만 있으면 2차, 아니면 1차 */
export const autoOf = (others: Got[]): 1 | 2 => (others.some((g) => g.s.round === 1) && !others.some((g) => g.s.round === 2) ? 2 : 1);

const FIND = { ws: "", q: "" };
const MAX = 20;
export function mockSummary(app: App, d: Resp): TemplateResult {
  if (FIND.ws !== app.ws) Object.assign(FIND, { ws: app.ws, q: "" });
  const got = gotBy(d), iv = new Map<string, number>();
  for (const s of d.slots) iv.set(s.interviewer, (iv.get(s.interviewer) ?? 0) + 1);
  const ys = d.students.filter((s) => !s.other_center && (!s.ref || got.has(s.id))), open = ys.filter((s) => !s.hidden && !s.ref);
  const none = open.filter((s) => !got.has(s.id)), only1 = open.filter((s) => { const a = got.get(s.id) ?? []; return a.some((g) => g.s.round === 1) && !a.some((g) => g.s.round === 2); });
  const names = (a: Stu[]) => (a.length ? `: ${a.map(stuName).join(", ")}` : "");
  const q = FIND.q.trim(), hit = q ? ys.filter((s) => s.name.includes(q)) : [];
  const box = (t: string, body: unknown) => html`<section class="card" style="margin:0" aria-label=${t}><div class="ch"><h3>${t}</h3></div><div class="cb" style="display:grid;gap:6px;overflow-wrap:anywhere">${body}</div></section>`;
  return html`<div data-testid="mock-sum" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:12px;align-items:start">
    ${box("면접관별 인원", iv.size ? [...iv].map(([w, n]) => html`<div>${w} · ${n}명</div>`) : html`<div class="note">아직 없음</div>`)}
    ${box("아직 안 잡힌 학생", html`<div>한 번도 없음 ${none.length}명${names(none)}</div><div>1차만 있음 ${only1.length}명${names(only1)}</div>`)}
    ${box("학생 검색", html`<input class="sel" type="search" aria-label="학생 이름 검색" placeholder="학생 이름 검색" .value=${live(FIND.q)} @input=${(e: Event) => { FIND.q = (e.target as HTMLInputElement).value; app.redraw(); }}>
      <div aria-live="polite" style="display:grid;gap:6px">${!q ? nothing : !hit.length ? html`<div class="note">없음</div>`
        : hit.slice(0, MAX).map((s) => html`<div><b>${stuName(s)}</b>${s.target_school ? html` <span class="note">${s.target_school}</span>` : nothing}<br>${(got.get(s.id) ?? []).map(gotText).join(" · ") || "아직 없음"}</div>`)}
      ${hit.length > MAX ? html`<div class="note">${hit.length}명 가운데 ${MAX}명까지 보입니다. 이름을 더 써 주세요.</div>` : nothing}</div>`)}
  </div>`;
}
