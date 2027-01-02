// 학생 리포트 › 만든 리포트 목록과 [리포트 만들기] 창(원장님 12-29: "어디부터 어디까지의 기록으로 나갈지와 모의고사 반영될 내용을 선택하면 되는거 아닌가요" · "학생별, 반별, 전체를 만들수 있게").
//   고르는 것 넷: 이름 · 수업 기록 범위(시작 주 ~ 끝 주, 학기를 넘어도 됨 — 또는 모의고사만) · 넣을 모의고사 · 누구 것(전체 · 반 · 학생). 서버 = reportSets · reportSetSave · reportSetDelete(weekly/report_set.ts).
//   목록은 과정 전체 것 하나(어느 학기에서 봐도 같음). 리포트는 끝 주가 있는 학기에 저장되어, 열면 그 학기로 간다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { EV } from "../../shared/core/class_words";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { go, href, onlyHere } from "../../shared/core/route";
import { longCells } from "../../shared/ui/long_cells";
import { failHere } from "../../shared/ui/net";
import { saidAs } from "../../shared/ui/net_lost";
import { refused } from "../../shared/ui/save_state";
import { ask, errMsg, nw, openChoice, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { classCond, setupGo } from "./cond";
import { viewTabs } from "./inner";
import { trashDialog } from "./report_trash";
import { classLogButton } from "./log";
import { className, dlabel, S } from "./state";
import { weeklyDirty } from "./week_state";
import { oddBanner } from "./ratio_bad";
import { cameBack, newSeen } from "../../shell/fresh";

interface Pt { term_id: number; on: string; week: string }
type Target = "all" | "class" | "student";
export interface RSet {
  term_id: number; no: number; name: string; mocks_only: boolean; from_term_id: number | null; from_on: string | null; to_on: string | null; /** 시작 주 · 끝 주의 이름과, 그 주가 시간표에서 없어졌는지 */ from_week?: string | null; to_week?: string | null; from_gone?: boolean; to_gone?: boolean; mock_ids: number[]; target: Target; class_ids: number[]; student_ids: string[]; /** 만든 때 명단을 정한 날 */ class_on?: string | null;
  ver: number; term: string; label: string; edited: number; /** 삭제하면 잃는 총평 · 실행 계획 건수와 보낸 날을 적은 학생 수 */ texts?: number; plans?: number; sent?: number; n: number; who: string[]; classes: { id: number; name: string; n: number }[]; made_on: string; by_name: string;
}
type Cls = (number | null)[];
interface Week { label: string; from: string; to: string; rec: boolean; /** 그 주 끝 날의 반(차례 = SetsResp.roll, 반이 없으면 null) */ cls: Cls }
interface MockC { id: number; year: number; round: number; name: string; date: string | null; on: boolean; has: boolean; /** 이 과정 학년도의 시험이 아님 — 이미 이 시험을 넣은 리포트에서만 보임 */ other?: boolean; /** 환산 만점이 200 이 아닌 시험에만 */ full?: number }
interface SetsResp {
  sets: RSet[]; /** 수강 중 · 휴회 학생(이름 차례) */ roll: { id: string; name: string }[]; old: { no: number; name: string; mock_ids: number[] }[]; terms: { id: number; name: string; weeks: Week[]; /** 모의고사만일 때 보는 날의 반 */ cls: Cls }[]; mocks: MockC[]; year: number | null;
  next: { name: string; range: { from: Pt; to: Pt } | null }; classes: { id: number; name: string }[];
}
const L = { term: 0, dirty: -1, busy: false, d: null as SetsResp | null, err: "" };
async function load(app: App): Promise<void> {
  const t = S.termId;
  if (L.term !== t) L.d = null;
  L.term = t; L.dirty = weeklyDirty.n; L.busy = true; L.err = "";
  try { const d = await api<SetsResp>("reportSets", { term_id: t }); if (L.term === t) L.d = d; } catch (e) { if (L.term === t) L.err = errMsg(e); }
  L.busy = false; app.redraw();
}
export const setsAgain = (): void => { L.dirty = -1; };
/** 다른 화면에 다녀옴: 지금 받는 중이 아니면 다시 그릴 때 새로 받는다(보이던 목록은 그대로) */
export const setsBack = (): void => { if (!L.busy) setsAgain(); };
/** 목록(없으면 받는다). 받는 중이면 null. 못 받은 까닭은 그 학기에만 보인다 — 다른 학기로 옮기면 새로 받는다 */
export function setsOf(app: App): SetsResp | null {
  if (!L.busy && (L.term !== S.termId || (!L.err && L.dirty !== weeklyDirty.n))) void load(app);
  return L.term === S.termId ? L.d : null;
}
export const setsErr = (app: App): TemplateResult | null => (L.err && L.term === S.termId ? failHere(L.err, () => { L.err = ""; L.dirty = -1; app.redraw(); }) : null);
export const setAt = (app: App, no: number): RSet | undefined => setsOf(app)?.sets.find((s) => s.term_id === S.termId && s.no === no);

/** 리포트에 넣은 뒤 삭제한 시험(종이에는 나오지 않음) */
const goneIds = (d: SetsResp, ids: number[]): number[] => ids.filter((id) => !d.mocks.some((m) => m.id === id));
const goneText = (d: SetsResp, ids: number[]): string => { const n = goneIds(d, ids).length; return n ? `삭제한 시험 ${n}개` : ""; };
/** 넣은 모의고사 글: '1회 · 2회 · 삭제한 시험 1개'(과정 학년도가 아니면 학년도도) */
const mocksText = (d: SetsResp, ids: number[]): string => d.mocks.filter((m) => ids.includes(m.id)).map((m, i, L) => `${m.year !== (i ? L[i - 1].year : d.year) ? `${m.year}학년도 ` : ""}${m.round}회`).concat(goneText(d, ids) || []).join(" · ") || "없음";
/** 목록의 범위 글: 여러 학기의 리포트가 섞여 보이므로 한 학기 안의 범위에도 학기 이름을 붙인다 */
const listRange = (s: RSet): string => s.mocks_only || s.from_term_id !== s.term_id ? rangeText(s) : `${s.term} ${s.label}`;
export const rangeText = (s: Pick<RSet, "mocks_only" | "label">): string => (s.mocks_only ? "모의고사만" : s.label);
const whoText = (d: SetsResp, s: RSet): string => s.target === "all" ? "전체" : s.target === "class" ? s.class_ids.map((id) => d.classes.find((c) => c.id === id)?.name ?? "").filter(Boolean).join(" · ")
  : `${s.who.slice(0, 3).join(" · ")}${s.who.length > 3 ? ` 외 ${s.who.length - 3}명` : ""}`;
const openOf = (app: App, s: RSet): string => href(app.ws, "class", String(s.term_id), "report", String(s.classes[0]?.id ?? 0), String(s.no));

/** 전에 정한 묶음으로 보는 리포트: 만든 날 · 만든 사람 · 학생 수가 없어 만든 리포트 표에 섞지 않고(빈 칸 여럿) 표 아래 한 줄로 */
function oldLine(app: App, d: SetsResp): TemplateResult | typeof nothing {
  if (!d.old.length) return nothing;
  return html`<p class="note" data-testid="rp-old" style="margin:var(--sp-2) 0 0">전에 정해 둔 리포트: ${d.old.map((o, i) => html`${i ? ", " : ""}<a class="lnk" href=${href(app.ws, "class", String(S.termId), "report", String(d.classes[0].id), o.no ? String(o.no) : "nov")}>${o.name}</a>(${EV} ${mocksText(d, o.mock_ids)})`)}</p>`;
}

const SEEN = newSeen();
export function reportListMain(app: App): TemplateResult {
  if (cameBack(SEEN)) setsBack(); // 다른 화면에 다녀오면 보이던 목록은 둔 채 새로(그사이 다른 분이 만들거나 고치거나 삭제한 리포트)
  const ad = can(app, "scores_weekly", "editor"), d = setsOf(app), err = setsErr(app);
  const make = html`<button class="btn pri" ?disabled=${!d} @click=${() => d && makeDialog(app, d)}>리포트 만들기</button>`;
  // 단추마다 칸 하나(원장님: "단추가 2개씩 같은 열에 들어가지 않게")
  const more = (s: RSet) => html`<td class="nw"><button class="btn sm" aria-label=${`${s.name} 범위 고치기`} @click=${() => makeDialog(app, d!, s)}>범위 고치기</button></td><td class="nw"><button class="btn sm bad" aria-label=${`${s.name} 삭제`} @click=${() => void remove(app, s)}>삭제</button></td>`;
  return html`${head({ cond: classCond(app, { summary: "만든 리포트", lead: viewTabs(app, "report", "report") }), title: "학생 리포트", primary: ad ? make : undefined,
    actions: html`${can(app, "scores_weekly", "admin") ? html`<button class="btn" @click=${() => trashDialog(app)}>삭제한 리포트</button>` : nothing}${classLogButton(app, "report", () => { setsAgain(); app.redraw(); }, { course: true })}` })}
  <div class="content">${err ?? (!d ? html`<div class="loading">불러오는 중…</div>` : !d.classes.length ? html`<div class="empty">반이 없습니다.${setupGo(app, "반")}</div>`
    : !d.sets.length && !d.old.length ? html`<div class="card"><div class="empty" data-testid="rp-none"><b>아직 만든 리포트가 없습니다.</b>
      <p>${ad ? "[리포트 만들기]에서 어느 주부터 어느 주까지의 기록으로 낼지, 어느 모의고사를 넣을지, 누구 것을 만들지 고릅니다. 만들어도 학부모에게 나가는 것은 없습니다." : "리포트는 실전특강 성적 입력 권한이 있는 선생님이 만듭니다."}</p></div></div>`
    : !d.sets.length ? oldLine(app, d) : html`<div class="card"><div class="tbox"><table class="t" aria-label="만든 리포트 목록"><thead><tr><th>리포트 이름</th><th>수업 기록 범위</th><th>넣은 ${EV}</th><th>누구 것</th><th>학생</th><th>만든 날</th><th>만든 사람</th>${ad ? html`<th>범위 고치기</th><th>삭제</th>` : nothing}</tr></thead>
      <tbody>${d.sets.map((s) => html`<tr><td>${s.classes.length ? html`<a class="lnk" href=${openOf(app, s)}>${s.name}</a>` : s.name}</td><td>${listRange(s)}</td><td>${mocksText(d, s.mock_ids)}</td><td>${whoText(d, s)}</td><td>${s.n}명</td>
        <td class="nw">${nw(dlabel(s.made_on))}</td><td>${s.by_name || "-"}</td>${ad ? more(s) : nothing}</tr>`)}</tbody></table></div></div>${oldLine(app, d)}`)}</div>`;
}

/** 삭제 = 목록에서 감추기(글은 남음). 되살리기 · 정말 삭제는 관리 권한의 [삭제한 리포트] 창(report_trash.ts) */
async function remove(app: App, s: RSet): Promise<void> {
  const parts = [s.texts && `총평 ${s.texts}건`, s.plans && `실행 계획 ${s.plans}건`].filter(Boolean).join(" · ");
  const msg = `${s.name}(${rangeText(s)} · 학생 ${s.n}명)을 목록에서 삭제합니다. ${s.edited ? `선생님들이 손으로 고친 학생 ${s.edited}명의 글(${parts})도 함께 보이지 않게 됩니다. ` : ""}${s.sent ? `학부모께 보낸 날을 적은 학생이 ${s.sent}명 있습니다. ` : ""}실전특강 성적 관리 권한이 있는 선생님이 [삭제한 리포트]에서 되살릴 수 있습니다. 점수와 수업 기록은 그대로입니다.`;
  if (!(await ask("리포트를 삭제할까요?", msg, "삭제"))) return;
  try {
    const x = await api<{ conflict?: boolean; gone?: boolean }>("reportSetDelete", { term_id: s.term_id, no: s.no, ver: s.ver });
    toast(x.conflict ? saidAs("그사이 다른 분이 이 리포트를 고쳐 삭제하지 않았습니다. 다시 확인해 주세요.") : x.gone ? "이미 삭제된 리포트입니다." : "리포트를 삭제했습니다.", x.conflict ? "bad" : "ok");
  } catch (e) { toast(errMsg(e), "bad"); }
  setsAgain(); app.redraw();
}

/** 이름 · 범위가 같은 리포트에 이미 든 학생이 있을 때 서버가 알려 주는 것(겹치는 리포트 모두) */
interface Dup { again: boolean; total: number; in: number; rest: number; merged: number; /** 합친 뒤: 반을 보는 날 · 그날 반이 없어 빠지는 수 · 반 평균과 석차가 달라질 수 있는 수 · 새로 들지만 그 뒤 반을 옮긴 수 · 글이 둘인 수 */ day: string; lost: number; changed: number; fresh: number; over: number; sum: string; sets: { no: number; ver: number; n: number; both: number; mocks: boolean; classes: string[] }[] }
type How = "merge" | "apart";
/** 겹치는 리포트를 모두 보이고 묻는다: 합치기 · 겹치지 않는 학생만 따로 · 취소(null) */
function askDup(name: string, x: Dup): Promise<How | null> {
  return new Promise((done) => {
    let how: How | null = null;
    const swap = x.sets.reduce((a, s) => a + (s.mocks ? s.n : 0), 0), one = x.sets.length === 1;
    openChoice("이미 만든 리포트가 있습니다", (close) => {
      const pick = (v: How) => () => { how = v; close(); };
      return html`<div class="db">${x.again ? html`<p class="note bad" role="alert">그사이 리포트가 바뀌어 다시 확인합니다. 아직 저장하지 않았습니다.</p>` : nothing}
        <p>이름과 범위가 같은 리포트에 고른 학생 ${x.total}명 가운데 <b>${x.in}명</b>이 이미 있습니다.</p>
        <div class="tbox"><table class="t" aria-label="겹치는 리포트"><thead><tr><th>리포트</th><th>반</th><th>학생</th><th>겹치는 학생</th><th>넣은 ${EV}</th></tr></thead>
          <tbody>${x.sets.map((s) => html`<tr><td>${name} <span class="note">${s.no}번</span></td><td>${s.classes.join(" · ") || "-"}</td><td>${s.n}명</td><td>${s.both}명</td><td>${s.mocks ? "이번에 고른 것과 다름" : "같음"}</td></tr>`)}</tbody></table></div>
        <p><b>합치기</b>: ${one ? "그 리포트에" : `리포트 ${x.sets.length}개를 하나로`} 합쳐 학생 ${x.merged}명이 됩니다. ${swap ? `이미 있던 학생 ${swap}명의 ${EV}가 이번에 고른 것으로 바뀝니다. ` : ""}고쳐 둔 총평 · 실행 계획과 보낸 날 기록은 그대로 남습니다.</p>
        ${x.changed ? html`<p>합치면 반을 ${dlabel(x.day)} 기준으로 봅니다. 그사이 반이 바뀐 학생이 있어, 이미 있던 학생 ${x.changed}명의 반 평균 · 석차가 달라질 수 있습니다.</p>` : nothing}
        ${x.fresh ? html`<p>새로 드는 학생 ${x.fresh}명은 그 뒤 반을 옮겼지만 ${dlabel(x.day)}의 반으로 들어갑니다. 반 평균 · 석차도 그 반 것으로 나옵니다.</p>` : nothing}
        ${x.lost ? html`<p>학생 ${x.lost}명은 ${dlabel(x.day)}에 반이 없어 합친 리포트에 나오지 않습니다.</p>` : nothing}
        ${x.over ? html`<p>학생 ${x.over}명은 고친 글이 두 리포트에 따로 있어 하나만 보입니다. 지금 명단에 있는 리포트의 글을 쓰고, 둘 다면 먼저 만든 것을 씁니다.</p>` : nothing}
        ${x.rest ? html`<p><b>따로 만들기</b>: 이미 있는 리포트는 그대로 두고, 겹치지 않는 학생 ${x.rest}명만 새 리포트로 만듭니다.</p>` : nothing}</div>
      <div class="df"><button class="btn" @click=${close}>취소</button>${x.rest ? html`<button class="btn" @click=${pick("apart")}>${x.rest}명만 따로 만들기</button>` : nothing}<button class="btn pri" @click=${pick("merge")}>합치기</button></div>`;
    }, { onClose: () => done(how), leave: null });
  });
}

const KEYS = sendKeys();
/** [범위 고치기]로 보낸 것과 목록의 줄이 같은가 — 답만 잃은 내 앞 저장을 알아본다(학생은 그날 반이 있는 학생만 줄에 남는다) */
type Ask = { name: string; mocks_only: boolean; from: { term_id: number; week: string } | null; to: { term_id: number; week: string } | null; mock_ids: number[]; target: Target; class_ids: number[]; student_ids: string[] };
const eqSet = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((v) => b.includes(v));
const isAsk = (z: RSet, a: Ask): boolean => z.name === a.name.trim() && z.mocks_only === a.mocks_only && (a.mocks_only || (z.from_term_id === a.from?.term_id && z.from_week === a.from?.week && z.term_id === a.to?.term_id && z.to_week === a.to?.week))
  && eqSet(z.mock_ids, a.mock_ids) && z.target === a.target && (a.target === "class" ? eqSet(z.class_ids, a.class_ids) : a.target === "all" || z.student_ids.every((id) => a.student_ids.includes(id)));
const NAME = longCells("repset", { name: ["리포트 이름은", 30] });
/** [리포트 만들기] · [범위 고치기] 창 */
export function makeDialog(app: App, d: SetsResp, s?: RSet): void {
  const W = d.terms.flatMap((t) => t.weeks.map((w) => ({ ...w, term_id: t.id, key: `${t.id}|${w.from}` })));
  // 그 주가 시간표에서 없어졌으면 -1(비워 두고 고르게 함 — 맨 첫 주로 바꾸지 않음). 고를 주가 없는 새 리포트도 -1
  const at = (term: number | null | undefined, week: string | null | undefined) => W.findIndex((w) => w.term_id === term && w.label === week);
  const f = {
    name: s?.name ?? d.next.name, only: s?.mocks_only ?? !W.length,
    a: s && !s.mocks_only ? (s.from_gone ? -1 : at(s.from_term_id, s.from_week)) : at(d.next.range?.from.term_id, d.next.range?.from.week), b: s && !s.mocks_only ? (s.to_gone ? -1 : at(s.term_id, s.to_week)) : at(d.next.range?.to.term_id, d.next.range?.to.week),
    mocks: new Set(s?.mock_ids ?? []), touched: !!s, target: s?.target ?? "all" as Target, cls: new Set(s?.class_ids ?? []), kids: new Set(s?.target === "student" ? s.student_ids : []), kc: 0, q: "",
  };
  const mocks = d.mocks.filter((m) => !m.other || s?.mock_ids.includes(m.id)), gone = goneIds(d, s?.mock_ids ?? []), lost = s && !s.mocks_only ? [s.from_gone && ["시작 주", s.from_week], s.to_gone && ["끝 주", s.to_week]].filter(Boolean) as [string, string | null][] : [];
  const a0 = f.a, b0 = f.b, named = new Map([...d.roll.map((r) => [r.id, r.name] as const), ...(s?.target === "student" ? s.student_ids.map((id, i) => [id, s.who[i] ?? ""] as const) : [])]);
  let busy = false, err = "", base = s; // base = 고칠 줄(답만 잃은 내 앞 저장이 들어갔으면 그 줄로 — 끝 주의 학기를 바꿨으면 번호도 달라진다)
  const keys = lostKeys(KEYS), tried: Ask[] = []; // 보냈지만 답을 못 받은 것
  // 처음 고른 모의고사 = 범위 안에 본 시험 (모의 종합 반영을 끈 시험은 빼고 — 목록에는 있어 직접 고를 수 있음). 손으로 바꾼 뒤에는 범위를 옮겨도 그대로 둔다
  const auto = () => { if (f.touched) return; const lo = W[f.a]?.from ?? "", hi = W[f.b + 1]?.from ?? "9999"; f.mocks = new Set(d.mocks.filter((m) => m.on && (f.only ? m.has : m.date && m.date >= lo && m.date < hi)).map((m) => m.id)); };
  auto();
  openDialog(s ? "리포트 범위 고치기" : "리포트 만들기", (close, redraw) => {
    const save = async (again?: { how: How; seen: { no: number; ver: number }[]; sum: string }): Promise<void> => {
      if (busy || NAME.stop()) return;
      busy = true; err = ""; redraw();
      const here = onlyHere();
      const b = { name: f.name, mocks_only: f.only, from: W[f.a] ? { term_id: W[f.a].term_id, on: W[f.a].from, week: W[f.a].label } : null, to: W[f.b] ? { term_id: W[f.b].term_id, on: W[f.b].to, week: W[f.b].label } : null,
        mock_ids: [...f.mocks], target: f.target, class_ids: [...f.cls], student_ids: [...f.kids] };
      // 열쇠는 범위 고치기에만: 서버는 판(ver)으로 가르고, 화면의 '저장됐는지 알 수 없습니다' 줄이 이 열쇠로 앞 저장이 풀렸음을 안다
      const q = { term_id: base?.term_id ?? S.termId, ...(base ? { no: base.no, ver: base.ver } : {}), ...b, ...again };
      try {
        const x = await api<{ dup?: Dup; conflict?: boolean; gone?: boolean; made?: { term_id: number; no: number }; sets?: RSet[] }>("reportSetSave", s ? { ...q, ...keys.of(q) } : q);
        busy = false;
        // 답만 잃은 내 앞 저장이 들어가 판이 오른 것: '다른 분이 고쳤다'고 하지 않고 그 줄 위에 다시 보낸다(고친 것이 없어도 — 저장됐다는 답을 받아야 '저장됐는지 알 수 없습니다' 줄이 걷힌다)
        const mine = (x.conflict || x.gone) && tried.length ? x.sets?.find((z) => ((z.term_id === base?.term_id && z.no === base.no) || !d.sets.some((o) => o.term_id === z.term_id && o.no === z.no)) && tried.some((a) => isAsk(z, a))) : undefined;
        if (mine) { base = mine; return await save(again); }
        if (x.dup) {
          redraw();
          const how = await askDup(f.name.trim(), x.dup);
          if (how) await save({ how, seen: x.dup.sets.map(({ no, ver }) => ({ no, ver })), sum: x.dup.sum });
          return;
        }
        if (x.sets && L.d === d) L.d = { ...d, sets: x.sets }; // 목록이 새로 오기 전에 바로 다시 열어도 방금 저장한 값으로(119번과 같은 꼴)
        setsAgain(); weeklyDirty.n++; close();
        if (x.conflict || x.gone) { toast(x.gone ? "그사이 이 리포트가 삭제되어 저장하지 않았습니다." : saidAs("그사이 다른 분이 이 리포트를 고쳐 저장하지 않았습니다. 다시 확인해 주세요.", { of: ["term_id", "no"] }), "bad"); app.redraw(); return; }
        toast(s ? "리포트 범위를 고쳤습니다." : "리포트를 만들었습니다.", "ok");
        const m = x.sets?.find((z) => z.term_id === x.made?.term_id && z.no === x.made?.no);
        if (!m?.classes.length || s || !here(() => go(app.ws, "class", String(m.term_id), "report", String(m.classes[0].id), String(m.no)))) app.redraw();
      } catch (e) { if (s) { keys.lost(q, refused(e)); if (!refused(e)) tried.push(b); } busy = false; err = errMsg(e); redraw(); }
    };
    const pick = (label: string, cur: number, on: (i: number) => void) => html`<select class="sel fit" aria-label=${label} @change=${(e: Event) => { on(Number((e.target as HTMLSelectElement).value)); auto(); redraw(); }}>${cur < 0 ? html`<option value="-1" disabled .selected=${live(true)}>주를 고르세요</option>` : nothing}
      ${d.terms.filter((t) => t.weeks.length).map((t) => html`<optgroup label=${t.name}>${W.map((w, i) => (w.term_id === t.id ? html`<option value=${String(i)} .selected=${live(i === cur)}>${`${t.name} ${w.label} (${dlabel(w.from)}${w.from === w.to ? "" : ` ~ ${dlabel(w.to)}`})`}</option>` : nothing))}</optgroup>`)}</select>`;
    const radio = (name: string, on: boolean, label: string, set: () => void, off = false) => html`<label class="ck"><input type="radio" name=${name} .checked=${live(on)} ?disabled=${off} @change=${() => { set(); redraw(); }}> ${label}</label>`;
    const flip = <T>(x: Set<T>, v: T) => (e: Event) => { if ((e.target as HTMLInputElement).checked) x.add(v); else x.delete(v); redraw(); };
    // 누구 것의 명단 = 저장할 때와 같은 날의 반: 고른 범위의 끝 주(모의고사만이면 그 학기의 지금). 끝 주를 바꾸면 따라 바뀐다
    const now = d.terms.find((t) => t.id === (s?.term_id ?? S.termId))?.cls, ends = (f.only ? now : W[f.b]?.cls ?? now) ?? [], all = d.roll.flatMap((r, i) => { const c = ends[i]; return c == null ? [] : [{ ...r, class_id: c }]; });
    const fits = (k: (typeof all)[number]) => (!f.kc || k.class_id === f.kc) && k.name.includes(f.q.trim());
    const kids = all.filter(fits), kept = all.filter((k) => f.kids.has(k.id) && !fits(k)); // kept = 반 · 이름으로 추려 안 보이게 된 고른 학생(맨 위에 남긴다)
    const blank = !f.only && (f.a < 0 || f.b < 0), back = !f.only && !blank && f.a > f.b, eq = <T>(x: Set<T>, y: T[]) => x.size === y.length && y.every((v) => x.has(v));
    // 고치는 창에서 범위 · 대상을 그대로 두면 서버가 만든 때의 명단을 그대로 둔다(빠지는 학생 없음)
    const same = !!s?.class_on && s.target === f.target && s.mocks_only === f.only && (f.only || (f.a === a0 && f.b === b0 && !blank)) && (f.target === "all" || (f.target === "class" ? eq(f.cls, s.class_ids) : eq(f.kids, s.student_ids)));
    const has = new Set(all.map((k) => k.id)), left = f.target === "student" && !same && !blank && !back ? [...f.kids].filter((id) => !has.has(id)) : [];
    const n = same ? s!.n : f.target === "all" ? all.length : f.target === "class" ? all.filter((k) => f.cls.has(k.class_id)).length : f.kids.size - left.length;
    // 학기를 넘는 범위: 시작 주에는 반이 있는데 끝 주에 없는 학생은 명단(끝 주의 반)에 들지 않는다
    const A = W[f.a], B = W[f.b], out = f.only || same || f.target === "student" || !A || !B || back || A.term_id === B.term_id ? 0 : d.roll.filter((_, i) => { const c = A.cls[i]; return c != null && B.cls[i] == null && (f.target === "all" || f.cls.has(c)); }).length;
    return html`<div class="db rp-make"><label class="fld full"><span>리포트 이름</span><input aria-label="리포트 이름" aria-invalid=${NAME.bad("name")} .value=${live(f.name)} @input=${(e: Event) => { f.name = (e.target as HTMLInputElement).value; NAME.input("name", f.name, redraw); redraw(); }}>${NAME.why("name")}</label>
      <fieldset><legend>수업 기록 범위</legend>
        <div class="row">${radio("rp-range", !f.only, "이 주부터 이 주까지", () => { f.only = false; auto(); }, !W.length)}${pick("시작 주", f.a, (i) => { f.a = i; f.only = false; if (f.b >= 0 && f.b < i) f.b = i; })}<span>~</span>${pick("끝 주", f.b, (i) => { f.b = i; f.only = false; })}</div>
        <div class="row">${radio("rp-range", f.only, "수업 기록 없이 모의고사만", () => { f.only = true; auto(); })}</div>
        ${blank ? html`<div class="callout al-in" role="alert">${lost.map(([k, w]) => `${k}${w ? ` '${w}'` : ""}`).join(" · ")}${lost.length ? "를 시간표에서 찾을 수 없습니다. " : ""}주를 골라 주세요.</div>` : back ? html`<p class="note bad" role="alert">끝 주가 시작 주보다 앞입니다.</p>` : html`<p class="note">출결 · 과제 · 태도 · 테스트를 이 범위에서만 셉니다. 비율과 감점은 끝 주가 있는 학기의 기준을 씁니다.</p>`}
        ${out ? html`<div class="callout al-in" role="status">끝 주에 반이 없는 학생 ${out}명은 이 리포트에 들어가지 않습니다.</div>` : nothing}
        ${left.length ? html`<div class="callout al-in" role="status" data-testid="rp-left">고른 학생 가운데 ${f.only ? "지금" : "이 범위의 끝 주에"} 반이 없는 학생 ${left.length}명(${left.slice(0, 10).map((id) => named.get(id)).join(" · ")}${left.length > 10 ? ` 외 ${left.length - 10}명` : ""})은 이 리포트에 들어가지 않습니다.</div>` : nothing}</fieldset>
      <fieldset><legend>넣을 ${EV} <small class="note">${f.mocks.size}개 고름</small></legend>
        ${mocks.length || gone.length ? html`<div class="picks">${mocks.map((m) => html`<label class="ck"><input type="checkbox" aria-label=${`${m.round}회 넣기`} .checked=${live(f.mocks.has(m.id))} @change=${(e: Event) => { f.touched = true; flip(f.mocks, m.id)(e); }}> <span><b>${m.year !== d.year ? `${m.year}학년도 ` : ""}${m.round}회</b> ${m.name} <small class="note">${m.date ? dlabel(m.date) : "시험 날 없음"}${m.has ? "" : " · 점수 없음"}${m.full ? ` · 환산 만점 ${m.full}점` : ""}</small></span></label>`)}${gone.length ? html`<label class="ck"><input type="checkbox" aria-label="삭제한 시험 그대로 두기" .checked=${live(gone.some((id) => f.mocks.has(id)))} @change=${(e: Event) => { for (const id of gone) if ((e.target as HTMLInputElement).checked) f.mocks.add(id); else f.mocks.delete(id); redraw(); }}> <span><b>삭제한 시험 ${gone.length}개</b> <small class="note">종이에 나오지 않습니다. 체크를 끄면 이 리포트에서 뺍니다</small></span></label>` : nothing}</div>${oddBanner(mocks.filter((m) => m.full && f.mocks.has(m.id)).map((m) => ({ name: `${m.year !== d.year ? `${m.year}학년도 ` : ""}${m.round}회`, full: m.full! })))}`
          : html`<p class="note">이 과정 학년도의 ${EV}가 아직 없습니다.</p>`}</fieldset>
      <fieldset><legend>누구 것 <small class="note">${n}명</small></legend>
        <div class="row">${radio("rp-who", f.target === "all", "전체", () => { f.target = "all"; })}${radio("rp-who", f.target === "class", "반", () => { f.target = "class"; })}${radio("rp-who", f.target === "student", "학생", () => { f.target = "student"; })}</div>
        ${f.target === "class" ? html`<div class="picks">${d.classes.map((c) => html`<label class="ck"><input type="checkbox" .checked=${live(f.cls.has(c.id))} @change=${flip(f.cls, c.id)}> <span>${c.name} <small class="note">${all.filter((k) => k.class_id === c.id).length}명</small></span></label>`)}</div>`
        : f.target === "student" ? html`<div class="row"><select class="sel fit" aria-label="반으로 추리기" @change=${(e: Event) => { f.kc = Number((e.target as HTMLSelectElement).value); redraw(); }}><option value="0" .selected=${live(!f.kc)}>모든 반</option>${d.classes.map((c) => html`<option value=${String(c.id)} .selected=${live(f.kc === c.id)}>${c.name}</option>`)}</select>
            <input type="search" aria-label="학생 이름 검색" placeholder="이름 검색" .value=${live(f.q)} @input=${(e: Event) => { f.q = (e.target as HTMLInputElement).value; redraw(); }}></div>
          <div class="picks kids">${[...kept, ...kids].map((k) => html`<label class="ck"><input type="checkbox" .checked=${live(f.kids.has(k.id))} @change=${flip(f.kids, k.id)}> <span>${k.name} <small class="note">${className(k.class_id)}</small></span></label>`)}${kids.length ? nothing : html`<p class="note">찾는 학생이 없습니다.</p>`}</div>` : nothing}
        ${f.target === "all" ? nothing : html`<p class="note">반 평균과 석차는 늘 반 전체로 냅니다.</p>`}</fieldset>
      ${s ? html`<p class="note">이름이나 모의고사만 고치면 만든 때의 학생 명단이 그대로입니다. 범위나 누구 것을 바꾸면 학생 명단을 새로 정합니다.</p>` : nothing}
      ${s?.edited ? html`<p class="note">손으로 고친 총평 · 실행 계획이 있는 학생 ${s.edited}명의 글은 그대로 남습니다. 범위에 맞는지 다시 읽어 주세요.</p>` : nothing}
      ${err ? html`<div class="callout al-in" role="alert">${err}</div>` : nothing}</div>
      <div class="df"><button class="btn" ?disabled=${busy} @click=${close}>취소</button><button class="btn pri" ?disabled=${busy || blank || back || !n || !f.name.trim() || (f.only && !f.mocks.size)} @click=${() => void save()}>${busy ? "저장하는 중…" : s ? "저장" : "만들기"}</button></div>`;
  }, { size: "l", leave: savingLeave(() => busy), lock: () => busy, onClose: () => NAME.clear() });
}
