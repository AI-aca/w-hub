// 실전특강 다시 짜기 — 시간표 화면 뼈대(짜임 문서 9절): 머리(시간표 · 할 일 칩 · 저장 표시) · 조건 줄(간략 | 상세 · 주 또는 반·달) · 본문 표.
//   간략: 기간마다 표 하나(줄 = 요일·시간, 칸 = 반의 '과목 · 강사'). 상세: 줄 = 수업 날(시험·휴강 표), 칸 = 반의 '과목 n차 · 강사'(고치기 권한이면 고르기).
//   움직임은 model/views_ctl.ts ttCtl, 그리기만 여기. 색·간격·짜임 CSS 는 아직 없다(공용 틀 뒤). 아직 메뉴·주소에 잇지 않았다(지금 시간표 화면 그대로).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { hm, toast } from "../../shared/ui/ui";
import { saveState } from "../../shared/ui/save_state";
import type { App } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { S } from "./state";
import { classCond } from "./cond";
import { classCalls } from "./model/calls";
import { ttCtl, type TtCtl, type TtField, ttKey, type TtView } from "./model/views_ctl";
import { briefCell, detailHead, months, periodTitle, slotText, todoText } from "./model/views";
import type { DetailRow, TimetableDetail } from "./model/types";

let C: TtCtl | null = null, at = "";
const val = (e: Event) => (e.target as HTMLSelectElement).value;
function ctl(app: App): TtCtl {
  const key = `${app.ws}|${S.termId}`;
  if (!C || at !== key) {
    at = key;
    C = ttCtl({ calls: classCalls(api), redraw: () => app.redraw(), today: () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10), clock: () => hm(new Date()) });
    void C.open(S.termId);
  }
  return C;
}

export function ttMain(app: App): TemplateResult {
  const c = ctl(app), st = c.st;
  if (st.note) { toast(st.note, "bad"); st.note = ""; }
  const weeks = S.term?.weeks.filter((w) => w.category === "수학") ?? [];
  const classes = S.meta?.classes.filter((k) => k.course_id === S.courseId && k.active) ?? [];
  const views: [TtView, string][] = [["brief", "간략"], ["detail", "상세"]];
  const cond = classCond(app, { summary: st.view === "brief" ? "간략" : "상세", body: html`${cf(html`<div class="seg" role="tablist" aria-label="보기">
    ${views.map(([k, t]) => html`<button role="tab" class=${k === st.view ? "on" : ""} aria-selected=${k === st.view ? "true" : "false"} @click=${() => void c.setView(k)}>${t}</button>`)}</div>`, "보기")}
    ${st.view === "brief" ? cf(html`<select aria-label="주" @change=${(e: Event) => void c.setWeek(Number(val(e)))}><option value="0" ?selected=${!st.weekId}>학기 전체</option>
      ${weeks.map((w) => html`<option value=${String(w.id)} ?selected=${w.id === st.weekId}>${w.label}</option>`)}</select>`, "주")
    : html`${cf(html`<select aria-label="반" @change=${(e: Event) => void c.setClass(Number(val(e)))}><option value="0" ?selected=${!st.classId}>모든 반</option>
      ${classes.map((k) => html`<option value=${String(k.id)} ?selected=${k.id === st.classId}>${k.name}</option>`)}</select>`, "반")}
      ${st.detail ? cf(html`<select aria-label="달" @change=${(e: Event) => c.setMonth(val(e))}>${months(st.detail).map((m) => html`<option value=${m} ?selected=${m === st.month}>${m}</option>`)}</select>`, "달") : nothing}`}` });
  const save = saveState(st.sending ? "saving" : st.saved, { detail: st.saved === "saved" ? `저장됨 ${st.savedAt}` : "" });
  const todo = st.view === "brief" && st.brief ? todoText(st.brief.todo) : [];
  return html`${head({ title: "시간표", cond, save, chips: todo.length ? html`${todo.map((t) => html`<span class="chip">${t}</span>`)}` : undefined })}
  <div class="content">${st.err ? html`<div class="card"><div class="empty">${st.err}<br><button class="btn" @click=${() => void c.reload()}>다시 불러오기</button></div></div>`
    : st.loading ? html`<div class="loading">불러오는 중…</div>`
    : st.view === "brief" ? briefBody(c) : detailBody(c)}</div>`;
}

function briefBody(c: TtCtl): TemplateResult {
  const b = c.st.brief;
  if (!b) return html`<div class="loading">불러오는 중…</div>`;
  if (!b.periods.length) return html`<div class="card"><div class="empty">아직 수업이 없습니다. 상세에서 요일 틀로 수업을 만드세요.</div></div>`;
  return html`${b.periods.map((p) => html`<section aria-label=${periodTitle(p)}><h2>${periodTitle(p)}</h2>
    <div class="tbox"><table aria-label=${`시간표 ${periodTitle(p)}`}><thead><tr><th>요일·시간</th>${b.classes.map((k) => html`<th>${k.name}</th>`)}</tr></thead>
      <tbody>${p.rows.map((r) => html`<tr><th scope="row">${slotText(r)}</th>${r.cells.map((x) => html`<td>${briefCell(x)}</td>`)}</tr>`)}</tbody></table></div></section>`)}`;
}

function pick(c: TtCtl, d: TimetableDetail, r: DetailRow, classId: number, f: TtField): TemplateResult {
  const key = ttKey(r.session_id, classId, f), cell = c.st.cells.get(key), cx = cell.conflict;
  const opts = f === "subject_id" ? d.subjects.map((s) => [s.id, s.name] as [number | string, string]) : d.staff.map((s) => [s.id, s.name] as [number | string, string]);
  const label = f === "subject_id" ? "과목" : "강사";
  return html`<select aria-label=${`${r.on_date} ${label}`} @change=${(e: Event) => void c.edit(key, val(e) === "" ? null : f === "subject_id" ? Number(val(e)) : val(e))}>
    <option value="" ?selected=${cell.shown == null}>${label} 없음</option>${opts.map(([id, n]) => html`<option value=${String(id)} ?selected=${id === cell.shown}>${n}</option>`)}</select>
    ${cx && cx.theirs !== undefined ? html`<span role="alert">다른 분 값으로 바뀜
      <button class="btn sm" @click=${() => void c.resolve(key, "mine")}>내 값으로</button><button class="btn sm" @click=${() => void c.resolve(key, "theirs")}>다른 분 값 두기</button></span>` : nothing}
    ${cell.err ? html`<span role="alert">${cell.err}</span>` : nothing}`;
}
function detailBody(c: TtCtl): TemplateResult {
  const d = c.st.detail;
  if (!d) return html`<div class="loading">불러오는 중…</div>`;
  const rows = c.rows();
  if (!rows.length) return html`<div class="card"><div class="empty">이 달에 수업이 없습니다.</div></div>`;
  return html`<div class="tbox"><table aria-label="시간표 상세"><thead><tr><th>날짜·시간</th>${d.classes.map((k) => html`<th>${k.name}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr><th scope="row">${detailHead(r)}</th>${d.classes.map((k) => {
      const x = r.cells.find((y) => y.class_id === k.id);
      if (r.kind === "holiday" || !x) return html`<td></td>`;
      return html`<td>${x.nth != null ? html`<span>${x.nth}차</span>` : nothing}${d.can_edit ? html`${pick(c, d, r, k.id, "subject_id")}${pick(c, d, r, k.id, "staff_id")}`
        : html`${d.subjects.find((s) => s.id === x.subject_id)?.name ?? ""} ${d.staff.find((s) => s.id === x.staff_id)?.name ?? ""}`}</td>`;
    })}</tr>`)}</tbody></table></div>`;
}
