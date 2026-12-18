// 실전특강 다시 짜기 — 진도 화면 뼈대(짜임 문서 2절): 머리(진도 · 중요 n칸 · 저장 표시 · 되돌리기 · + 주차 추가) · 조건 줄(과목 또는 반 · 보기) · 본문 표.
//   반끼리 견주기: 줄 = 주차(이번 주 표), 칸 = 반. 내 반: 칸 = 그 반의 과목. 칸마다 진도 글 + `중요` 체크(글자로 보임).
//   움직임은 model/views_ctl.ts planCtl, 그리기만 여기. 색·간격·짜임 CSS 는 아직 없다(공용 틀 뒤). 아직 메뉴·주소에 잇지 않았다(지금 진도 화면 그대로).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { hm, toast } from "../../shared/ui/ui";
import { saveState } from "../../shared/ui/save_state";
import { grow } from "../../shared/ui/textbox";
import type { App } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { S } from "./state";
import { classCond } from "./cond";
import { classCalls } from "./model/calls";
import { planCtl, type PlanCtl, type PlanView } from "./model/views_ctl";
import { colPair, importantCount, planKey } from "./model/views";

let C: PlanCtl | null = null, at = "";
function ctl(app: App): PlanCtl {
  const key = `${app.ws}|${S.termId}`;
  if (!C || at !== key) {
    at = key;
    C = planCtl({ calls: classCalls(api), redraw: () => app.redraw(), today: () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10), clock: () => hm(new Date()) });
    const m = S.meta;
    const sub = m?.subjects.find((s) => s.course_id === S.courseId && s.active)?.id ?? 0, cls = m?.classes.find((k) => k.course_id === S.courseId && k.active)?.id ?? 0;
    void C.open(S.termId, sub, cls);
  }
  return C;
}

export function planSheetMain(app: App): TemplateResult {
  const c = ctl(app), st = c.st, g = st.grid;
  if (st.note) { toast(st.note, "bad"); st.note = ""; }
  const subjects = S.meta?.subjects.filter((s) => s.course_id === S.courseId && s.active) ?? [];
  const classes = S.meta?.classes.filter((k) => k.course_id === S.courseId && k.active) ?? [];
  const views: [PlanView, string][] = [["compare", "반끼리 견주기"], ["class", "내 반"]];
  const seg = <K extends string | number>(label: string, xs: [K, string][], on: K, go: (k: K) => void) => cf(html`<div class="seg" role="tablist" aria-label=${label}>
    ${xs.map(([k, t]) => html`<button role="tab" class=${k === on ? "on" : ""} aria-selected=${k === on ? "true" : "false"} @click=${() => go(k)}>${t}</button>`)}</div>`, label);
  const cond = classCond(app, { summary: views.find((v) => v[0] === st.view)?.[1] ?? "", body: html`
    ${seg("보기", views, st.view, (v) => void c.setView(v))}
    ${st.view === "compare" ? seg("과목", subjects.map((s) => [s.id, s.name] as [number, string]), st.subjectId, (id) => void c.setSubject(id))
      : seg("반", classes.map((k) => [k.id, k.name] as [number, string]), st.classId, (id) => void c.setClass(id))}` });
  const save = saveState(st.sending ? "saving" : st.saved, { detail: st.saved === "saved" ? `저장됨 ${st.savedAt}` : "" });
  const ed = !!g?.can_edit;
  return html`${head({ title: "진도", cond, save, chips: g ? html`<span class="chip">중요 ${importantCount(g)}칸</span>` : undefined,
    actions: ed ? html`<button class="btn" ?disabled=${!c.canUndo} @click=${() => void c.undo()}>되돌리기</button><button class="btn" @click=${() => void c.addWeek()}>+ 주차 추가</button>` : undefined })}
  <div class="content">${st.err ? html`<div class="card"><div class="empty">${st.err}<br><button class="btn" @click=${() => void c.reload()}>다시 불러오기</button></div></div>`
    : st.loading || !g ? html`<div class="loading">불러오는 중…</div>`
    : !g.weeks.length ? html`<div class="card"><div class="empty">아직 주차가 없습니다.${ed ? html` <button class="btn" @click=${() => void c.addWeek()}>+ 주차 추가</button>` : nothing}</div></div>`
    : body(c, ed)}</div>`;
}

function body(c: PlanCtl, ed: boolean): TemplateResult {
  const g = c.st.grid!, sel = { class_id: c.st.classId, subject_id: c.st.subjectId };
  return html`<div class="tbox"><table aria-label="진도"><thead><tr><th>주차</th>${g.cols.map((x) => html`<th>${x.label}</th>`)}</tr></thead>
    <tbody>${g.weeks.map((w) => html`<tr aria-current=${w.now ? "true" : "false"}><th scope="row">${w.label}${w.now ? html` <span class="chip">이번 주</span>` : nothing}</th>
      ${g.cols.map((col) => {
        const p = colPair(g, col, sel), tk = planKey(w.id, p.class_id, p.subject_id, "content"), ik = planKey(w.id, p.class_id, p.subject_id, "important");
        const t = c.st.text.get(tk), imp = c.st.imp.get(ik), cx = t.conflict, bad = c.st.bad.get(tk) ?? t.err;
        return html`<td><textarea ${grow()} aria-label=${`${w.label} ${col.label} 진도`} ?readonly=${!ed} .value=${live(t.shown)} @change=${(e: Event) => void c.editText(tk, (e.target as HTMLTextAreaElement).value)}></textarea>
          <label><input type="checkbox" ?disabled=${!ed} .checked=${live(imp.shown)} @change=${(e: Event) => void c.editImp(ik, (e.target as HTMLInputElement).checked)}> 중요</label>
          ${cx && cx.theirs !== undefined ? html`<span role="alert">다른 분 글: ${cx.theirs}
            <button class="btn sm" @click=${() => void c.resolveText(tk, "mine")}>내 글로</button><button class="btn sm" @click=${() => void c.resolveText(tk, "theirs")}>다른 분 글 두기</button></span>` : nothing}
          ${bad ? html`<span role="alert">${bad}</span>` : nothing}</td>`;
      })}</tr>`)}</tbody></table></div>`;
}
