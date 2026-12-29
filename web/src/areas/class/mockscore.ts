// 실전특강 › 모의고사 점수(원장님 12-19 '시험은 위 띠의 모의고사 하나뿐' · 총괄 결정 12-25 묶음 다): 이 과정 학년도의 모의고사 전부와 [점수 넣기] 길만 있다.
//   목록은 학기와 상관없이 같다(원장님 12-29 "같은 학년도면 1회부터 다 보여야지") — 학기마다 다른 것은 '이 학기 평가' 칸(넣음 · 안 넣음)뿐.
//   점수를 넣는 화면은 모의고사 › 성적 입력 하나다(여기에 새 입력 칸을 만들지 않는다). 과목 선생님이 자기 과목 칸만 고치는 규칙도 그 화면에 있다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { href } from "../../shared/core/route";
import { errMsg } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { EV } from "../../shared/core/class_words";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { classCond, termGo } from "./cond";
import { dlabel, S } from "./state";

/** no = 이 학기 평가의 회차 번호(넣지 않은 시험은 null) */
interface Mock { assessment_id: number; name: string; school_year: number; mock_round: number; on_date: string | null; takers: number; has: boolean; no: number | null }
const M = { term: 0, at: 0, busy: false, year: null as number | null, list: null as Mock[] | null, err: "" };
const FRESH_MS = 10_000; // 모의고사에서 점수를 넣고 돌아오면 다시 읽는다

async function load(app: App): Promise<void> {
  const t = S.termId;
  if (M.term !== t) M.list = null;
  M.term = t; M.busy = true; M.err = "";
  try {
    const d = await api<{ year?: number | null; year_mocks?: Mock[]; rounds: Omit<Mock, "takers">[]; mocks: { id: number; takers: number }[] }>("evalRounds", { term_id: t });
    if (M.term !== t) return;
    // 서버가 아직 새 목록을 주지 않으면(배포 사이) 전처럼 이 학기 평가에 넣은 시험만
    M.year = d.year ?? null; M.list = d.year_mocks ?? d.rounds.map((x) => ({ ...x, takers: d.mocks.find((m) => m.id === x.assessment_id)?.takers ?? 0 }));
  } catch (e) { if (M.term !== t) return; M.err = errMsg(e); }
  M.busy = false; M.at = Date.now();
  app.redraw();
}

export function mockScoreMain(app: App): TemplateResult {
  if (M.term !== S.termId || (!M.busy && Date.now() - M.at > FRESH_MS)) void load(app);
  // me.areas 에는 켜진 영역만 온다 — 모의고사 영역이 꺼져 있으면 권한이 없는 것과 같다
  const on = app.me.areas.some((a) => a.workspace_id === app.ws && a.area === "scores_mock" && a.ready);
  const see = on && can(app, "scores_mock", "viewer"), ed = on && can(app, "scores_mock", "editor");
  const ad = can(app, "scores_weekly", "admin");
  const no = (r: Mock) => `${r.school_year}학년도 ${r.mock_round}회`;
  const table = (rs: Mock[]) => html`<div class="tbox" style="overflow:auto"><table class="t" aria-label="모의고사 점수 표"><thead><tr><th>모의고사 회차</th><th>시험 이름</th><th>시험 날</th><th>응시</th><th>점수</th><th>이 학기 평가</th>${ed ? html`<th>점수 넣기</th>` : nothing}</tr></thead>
    <tbody>${rs.map((r) => html`<tr><td class="nw">${no(r)}</td><td>${see ? html`<a href=${href(app.ws, "mock", String(r.assessment_id), "total")} title="모의고사 종합성적으로 갑니다">${r.name}</a>` : r.name}</td>
      <td style="white-space:nowrap">${r.on_date ? dlabel(r.on_date) : "-"}</td><td>${r.takers}명</td><td>${r.has ? "있음" : html`<span class="note">아직 없음</span>`}</td>
      <td>${r.no == null ? html`<span class="note">안 넣음</span>` : html`<b>넣음</b>${r.no === r.mock_round ? nothing : html` <span class="note">(이 학기 ${r.no}회)</span>`}`}</td>
      ${ed ? html`<td><a class="btn sm" href=${href(app.ws, "mock", String(r.assessment_id), "input")} aria-label=${`${no(r)} 점수 넣기`}>점수 넣기</a></td>` : nothing}</tr>`)}</tbody></table></div>`;
  const none = () => M.year != null ? `${M.year}학년도 ${EV}가 아직 없습니다. 모의고사 메뉴에서 시험을 만들면 여기에 보입니다.`
    : `이 과정이 몇 학년도인지 알 수 없어 ${EV}를 찾지 못했습니다. 실전특강 설정에서 과정 이름 앞에 학년도 네 자리를 적으면(예: 2028 …) 그 학년도의 ${EV}가 모두 보입니다.`;
  const body = M.err ? failHere(M.err, () => { M.term = 0; app.redraw(); })
    : !M.list || M.term !== S.termId ? html`<div class="loading">불러오는 중…</div>`
    : html`${ed ? nothing : html`<div class="callout" role="note" data-testid="need-mock" style="margin-bottom:var(--sp-3)">모의고사 입력 권한이 필요합니다 — 관리에 요청</div>`}
      ${M.list.length ? table(M.list) : html`<div class="empty">${none()}</div>`}
      <p class="note">${M.year != null ? `${M.year}학년도 ${EV}가 모두 보입니다. 어느 학기를 골라도 같은 목록입니다. ` : ""}'이 학기 평가'가 '넣음'인 시험만 이 학기 평가 · 학생 리포트에 들어갑니다.${ad ? html` 바꾸는 곳은 ${termGo(app, "rules", "평가·경보 기준")}입니다.` : nothing}</p>
      <p class="note">점수는 모의고사 › 성적 입력 한 곳에서 넣습니다.</p>`;
  return html`${head({ cond: classCond(app), title: `${EV} 점수` })}<div class="content">${body}</div>`;
}
