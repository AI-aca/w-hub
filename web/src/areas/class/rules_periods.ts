// 실전특강 설정 › 평가·경보 기준의 '리포트 기간' 카드(rules.ts 에서 옮김 — 동작 그대로).
// 고치는 중에 같은 학기의 자료를 다시 받아도(모의고사 잇기 · 풀기 · 석차 기준, 바뀐 내역) 고치던 칸은 그대로 두고, 학기를 바꾸거나 화면을 떠날 때는 묻는다(틀63)
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { ask, errMsg, mdw, toast } from "../../shared/ui/ui";
import { longCells } from "../../shared/ui/long_cells";
import { guardLeave } from "../../shared/ui/dialog";
import { failHere } from "../../shared/ui/net";
import { MORE, typedMore } from "../../shared/ui/typed_more";
import type { App } from "../../shell/app";
import { S } from "./state";
import { weeklyDirty } from "./week_state";
import { novWord } from "./report_paper";

// ── 리포트 기간(0044) ──────────────────────────────────────────────
interface Period { no: number; name: string; ids: number[]; rounds: number[]; ver: number }
interface PeriodData { ready: boolean; saved: boolean; periods: Period[]; rounds: { round: number; date: string; assessment_id: number; title: string }[];
  choices: { id: number; title: string; date: string | null; takers: number; has_cut: boolean }[]; used?: { students: number; written: number } }
type Draft = { no: number; name: string; ids: number[] };
type Ver = { no: number; ver: number };
/** term = 받은 학기 · draft = 고치는 중인 기간(없으면 보기만) · was = [고치기]를 누른 때의 draft(글) · from = 그때 저장본의 판(다시 받아도 바꾸지 않음 — 그사이 다른 분이 고쳤으면 저장할 때 알림)
 *  · cut = 고치던 기간에서 빠진 것을 알리는 글 */
export const PR = { term: 0, data: null as PeriodData | null, err: "", draft: null as Draft[] | null, was: "", from: [] as Ver[], cut: "", busy: false };
/** 기간 이름 칸(번호 0~9)의 한도 */
const NAMES = longCells("period", Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i), ["리포트 이름은", 30] as const])));
const versOf = (d: PeriodData): Ver[] => d.saved ? d.periods.map((p) => ({ no: p.no, ver: p.ver })) : [];
const stop = (): void => { PR.draft = null; PR.cut = ""; NAMES.clear(); };
function start(d: PeriodData): void {
  PR.draft = d.periods.map((p) => ({ no: p.no, name: p.name, ids: [...p.ids] }));
  PR.was = JSON.stringify(PR.draft); PR.from = versOf(d); PR.cut = "";
  prune(d);
}
/** 학기에서 풀렸거나(1~9) 새로 이어져(11월 진단) 이 기간에 더 넣을 수 없는 모의고사를 고치던 기간에서 빼고 이름을 알린다 — 칸이 없어 끌 수 없는데 저장은 막히므로 */
function prune(d: PeriodData): void {
  const ok = new Set(d.rounds.map((r) => r.assessment_id)), nov = new Set(d.choices.map((c) => c.id)), hit: string[] = [];
  for (const p of PR.draft ?? []) {
    const ids = p.ids.filter((id) => (p.no === 0 ? nov : ok).has(id));
    if (ids.length !== p.ids.length) { hit.push(`${p.name || "이름 없는 리포트"} ${p.ids.length - ids.length}개`); p.ids = ids; }
  }
  if (hit.length) PR.cut = `이 리포트에 더 넣을 수 없는 모의고사를 뺐습니다(${hit.join(" · ")}). 저장하기 전에 확인하세요.`;
}
guardLeave({
  dirty: () => !!PR.draft && JSON.stringify(PR.draft) !== PR.was, leaves: (old, now) => /\/class\/[^/]+\/rules(\/|\?|$)/.test(old) && old.split("?")[0] !== now.split("?")[0], discard: stop,
  msg: "리포트에 넣는 모의고사를 고치고 저장하지 않았습니다. 옮기면 고친 내용이 없어집니다.",
});
let loadNo = 0;
export async function loadPeriods(app: App): Promise<void> {
  const t = S.termId, no = ++loadNo;
  if (PR.term !== t) stop();
  if (!PR.draft) PR.data = null;
  PR.term = t; PR.err = "";
  try { const d = await api<PeriodData>("reportPeriods", { term_id: t }); if (no === loadNo) { PR.data = d; prune(d); } }
  catch (e) { if (no === loadNo) PR.err = errMsg(e); }
  app.redraw();
}
/** 리포트 기간을 바꾸면 다시 묶이는 것(묻기 창 글) — 서버 reportPeriods 의 used(배포 전이면 없음 → 수를 말하지 않음). 걸리는 학생이 없으면 빈 글 */
function periodsHit(d: PeriodData): string {
  const u = d.used;
  if (!u || !u.students) return "";
  return `이 학기에 기록이 있는 학생 ${u.students}명의 학생 리포트가 새로 고른 모의고사로 다시 만들어져, 리포트마다의 평균 · 강점 · 보완할 점이 다시 계산됩니다.${u.written ? ` 이미 쓴 총평 · 실행 계획 ${u.written}건은 리포트 차례(1차 · 2차)에 붙은 채 남아, 고른 모의고사가 바뀌면 다른 시험과 함께 보입니다.` : ""}`;
}
async function savePeriods(app: App, list: Draft[], done: string, asked = false): Promise<void> {
  const d = PR.data, t = PR.term;
  if (!d || PR.busy || t !== S.termId) return;
  // 저장하면 지난 리포트도 새 기간으로 보인다 → 걸리는 학생이 있으면 먼저 묻는다(총괄 결정 12-23). 바뀐 것이 없으면 묻지 않음
  const key = (xs: { no: number; name: string; ids: number[] }[]) => JSON.stringify([...xs].sort((a, b) => a.no - b.no).map((p) => [p.no, p.name.trim(), [...p.ids].sort((a, b) => a - b)]));
  const hit = periodsHit(d);
  if (!asked && hit && !(d.saved && key(d.periods) === key(list)) && !(await ask("리포트에 넣는 모의고사 바꾸기", `${hit} 바꿀까요?`, "바꾸기"))) return;
  PR.busy = true; app.redraw();
  const more = typedMore(() => PR.draft);
  try {
    const from = PR.draft ? PR.from : versOf(d);
    const x = await api<PeriodData & { conflict?: boolean }>("reportPeriodSave", { term_id: t, from, periods: list.map((p) => ({ no: p.no, name: p.name.trim(), ids: p.ids })) });
    if (PR.term !== t) return;
    loadNo++; PR.data = x; // 저장 전에 부른 읽기의 늦은 답이 새 값을 덮지 않게
    if (x.conflict) { toast("다른 분이 먼저 리포트에 넣는 모의고사를 바꿨습니다. 바뀐 것을 불러왔습니다 — 확인한 뒤 다시 고쳐 주세요.", "bad"); stop(); return; }
    weeklyDirty.n++;
    if (PR.draft && more()) { PR.from = versOf(x); toast(MORE, "warn"); } else { stop(); toast(done, "ok"); }
  } catch (e) { toast(errMsg(e), "bad"); } finally { PR.busy = false; app.redraw(); }
}

/** 리포트 기간(0044): 기간마다 이름과 묶을 모의고사. 저장본이 없으면 학기 모의고사를 3회씩 나눈 기간(흐린 글)을 쓰고, [고치기]로 고치기 시작한다(카드 단추는 보통 모양 — 주된 단추는 화면 위 [저장] 하나).
 *  11월 진단 = 새학기 전 11월 모의고사(학기에 잇지 않은 모의고사에서 고름 — 학기 평가에는 들어가지 않고 학생 리포트 '11월 진단'에만). 저장은 [리포트 기간 저장]으로 한 번에(관리 권한) */
export function periodCard(app: App, ad: boolean): TemplateResult {
  const d = PR.data;
  const termName = S.meta?.terms.find((t) => t.id === S.termId)?.name ?? "";
  const wrap = (inner: TemplateResult, note: string) => html`<div class="card" style="margin-top:12px" data-card="report-periods"><div class="ch"><b>리포트에 넣는 모의고사</b><span class="note">${note}</span></div><div class="cb">${inner}
    <div class="note" style="margin-top:8px">학생 리포트는 모의고사 3회마다 한 번 자동으로 만들어집니다(1차 = 1~3회). 다르게 만들 때만 [고치기]로 직접 고릅니다.</div></div></div>`;
  if (PR.err) return wrap(failHere(PR.err, () => { void loadPeriods(app); app.redraw(); }), termName);
  if (!d) return wrap(html`<div class="loading">불러오는 중…</div>`, termName);
  if (!d.ready) return wrap(html`<div class="empty">직접 고른 것을 저장할 곳이 아직 준비되지 않았습니다. 지금은 모의고사 3회마다 한 번 만듭니다.</div>`, termName);
  const rl = (rs: number[]) => { const s = [...rs].sort((a, b) => a - b); return !s.length ? "-" : s.length > 1 && s.every((v, i) => !i || v === s[i - 1] + 1) ? `${s[0]}~${s[s.length - 1]}회` : `${s.join("·")}회`; };
  const novName = (id: number) => { const c = d.choices.find((x) => x.id === id); return c ? `${c.title}${c.date ? ` (${mdw(c.date)})` : ""}` : `시험 ${id}(지금 고를 수 없음)`; };
  const view = (p: Period) => p.no === 0 ? p.ids.map(novName).join(" · ") || "-" : rl(p.rounds);
  const order = (a: { no: number }, b: { no: number }) => a.no - b.no;
  // 기간 한 줄(표가 아니라 줄 — 좁은 폭에서도 고른 시험 글이 줄바꿈되어 다 보이게): 이름 칸 · 내용
  const line = (no: number, name: TemplateResult | string, inner: TemplateResult | string) => html`<div data-no=${String(no)} style="display:flex;flex-wrap:wrap;gap:var(--sp-2) var(--sp-4);align-items:center;padding:var(--sp-3) 0;border-bottom:1px solid var(--line)">
    <div style="flex:none;min-width:120px;font-weight:700">${name}</div><div style="flex:1 1 280px;min-width:0">${inner}</div></div>`;
  if (!PR.draft) {
    const list = [...d.periods].sort(order);
    return wrap(html`${list.length ? html`<div role="list" aria-label="리포트에 넣는 모의고사">${list.map((p) => html`<div role="listitem">${line(p.no, d.saved ? novWord(p.name) : html`<span class="note">${p.name}</span>`,
        d.saved ? view(p) : html`<span class="note">${view(p)} (3회씩 자동)</span>`)}</div>`)}</div>`
      : html`<div class="empty">아직 리포트가 없습니다. 이 학기 평가에 넣은 모의고사가 3회가 되면 1차 리포트(1~3회)가 자동으로 만들어집니다(지금 ${d.rounds.length}회).</div>`}
      ${ad ? html`<div class="rl" style="margin-top:var(--sp-3)"><button class="btn" ?disabled=${PR.busy}
        @click=${() => { start(d); app.redraw(); }}>고치기</button>
        ${d.saved ? html`<button class="btn" ?disabled=${PR.busy} @click=${async () => {
          if (!await ask("3회씩으로 되돌릴까요?", `직접 고른 것을 모두 삭제하고 모의고사 3회마다 한 번 자동으로 만듭니다. 11월 모의고사 리포트도 빠집니다. ${periodsHit(d) || "손으로 고친 총평 · 실행 계획은 남습니다."}`, "되돌리기")) return;
          await savePeriods(app, [], "3회씩으로 되돌렸습니다.", true);
        }}>3회씩으로 되돌리기</button>` : nothing}</div>` : nothing}`,
      `${termName} · ${d.saved ? "직접 고름" : "3회마다 자동"}${ad ? "" : " · 보기 전용(관리 권한이 바꿈)"}`);
  }
  const dr = PR.draft;
  const used = (id: number, me: Draft) => dr.some((p) => p !== me && p.ids.includes(id));
  const toggle = (p: Draft, id: number, on: boolean) => { p.ids = on ? [...p.ids, id] : p.ids.filter((x) => x !== id); app.redraw(); };
  const nextNo = () => { for (let n = 1; n <= 9; n++) if (!dr.some((p) => p.no === n)) return n; return 0; };
  const box = (p: Draft, id: number, label: string) => html`<label class="nw" style="display:inline-flex;gap:4px;align-items:center;margin:2px 14px 2px 0">
    <input type="checkbox" .checked=${live(p.ids.includes(id))} ?disabled=${PR.busy || (used(id, p) && !p.ids.includes(id))} aria-label=${`${p.name || "이름 없는 리포트"} ${label}`}
      @change=${(e: Event) => toggle(p, id, (e.target as HTMLInputElement).checked)}>${label}</label>`;
  const bad = dr.find((p) => !p.name.trim()) ? "리포트 이름을 넣어 주세요." : dr.find((p) => !p.ids.length) ? "리포트마다 모의고사를 하나 이상 고르세요." : "";
  const rows = [...dr].sort(order);
  return wrap(html`${PR.cut ? html`<p class="note bad" role="status" data-testid="rp-cut" style="margin:0">${PR.cut}</p>` : nothing}<div role="list" aria-label="리포트에 넣는 모의고사 고치기">${rows.map((p) => html`<div role="listitem">${line(p.no, html`<span style="display:inline-flex;gap:var(--sp-2);align-items:center">
      <input class="sel" style="width:150px" aria-invalid=${NAMES.bad(String(p.no))} aria-label=${`${p.no === 0 ? "11월 모의고사 리포트" : `${p.no}번째 리포트`} 이름`} .value=${live(p.name)}
        @input=${(e: Event) => { p.name = (e.target as HTMLInputElement).value; NAMES.input(String(p.no), p.name, () => {}); app.redraw(); }}>
      <button class="btn sm" ?disabled=${PR.busy} aria-label=${`${p.name || "리포트"} 빼기`} @click=${() => { PR.draft = dr.filter((x) => x !== p); NAMES.input(String(p.no), "", () => {}); app.redraw(); }}>빼기</button></span>`,
      html`${NAMES.why(String(p.no))}${p.no === 0
        ? html`<div class="note">11월 모의고사 리포트 · 이름은 종이에 찍힙니다</div>${d.choices.length ? d.choices.map((c) => box(p, c.id, `${c.title}${c.date ? ` (${mdw(c.date)})` : " (날짜 없음)"} · 응시 ${c.takers}명${c.has_cut ? "" : " · 커트라인 없음"}`))
          : html`<span class="note">이 학기 평가에 넣지 않은 모의고사가 없습니다.</span>`}`
        : d.rounds.map((r) => box(p, r.assessment_id, `${r.round}회 · ${r.date ? mdw(r.date) : "날짜 없음"}`))}`)}</div>`)}</div>
    <div class="rl" style="margin-top:var(--sp-3)">
      <button class="btn" ?disabled=${PR.busy || !nextNo()} @click=${() => { const n = nextNo(); dr.push({ no: n, name: `${n}차`, ids: [] }); app.redraw(); }}>리포트 추가</button>
      ${dr.some((p) => p.no === 0) ? nothing : html`<button class="btn" ?disabled=${PR.busy} @click=${() => { dr.push({ no: 0, name: "11월 진단", ids: [] }); app.redraw(); }}>11월 모의고사 리포트 추가</button>`}
      <span style="flex:1"></span>
      ${bad ? html`<span class="note bad" id="rp-why">${bad}</span>` : nothing}
      <button class="btn" ?disabled=${PR.busy} @click=${() => { stop(); app.redraw(); }}>고친 것 버리기</button>
      <button class="btn" ?disabled=${PR.busy || !!bad} aria-describedby=${bad ? "rp-why" : nothing} @click=${() => { if (!NAMES.stop()) void savePeriods(app, dr, "리포트에 넣는 모의고사를 저장했습니다."); }}>고른 대로 저장</button></div>`,
    `${termName} · 고치는 중 — [고른 대로 저장]을 눌러야 바뀝니다`);
}
