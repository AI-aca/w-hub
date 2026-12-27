// 실전특강 › 평가 › 반 명단의 '이 학기에 들어가는 모의고사' 묶음(원장님 12-19 '시험은 위 띠의 모의고사 하나뿐' · 12-27 항목 209 — 왼쪽 메뉴에서 빼고 평가 화면 안으로): 이 학기에 이은 시험 목록과 [점수 넣기] 길만 있다.
//   점수를 넣는 화면은 모의고사 › 성적 입력 하나다(여기에 새 입력 칸을 만들지 않는다). 과목 선생님이 자기 과목 칸만 고치는 규칙도 그 화면에 있다.
import { html, nothing, type TemplateResult } from "lit-html";
import { ref } from "lit-html/directives/ref.js";
import { api } from "../../shared/core/api";
import { href } from "../../shared/core/route";
import { errMsg } from "../../shared/ui/ui";
import { failHere, unbound } from "../../shared/ui/net";
import { EV } from "../../shared/core/class_words";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { termGo } from "./cond";
import { dlabel, S } from "./state";

interface Round { id: number; no: number; assessment_id: number; name: string; school_year: number; mock_round: number; on_date: string | null; has: boolean }
const M = { term: 0, at: 0, busy: false, rounds: null as Round[] | null, takers: new Map<number, number>(), err: "" };
const FRESH_MS = 10_000; // 모의고사에서 점수를 넣고 돌아오면 다시 읽는다

async function load(app: App): Promise<void> {
  const t = S.termId;
  if (M.term !== t) M.rounds = null;
  M.term = t; M.busy = true; M.err = "";
  try {
    const d = await api<{ rounds: Round[]; mocks: { id: number; takers: number }[] }>("evalRounds", { term_id: t });
    if (M.term !== t) return;
    M.rounds = d.rounds; M.takers = new Map(d.mocks.map((x) => [x.id, x.takers]));
  } catch (e) { if (M.term !== t) return; M.err = errMsg(e); }
  M.busy = false; M.at = Date.now();
  app.redraw();
}

/** 옛 주소(…/mockscore)로 들어옴: 위 반 명단과 이 목록을 모두 받은 뒤 이 묶음으로 한 번 굴린다(ref 는 그릴 때마다 새 함수여야 다시 불린다) */
let jump = false;
export const jumpToMocks = (): void => { jump = true; };
const land = (ready: boolean) => ref((el) => {
  if (!ready || !jump || !(el instanceof HTMLElement) || !M.rounds || M.term !== S.termId) return;
  jump = false;
  queueMicrotask(() => { el.scrollIntoView({ block: "start" }); el.focus({ preventScroll: true }); });
});

/** ready = 위에 놓인 것(반 명단)이 다 그려졌는가 */
export function mockSection(app: App, ready = true): TemplateResult {
  // 평가 화면을 그리다 부르는 읽기 — 방금 누른 단추를 바쁜 모양으로 만들지 않는다(unbound)
  if (M.term !== S.termId || (!M.busy && Date.now() - M.at > FRESH_MS)) void unbound(() => load(app));
  // me.areas 에는 켜진 영역만 온다 — 모의고사 영역이 꺼져 있으면 권한이 없는 것과 같다
  const on = app.me.areas.some((a) => a.workspace_id === app.ws && a.area === "scores_mock" && a.ready);
  const see = on && can(app, "scores_mock", "viewer"), ed = on && can(app, "scores_mock", "editor");
  const name = (r: Round) => `${r.school_year}학년도 ${r.mock_round}회 · ${r.name}`;
  const table = (rs: Round[]) => html`<div class="tbox" style="overflow:auto"><table class="t" aria-label="학기 모의고사 점수 표"><thead><tr><th>회차</th><th>모의고사</th><th>시험 날</th><th>응시</th><th>점수</th>${ed ? html`<th>점수 넣기</th>` : nothing}</tr></thead>
    <tbody>${rs.map((r) => html`<tr><td>${r.no}회</td><td>${see ? html`<a href=${href(app.ws, "mock", String(r.assessment_id), "total")} title="모의고사 종합성적으로 갑니다">${name(r)}</a>` : name(r)}</td>
      <td style="white-space:nowrap">${r.on_date ? dlabel(r.on_date) : "-"}</td><td>${M.takers.has(r.assessment_id) ? `${M.takers.get(r.assessment_id)}명` : "-"}</td><td>${r.has ? "있음" : html`<span class="note">아직 없음</span>`}</td>
      ${ed ? html`<td><a class="btn sm" href=${href(app.ws, "mock", String(r.assessment_id), "input")} aria-label=${`${r.no}회 점수 넣기`}>점수 넣기</a></td>` : nothing}</tr>`)}</tbody></table></div>`;
  const body = M.err ? failHere(M.err, () => { M.term = 0; app.redraw(); })
    : !M.rounds || M.term !== S.termId ? html`<div class="loading">불러오는 중…</div>`
    : html`${ed ? nothing : html`<div class="callout" role="note" data-testid="need-mock" style="margin-bottom:var(--sp-3)">모의고사 입력 권한이 필요합니다 — 관리에 요청</div>`}
      ${M.rounds.length ? table(M.rounds) : html`<div class="empty">이 학기에 이은 ${EV}가 없습니다. ${can(app, "scores_weekly", "admin") ? html`${termGo(app, "rules", "평가·경보 기준")}에서 이을 시험을 고릅니다.` : "관리자에게 요청하세요."}</div>`}
      <p class="note">점수는 모의고사 › 성적 입력 한 곳에서 넣습니다. 여기는 이 학기 평가 · 리포트에 들어가는 시험만 보입니다.</p>`;
  return html`<section class="card" tabindex="-1" aria-label=${`이 학기에 들어가는 ${EV}`} data-testid="term-mocks" style="margin-top:var(--sp-3);outline:none" ${land(ready)}><div class="ch"><b>이 학기에 들어가는 ${EV}</b></div><div class="cb">${body}</div></section>`;
}
