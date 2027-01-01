// 학부모 안내장의 일정 · 시간표 두 표(원장님 12-22 '빠진 것은 먼저 만듭니다' — 대조표 41 · 42줄). 읽기만.
//   일정: 날짜마다 한 줄 — 날짜 · 주차 · 수업(반별 = 그 반 시간 차례 '10:00 대수 · 13:00 물리', 통합 = 과목 한 번씩) · 모의고사 · 비고(휴강 · 달력의 특별 일정 제목). 일정 메모는 안쪽 글이라 내보내지 않는다.
//   시간표: 날짜별 회차를 정상주 · 모의고사주로 나눠(시간표 › 요일 틀 아래 표와 같은 나눔 — tt_more.ts weekSplit) 요일 · 시간마다 반 칸에 과목(강사).
//     과목이 중간에 바뀌면 바뀐 차례로 '대수 1주차~6주차' 처럼 한 줄씩, 자주 번갈아 바뀌면 '대수 9회' 처럼 횟수로. 주차 회차가 아직 없으면 요일 틀 그대로 한 표.
import { html, nothing, type TemplateResult } from "lit-html";
import { EV } from "../../shared/core/class_words";
import { type Cell, classText, type Klass, S, type Session, staffName, subjName, subjOf, WD } from "./state";
import { type MockDay, slotKey, slotKeys, weekSplit } from "./tt_more";

const md = (on: string) => `${on.slice(5).replace("-", "/")} (${WD[new Date(`${on}T00:00:00`).getDay()]})`;
const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];

/** 수학 반과 과학 반이 다른 학생 한 명(0060). 반 하나짜리 안내장을 그 학생 것으로 낼 때만 — 과학 과목은 과학 반 칸, 나머지 과목은 수학 반 칸으로 적는다 */
export interface Two { class_id: number; sci_class_id: number }
/** 그 학생이 듣는 칸 */
export const twoCells = (two: Two, cells: Cell[]): Cell[] => cells.filter((c) => c.subject_id != null && c.class_id === (subjOf(c.subject_id)?.category === "과학" ? two.sci_class_id : two.class_id));

/** 일정 표. one = 반 하나짜리 안내장의 반(통합 = 0) */
export function scheduleTable(cls: Klass[], one: number, mocks: MockDay[], two?: Two): TemplateResult {
  const t = S.term!;
  const inCls = (c: Cell) => cls.some((k) => k.id === c.class_id);
  const sessions = t.sessions.filter((x) => x.kind === "holiday" || (two ? twoCells(two, x.cells).length > 0 : x.cells.some(inCls)));
  const evs = t.events ?? [];
  const days = uniq([...sessions.map((x) => x.on_date), ...mocks.map((m) => m.date), ...evs.map((e) => e.on_date)]).sort();
  if (!days.length) return html`<p class="note">회차가 없습니다.</p>`;
  const row = (on: string): string[] => {
    const ss = sessions.filter((x) => x.on_date === on).sort((a, b) => a.start_t.localeCompare(b.start_t));
    const cl = ss.filter((x) => x.kind !== "holiday");
    const subj = two ? cl.flatMap((x) => twoCells(two, x.cells).map((y) => `${x.start_t.slice(0, 5)} ${subjName(y.subject_id)}`)).join(" · ") : one
      ? cl.map((x) => { const n = subjName(x.cells.find((y) => y.class_id === one)?.subject_id ?? null); return n ? `${x.start_t.slice(0, 5)} ${n}` : ""; }).filter(Boolean).join(" · ")
      : uniq(cl.flatMap((x) => x.cells.filter(inCls).map((y) => subjName(y.subject_id)))).join(", ");
    const mk = mocks.filter((m) => m.date === on).map((m) => `${m.no}회`).join(", ") || (cl.some((x) => x.mock) ? "있음" : "");
    return [md(on), uniq(ss.map((x) => x.week_label)).join(", "), subj, mk, [ss.some((x) => x.kind === "holiday") ? "휴강" : "", ...evs.filter((e) => e.on_date === on).map((e) => e.title)].filter(Boolean).join(" · ")];
  };
  return html`<div class="tbox"><table class="t" aria-label="안내장 일정"><thead><tr><th>날짜</th><th>주차</th><th>수업</th><th>${EV}</th><th>비고</th></tr></thead>
    <tbody>${days.map((on) => html`<tr>${row(on).map((x) => html`<td>${x || "-"}</td>`)}</tr>`)}</tbody></table></div>`;
}

const cellText = (c: Cell | undefined) => c?.subject_id ? `${subjName(c.subject_id)}${c.staff_id ? ` (${staffName(c.staff_id)})` : ""}` : "";
/** 시간표의 한 열 = 반 하나(two = 그 학생이 듣는 두 반을 한 열로) */
interface Col { name: string; text: (cells: Cell[]) => string }
const colsOf = (cls: Klass[], two?: Two): Col[] => two ? [{ name: classText(two), text: (cs) => twoCells(two, cs).map(cellText).join(" · ") }]
  : cls.map((c) => ({ name: c.name, text: (cs) => cellText(cs.find((y) => y.class_id === c.id)) }));
/** 한 요일 · 시간의 한 열: 회차 차례로 본 과목을 이어진 토막으로 */
function segments(ss: Session[], col: Col): string[] {
  const xs = ss.map((s) => ({ v: col.text(s.cells), w: s.week_label })).filter((x) => x.v);
  const segs: { v: string; from: string; to: string }[] = [];
  for (const x of xs) { const last = segs[segs.length - 1]; if (last?.v === x.v) last.to = x.w; else segs.push({ v: x.v, from: x.w, to: x.w }); }
  if (segs.length < 2) return segs.map((s) => s.v);
  if (segs.length <= 4) return segs.map((s) => `${s.v} ${s.from === s.to ? s.from : `${s.from}~${s.to}`}`);
  return uniq(xs.map((x) => x.v)).map((v) => `${v} ${xs.filter((x) => x.v === v).length}회`);
}

/** 주차 이름을 이어진 것끼리 묶어: '1주차, 3주차~8주차'(번호가 아닌 이름은 그대로) */
function weekRanges(xs: string[]): string {
  const no = (x: string) => Number(/^(\d+)주차$/.exec(x)?.[1] ?? NaN);
  const runs: string[][] = [];
  for (const x of xs) { const r = runs[runs.length - 1]; if (r && no(x) === no(r[r.length - 1]) + 1) r.push(x); else runs.push([x]); }
  return runs.map((r) => r.length > 1 ? `${r[0]}~${r[r.length - 1]}` : r[0]).join(", ");
}

/** 시간표: 정상주 · 모의고사주 표(회차에서), 없으면 요일 틀 한 표 */
export function timeTables(cls: Klass[], mocks: MockDay[], two?: Two): TemplateResult {
  const t = S.term!, cols = colsOf(cls, two);
  const table = (name: string, note: string, rows: { when: string; cells: string[][] }[]) => {
    const body = rows.filter((r) => r.cells.some((c) => c.length));
    return body.length ? html`<div class="lt-tt p-keep">${note ? html`<h4>${name} <small class="note">${note}</small></h4>` : nothing}
      <div class="tbox"><table class="t" aria-label=${`안내장 ${name}`}><thead><tr><th>요일 · 시간</th>${cols.map((c) => html`<th>${c.name}</th>`)}</tr></thead>
        <tbody>${body.map((r) => html`<tr><td class="nw">${r.when}</td>${r.cells.map((c) => html`<td>${c.length ? c.map((x) => html`<div>${x}</div>`) : "-"}</td>`)}</tr>`)}</tbody></table></div></div>` : nothing;
  };
  const kinds = weekSplit(mocks).map((k) => ({ ...k, name: k.mock ? "모의고사주" : "정상주" })); // 학부모께 나가는 종이의 표 이름은 그대로 둔다(화면 이름 = 보통 주 · 모의고사 보는 주)
  if (kinds.length) {
    const labels = (ws: Session[][]) => weekRanges(ws.map((w) => w[0].week_label));
    // 반이 셋까지면 두 표를 나란히(종이 1쪽에 담기게), 넷부터는 칸이 좁아져 위아래로
    return html`<div class=${cols.length <= 3 ? "lt-two p-keep" : ""}>${kinds.map(({ name, weeks }) => {
      const all = weeks.flat().sort((a, b) => a.on_date.localeCompare(b.on_date));
      return table(`${name} 시간표`, `${weeks.length}주 · ${labels(weeks)}`, slotKeys(all).map((k) => {
        const [w, a, b] = k.split("|"), ss = all.filter((s) => slotKey(s) === k);
        const wk = uniq(ss.map((s) => s.week_label));
        return { when: `${WD[Number(w)]} ${a}~${b}${wk.length < weeks.length ? ` (${wk.length > 3 ? `${wk.length}주` : wk.join(", ")})` : ""}`, cells: cols.map((c) => segments(ss, c)) };
      }));
    })}</div>`;
  }
  if (!t.slots.length) return html`<p class="note">요일별 시간표가 없습니다.</p>`;
  return html`${table("시간표", "", t.slots.map((x) => ({ when: `${WD[x.weekday]} ${x.start_t}~${x.end_t}`, cells: cols.map((c) => [c.text(x.cells)].filter(Boolean)) })))}`;
}
