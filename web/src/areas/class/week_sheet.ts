// 실전특강 다시 짜기 — 주간 기록 화면 뼈대(짜임 문서 1절): 머리(제목 · 이번 주 칩 · 저장 표시 · 되돌리기) · 조건 줄(반 · 과목 · 보기 · 주/항목) · 본문(이번 주 · 항목별 · 입력 현황).
//   움직임은 model/week_ctl.ts 가 맡고 이 파일은 그리기만. 색·간격·짜임 CSS 는 아직 없다 — 공용 틀(디자인 값·표 부품)이 합쳐진 뒤 입힌다.
//   아직 메뉴·주소에 잇지 않았다(지금 '성적 입력' 화면은 그대로).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { hm, toast } from "../../shared/ui/ui";
import { saveState } from "../../shared/ui/save_state";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { S } from "./state";
import { classCond } from "./cond";
import { classCalls } from "./model/calls";
import { weekCtl, type WeekCtl, type WeekView } from "./model/week_ctl";
import { weekTitle } from "./model/pick";
import { fillText, itemKey, itemLook, recKey, REC_LABEL, reviewKey, reviewText, rowLook, sheetRows, statusTable, weekChips } from "./model/weekly";
import type { RecField, RecItem } from "./model/types";

let C: WeekCtl | null = null, at = "";
const VIEWS: [WeekView, string][] = [["week", "이번 주"], ["item", "항목별"], ["status", "입력 현황"]];
const ITEMS: [RecItem | "review", string][] = [["att", "출결"], ["book", "교재"], ["beh", "태도"], ["hw", "과제"], ["act_g", REC_LABEL.act_g], ["review", "복습 테스트"]];
const OPTS: Partial<Record<RecField, string[]>> = { att: ["출석", "지각", "결석"], hw: ["A", "B", "C", "D"], act_g: ["A", "B", "C"] };

/** 학기마다 움직임 하나(작업공간·학기가 바뀌면 새로) */
function ctl(app: App): WeekCtl {
  const key = `${app.ws}|${S.termId}`;
  if (!C || at !== key) {
    at = key;
    C = weekCtl({ calls: classCalls(api), redraw: () => app.redraw(), today: () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10), clock: () => hm(new Date()) });
    const m = S.meta!;
    void C.open(S.termId, { classes: m.classes.filter((k) => k.course_id === S.courseId), subjects: m.subjects.filter((s) => s.course_id === S.courseId) });
  }
  return C;
}
const nameOf = (xs: { id: number; name: string }[] | undefined, id: number) => xs?.find((x) => x.id === id)?.name ?? "";

export function weekMain(app: App): TemplateResult {
  const c = ctl(app), st = c.st, p = st.pick;
  if (st.note) { toast(st.note, "bad"); st.note = ""; }
  const classes = S.meta?.classes.filter((k) => k.course_id === S.courseId && k.active) ?? [];
  const subjects = S.meta?.subjects.filter((s) => s.course_id === S.courseId && s.active) ?? [];
  const chips = p && st.status ? weekChips(st.status, p.weekId) : new Map<string, string>();
  const week = p && st.status ? st.status.weeks.find((w) => w.id === p.weekId) : undefined;
  const seg = <K extends string | number>(label: string, xs: [K, string][], on: K | undefined, go: (k: K) => void) => cf(html`<div class="seg" role="tablist" aria-label=${label}>
    ${xs.map(([k, t]) => html`<button role="tab" class=${k === on ? "on" : ""} aria-selected=${k === on ? "true" : "false"} @click=${() => void go(k)}>${t}</button>`)}</div>`, label);
  const cond = p ? classCond(app, { summary: `${nameOf(classes, p.classId)} · ${nameOf(subjects, p.subjectId)}${week ? ` · ${week.label}` : ""}`, body: html`
    ${seg("반", classes.map((k) => [k.id, `${k.name}${chips.get(`${k.id}:${p.subjectId}`) ? ` ${chips.get(`${k.id}:${p.subjectId}`)}` : ""}`] as [number, string]), p.classId, (id) => c.setClass(id))}
    ${seg("과목", subjects.map((s) => [s.id, s.name] as [number, string]), p.subjectId, (id) => c.setSubject(id))}
    ${seg("보기", VIEWS, st.view, (v) => c.setView(v))}
    ${st.view === "week" && week ? cf(html`<div role="group" aria-label="주">
      <button class="btn sm" @click=${() => void c.step(-1)}>◀ 이전 주</button><span>${weekTitle(week, st.sheet?.cell?.on_date)}</span><button class="btn sm" @click=${() => void c.step(1)}>다음 주 ▶</button></div>`) : nothing}
    ${st.view === "item" ? seg("항목", ITEMS, st.item, (i) => c.setItem(i)) : nothing}
    ${st.view === "status" ? cf(html`<label><input type="checkbox" .checked=${live(st.mineOnly)} @change=${(e: Event) => c.setMine((e.target as HTMLInputElement).checked)}> 내 칸만</label>`) : nothing}` }) : classCond(app);
  const held = st.rec.heldKeys().length + st.rev.heldKeys().length;
  const save = saveState(st.sending ? "saving" : st.saved === "failed" || held ? "failed" : st.saved === "saved" ? "saved" : "",
    { detail: st.saved === "saved" ? `저장됨 ${st.savedAt}` : "", retry: held ? () => void c.retryAll() : undefined });
  const ed = can(app, "scores_weekly", "editor");
  return html`${head({ title: "주간 기록", cond, save,
    chips: st.view === "week" && st.sheet ? html`<span class="chip">${fillText(st.sheet)}</span>` : undefined,
    actions: ed ? html`<button class="btn" ?disabled=${!c.canUndo} @click=${() => void c.undo()}>되돌리기</button>` : undefined })}
  <div class="content">${st.err ? html`<div class="card"><div class="empty">${st.err}<br><button class="btn" @click=${() => void c.reload()}>다시 불러오기</button></div></div>`
    : st.loading || !p ? html`<div class="loading">불러오는 중…</div>`
    : st.view === "week" ? weekBody(c) : st.view === "item" ? (st.item === "review" ? reviewBody(c) : itemBody(c)) : statusBody(c, classes, subjects)}</div>`;
}

/** 칸 하나: 고르기(출결·과제·적극성) · 체크(교재·태도) · 숫자(노트) */
function recInput(c: WeekCtl, key: string, f: RecField, label: string, off: boolean): TemplateResult {
  const cell = c.st.rec.get(key), v = cell.shown, bad = c.st.bad.get(key) ?? cell.err;
  const put = (raw: string | boolean | null) => void c.editRec(key, raw);
  const ctl = f === "book" || f === "beh"
    ? html`<input type="checkbox" aria-label=${label} ?disabled=${off} .checked=${live(f === "book" ? v === true : Number(v) >= 1)} @change=${(e: Event) => put(f === "book" ? (e.target as HTMLInputElement).checked : (e.target as HTMLInputElement).checked ? "1" : "0")}>`
    : OPTS[f] ? html`<select aria-label=${label} ?disabled=${off} @change=${(e: Event) => put((e.target as HTMLSelectElement).value)}>
        <option value="" ?selected=${v == null}>-</option>${OPTS[f]!.map((o) => html`<option value=${o} ?selected=${v === o}>${o}</option>`)}</select>`
    : html`<input inputmode="numeric" aria-label=${label} ?disabled=${off} .value=${live(v == null ? "" : String(v))} @change=${(e: Event) => put((e.target as HTMLInputElement).value)}>`;
  return html`<td>${ctl}${bad ? html`<span role="alert">${bad}</span>` : nothing}</td>`;
}
function reviewInput(c: WeekCtl, key: string, label: string, off: boolean): TemplateResult {
  const cell = c.st.rev.get(key), bad = c.st.bad.get(key) ?? cell.err, cx = cell.conflict;
  return html`<td><input aria-label=${label} ?disabled=${off} .value=${live(reviewText(cell.shown))} @change=${(e: Event) => void c.editReview(key, (e.target as HTMLInputElement).value)}>
    ${cx && cx.theirs ? html`<span role="alert">다른 분 값 ${reviewText(cx.theirs)}
      <button class="btn sm" @click=${() => void c.resolveReview(key, "mine")}>내 값 ${reviewText(cx.mine)}로</button>
      <button class="btn sm" @click=${() => void c.resolveReview(key, "theirs")}>다른 분 값 두기</button></span>` : nothing}
    ${bad ? html`<span role="alert">${bad}</span>` : nothing}</td>`;
}

const FIELDS: RecField[] = ["att", "book", "beh", "hw", "act_g", "nt"];
function weekBody(c: WeekCtl): TemplateResult {
  const sh = c.st.sheet;
  if (!sh) return html`<div class="loading">불러오는 중…</div>`;
  if (!sh.cell) return html`<div class="card"><div class="empty">이 반에 이 과목 수업이 없습니다.</div></div>`;
  if (!sh.rows.length) return html`<div class="card"><div class="empty">이 반에 학생이 없습니다.</div></div>`;
  return html`<div class="tbox"><table aria-label="이번 주 주간 기록"><thead><tr><th>이름</th><th>표</th>${FIELDS.map((f) => html`<th>${REC_LABEL[f]}</th>`)}
    ${sh.review.map((r) => html`<th>복습 ${r.no}차</th>`)}</tr></thead>
    <tbody>${sheetRows(sh).map((r) => {
      const look = rowLook(sh, r), off = look.lock !== "";
      const who = `${r.student.name}${r.student.name_no ? ` ${r.student.name_no}` : ""}`;
      return html`<tr aria-disabled=${look.dim ? "true" : "false"}><th scope="row">${who}</th><td>${look.tag}</td>
        ${FIELDS.map((f) => recInput(c, recKey(r.student.id, f), f, `${who} ${REC_LABEL[f]}`, off))}
        ${sh.review.map((x) => reviewInput(c, reviewKey(r.student.id, x.no), `${who} 복습 ${x.no}차`, off))}</tr>`;
    })}</tbody></table></div>`;
}
function itemBody(c: WeekCtl): TemplateResult {
  const g = c.st.grid;
  if (!g) return html`<div class="loading">불러오는 중…</div>`;
  if (!g.rows.length) return html`<div class="card"><div class="empty">이 반에 학생이 없습니다.</div></div>`;
  const f = g.item as RecField;
  return html`<div class="tbox"><table aria-label=${`${REC_LABEL[f]} 항목별`}><thead><tr><th>이름</th>${g.cols.map((x) => html`<th>${x.week.label}</th>`)}<th>학기 점수</th></tr></thead>
    <tbody>${g.rows.map((r) => html`<tr><th scope="row">${r.student.name}</th>
      ${g.cols.map((x, i) => { const look = itemLook(g, r, i); return x.session_id == null || look.lock ? html`<td aria-disabled="true"></td>` : recInput(c, itemKey(r.student.id, x.session_id), f, `${r.student.name} ${x.week.label}`, false); })}
      <td>${r.score == null ? "" : Math.round(r.score * 10) / 10}</td></tr>`)}</tbody></table></div>`;
}
function reviewBody(c: WeekCtl): TemplateResult {
  const g = c.st.rgrid;
  if (!g) return html`<div class="loading">불러오는 중…</div>`;
  if (!g.rows.length) return html`<div class="card"><div class="empty">이 반에 학생이 없습니다.</div></div>`;
  return html`<div class="tbox"><table aria-label="복습 테스트"><thead><tr><th>이름</th>${g.cols.map((x) => html`<th>${x.no}차</th>`)}<th>학기 점수</th></tr></thead>
    <tbody>${g.rows.map((r) => html`<tr><th scope="row">${r.student.name}</th>
      ${g.cols.map((x) => reviewInput(c, reviewKey(r.student.id, x.no), `${r.student.name} 복습 ${x.no}차`, false))}<td>${Math.round(r.score * 10) / 10}</td></tr>`)}</tbody></table></div>`;
}
function statusBody(c: WeekCtl, classes: { id: number; name: string }[], subjects: { id: number; name: string }[]): TemplateResult {
  const s = c.st.status;
  if (!s) return html`<div class="loading">불러오는 중…</div>`;
  const t = statusTable(s, c.st.mineOnly);
  if (!t.cols.length) return html`<div class="card"><div class="empty">${c.st.mineOnly ? "내가 맡은 수업 칸이 없습니다." : "아직 수업 칸이 없습니다."}</div></div>`;
  return html`<div class="tbox"><table aria-label="입력 현황"><thead><tr><th>주차</th>${t.cols.map((x) => html`<th>${nameOf(classes, x.class_id)} ${nameOf(subjects, x.subject_id)}</th>`)}</tr></thead>
    <tbody>${t.rows.map((r) => html`<tr><th scope="row">${r.week.label}</th>${r.cells.map((x, i) => x
      ? html`<td><button class="btn sm" @click=${() => void c.openCell(t.cols[i].class_id, t.cols[i].subject_id, r.week.id)}>${x.text}</button></td>` : html`<td></td>`)}</tr>`)}</tbody></table></div>`;
}
