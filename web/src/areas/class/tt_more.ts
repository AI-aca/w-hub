// 시간표 덧붙임(옛 실전특강 사이트에서 빠졌던 것 — 총괄 항목 175 묶음 B, 대조표 reports/ui/Gp22Miss7Kq4Rv8.md 7 · 8):
//   날짜별 회차의 모의고사 · 해설 칸(8) — 학기에 이은 모의고사 회차 날짜(서버 termMockDays, 점수 없음)로 셈:
//     그 날짜의 회차 줄 = 'n회', 모의고사 날 뒤 첫 수업 회차 = 'n회 해설'(옛 규칙 글 "해설은 다음 특강 회차 수업에서 진행").
//   요일 틀 아래 세 표(7): 교시 구성(요일마다 시간대 차례 · 사이 쉬는 시간) · 담당 강사(반 × 과목, 맡은 회차 많은 차례) ·
//     정상주 / 모의고사주 시간표(주차 이름으로 묶은 주 가운데 모의고사 날이 든 주 = 모의고사주, 칸마다 가장 많은 과목 · 강사).
//   모두 읽기만 — 운영 원칙 글(위클리테스트 · 결원 등)은 글 칸이 생긴 뒤 따로(0044).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { EV } from "../../shared/core/class_words";
import type { App } from "../../shell/app";
import { classes, dlabel, S, type Session, staffName, subjName, termDirty, WD } from "./state";

export interface MockDay { no: number; date: string }
const MD = { key: "", days: [] as MockDay[] };
/** 이 학기 모의고사 날짜(받기 전 · 실패 = 빈 목록 — 칸만 비고 화면은 그대로) */
export function mockDays(app: App): MockDay[] {
  const k = `${S.termId}:${termDirty.n}`;
  if (MD.key !== k) {
    MD.key = k; MD.days = [];
    void api<{ days: MockDay[] }>("termMockDays", { term_id: S.termId }).then((d) => { if (MD.key === k) { MD.days = d.days; app.redraw(); } }).catch(() => {});
  }
  return MD.days;
}

/** 회차마다 모의고사 · 해설 글. 수업 없는 날의 모의고사는 따로(표 아래 한 줄) */
export function mockMarks(ss: Session[], days: MockDay[]): { on: Map<number, string>; review: Map<number, string>; loose: MockDay[] } {
  const on = new Map<number, string>(), review = new Map<number, string>(), loose: MockDay[] = [];
  const add = (m: Map<number, string>, id: number, t: string) => m.set(id, m.has(id) ? `${m.get(id)}, ${t}` : t);
  const cls = ss.filter((s) => s.kind === "class").sort((a, b) => a.on_date.localeCompare(b.on_date) || a.start_t.localeCompare(b.start_t));
  for (const d of days) {
    const same = ss.filter((s) => s.on_date === d.date);
    // 같은 날 회차가 여럿이면 마지막(저녁) 회차에 — 모의고사는 수업 뒤 저녁에 본다(옛 계획 글 18:20~22:00)
    if (same.length) add(on, same[same.length - 1].id, `${d.no}회`); else loose.push(d);
    const next = cls.find((s) => s.on_date > d.date);
    if (next) add(review, next.id, `${d.no}회 해설`);
  }
  return { on, review, loose };
}

const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };
const span = (a: string, b: string) => { const v = toMin(b) - toMin(a); return Number.isFinite(v) && v > 0 ? v : 0; };

/** 요일 틀 아래 세 표 */
export function summaryMore(app: App): TemplateResult | typeof nothing {
  const t = S.term!;
  if (!t.slots.length && !t.sessions.length) return nothing;
  return html`${periods()}${teachers()}${weekKinds(mockDays(app))}`;
}

/** 교시 구성: 요일마다 시간대 차례(n교시) · 사이 쉬는 시간 */
function periods(): TemplateResult | typeof nothing {
  const t = S.term!;
  const wds = [1, 2, 3, 4, 5, 6, 0].filter((w) => t.slots.some((x) => x.weekday === w && x.start_t && x.end_t));
  if (!wds.length) return nothing;
  return html`<section class="card" data-testid="tt-periods" style="margin-top:var(--sp-4)"><div class="ch"><h3>교시 구성</h3></div>
    <div class="cb" style="display:flex;gap:var(--sp-5);flex-wrap:wrap">${wds.map((w) => {
      const xs = t.slots.filter((x) => x.weekday === w && x.start_t && x.end_t).sort((a, b) => a.start_t.localeCompare(b.start_t));
      const rows: [string, string, number][] = [];
      xs.forEach((x, i) => {
        if (i && toMin(x.start_t) > toMin(xs[i - 1].end_t)) rows.push(["쉬는 시간", `${xs[i - 1].end_t}~${x.start_t}`, span(xs[i - 1].end_t, x.start_t)]);
        rows.push([`${i + 1}교시`, `${x.start_t}~${x.end_t}`, span(x.start_t, x.end_t)]);
      });
      const total = xs.reduce((n, x) => n + span(x.start_t, x.end_t), 0);
      return html`<div class="tbox"><table class="t" aria-label=${`${WD[w]}요일 교시 구성`}><thead><tr><th class="l">${WD[w]}요일</th><th>시간</th><th class="num">분</th></tr></thead>
        <tbody>${rows.map(([a, b, m]) => html`<tr class=${a === "쉬는 시간" ? "past" : ""}><td class="l">${a}</td><td class="c">${b}</td><td class="num">${m || "-"}</td></tr>`)}
        <tr><td class="l"><b>수업 합계</b></td><td></td><td class="num"><b>${total}</b></td></tr></tbody></table></div>`;
    })}</div></section>`;
}

/** 반 × 과목마다 맡은 강사와 맡은 회차 수(많은 분이 먼저, 같으면 이름 차례). 회차가 없으면 요일 틀 칸 수. 열쇠 = '반:과목' */
export function teacherCounts(): Map<string, [string, number][]> {
  const t = S.term!;
  const cnt = new Map<string, Map<string, number>>();
  const put = (c: { class_id: number; subject_id: number | null; staff_id: string | null }) => {
    if (!c.subject_id || !c.staff_id) return;
    const k = `${c.class_id}:${c.subject_id}`, m = cnt.get(k) ?? new Map<string, number>();
    m.set(c.staff_id, (m.get(c.staff_id) ?? 0) + 1); cnt.set(k, m);
  };
  const ss = t.sessions.filter((s) => s.kind === "class");
  if (ss.length) for (const s of ss) s.cells.forEach(put); else for (const x of t.slots) x.cells.forEach(put);
  return new Map([...cnt].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1] || staffName(a[0]).localeCompare(staffName(b[0]), "ko"))]));
}

/** 담당 강사: 반 × 과목마다 맡은 강사(날짜별 회차에서 맡은 회차 수 — 많은 분이 먼저, 회차가 없으면 요일 틀 칸) */
function teachers(): TemplateResult | typeof nothing {
  const cnt = teacherCounts(), ss = S.term!.sessions.filter((s) => s.kind === "class");
  if (!cnt.size) return nothing;
  const cls = classes();
  const subIds = [...new Set([...cnt.keys()].map((k) => Number(k.split(":")[1])))];
  const subs = (S.meta?.subjects ?? []).filter((s) => subIds.includes(s.id));
  return html`<section class="card" data-testid="tt-teachers" style="margin-top:var(--sp-4)"><div class="ch"><h3>담당 강사</h3><span class="note">${ss.length ? "날짜별 회차에서 맡은 회차 수 — 많은 분이 먼저" : "요일 틀 칸"}</span></div>
    <div class="cb"><div class="tbox"><table class="t" aria-label="반 · 과목별 담당 강사"><thead><tr><th class="l">반</th>${subs.map((s) => html`<th>${s.name}</th>`)}</tr></thead>
    <tbody>${cls.map((c) => html`<tr><td class="l">${c.name}</td>${subs.map((s) => {
      const list = cnt.get(`${c.id}:${s.id}`);
      if (!list) return html`<td class="c note">-</td>`;
      return html`<td class="c">${list.map(([id, n], i) => html`${i ? " · " : ""}<span class="nw">${staffName(id) || "-"}${ss.length ? html` <small class="note">${n}회</small>` : nothing}</span>`)}</td>`;
    })}</tr>`)}</tbody></table></div></div></section>`;
}

/** 회차의 요일 · 시간 열쇠와, 월요일부터 시간 차례로 늘어놓은 열쇠들 */
export const slotKey = (s: Session): string => `${new Date(`${s.on_date}T00:00:00`).getDay()}|${s.start_t}|${s.end_t}`;
export const slotKeys = (ss: Session[]): string[] => [...new Set(ss.map(slotKey))].sort((a, b) => { const [wa, sa] = a.split("|"), [wb, sb] = b.split("|"); return ((Number(wa) + 6) % 7) - ((Number(wb) + 6) % 7) || sa.localeCompare(sb); });
/** 주차 이름으로 묶은 주를 정상주 · 모의고사주로 나눔(모의고사 날이 든 주 = 모의고사주). 주차 회차가 없으면 빈 목록 */
export function weekSplit(days: MockDay[]): { name: string; weeks: Session[][] }[] {
  const byWeek = new Map<string, Session[]>();
  for (const s of S.term!.sessions) if (s.kind === "class" && s.week_label) byWeek.set(s.week_label, [...(byWeek.get(s.week_label) ?? []), s]);
  const isMock = (ss: Session[]) => { const ds = ss.map((s) => s.on_date).sort(); return days.some((d) => d.date >= ds[0] && d.date <= ds[ds.length - 1]); };
  const all = [...byWeek.values()];
  return [{ name: "정상주", weeks: all.filter((ss) => !isMock(ss)) }, { name: `${EV}주`, weeks: all.filter(isMock) }].filter((k) => k.weeks.length);
}

/** 정상주 / 모의고사주 시간표: 주차 이름으로 묶은 주를 둘로 나눠, 요일 · 시간마다 반 칸에 가장 많은 '과목 · 강사' */
function weekKinds(days: MockDay[]): TemplateResult | typeof nothing {
  const kinds = weekSplit(days);
  if (!kinds.length || !days.length) return nothing; // 모의고사 회차를 학기에 잇기 전에는 나눌 수 없음
  const cls = classes();
  const table = (name: string, weeks: Session[][]): TemplateResult => {
    const all = weeks.flat();
    const rows = slotKeys(all);
    const top = (k: string, cid: number) => {
      const m = new Map<string, number>();
      for (const s of all) if (slotKey(s) === k) { const c = s.cells.find((x) => x.class_id === cid && x.subject_id); if (c) { const v = `${subjName(c.subject_id)}${c.staff_id ? ` · ${staffName(c.staff_id)}` : ""}`; m.set(v, (m.get(v) ?? 0) + 1); } }
      return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "-";
    };
    return html`<div style="flex:1 1 360px;min-width:0"><h4 style="margin:0 0 var(--sp-2)">${name} 시간표 <small class="note">${weeks.length}주 · ${weeks.map((w) => w[0].week_label).join(", ")}</small></h4>
      <div class="tbox"><table class="t" aria-label=${`${name} 시간표`}><thead><tr><th class="l">요일 · 시간</th>${cls.map((c) => html`<th>${c.name}</th>`)}</tr></thead>
      <tbody>${rows.map((k) => { const [w, a, b] = k.split("|"); return html`<tr><td class="l nw">${WD[Number(w)]} ${a}~${b}</td>${cls.map((c) => html`<td class="c">${top(k, c.id)}</td>`)}</tr>`; })}</tbody></table></div></div>`;
  };
  return html`<section class="card" data-testid="tt-weekkinds" style="margin-top:var(--sp-4)"><div class="ch"><h3>정상주 / ${EV}주 시간표</h3><span class="note">날짜별 회차를 주차 이름으로 묶어, ${EV} 날이 든 주를 ${EV}주로 셈 · 칸 = 그 요일 · 시간에 가장 많은 과목 · 강사</span></div>
    <div class="cb" style="display:flex;gap:var(--sp-5);flex-wrap:wrap">${kinds.map((k) => table(k.name, k.weeks))}</div></section>`;
}

/** 날짜별 회차 표 아래: 수업 회차가 없는 날의 모의고사 */
export function looseLine(loose: MockDay[]): TemplateResult | typeof nothing {
  return loose.length ? html`<div class="note" data-testid="tt-mock-loose" style="margin-top:8px">수업 회차가 없는 날의 ${EV}: ${loose.map((d) => `${d.no}회 ${dlabel(d.date)}`).join(" · ")}</div>` : nothing;
}
