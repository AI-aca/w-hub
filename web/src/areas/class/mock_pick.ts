// 실전특강 과정의 학년도 모의고사 목록과 석차 기준. 어느 시험이 평가 · 리포트에 드는지는 사람이 고르지 않는다(원장님 12-31 — '평가 · 리포트에 넣기' 체크 칸을 없앰):
//   그 학기 기간(시작 날 ~ 끝 날)에 봤고 이 과정 학생이 한 명이라도 점수가 있는 시험이 저절로 든다(서버 보기 class.term_rounds, 0064). 과정 밖 학생만 본 시험은 여기에도 보이지 않는다.
//   설정 › 평가·경보 기준에만 있다(점수는 모의고사 메뉴에서만 넣음). 석차 기준은 과정마다 하나 — 어느 학기에서 바꿔도 같다(termMockSave).
import { html, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { EV } from "../../shared/core/class_words";
import { josa } from "../../shared/core/josa";
import { href } from "../../shared/core/route";
import { failHere } from "../../shared/ui/net";
import { ask, errMsg, nw, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { dlabel, S } from "./state";
import { weeklyDirty } from "./week_state";

/** of = 지금 수강생 · took = 그 가운데 응시한 학생 · scored = 그 가운데 점수가 들어온 학생(서버가 아직 안 보내면 없음) · takers = 특강 밖까지 모든 응시자 · has = 이 과정 학생의 점수가 있음 · no = 이 학기 평가의 회차 번호(이 학기 평가에 안 들어가면 null) · own_date = 모의고사에 날짜가 없을 때 쓰던 날 · total_off = 모의고사 설정에서 '모의 종합 반영'을 끈 시험(평가에 안 듦) · late = 이 학기가 끝난 뒤 시험(이 학기 끝 날 · 들어갈 학기 이름, 아직 없으면 null) · early = 이 학기가 시작하기 전 시험(이 학기 시작 날 · 들어가는 학기 이름) */
interface Mock { assessment_id: number; name: string; school_year: number; mock_round: number; on_date: string | null; mock_date: string | null; own_date: string | null; takers: number; of?: number; took?: number; scored?: number; has: boolean; no: number | null; total_off?: boolean; ver: number; rank_basis: string; late: { ends_on: string; next: string | null } | null; early?: { starts_on: string; next: string | null } | null }
const M = { term: 0, at: 0, busy: false, saving: false, year: null as number | null, list: null as Mock[] | null, err: "" };
const FRESH_MS = 10_000; // 모의고사에서 점수를 넣고 돌아오면 다시 읽는다

async function load(app: App): Promise<void> {
  const t = S.termId;
  if (M.term !== t) M.list = null;
  M.term = t; M.busy = true; M.err = "";
  try {
    const d = await api<{ year: number | null; year_mocks: Mock[] }>("evalRounds", { term_id: t });
    if (M.term !== t) return;
    M.year = d.year; M.list = d.year_mocks;
  } catch (e) { if (M.term !== t) return; M.err = errMsg(e); }
  M.busy = false; M.at = Date.now();
  app.redraw();
}
const no = (r: Mock) => `${r.school_year}학년도 ${r.mock_round}회`;
/** 석차 기준을 저장하고 다시 읽는다. 평가 · 관리 대상 · 리포트도 다시 계산하게 한다 */
async function save(app: App, r: Mock, more: Record<string, unknown>, done: string): Promise<void> {
  if (M.saving) return;
  M.saving = true; app.redraw();
  try {
    await api("termMockSave", { term_id: M.term, assessment_id: r.assessment_id, ver: r.ver, ...more });
    weeklyDirty.n++;
    toast(done, "ok");
  } catch (e) { toast(errMsg(e), "bad"); } finally {
    await load(app); M.saving = false; app.redraw();
  }
}
async function basis(app: App, r: Mock, el: HTMLSelectElement): Promise<void> {
  const v = el.value, ko = (x: string) => (x === "all" ? "응시자 전체" : "특강 수강생");
  // 점수가 있는 회는 석차 · 백분위가 다시 계산되므로 묻는다(총괄 결정 12-23)
  if (r.has && !(await ask("석차 기준 바꾸기", `${no(r)}(${r.name})의 석차 기준을 '${ko(r.rank_basis)}' → ${josa(`'${ko(v)}'`, "으로")} 바꾸면 평가 · 리포트에서 이 회의 석차 · 상위 %가 다시 계산됩니다. 모의고사 점수는 그대로입니다. 바꿀까요?`, "바꾸기"))) { el.value = r.rank_basis; return; }
  await save(app, r, { rank_basis: v }, "석차 기준을 바꿨습니다.");
}
const dayKo = (v: string): string => { const [, m, d] = v.split("-").map(Number); return `${m}월 ${d}일`; };
/** 이 학기 기간 밖에 본 시험: 그날이 든 학기 이름을 적는다(총괄 12-29) */
function outNote(next: string | null, none: string, term: string): string { return next == null ? `${none}(${term})` : `'${next}' 평가에 들어갑니다(${term})`; }
/** 이 학기 평가에 드는지 한 칸 */
function inTerm(app: App, r: Mock): TemplateResult {
  const note = (t: unknown) => html`<span class="note">${t}</span>`;
  if (r.no != null) return html`<b>${r.no}회</b>`;
  if (r.total_off) return html`<span class="note" data-testid="total-off">모의 종합 반영을 끈 시험이라 안 들어감</span>`;
  if (r.late) return note(outNote(r.late.next, "들어갈 학기가 아직 없습니다", `이 학기는 ${dayKo(r.late.ends_on)}까지`));
  if (r.early) return note(outNote(r.early.next, "이 날이 든 학기가 없습니다", `이 학기는 ${dayKo(r.early.starts_on)}부터`));
  if (!r.on_date) return html`<span class="note bad">시험 날이 없어 아직 안 들어감 — ${can(app, "scores_mock", "editor") ? html`<a href=${href(app.ws, "mock", String(r.assessment_id), "settings")}>모의고사 설정</a>에서 시행일을 넣으세요` : "모의고사 관리 선생님이 시행일을 넣으면 들어갑니다"}</span>`;
  return note(r.has ? "-" : "점수를 넣으면 들어갑니다");
}

/** 응시 칸: 수강생 몇 명 가운데 몇 명이 봤는지. 수강생이 없는 과정은 모든 응시자 */
const tookText = (r: Mock): string => (r.of ? `${r.of}명 중 ${r.took}명` : `${r.takers}명`);
/** 점수 칸: 본 수강생 몇 명 가운데 몇 명의 점수가 들어왔는지. 지금 수강생의 점수는 없고 그만둔 학생의 점수만 있으면 그렇게 적는다(그 시험도 이 학기 평가의 회차에 든다 — 0064, 총괄 01-01) */
const scoredText = (r: Mock): string | TemplateResult => r.scored ? `${r.took}명 중 ${r.scored}명`
  : r.has ? (r.of == null ? "있음" : html`<span class="note" data-testid="left-only">그만둔 학생 점수만 있음</span>`) : html`<span class="note">아직 없음</span>`;

/** 학년도 모의고사 표 */
export function mockPick(app: App): TemplateResult {
  if (M.term !== S.termId || (!M.busy && !M.saving && Date.now() - M.at > FRESH_MS)) void load(app);
  if (M.err) return failHere(M.err, () => { M.term = 0; app.redraw(); });
  if (!M.list || M.term !== S.termId) return html`<div class="loading">불러오는 중…</div>`;
  const open = app.me.areas.some((a) => a.workspace_id === app.ws && a.area === "scores_mock" && a.ready);
  const see = open && can(app, "scores_mock", "viewer"), ad = can(app, "scores_weekly", "admin");
  if (!M.list.length) return html`<div class="empty">${M.year != null ? `${M.year}학년도 ${EV} 가운데 이 과정 학생이 본 시험이 아직 없습니다. 모의고사 메뉴에서 시험을 만들면 여기에 보입니다.`
    : `이 과정이 몇 학년도인지 알 수 없어 ${EV}를 찾지 못했습니다. 실전특강 설정에서 과정의 학년도를 고르면 그 학년도의 ${EV}가 보입니다.`}</div>`;
  return html`<div class="tbox" style="overflow:auto"><table class="t" aria-label="평가에 드는 모의고사 표"><thead><tr><th>모의고사 회차</th><th>시험 이름</th><th>시험 날</th><th title="수강생 가운데 이 시험을 본 학생">응시</th><th title="시험을 본 수강생 가운데 점수가 들어온 학생">점수 들어옴</th><th>이 학기 평가</th><th>석차 기준</th></tr></thead>
    <tbody>${M.list.map((r) => html`<tr><td class="nw">${no(r)}</td><td>${see ? html`<a href=${href(app.ws, "mock", String(r.assessment_id), "total")} title="모의고사 종합성적으로 갑니다">${r.name}</a>` : r.name}</td>
      <td class="nw">${r.on_date ? nw(dlabel(r.on_date)) : "-"}</td><td class="nw">${tookText(r)}</td><td class="nw">${scoredText(r)}</td><td>${inTerm(app, r)}</td>
      <td>${r.total_off ? html`<span class="note">-</span>` : ad ? html`<select class="sel" style="min-width:120px;text-align:center;text-align-last:center" aria-label=${`${no(r)} 석차 기준`} ?disabled=${M.saving} @change=${(e: Event) => void basis(app, r, e.target as HTMLSelectElement)}>
        <option value="course" .selected=${live(r.rank_basis === "course")}>특강 수강생</option><option value="all" .selected=${live(r.rank_basis === "all")}>응시자 전체</option></select>` : r.rank_basis === "all" ? "응시자 전체" : "특강 수강생"}</td></tr>`)}</tbody></table></div>
    <p class="note">${M.year != null ? `${M.year}학년도 ${EV} 가운데 이 과정 학생이 본 시험과 아직 아무도 점수가 없는 시험입니다. ` : ""}이 학기 기간에 봤고 이 과정 학생의 점수가 한 명이라도 있으면 평가 · 학생 리포트에 저절로 들어갑니다. 모의고사 설정에서 모의 종합 반영을 끈 시험은 평가에 들어가지 않습니다.</p>`;
}
