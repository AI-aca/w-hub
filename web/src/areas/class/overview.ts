// 실전특강 › 수업 › 수업 현황: 보기 탭 요약 · 달력(짜임 승인 12-20).
//   요약 = 다음 수업 · 지난 수업 · 남은 휴강 · 반 + 다가오는 수업 표.
//   달력 = 한 달 칸(일~토). 날짜 칸에 수업 회차(시간 · 주차), 반마다 '반 과목' 글 링크(→ 주간 기록 그 회차 · 그 반 · 그 과목), 휴강 사유, 모의 회차 · 중요 표시는 글자 칩.
//   좁은 화면(767 아래)은 달력 칸 대신 수업 · 휴강이 있는 날의 차례 목록. 달 고르기는 조건 줄(학기 회차가 있는 달만). 주소 class/<학기>/calendar/<YYYY-MM>
// 반·과목 글은 주간 기록을 볼 수 있는 분만 링크(없으면 글자만 — 3차 점검 C-7).
// [업무 일정] 화면은 원장님 결정(2026-12-10)으로 없앴다(화면만 — 서버 함수 eventSave·DB 표·자료는 그대로 남김).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { href } from "../../shared/core/route";
import { EV } from "../../shared/core/class_words";
import { type App, can } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { type Col, table, type TableState } from "../../shared/ui/table";
import { classes, dlabel, S, type Session, staffName, subjName, today, WD } from "./state";
import { classCond, termGo } from "./cond";
import { mdw, nw } from "../../shared/ui/ui";
import { viewTabs } from "./inner";
import { CAL, dayMarks, editEvent, mockList, planCard } from "./ov_more";
import { mockDays } from "./tt_more";
import { courseTextCard } from "./syllabus";
import { saveView } from "./log";

/** 그 회차 · 그 반 · 그 과목의 주간 기록 주소 */
const weekHref = (app: App, s: Session, classId: number, subjectId: number | null) =>
  href(app.ws, "class", String(S.termId), "week", "now", String(classId), String(subjectId ?? 0), `s${s.id}`);

/** 요약의 '다가오는 수업' 보는 수(조건 줄) · 표 정렬 */
const OV = { n: 4 };
const ST: TableState = { sort: "", desc: false };

/** 요약 칸 '다음 수업' 큰 글: 월-일 · 요일을 따로 묶어 좁은 화면에서도 날짜 가운데가 꺾이지 않게(해는 아래 작은 줄, uiux 표_꺾임) */
const nextDay = (d: string): TemplateResult => { const [md, wd] = mdw(d).split(" "); return html`${nw(md)} ${nw(wd ?? "")}`; };

export function overviewMain(app: App): TemplateResult {
  const d = S.term!;
  const now = today();
  const ahead = d.sessions.filter((s) => s.kind === "class" && s.on_date >= now);
  const next = OV.n ? ahead.slice(0, OV.n) : ahead;
  const holidays = d.sessions.filter((s) => s.kind === "holiday" && s.on_date >= now);
  const total = d.sessions.filter((s) => s.kind === "class").length;
  const done = d.sessions.filter((s) => s.kind === "class" && s.on_date < now).length;
  const link = (k: string) => href(app.ws, "class", String(S.termId), k);
  const goIn = can(app, "scores_weekly", "viewer"); // 주간 기록을 볼 수 있을 때만 칸이 눌린다(없으면 글자만 — 3차 점검 C-7)
  const no = new Map(d.sessions.filter((s) => s.kind === "class").map((s, i) => [s.id, i + 1]));
  const nSel = cf(html`<select class="sel" aria-label="보이는 수업" @change=${(e: Event) => { OV.n = Number((e.target as HTMLSelectElement).value); app.redraw(); }}>
    ${[[4, "다음 4회"], [8, "다음 8회"], [0, "남은 회차 전부"]].map(([v, l]) => html`<option value=${String(v)} .selected=${live(OV.n === v)}>${l}</option>`)}</select>`, "보이는 수업");
  const cols: Col<Session>[] = [
    { key: "date", label: "날짜", fit: true, value: (s) => s.on_date, cell: (s) => html`<span class="nw">${dlabel(s.on_date)}</span>` },
    { key: "no", label: "수업 차례", fit: true, value: (s) => no.get(s.id) ?? null, cell: (s) => (no.has(s.id) ? `${no.get(s.id)}번째 수업` : "-") },
    { key: "left", label: "남은 날", fit: true, value: (s) => daysTo(now, s.on_date), cell: (s) => { const n = daysTo(now, s.on_date); return n ? `${n}일 뒤` : "오늘"; } },
    { key: "week", label: "주차", fit: true, value: (s) => s.week_label || "-" },
    { key: "time", label: "시간", fit: true, value: (s) => `${s.start_t}~${s.end_t}` },
    ...classes().map((c): Col<Session> => ({ key: `c${c.id}`, label: c.name, value: (s) => subjName(s.cells.find((y) => y.class_id === c.id)?.subject_id ?? null) || "-",
      cell: (s) => { const x = s.cells.find((y) => y.class_id === c.id && y.subject_id); if (!x) return "-";
        const t = `${subjName(x.subject_id)}${x.staff_id ? ` (${staffName(x.staff_id)})` : ""}`;
        return goIn ? html`<a class="lnk" href=${weekHref(app, s, c.id, x.subject_id)} aria-label=${`${dlabel(s.on_date)} ${c.name} ${subjName(x.subject_id)} 주간 기록`}>${t}</a>` : t; } })),
  ];
  return html`${head({ cond: classCond(app, { summary: OV.n ? `다음 ${OV.n}회` : "남은 회차 전부", lead: ovTabs(app, "overview"), body: nSel }), title: "수업 현황",
    save: saveView(app, "overview", can(app, "class", "admin")) })}
  <div class="content">
    <div class="kpis">
      <div class="kpi"><div class="k">다음 수업</div><div class="v">${next[0] ? nextDay(next[0].on_date) : "-"}</div><div class="s">${next[0] ? `${next[0].on_date.slice(0, 4)}년 · ${next[0].week_label || "주차 없음"}` : "예정된 수업 없음"}</div></div>
      <div class="kpi"><div class="k">지난 수업</div><div class="v">${done}번</div><div class="s">전체 ${total}번</div></div>
      <div class="kpi"><div class="k">남은 휴강</div><div class="v">${holidays.length ? `${holidays.length}일` : "없음"}</div>${holidays[0] ? html`<div class="s">${nw(dlabel(holidays[0].on_date))} ${holidays[0].note}</div>` : nothing}</div>
    </div>
    <div class="card"><div class="ch"><h3>다가오는 수업</h3><div class="sp"></div><a class="lnk" href=${link("detail")}>시간표 날짜별 수업 보기</a></div>
      ${next.length ? table(next, cols, ST, { redraw: () => app.redraw(), narrow: ["date"] })
        : html`<div class="empty">예정된 수업이 없습니다.${can(app, "class", "editor") ? html` 수업 날짜는 시간표 › ${termGo(app, "detail", "날짜별 수업")}에서 넣습니다.` : ""}</div>`}
    </div>
    ${planCard(app, mockDays(app))}
    ${courseTextCard(app, "plan_diff", "작년과 달라지는 점", "특강 기간 · 시간표 · 모의고사 운영 등 — 학기가 바뀌어도 그대로 남습니다", "overview")}
  </div>`;
}

/** 학기 회차 · 특별 일정 · 모의고사가 있는 달(YYYY-MM, 차례대로) */
const monthsOf = (ss: Session[], more: string[] = []): string[] => [...new Set([...ss.map((s) => s.on_date), ...more].map((d) => d.slice(0, 7)))].sort();
/** 탭 셋: 요약 · 달력 · 모의고사 일정(주소 calendar/mock — '달력' 탭 옆에 '달력' 고르기가 또 있던 것, 총괄 결정 12-29) */
const ovTabs = (app: App, cur: "overview" | "calendar" | "mock"): TemplateResult => viewTabs(app, "overview", cur, [{ key: "mock", label: `${EV} 일정`, href: href(app.ws, "class", String(S.termId), "calendar", "mock") }]);
/** 고를 달: 주소의 달 → 이번 달 → 이번 달 다음의 첫 달 → 마지막 달 */
function pickMonth(ms: string[], want: string | undefined): string {
  if (want && ms.includes(want)) return want;
  const cur = today().slice(0, 7);
  return ms.includes(cur) ? cur : ms.find((m) => m > cur) ?? ms[ms.length - 1] ?? cur;
}
/** 오늘부터 그날까지 며칠(같은 날 0) */
const daysTo = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const ymLabel = (ym: string) => `${Number(ym.slice(0, 4))}년 ${Number(ym.slice(5, 7))}월`;
const pad = (n: number) => String(n).padStart(2, "0");

export function calendarMain(app: App, want?: string): TemplateResult {
  const d = S.term!;
  const md = mockDays(app);
  const months = () => monthsOf(S.term!.sessions, [...(S.term!.events ?? []).map((e) => e.on_date), ...md.map((x) => x.date)]), ms = months();
  const ym = pickMonth(ms, want);
  CAL.shown = () => (want === "mock" ? "mock" : pickMonth(months(), want));
  const goIn = can(app, "scores_weekly", "viewer");
  const now = today();
  const byDay = new Map<string, Session[]>();
  for (const s of d.sessions) if (s.on_date.startsWith(ym)) byDay.set(s.on_date, [...(byDay.get(s.on_date) ?? []), s]);
  const n = d.sessions.filter((s) => s.on_date.startsWith(ym) && s.kind === "class").length;
  const hol = d.sessions.filter((s) => s.on_date.startsWith(ym) && s.kind === "holiday").length;
  const mock = want === "mock";
  const sel = ms.length && !mock ? cf(html`<select class="sel" aria-label="달" @change=${(e: Event) => { location.hash = href(app.ws, "class", String(S.termId), "calendar", (e.target as HTMLSelectElement).value); }}>
    ${ms.map((m) => html`<option value=${m} .selected=${live(m === ym)}>${ymLabel(m)}</option>`)}</select>`) : nothing;
  const cond = classCond(app, { summary: mock ? `${EV} 일정` : ymLabel(ym), lead: ovTabs(app, mock ? "mock" : "calendar"), body: mock ? undefined : html`${sel}` });
  const hd = head({ cond, title: "수업 현황",
    primary: can(app, "class", "editor") ? html`<button class="btn pri" @click=${() => editEvent(app, null, ms.includes(ym) && today().slice(0, 7) !== ym ? `${ym}-01` : today())}>+ 일정 추가</button>` : undefined });
  if (mock) return html`${hd}<div class="content">${mockList(md)}</div>`;
  if (!ms.length) return html`${hd}<div class="content"><div class="card"><div class="empty">이 학기에 회차가 없습니다.${can(app, "class", "editor") ? html` 시간표 › ${termGo(app, "detail", "날짜별 수업")}에서 넣습니다.` : ""}</div></div></div>`;
  // 한 회차의 칸 속(달력 칸 · 좁은 화면 목록이 같이 씀)
  const one = (s: Session): TemplateResult => s.kind === "holiday"
    ? html`<div class="cal-s" data-kind="holiday"><span class="chip">휴강</span>${s.note ? html` <span class="note">${s.note}</span>` : nothing}</div>`
    : html`<div class="cal-s" data-kind="class" data-sid=${s.id}>
        <div class="note">${s.start_t}~${s.end_t}${s.week_label ? ` · ${s.week_label}` : ""}</div>
        ${(s.mock && !md.some((x) => x.date === s.on_date)) || s.important ? html`<div>${s.mock && !md.some((x) => x.date === s.on_date) ? html`<span class="chip warn">${EV}(시험 안 정함)</span>` : nothing}${s.important ? html` <span class="chip">중요</span>` : nothing}</div>` : nothing}
        ${classes().map((c) => { const x = s.cells.find((y) => y.class_id === c.id && y.subject_id); if (!x) return nothing;
          const label = `${c.short || c.name} ${subjName(x.subject_id)}`;
          return html`<div>${goIn ? html`<a class="lnk" href=${weekHref(app, s, c.id, x.subject_id)} aria-label=${`${dlabel(s.on_date)} ${c.name} ${subjName(x.subject_id)} 주간 기록`}>${label}</a>` : label}</div>`; })}
      </div>`;
  const phone = typeof matchMedia === "function" && matchMedia("(max-width:767px)").matches;
  // 좁은 화면 목록: 수업 · 휴강 날 + 특별 일정 · 모의고사 날
  const days = [...new Set([...byDay.keys(), ...(d.events ?? []).map((e) => e.on_date), ...md.map((x) => x.date)].filter((k) => k.startsWith(ym)))].sort();
  const top = html`<div class="kpis"><div class="kpi"><div class="k">${ymLabel(ym)} 수업</div><div class="v">${n}회</div></div>
    <div class="kpi"><div class="k">${ymLabel(ym)} 휴강</div><div class="v">${hol}일</div></div></div>`;
  const day = (k: string) => html`<div class="cal-day" data-date=${k}><b>${dlabel(k)}${k === now ? " · 오늘" : ""}</b>${dayMarks(app, k, md)}${(byDay.get(k) ?? []).map(one)}</div>`;
  if (phone) return html`${hd}<div class="content">${top}<div class="card" style="display:grid;gap:var(--sp-3)">${days.map(day)}</div></div>`;
  // 한 달 칸: 1일의 요일만큼 앞을 비우고 7칸씩
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(first).fill(null), ...Array.from({ length: last }, (_, i) => `${ym}-${pad(i + 1)}`)];
  while (cells.length % 7) cells.push(null);
  const box = "border:1px solid var(--line2);border-radius:var(--r-m);padding:var(--sp-2);min-height:96px;background:var(--panel)";
  return html`${hd}<div class="content">${top}
    <div class="card" role="grid" aria-label=${`${ymLabel(ym)} 달력`} style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:var(--sp-1)">
      ${[0, 1, 2, 3, 4, 5, 6].map((w) => html`<div role="columnheader" class=${`wd${w} note`} style="text-align:center;font-weight:700">${WD[w]}</div>`)}
      ${cells.map((k) => k ? html`<div role="gridcell" class="cal-day" data-date=${k} style=${`${box};${k === now ? "box-shadow:inset 0 0 0 2px var(--brand)" : ""}`}>
          <div class="note"><b>${Number(k.slice(8))}</b>${k === now ? " 오늘" : ""}</div>${dayMarks(app, k, md)}${(byDay.get(k) ?? []).map(one)}</div>`
        : html`<div role="gridcell" aria-hidden="true"></div>`)}
    </div></div>`;
}
