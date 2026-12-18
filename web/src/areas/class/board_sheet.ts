// 실전특강 다시 짜기 — 반편성 화면 뼈대(짜임 문서 5절): 머리(반편성) · 조건 줄(지금 반 · 표로 보기 · 새학기 반 나누기) · 본문.
//   지금 반: 반마다 한 칸(머리 '가반 · 12명 / 정원 20'), 칸 안에 학생 카드(이름 · 석차 · 최종 · 휴회 표) — 다른 반 칸으로 끌어 놓거나 [반 옮기기] → 창.
//   새학기 반 나누기: 왼쪽 명단(배정 반 고르기) · 오른쪽 다음 학기 반 칸(n/정원) · [저장](관리 권한).
//   움직임은 model/board_ctl.ts, 그리기만 여기. 색·간격·짜임 CSS 는 아직 없다(공용 틀 뒤). 아직 메뉴·주소에 잇지 않았다(지금 '학생·반편성' 화면 그대로).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { S } from "./state";
import { classCond } from "./cond";
import { classCalls } from "./model/calls";
import { boardCtl, type BoardCtl, type BoardView } from "./model/board_ctl";
import { byClass, classHead, moveText } from "./model/board";
import type { BoardRow } from "./model/types";

let C: BoardCtl | null = null, at = "";
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
function ctl(app: App): BoardCtl {
  const key = `${app.ws}|${S.courseId}`;
  if (!C || at !== key) { at = key; C = boardCtl({ calls: classCalls(api), redraw: () => app.redraw(), today }); void C.open(S.courseId); }
  return C;
}
const who = (r: BoardRow) => `${r.student.name}${r.student.name_no ? ` ${r.student.name_no}` : ""}`;
const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;

export function boardMain(app: App): TemplateResult {
  const c = ctl(app), st = c.st;
  if (st.note) { toast(st.note, "bad"); st.note = ""; }
  const ed = can(app, "class", "editor"), admin = can(app, "class", "admin");
  const views: [BoardView, string][] = [["now", "지금 반"], ["table", "표로 보기"], ...(admin ? [["next", "새학기 반 나누기"] as [BoardView, string]] : [])];
  const cond = classCond(app, { summary: views.find((v) => v[0] === st.view)?.[1] ?? "", body: html`${cf(html`<div class="seg" role="tablist" aria-label="보기">
    ${views.map(([k, t]) => html`<button role="tab" class=${k === st.view ? "on" : ""} aria-selected=${k === st.view ? "true" : "false"} @click=${() => c.setView(k)}>${t}</button>`)}</div>`, "보기")}
    ${st.view === "next" ? nextPick(c) : nothing}` });
  const body = st.err ? html`<div class="card"><div class="empty">${st.err}<br><button class="btn" @click=${() => void c.reload()}>다시 불러오기</button></div></div>`
    : st.loading && !st.board ? html`<div class="loading">불러오는 중…</div>`
    : st.view === "now" ? nowBody(c, ed) : st.view === "table" ? tableBody(c) : nextBody(c);
  return html`${head({ title: "반편성", cond, chips: st.board ? html`<span class="chip">${st.board.rows.filter((r) => r.status !== "left").length}명</span>` : undefined })}
  <div class="content">${body}${moveDialog(c)}${pauseDialog(c)}</div>`;
}

function card(c: BoardCtl, r: BoardRow, ed: boolean): TemplateResult {
  const b = c.st.board!, name = (id: number | null) => b.classes.find((k) => k.id === id)?.name ?? "";
  return html`<li draggable=${ed ? "true" : "false"} @dragstart=${(e: DragEvent) => e.dataTransfer?.setData("text/plain", r.student.id)}>
    <span>${who(r)}</span>${r.rank != null ? html` <span>석차 ${r.rank}</span>` : nothing}${r.final != null ? html` <span>최종 ${r.final}</span>` : nothing}
    ${r.status === "paused" ? html` <span class="chip">휴회</span>` : nothing}
    ${ed ? html`<button class="btn sm" @click=${() => c.openMove(r.student.id)}>반 옮기기</button>
      <button class="btn sm" @click=${() => c.openPause(r.student.id)}>${r.status === "paused" ? "복귀" : "휴회"}</button>` : nothing}
    <button class="btn sm" aria-expanded=${c.st.hist === r.student.id ? "true" : "false"} @click=${() => c.toggleHist(r.student.id)}>이력 ${r.moves.length}</button>
    ${c.st.hist === r.student.id ? html`<ol aria-label=${`${who(r)} 반 이력`}>${r.moves.length ? r.moves.map((m) => html`<li>${moveText(m, name)}</li>`) : html`<li>반 이력이 없습니다.</li>`}</ol>` : nothing}</li>`;
}
function nowBody(c: BoardCtl, ed: boolean): TemplateResult {
  const b = c.st.board!;
  if (!b.classes.length) return html`<div class="card"><div class="empty">아직 반이 없습니다. 실전특강 설정에서 반을 만드세요.</div></div>`;
  const by = byClass(b, b.on_date);
  const box = (id: number, title: string, over: boolean, rows: BoardRow[]) => html`<section aria-label=${title}
    @dragover=${(e: DragEvent) => { if (ed && id) e.preventDefault(); }} @drop=${(e: DragEvent) => { e.preventDefault(); const sid = e.dataTransfer?.getData("text/plain"); if (sid && id) c.drop(sid, id); }}>
    <h2>${title}${over ? html` <span class="chip">정원 넘음</span>` : nothing}</h2><ul>${rows.map((r) => card(c, r, ed))}</ul></section>`;
  return html`${b.classes.filter((k) => k.active).map((k) => { const h = classHead(k); return box(k.id, h.text, h.over, by.get(k.id) ?? []); })}
    ${(by.get(0) ?? []).length ? box(0, `반 없음 · ${by.get(0)!.length}명`, false, by.get(0)!) : nothing}`;
}
function tableBody(c: BoardCtl): TemplateResult {
  const b = c.st.board!, name = (id: number | null) => b.classes.find((k) => k.id === id)?.name ?? "";
  const ST: Record<string, string> = { active: "수강", paused: "휴회", left: "그만둠" };
  const n = (v: number | null) => (v == null ? "" : String(v));
  return html`<div class="tbox"><table aria-label="학생·반편성 표"><thead><tr><th>이름</th><th>학교</th><th>반</th><th>상태</th><th>메모</th><th>대수</th><th>기하</th><th>조합</th><th>총점</th></tr></thead>
    <tbody>${b.rows.map((r) => html`<tr><th scope="row">${who(r)}</th><td>${r.student.school_name}</td><td>${name(r.class_id)}</td><td>${ST[r.status]}</td><td>${r.note}</td>
      <td>${n(r.entry.alg)}</td><td>${n(r.entry.geo)}</td><td>${n(r.entry.com)}</td><td>${n(r.entry.total)}</td></tr>`)}</tbody></table></div>`;
}

function moveDialog(c: BoardCtl): TemplateResult | typeof nothing {
  const m = c.st.move, b = c.st.board, r = m ? c.rowOf(m.sid) : undefined;
  if (!m || !b || !r) return nothing;
  const k = c.moveCheck()!, name = (id: number | null) => b.classes.find((x) => x.id === id)?.name ?? "없음";
  return html`<section role="dialog" aria-label="반 옮기기"><h2>반 옮기기 · ${who(r)}</h2>
    <p>${name(k.from)} → ${m.form.to_class != null ? name(m.form.to_class) : "?"}</p>
    <label>옮길 반 <select @change=${(e: Event) => c.setMove({ to_class: val(e) ? Number(val(e)) : null })}><option value="" ?selected=${m.form.to_class == null}>고르기</option>
      ${b.classes.filter((x) => x.active).map((x) => html`<option value=${String(x.id)} ?selected=${x.id === m.form.to_class}>${x.name}</option>`)}</select></label>
    <label>날짜 <input type="date" .value=${live(m.form.on_date)} @change=${(e: Event) => c.setMove({ on_date: val(e) })}></label>
    <div class="seg" role="radiogroup" aria-label="종류">${["승급", "하락", "기타"].map((t) => html`<button role="radio" class=${m.form.kind === t ? "on" : ""} aria-checked=${m.form.kind === t ? "true" : "false"} @click=${() => c.setMove({ kind: t })}>${t}</button>`)}</div>
    <label>메모 <input .value=${live(m.form.note)} @change=${(e: Event) => c.setMove({ note: val(e) })}></label>
    ${m.tried ? k.errors.map((e) => html`<p role="alert">${e.msg}</p>`) : nothing}${m.err ? html`<p role="alert">${m.err}</p>` : nothing}
    <button class="btn pri" ?disabled=${c.st.busy} @click=${() => void c.submitMove()}>옮기기</button><button class="btn" @click=${() => c.close()}>닫기</button></section>`;
}
function pauseDialog(c: BoardCtl): TemplateResult | typeof nothing {
  const p = c.st.pause, r = p ? c.rowOf(p.sid) : undefined;
  if (!p || !r) return nothing;
  const k = c.pauseCheck()!, what = p.form.paused ? "휴회" : "복귀";
  return html`<section role="dialog" aria-label=${what}><h2>${what} · ${who(r)}</h2>
    <label>${what} 날짜 <input type="date" .value=${live(p.form.on_date)} @change=${(e: Event) => c.setPause({ on_date: val(e) })}></label>
    <label>메모 <input .value=${live(p.form.note)} @change=${(e: Event) => c.setPause({ note: val(e) })}></label>
    ${p.tried ? k.errors.map((e) => html`<p role="alert">${e.msg}</p>`) : nothing}${p.err ? html`<p role="alert">${p.err}</p>` : nothing}
    <button class="btn pri" ?disabled=${c.st.busy} @click=${() => void c.submitPause()}>${what}</button><button class="btn" @click=${() => c.close()}>닫기</button></section>`;
}

/** 새학기: 다음 과정 · 다음 학기 고르기 */
function nextPick(c: BoardCtl): TemplateResult {
  const m = S.meta;
  const ids = c.st.nextIds, nc = ids?.next_course_id ?? S.courseId;
  const terms = m?.terms.filter((t) => t.course_id === nc) ?? [];
  const go = (course: number, term: number | null) => void c.pickNext({ next_course_id: course, next_term_id: term });
  return html`${cf(html`<select aria-label="다음 과정" @change=${(e: Event) => go(Number(val(e)), null)}>
      ${(m?.courses.filter((x) => x.active) ?? []).map((x) => html`<option value=${String(x.id)} ?selected=${x.id === nc}>${x.name}</option>`)}</select>`, "다음 과정")}
    ${cf(html`<select aria-label="다음 학기" @change=${(e: Event) => go(nc, val(e) ? Number(val(e)) : null)}><option value="" ?selected=${!ids?.next_term_id}>고르기</option>
      ${terms.map((t) => html`<option value=${String(t.id)} ?selected=${t.id === ids?.next_term_id}>${t.name}</option>`)}</select>`, "다음 학기")}`;
}
function nextBody(c: BoardCtl): TemplateResult {
  const b = c.st.next;
  if (!c.st.nextIds) return html`<div class="card"><div class="empty">다음 과정과 학기를 고르세요.</div></div>`;
  if (!b) return html`<div class="loading">불러오는 중…</div>`;
  const k = c.nextNow()!, name = (id: number | null) => b.target.classes.find((x) => x.id === id)?.name ?? "";
  const n = (v: number | null) => (v == null ? "" : String(v));
  return html`<section aria-label="이번 학기 명단"><div class="tbox"><table aria-label="새학기 배정"><thead><tr><th>석차</th><th>이름</th><th>지금 반</th><th>최종</th><th>휴회</th><th>배정 반</th></tr></thead>
    <tbody>${b.rows.map((r) => html`<tr><td>${n(r.rank)}</td><th scope="row">${r.student.name}</th><td>${S.meta?.classes.find((x) => x.id === r.now_class)?.name ?? ""}</td><td>${n(r.final)}</td><td>${r.paused ? "휴회" : ""}</td>
      <td><select aria-label=${`${r.student.name} 배정 반`} @change=${(e: Event) => c.place(r.student.id, val(e) ? Number(val(e)) : null)}><option value="" ?selected=${c.st.want.get(r.student.id) == null}>없음</option>
        ${b.target.classes.map((x) => html`<option value=${String(x.id)} ?selected=${c.st.want.get(r.student.id) === x.id}>${x.name}</option>`)}</select></td></tr>`)}</tbody></table></div></section>
  <section aria-label="다음 학기 반"><ul>${b.target.classes.map((x) => html`<li>${name(x.id)} ${k.counts.get(x.id)}${x.cap != null ? `/${x.cap}` : "명"}${k.over.some((o) => o.id === x.id) ? html` <span class="chip">정원 넘음</span>` : nothing}</li>`)}</ul>
    ${k.errors.map((e) => html`<p role="alert">${e}</p>`)}
    <button class="btn pri" ?disabled=${!k.req || c.st.busy} @click=${() => void c.saveNext()}>저장 ${k.changed.length ? `(${k.changed.length}명)` : ""}</button>
    <button class="btn" ?disabled=${!k.changed.length} @click=${() => c.resetNext()}>처음대로</button></section>`;
}
