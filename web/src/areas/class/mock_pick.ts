// 실전특강 과정의 학년도 모의고사 목록과 '평가 · 리포트에 넣기' 체크칸(원장님 12-29 "그냥 리포트에 넣을 모의고사 선택하면 되는거 아닌가요?").
//   모의고사 점수 화면(점수 넣기 단추)과 설정 › 평가·경보 기준(석차 기준)이 같은 표 하나를 쓴다. 체크는 과정마다 하나 — 어느 학기에서 바꿔도 같다(termMockSave · termMockDelete).
//   학기 평가에는 체크된 시험 가운데 그 학기 기간(시작 날 ~ 끝 날) 안에 본 것이 들어간다(no = 그 학기 회차 번호, 안 들어가면 null).
import { html, nothing, type TemplateResult } from "lit-html";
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

/** on = 넣기 체크 · no = 이 학기 평가의 회차 번호(이 학기 평가에 안 들어가면 null) · own_date = 모의고사에 날짜가 없을 때 쓰던 날 · late = 이 학기가 끝난 뒤 시험(이 학기 끝 날 · 들어갈 학기 이름, 아직 없으면 null) · early = 이 학기가 시작하기 전 시험(이 학기 시작 날 · 들어가는 학기 이름) */
interface Mock { assessment_id: number; name: string; school_year: number; mock_round: number; on_date: string | null; mock_date: string | null; own_date: string | null; takers: number; has: boolean; no: number | null; on: boolean; /** 모의고사 설정에서 '모의 종합 반영'을 끈 시험(처음에 체크되지 않음) */ total_off?: boolean; ver: number; rank_basis: string; late: { ends_on: string; next: string | null } | null; early?: { starts_on: string; next: string | null } | null }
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
/** 저장하고 다시 읽는다. 평가 · 관리 대상 · 리포트도 다시 계산하게 한다 */
async function save(app: App, action: "termMockSave" | "termMockDelete", r: Mock, more: Record<string, unknown>, done: string): Promise<void> {
  if (M.saving) return;
  M.saving = true; app.redraw();
  try {
    await api(action, { term_id: M.term, assessment_id: r.assessment_id, ver: r.ver, ...more });
    weeklyDirty.n++;
    toast(done, "ok");
  } catch (e) { toast(errMsg(e), "bad"); } finally {
    await load(app); M.saving = false; app.redraw();
  }
}
/** 체크를 바꾼다. 점수가 있는 시험만 묻는다(점수가 없으면 달라지는 값이 없음) */
async function flip(app: App, r: Mock, el: HTMLInputElement): Promise<void> {
  const on = el.checked;
  if (r.has && !(await ask(on ? "평가 · 리포트에 넣을까요?" : "평가 · 리포트에서 뺄까요?",
    `${no(r)}(${r.name})를 ${on ? "넣으면 이 과정의 평가 · 관리 대상 · 학생 리포트가 이 시험을 넣어" : "빼면 이 과정의 평가 · 관리 대상 · 학생 리포트가 이 시험 없이"} 다시 계산됩니다. 이 과정의 다른 학기도 같습니다. 모의고사 점수는 그대로입니다.`, on ? "넣기" : "빼기"))) { el.checked = r.on; return; }
  await save(app, on ? "termMockSave" : "termMockDelete", r, {}, on ? "평가 · 리포트에 넣었습니다." : "평가 · 리포트에서 뺐습니다.");
}
async function basis(app: App, r: Mock, el: HTMLSelectElement): Promise<void> {
  const v = el.value, ko = (x: string) => (x === "all" ? "응시자 전체" : "특강 수강생");
  // 점수가 있는 회는 석차 · 백분위가 다시 계산되므로 묻는다(총괄 결정 12-23)
  if (r.has && !(await ask("석차 기준 바꾸기", `${no(r)}(${r.name})의 석차 기준을 '${ko(r.rank_basis)}' → ${josa(`'${ko(v)}'`, "으로")} 바꾸면 평가 · 리포트에서 이 회의 석차 · 상위 %가 다시 계산됩니다. 모의고사 점수는 그대로입니다. 바꿀까요?`, "바꾸기"))) { el.value = r.rank_basis; return; }
  await save(app, "termMockSave", r, { rank_basis: v }, "석차 기준을 바꿨습니다.");
}
/** 이 학기가 끝난 뒤 시험: 이 학기에서는 체크칸을 바꿀 수 없고, 어느 학기에 들어가는지를 적는다(총괄 12-29) */
function lateNote(r: Mock, l: NonNullable<Mock["late"]>): string {
  const [, m, d] = l.ends_on.split("-").map(Number), end = `이 학기는 ${m}월 ${d}일까지`;
  if (l.next == null) return `들어갈 학기가 아직 없습니다(${end})`;
  return r.on ? `'${l.next}' 평가에 들어갑니다(${end})` : `안 넣음 — '${l.next}'에서 넣을 수 있습니다(${end})`;
}
/** 이 학기가 시작하기 전 시험: 그날이 든 학기 이름을 적는다(체크칸은 전과 같이 바꿀 수 있음) */
function earlyNote(r: Mock, l: NonNullable<Mock["early"]>): string {
  const [, m, d] = l.starts_on.split("-").map(Number), from = `이 학기는 ${m}월 ${d}일부터`;
  if (l.next == null) return `이 날이 든 학기가 없습니다(${from})`;
  return `${r.on ? "" : "체크하면 "}'${l.next}' 평가에 들어갑니다(${from})`;
}
/** 체크했는데 이 학기 평가에 안 들어가는 까닭 */
function whyOut(app: App, r: Mock): TemplateResult | typeof nothing {
  if (r.late) return html` <span class="note">${lateNote(r, r.late)}</span>`;
  if (!r.on && r.total_off) return html` <span class="note" data-testid="total-off">모의 종합 반영을 끈 시험 — ${can(app, "scores_weekly", "admin") ? "체크하면 넣을 수 있습니다" : "관리 권한이 체크하면 들어갑니다"}</span>`;
  if (r.early) return html` <span class="note">${earlyNote(r, r.early)}</span>`;
  if (!r.on || r.no != null) return r.no != null && r.no !== r.mock_round ? html` <span class="note">이 학기 ${r.no}회</span>` : nothing;
  if (!r.on_date) return html` <span class="note bad">시험 날이 없어 아직 안 들어감 — ${can(app, "scores_mock", "editor") ? html`<a href=${href(app.ws, "mock", String(r.assessment_id), "settings")}>모의고사 설정</a>에서 시행일을 넣으세요` : "모의고사 관리 선생님이 시행일을 넣으면 들어갑니다"}</span>`;
  return nothing;
}

/** 학년도 모의고사 표. rank = 석차 기준 칸을 보인다(설정) · 없으면 점수 넣기 칸(모의고사 점수 화면) */
export function mockPick(app: App, rank = false): TemplateResult {
  if (M.term !== S.termId || (!M.busy && !M.saving && Date.now() - M.at > FRESH_MS)) void load(app);
  if (M.err) return failHere(M.err, () => { M.term = 0; app.redraw(); });
  if (!M.list || M.term !== S.termId) return html`<div class="loading">불러오는 중…</div>`;
  const open = app.me.areas.some((a) => a.workspace_id === app.ws && a.area === "scores_mock" && a.ready);
  const see = open && can(app, "scores_mock", "viewer"), ed = !rank && open && can(app, "scores_mock", "editor"), ad = can(app, "scores_weekly", "admin");
  if (!M.list.length) return html`<div class="empty">${M.year != null ? `${M.year}학년도 ${EV}가 아직 없습니다. 모의고사 메뉴에서 시험을 만들면 여기에 보입니다.`
    : `이 과정이 몇 학년도인지 알 수 없어 ${EV}를 찾지 못했습니다. 실전특강 설정에서 과정의 학년도를 고르면 그 학년도의 ${EV}가 모두 보입니다.`}</div>`;
  return html`<div class="tbox" style="overflow:auto"><table class="t" aria-label=${rank ? "평가에 넣는 모의고사 표" : "모의고사 점수 표"}><thead><tr><th>평가 · 리포트에 넣기</th><th>모의고사 회차</th><th>시험 이름</th><th>시험 날</th><th>응시</th><th>점수</th>${rank ? html`<th>석차 기준</th>` : nothing}${ed ? html`<th>점수 넣기</th>` : nothing}</tr></thead>
    <tbody>${M.list.map((r) => html`<tr><td>${ad ? html`<input type="checkbox" aria-label=${`${no(r)} 평가 · 리포트에 넣기`} .checked=${live(r.on)} ?disabled=${M.saving || !!r.late} @change=${(e: Event) => void flip(app, r, e.target as HTMLInputElement)}>` : r.late ? nothing : r.on ? html`<b>넣음</b>` : html`<span class="note">안 넣음</span>`}${whyOut(app, r)}</td>
      <td class="nw">${no(r)}</td><td>${see ? html`<a href=${href(app.ws, "mock", String(r.assessment_id), "total")} title="모의고사 종합성적으로 갑니다">${r.name}</a>` : r.name}</td>
      <td class="nw">${r.on_date ? nw(dlabel(r.on_date)) : "-"}</td><td>${r.takers}명</td><td>${r.has ? "있음" : html`<span class="note">아직 없음</span>`}</td>
      ${rank ? html`<td>${!r.on ? html`<span class="note">-</span>` : ad ? html`<select class="sel" style="min-width:120px;text-align:center;text-align-last:center" aria-label=${`${no(r)} 석차 기준`} ?disabled=${M.saving} @change=${(e: Event) => void basis(app, r, e.target as HTMLSelectElement)}>
        <option value="course" .selected=${live(r.rank_basis === "course")}>특강 수강생</option><option value="all" .selected=${live(r.rank_basis === "all")}>응시자 전체</option></select>` : r.rank_basis === "all" ? "응시자 전체" : "특강 수강생"}</td>` : nothing}
      ${ed ? html`<td><a class="btn sm" href=${href(app.ws, "mock", String(r.assessment_id), "input")} aria-label=${`${no(r)} 점수 넣기`}>점수 넣기</a></td>` : nothing}</tr>`)}</tbody></table></div>
    <p class="note">${M.year != null ? `${M.year}학년도 ${EV}가 모두 보입니다. 어느 학기를 골라도 같은 목록입니다. ` : ""}체크한 시험은 저절로 이 학기 평가 · 학생 리포트에 들어갑니다(이 학기 기간에 본 시험만). ${ad ? "새로 만든 시험은 체크된 채로 나옵니다(모의고사 설정에서 모의 종합 반영을 끈 시험은 체크되지 않은 채로)." : "체크는 관리 권한이 바꿉니다."}</p>`;
}
