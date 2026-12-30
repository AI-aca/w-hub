// 관리 › 같은 학생 확인 › 내신 — 갈래별 '한 번에 확정' 표. 그리기와 글만(상태·서버는 merge.ts). 권하는 답은 서버(lib/merge_plan.ts)가 정해 준다.
//   갈래마다 표 하나: 답을 미리 골라 두고, 아닌 건만 체크를 풀고, 확정 단추 하나. 확정하면 명부에 새로 생기는 학생 수를 단추 위와 물음에 숫자로 보인다.
//   규칙으로 답이 나오지 않는 건(직접 볼 것)은 왼쪽 목록에서 하나씩(compareCard).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { type Col, table, type TableState } from "../../shared/ui/table";
import { gradeKo, type MCand, type MGrp, type MItem, nm, type Row } from "./merge_view";

const TS: TableState = { sort: "", desc: false };
/** 갈래(보이는 차례) — 이름 · 권하는 답 · 까닭 */
export const GRPS: Record<MGrp, { name: string; ans: string; why: string }> = {
  over: { name: "같은 시험에 성적이 따로", ans: "다른 사람", why: "이름은 같지만 같은 시험에 두 사람 성적이 따로 있습니다." },
  gap: { name: "학년이 2년 이상 다름", ans: "다른 사람", why: "이름은 같지만 학년이 2년 이상 어긋나 다른 사람으로 봅니다." },
  school: { name: "학년도 학교도 다름", ans: "다른 사람", why: "이름은 같지만 학년이 다르고 겹치는 학교가 없습니다." },
  one: { name: "학교를 옮긴 한 사람", ans: "한 사람", why: "학년이 같고 두 학교의 기간이 겹치지 않아 전학으로 봅니다." },
  split: { name: "학교가 다른 두 사람", ans: "두 사람", why: "한 시험에 두 학교 성적이 함께 있어 두 사람입니다. 학교별로 나눕니다." },
  same: { name: "명부 학생과 같음", ans: "같은 사람", why: "명부 학생과 이름·학교·학년이 모두 같습니다." },
  slip: { name: "반 전체의 학년이 1 다름", ans: "같은 사람", why: "같은 시험·학교·학년의 여러 학생이 함께 1년씩 어긋나고 선생님도 같아, 학년을 잘못 적은 한 사람으로 권합니다." },
};
const ORDER = Object.keys(GRPS) as MGrp[];

/** 갈래별로 묶기(있는 갈래만, 정한 차례) */
export function groupsOf(items: MItem[]): { grp: MGrp; items: MItem[] }[] {
  return ORDER.map((grp) => ({ grp, items: items.filter((x) => x.plan?.grp === grp && !x.plan.lead) })).filter((g) => g.items.length);
}
export const addsOf = (items: MItem[]): number => items.reduce((n, x) => n + (x.plan?.adds ?? 0), 0);
/** 왼쪽 목록 맨 위 갈래 줄 */
export const grpRow = (g: { grp: MGrp; items: MItem[] }, href: string, on: boolean): Row =>
  ({ id: 0, href, on, name: GRPS[g.grp].ans, sub: GRPS[g.grp].name, tag: `${g.items.length}건`, rec: g.grp === "one" || g.grp === "same" || g.grp === "slip" ? "same" : "diff" });
/** 확정 전 안내: 명부에 몇 명이 늘어나는가 */
export const addsText = (adds: number, roster: number): string =>
  adds ? `정하면 명부에 새 학생 ${adds}명이 생깁니다(지금 ${roster}명 → ${roster + adds}명).` : "정해도 명부에 새 학생이 생기지 않습니다.";

const span = (a: number | null, b: number | null) => (a == null ? "-" : a === b ? `${a}` : `${a}~${b}`);
const other = (c: MCand) => html`<div><span class="nw">${c.kind === "student" ? "명부 학생" : "다른 기록"} ${nm(c.name, c.name_no)}</span> · ${c.school || "학교 모름"} · ${gradeKo(c.entry)} · ${c.years || "성적 없음"}</div>`;
const what = (it: MItem): string => (it.plan!.grp === "split" ? "새 학생 2명" : it.plan!.grp === "slip" && it.plan!.adds ? "두 기록을 새 학생 1명으로" : it.plan!.adds ? "새 학생 1명"
  : `${it.cands.filter((c) => c.id === it.plan!.to).map((c) => nm(c.name, c.name_no))[0] ?? "명부 학생"}에 합침`);

export interface GrpOpt { busy: boolean; roster: number; redraw: () => void; picked: (it: MItem) => boolean; pick: (it: MItem, v: boolean) => void; one: (it: MItem) => string; go: () => void }
export function grpCard(g: { grp: MGrp; items: MItem[] }, o: GrpOpt): TemplateResult {
  const t = GRPS[g.grp], rows = g.items, sel = rows.filter(o.picked), allOn = sel.length === rows.length;
  const all = html`<input type="checkbox" class="mq-ck" aria-label="모두 고르기" .checked=${live(allOn)} ?disabled=${o.busy}
    @change=${(e: Event) => { const v = (e.target as HTMLInputElement).checked; for (const x of rows) o.pick(x, v); o.redraw(); }}>`;
  const cols: Col<MItem>[] = [
    { key: "pick", label: "고르기", head: all, value: (r) => (o.picked(r) ? 0 : 1), cell: (r) => html`<input type="checkbox" class="mq-ck" data-pick=${r.id} aria-label=${`${nm(r.name, r.no)} 고르기`}
      .checked=${live(o.picked(r))} ?disabled=${o.busy} @change=${(e: Event) => { o.pick(r, (e.target as HTMLInputElement).checked); o.redraw(); }}>` },
    { key: "name", label: "이름", left: true, value: (r) => r.name, cell: (r) => html`<a class="lnk" href=${o.one(r)}>${nm(r.name, r.no)}</a>` },
    { key: "school", label: "학교", left: true, value: (r) => r.school, cell: (r) => html`${r.schools.join(" · ") || "-"}` },
    { key: "grade", label: "학년", value: (r) => (r.entry == null ? null : -r.entry), cell: (r) => html`<span class="nw">${gradeKo(r.entry)}</span>` }, // 낮은 학년부터
    { key: "years", label: "기록 기간", value: (r) => r.last_year ?? null, cell: (r) => html`<span class="nw">${span(r.first_year, r.last_year)}</span>` },
    { key: "other", label: "견준 상대", left: true, value: (r) => r.cands.length, cell: (r) => html`${r.cands.slice(0, 2).map(other)}${r.cands.length > 2 ? html`<div class="note">외 ${r.cands.length - 2}</div>` : nothing}${r.cands.length ? nothing : "-"}` },
    { key: "what", label: "정하면", value: what, cell: (r) => html`<span class="nw">${what(r)}</span>` },
  ];
  return html`<div class="card mq-card" data-testid="mq-grp" data-grp=${g.grp}>
    <div class="ch"><h3>${t.ans} — ${t.name}</h3><span class="chip">${rows.length}건</span><div class="sp"></div>
      <button type="button" class="btn pri" data-act="confirm" ?disabled=${o.busy || !sel.length} @click=${o.go}>${sel.length}건 정하기(새 학생 ${addsOf(sel)}명 생김)</button></div>
    <div class="cb">
      <p class="note mq-lead">${t.why} ${g.grp === "slip" ? "미리 고르지 않았습니다. 맞는 건만 체크해 주세요. 새 학생의 학년은 늦은 기록을 따르니 정한 뒤 학생 화면에서 확인해 주세요." : "아닌 건은 체크를 풀어 주세요."} 정한 뒤 묶음째로 되돌릴 수 있습니다.</p>
      <p class="mq-warn" role="note" data-testid="mq-adds"><b>${sel.length ? addsText(addsOf(sel), o.roster) : "고른 건이 없습니다. 고르면 명부에 새로 생기는 학생 수가 나옵니다."}</b></p>
      ${table(rows, cols, TS, { redraw: o.redraw, label: `${t.ans} — ${t.name}`, narrow: ["pick", "name", "what", "grade"], empty: "" })}
    </div></div>`;
}
