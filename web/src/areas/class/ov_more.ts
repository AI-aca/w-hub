// 수업 현황 덧붙임(옛 실전특강 사이트에서 빠졌던 것 — 총괄 항목 175 묶음 C, 대조표 reports/ui/Gp22Miss7Kq4Rv8.md 5 · 6):
//   요약의 '이번 학기 한눈에' 카드(5): 기간 · 수업 회차(요일마다) · 휴강 · 모의고사 · 과목마다 누적 시간(반마다 최소 ~ 최대) · 준비 현황(반 인원 · 강사 · 반 담임 · 주간 기록 칸)
//     + '작년과 달라지는 점' 글 칸(0044 plan_diff — syllabus.ts courseTextCard). 숫자는 모두 학기 자료에서 셈(읽기만).
//   달력(6): 특별 일정(calendar.events — 자소서특강 · 캠프 · 공휴일 같은 날 표시, 서버 eventSave 그대로) · 모의고사 날 칩(학기에 이은 회차 날짜 — tt_more.ts termMockDays) ·
//     '모의고사 일정' 보기(회차 · 날짜 · 그날 수업 · 해설 회차 · 남은 날). 응시 대상 학년 표는 모의고사 자료에 학년 칸이 없어 넣지 않았다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { EV } from "../../shared/core/class_words";
import { href } from "../../shared/core/route";
import { ask, busyFlag, errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { longCells } from "../../shared/ui/long_cells";
import { type App, can } from "../../shell/app";
import { termGo } from "./cond";
import { isCode } from "./log";
import { lostOr, rowBase } from "./rowbase";
import { classes, dlabel, type Ev, loadRoster, S, type Session, subjName, termCall, today, WD } from "./state";
import { type MockDay, mockMarks } from "./tt_more";
import { unseen } from "./unseen";
import "./timetable.css";

const mins = (a: string, b: string) => { const f = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); }; const v = f(b) - f(a); return Number.isFinite(v) && v > 0 ? v : 0; };
const hours = (m: number) => { const h = m / 60; return Number.isInteger(h) ? `${h}` : h.toFixed(1); };

/** 요약 '이번 학기 한눈에' 카드 */
export function planCard(app: App, days: MockDay[]): TemplateResult {
  const t = S.term!;
  if (S.rosterCourse !== S.courseId) void loadRoster(app, S.courseId);
  const cls = t.sessions.filter((s) => s.kind === "class").sort((a, b) => a.on_date.localeCompare(b.on_date));
  const hol = t.sessions.filter((s) => s.kind === "holiday");
  const byWd = [6, 0, 1, 2, 3, 4, 5].map((w) => [w, cls.filter((s) => new Date(`${s.on_date}T00:00:00`).getDay() === w).length] as const).filter(([, n]) => n);
  // 과목마다 누적 시간: 반 × 과목 칸의 분을 더해, 반마다 다른 값은 최소 ~ 최대
  const acc = new Map<number, Map<number, number>>();
  for (const s of cls) for (const c of s.cells) if (c.subject_id) {
    const m = acc.get(c.subject_id) ?? new Map<number, number>();
    m.set(c.class_id, (m.get(c.class_id) ?? 0) + mins(s.start_t, s.end_t)); acc.set(c.subject_id, m);
  }
  const subs = (S.meta?.subjects ?? []).filter((s) => acc.has(s.id));
  const roster = (S.roster ?? []).filter((r) => r.status !== "left");
  const ks = classes();
  const staff = new Set([...t.sessions.flatMap((s) => s.cells), ...t.slots.flatMap((x) => x.cells)].map((c) => c.staff_id).filter(Boolean));
  const cols = new Set(cls.flatMap((s) => s.cells.filter((c) => c.subject_id).map((c) => `${c.class_id}:${c.subject_id}`)));
  const row = (k: string, v: TemplateResult | string) => html`<tr><th scope="row">${k}</th><td data-wrap>${v}</td></tr>`;
  const day = (d: string) => html`<span class="nw">${dlabel(d)}</span>`; // 줄이 바뀌어도 날짜 가운데에서는 꺾이지 않게
  // 값이 없으면 "아직 없음"과 넣는 자리(고칠 수 있는 분에게만 가는 길)
  const none = html`<span class="note">아직 없음${can(app, "class", "editor") ? html` — 시간표 › ${termGo(app, "detail", "날짜별 수업")}에서 넣습니다.` : ""}</span>`;
  return html`<section class="card" data-testid="ov-plan" style="margin-top:var(--sp-4)"><div class="ch"><h3>이번 학기 한눈에</h3><span class="note">시간표와 학생 수로 자동 계산</span></div>
    <div class="cb"><div class="tbox"><table class="t kvt" aria-label="이번 학기 한눈에"><tbody>
      ${row("기간", cls.length ? html`${day(cls[0].on_date)} ~ ${day(cls[cls.length - 1].on_date)}` : none)}
      ${row("수업", cls.length ? `${cls.length}회${byWd.length ? ` (${byWd.map(([w, n]) => `${WD[w]} ${n}회`).join(" · ")})` : ""}` : none)}
      ${row("휴강", hol.length ? html`<span class="kvt-li"><b>${hol.length}일</b>${hol.map((s) => html`<span>${day(s.on_date)}${s.note ? ` ${s.note}` : ""}</span>`)}</span>` : "없음")}
      ${row(EV, days.length ? html`${days.length}회 (${day(days[0].date)} ~ ${day(days[days.length - 1].date)})` : html`<span class="note">이 학기 기간에 잡힌 회차 없음</span>`)}
      ${row("과목별 수업 시간 합계", subs.length ? html`${subs.map((s, i) => { const v = [...acc.get(s.id)!.values()]; const lo = Math.min(...v), hi = Math.max(...v);
        return html`${i ? " · " : ""}<span class="nw">${s.name} ${lo === hi ? hours(lo) : `${hours(lo)}~${hours(hi)}`}시간</span>`; })}` : none)}
      ${row("준비 현황", html`${ks.length ? nothing : "반 없음"}${ks.map((k, i) => html`${i ? " · " : ""}<span class="nw">${k.name} ${roster.filter((r) => r.class_id === k.id).length}명</span>`)}
        · <span class="nw">선생님 ${staff.size}명</span> · <span class="nw">반 담임 ${ks.filter((k) => k.homeroom_staff_id).length} / ${ks.length}반</span> · <span class="nw">주간 기록 쓸 곳 ${cols.size}곳(반마다 과목마다)</span>`)}
    </tbody></table></div></div></section>`;
}

// ---- 달력 ----
/** 그날 특별 일정 · 모의고사 칩(달력 칸 · 좁은 화면 목록 같이) */
export function dayMarks(app: App, date: string, days: MockDay[]): TemplateResult | typeof nothing {
  const evs = (S.term!.events ?? []).filter((e) => e.on_date === date);
  const mk = days.filter((d) => d.date === date);
  if (!evs.length && !mk.length) return nothing;
  const ed = can(app, "class", "editor");
  return html`<div class="cal-ev">${mk.map((d) => html`<span class="chip warn" data-kind="mock">${EV} ${d.no}회</span> `)}
    ${evs.map((e) => ed ? html`<button class="chip info" data-kind="event" title=${e.note || e.title} aria-label=${`${dlabel(date)} 일정 ${e.title} 고치기`} @click=${() => editEvent(app, e, date)}>${e.title || "(제목 없음)"}</button> `
      : html`<span class="chip info" data-kind="event" title=${e.note || e.title}>${e.title || "(제목 없음)"}</span> `)}</div>`;
}
/** 고른 달에 이미 수업이 있으면 그 달의 날짜를 처음 값으로 */
const KEYS = sendKeys();
/** 지금 보는 달력의 달('YYYY-MM') · 모의고사 일정 탭이면 'mock'. 저장한 뒤의 자료로 다시 세게 함수로 둔다(overview.ts 가 그릴 때마다 넣음) */
export const CAL = { shown: (): string => "" };
/** 저장한 일정이 지금 화면에 없으면 그렇다고 알리고, 그 달의 달력으로 가는 단추를 붙인다 */
function savedEvent(app: App, on: string, term: number): void {
  const at = S.term && S.termId === term ? CAL.shown() : "", ym = on.slice(0, 7), ko = (x: string) => `${Number(x.slice(0, 4))}년 ${Number(x.slice(5, 7))}월`;
  const go = { label: at === "mock" ? "달력 탭으로" : `${Number(ym.slice(5))}월 달력으로`, run: () => { location.hash = href(app.ws, "class", String(term), "calendar", ym); } };
  toast(`저장했습니다.${at === "mock" ? " 달력 탭에서 보입니다." : at && at !== ym ? unseen([ko(at)], "달력") : ""}`, "ok", at && at !== ym ? { act: go } : {});
}
export function editEvent(app: App, e: Ev | null, date = ""): void {
  const f = { on_date: e?.on_date ?? date, title: e?.title ?? "", note: e?.note ?? "", important: e?.important ?? false };
  const sv = busyFlag(), keys = lostKeys(KEYS), base = rowBase(e, f, (id) => S.term?.events?.find((x) => x.id === id)), L = longCells("event", { title: ["일정 제목은", 60], note: ["일정 메모는", 300] });
  /** 창을 연 뒤 다른 분이 고친 일정의 삭제는 서버가 막는다: 창을 닫고 까닭을 알린다(달력은 새로 받아 바뀐 일정을 보인다) */
  const stale = (er: unknown, close: () => void): boolean => { if (!isCode(er, "conflict")) return false; close(); toast(errMsg(er), "bad"); return true; };
  let tried = false; // 날짜나 제목을 비운 채 [저장]을 눌렀음
  const need = () => (!f.on_date ? "날짜를 넣으세요." : !f.title.trim() ? "제목을 넣으세요." : "");
  openDialog(e ? "일정 고치기" : "일정 추가", (close, redraw) => html`<div class="db">${base.box((x) => `${dlabel(x.on_date)} ${x.title}${x.note ? ` · ${x.note}` : ""}`)}<div class="form">
    <label class="fld"><span>날짜</span><input type="date" aria-label="일정 날짜" .value=${live(f.on_date)} @input=${(ev: Event) => { f.on_date = (ev.target as HTMLInputElement).value; if (tried) redraw(); }}></label>
    <label class="fld"><span>제목</span><input aria-invalid=${L.bad("title")} aria-label="일정 제목" placeholder="예: 자소서특강 · 캠프 · 휴원" .value=${live(f.title)} @input=${(ev: Event) => { f.title = (ev.target as HTMLInputElement).value; L.input("title", f.title, redraw); if (tried) redraw(); }}>${L.why("title")}</label>
    <label class="fld full"><span>메모</span><input aria-invalid=${L.bad("note")} aria-label="일정 메모" .value=${live(f.note)} @input=${(ev: Event) => { f.note = (ev.target as HTMLInputElement).value; L.input("note", f.note, redraw); }}>${L.why("note")}</label>
    <label class="full" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${live(f.important)} @change=${(ev: Event) => { f.important = (ev.target as HTMLInputElement).checked; }}>달력에 ‘중요’ 딱지 붙이기</label>
    ${tried && need() ? html`<p class="note bad full" role="alert" style="margin:0">${need()}</p>` : nothing}
  </div><p class="note">달력의 그날 칸에 제목이 붙고, 학부모 안내장 일정 표에도 제목이 나갑니다(메모는 나가지 않습니다). 휴강은 시간표 › 날짜별 수업의 [+ 휴강 추가]로 넣습니다.</p></div><div class="df">
    ${e ? html`<button class="btn bad" ?disabled=${sv.busy} @click=${async () => { if (await ask("일정 삭제", `${dlabel(e.on_date)} ‘${e.title}’ 일정을 삭제할까요?`, "삭제") && await sv.run(redraw, (sent) => termCall(app, "eventSave", { id: e.id, remove: true, ver: base.row()?.ver }, "삭제했습니다.", undefined, sent, (er) => stale(er, close)))) close(); }}>삭제</button>` : nothing}
    <div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${sv.busy} @click=${async () => {
      if (need()) { tried = true; redraw(); return; }
      if (L.stop()) return;
      const term = S.termId;
      const b = { id: e?.id, ver: base.row()?.ver, ...f, title: f.title.trim(), status: base.row()?.status ?? "todo" };
      const told = (er: unknown) => { if (!e) lostOr(keys, b, er); const h = base.hit(er); if (h) redraw(); return h; };
      if (await sv.run(redraw, (sent) => termCall(app, "eventSave", e ? { ...b, ...base.was() } : { ...b, ...keys.of(b) }, "", undefined, sent, told))) { savedEvent(app, b.on_date, term); if (!e) keys.done(b); close(); }
      else { base.settle(b.ver); redraw(); }
    }}>저장</button></div>`, { leave: savingLeave(() => sv.busy), lock: () => sv.busy, onClose: L.clear });
}

/** '모의고사 일정' 보기: 회차 · 날짜 · 그날 수업 · 해설 회차 · 남은 날 */
export function mockList(days: MockDay[]): TemplateResult {
  const t = S.term!;
  if (!days.length) return html`<div class="card"><div class="empty">이 학기 기간에 잡힌 ${EV}가 없습니다. 모의고사 설정에서 시험 날(시행일)을 넣으면 보입니다.</div></div>`;
  const mk = mockMarks(t.sessions, days);
  const review = new Map<number, Session>(); // 회차 번호 → 해설하는 수업(글을 잘라 읽지 않음)
  for (const s of t.sessions) for (const no of mk.rno.get(s.id) ?? []) review.set(no, s);
  const now = today();
  const gap = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${now}T00:00:00Z`)) / 86_400_000);
  return html`<div class="card" data-testid="ov-mocks"><div class="tbox"><table class="t" aria-label=${`${EV} 일정`}>
    <thead><tr><th>${EV}</th><th>날짜</th><th>그날 수업</th><th>해설 수업 날</th><th class="num">남은 날</th></tr></thead>
    <tbody>${days.map((d) => {
      const same = t.sessions.filter((s) => s.on_date === d.date && s.kind === "class");
      const rv = review.get(d.no);
      const g = gap(d.date);
      return html`<tr class=${d.date < now ? "past" : ""}><td class="c nw">${EV} ${d.no}회</td><td class="c nw">${dlabel(d.date)}</td>
        <td class="c">${same.length ? `${same[0].week_label || "수업"} · ${[...new Set(same.flatMap((s) => s.cells.map((c) => subjName(c.subject_id)).filter(Boolean)))].join(", ")}` : "수업 없음"}</td>
        <td class="c nw">${rv ? `${dlabel(rv.on_date)}${rv.week_label ? ` · ${rv.week_label}` : ""}` : d.review_on ? `${dlabel(d.review_on)} · 수업 없음` : "-"}</td>
        <td class="num">${g > 0 ? `${g}일 뒤` : g === 0 ? "오늘" : "지남"}</td></tr>`;
    })}</tbody></table></div><p class="note" style="margin:var(--sp-2) var(--sp-4)">해설 수업 날 = ${EV} 날 뒤 첫 수업(손으로 정한 회차는 그 날짜 — 시간표 › 날짜별 수업에서 고칩니다).</p></div>`;
}
