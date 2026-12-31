// 관리 › 같은 학생 확인 › 온라인 진단 — 그리기만(상태·서버는 merge.ts). 다른 두 탭과 다른 곳만 여기 둔다.
//   오른쪽 첫 화면 = '한 번에 잇기' 표: 이름·학년이 같은 명부 학생이 한 명뿐인 건. 뺄 것만 빼고 한 번에 누른다. 1·2월 응시(학년 해가 분명하지 않음)는
//   맨 위에 색과 글로 따로 보이고 기본으로 골라 두지 않는다. 그 가운데 새 학년으로 보면 같은 건만 버튼 하나로 한꺼번에 고른다. 나머지 건은 왼쪽 목록에서 하나씩(diagCard).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { gradeOf } from "../../shared/core/grade";
import { type Col, table, type TableState } from "../../shared/ui/table";
import { ymd } from "../../shared/ui/ui";
import { type CardOpt, type MItem, nm, type Row, whyOf } from "./merge_view";

const TS: TableState = { sort: "", desc: false };
const grade = (entry: number | null) => (entry == null ? "모름" : gradeOf(entry) || "모름");
/** 한 번에 잇기 표에 드는 건인가 */
export const isBulk = (it: MItem): boolean => !!it.bulk_to;
const target = (it: MItem) => it.cands.find((c) => c.id === it.bulk_to);
/** 1·2월 응시: 명단 학생이 적힌 학년을 그해 3월의 새 학년으로 본 쪽과 맞는지, 지난 학년으로 본 쪽과 맞는지(entries = [지난, 새]) */
const isNew = (it: MItem) => target(it)?.entry === it.entries?.[1];
const seasonOf = (it: MItem) => (isNew(it) ? "새 학년으로 보면 같음" : "지난 학년으로 보면 같음");
/** 응시가 둘 이상이고 응시일이나 시험지가 다름 — 이름 · 학년이 같은 두 학생의 것일 수 있다 */
export const isMixed = (it: MItem): boolean => new Set((it.tests ?? []).map((t) => `${t.date}|${t.title}`)).size > 1;
/** 응시 한 줄 글: 25-05-01 중1 · 시험지 */
const testLine = (t: { title: string; date: string; grade: string }) => html`<span class="nw">${ymd(t.date) || "응시일 모름"} ${t.grade || "학년 모름"}</span> · ${t.title}`;

/** 왼쪽 목록 맨 위 '한 번에 잇기' 줄 */
export const bulkRow = (n: number, href: string, on: boolean): Row => ({ id: 0, href, on, name: "한 번에 합치기", sub: "이름·학년이 같은 학생이 한 명", tag: `${n}건`, rec: "same" });

export interface BulkOpt { busy: boolean; redraw: () => void; picked: (it: MItem) => boolean; pick: (it: MItem, v: boolean) => void; one: (it: MItem) => string; go: () => void }
export function bulkCard(items: MItem[], o: BulkOpt): TemplateResult {
  const rows = [...items].sort((a, b) => Number(!!b.unsure) - Number(!!a.unsure)), sel = rows.filter(o.picked), unsure = rows.filter((x) => x.unsure);
  const sure = rows.filter((x) => !x.unsure), allOn = sure.length > 0 && sure.every(o.picked);
  const fresh = unsure.filter(isNew), freshOn = fresh.every(o.picked);
  // 머리 체크는 학년이 분명한 건만 켜고 끈다. 1·2월 응시는 하나씩 보고 고른다
  const all = html`<input type="checkbox" class="mq-ck" aria-label="학년이 분명한 건 모두 고르기" .checked=${live(allOn)} ?disabled=${o.busy || !sure.length}
    @change=${(e: Event) => { const v = (e.target as HTMLInputElement).checked; for (const x of sure) o.pick(x, v); o.redraw(); }}>`;
  const cols: Col<MItem>[] = [
    { key: "pick", label: "고르기", head: all, value: (r) => (o.picked(r) ? 0 : 1), cell: (r) => html`<input type="checkbox" class="mq-ck" data-pick=${r.id} aria-label=${`${r.name} 고르기`}
      .checked=${live(o.picked(r))} ?disabled=${o.busy} @change=${(e: Event) => { o.pick(r, (e.target as HTMLInputElement).checked); o.redraw(); }}>` },
    { key: "name", label: "이름", left: true, value: (r) => r.name, cell: (r) => html`<a class="lnk" href=${o.one(r)}>${r.name}</a>` },
    { key: "test", label: "응시", left: true, value: (r) => r.tests?.[0]?.date ?? "", cell: (r) => html`${testLine(r.tests![0])}${r.exams > 1 ? html` <span class="note nw">외 ${r.exams - 1}건</span>` : nothing}` },
    { key: "to", label: "합칠 명부 학생", left: true, value: (r) => target(r)?.name ?? "", cell: (r) => { const c = target(r)!; return html`<span class="nw">${nm(c.name, c.name_no)} · 지금 ${grade(c.entry)}</span>${c.school ? html` · <span class="nw">${c.school}</span>` : nothing}`; } },
    { key: "why", label: "확인할 것", value: (r) => (r.unsure ? `0${seasonOf(r)}` : isMixed(r) ? "1" : "2"), cell: (r) => (r.unsure || isMixed(r)
      ? html`${r.unsure ? html`<span class="chip warn">1·2월 응시</span> <span class="nw">${seasonOf(r)}</span>` : nothing}${isMixed(r) ? html`${r.unsure ? " · " : nothing}<span class="nw" data-mixed=${r.id}>응시 ${r.exams}건 · 응시일이나 시험지가 다름</span>` : nothing}` : "-") },
  ];
  return html`<div class="card mq-card" data-testid="mq-bulk">
    <div class="ch"><h3>한 번에 합치기</h3><span class="chip">${rows.length}건</span><div class="sp"></div>
      <button type="button" class="btn pri" data-act="bulk" ?disabled=${o.busy || !sel.length} @click=${o.go}>고른 ${sel.length}건 합치기</button></div>
    <div class="cb">
      <p class="note mq-lead">이름과 학년이 같은 명부 학생이 한 명뿐인 응시입니다. 다른 사람이면 체크를 풀어 주세요. 합친 뒤에도 건마다 되돌릴 수 있습니다.</p>
      ${unsure.length ? html`<p class="mq-warn" role="note"><b>1·2월 응시 ${unsure.length}건은 미리 고르지 않았습니다.</b> 적힌 학년이 지난 학년인지 새 학년인지 알 수 없습니다. 이름을 눌러 확인한 뒤 골라 주세요.
        ${fresh.length ? html`<button type="button" class="btn sm" data-act="fresh" ?disabled=${o.busy} @click=${() => { for (const x of fresh) o.pick(x, !freshOn); o.redraw(); }}>새 학년으로 보면 같은 ${fresh.length}건 ${freshOn ? "빼기" : "고르기"}</button>` : nothing}</p>` : nothing}
      ${table(rows, cols, TS, { redraw: o.redraw, rowCls: (r) => (r.unsure ? "mq-unsure" : ""), label: "한 번에 합치기", narrow: ["pick", "name", "to"], empty: "한 번에 합칠 건이 없습니다." })}
    </div></div>`;
}

/** 응시 골라 잇기: 고른 응시 번호 · 켜고 끄기 */
export interface PickOpt { ticked: (id: number) => boolean; tick: (id: number, v: boolean) => void }
/** 온라인 진단 한 건: 응시한 것과 같은 이름 명단 학생을 나란히. 응시가 둘 이상이면 하나씩 고를 수 있고, 고르지 않으면 묶음 전체 */
export function diagCard(it: MItem, o: CardOpt & PickOpt): TemplateResult {
  const cs = it.cands, tests = it.tests ?? [], many = tests.length > 1, n = many ? tests.filter((t) => o.ticked(t.id)).length : 0, what = n ? `고른 ${n}건을 ` : "", fit = (e: number | null) => (it.entry == null || e == null ? "" : e === it.entry ? "eq" : "ne");
  const mk = (k: string) => (k ? html`<small class="mq-mk">${k === "eq" ? "같음" : "다름"}</small>` : nothing);
  return html`<div class="card mq-card" data-item=${it.id}>
    <div class="ch"><h3>${it.name}</h3><span class="chip">${o.pos}</span><span class=${it.unsure ? "chip warn" : "chip"}>${whyOf(it.code)}</span>
      ${it.later ? html`<span class="chip">나중에 보기로 한 건</span>` : nothing}</div>
    <div class="cb">
      ${cs.length ? html`<div class="tbox mq-box"><table class="mq-cmp">
        <thead><tr><th>항목</th><th class="mq-me">이 응시<small>온라인 진단</small></th>${cs.map((_, i) => html`<th data-kind="student">후보 ${i + 1}<small>명부 학생</small></th>`)}</tr></thead>
        <tbody>
          <tr><th scope="row">이름</th><td class="mq-me">${it.name}</td>${cs.map((c) => html`<td>${nm(c.name, c.name_no)}</td>`)}</tr>
          <tr><th scope="row">학년(지금)</th><td class="mq-me">${it.entries?.length ? it.entries.map(grade).reverse().join(" 또는 ") : "모름"}</td>${cs.map((c) => html`<td class=${fit(c.entry)}>${grade(c.entry)}${mk(fit(c.entry))}</td>`)}</tr>
          <tr><th scope="row">학교</th><td class="mq-me">-</td>${cs.map((c) => html`<td>${c.school || "-"}</td>`)}</tr>
          <tr><th scope="row">응시한 것</th><td class="mq-me mq-tests" colspan=${cs.length + 1}>${tests.map((t) => { const line = html`${testLine(t)}${t.cls ? html` · <span class="nw">${t.cls}</span>` : nothing}`; return many
            ? html`<label class="mq-tick"><input type="checkbox" class="mq-ck" data-tick=${t.id} .checked=${live(o.ticked(t.id))} ?disabled=${o.busy} @change=${(e: Event) => o.tick(t.id, (e.target as HTMLInputElement).checked)}><span>${line}</span></label>`
            : html`<div>${line}</div>`; })}</td></tr>
        </tbody></table></div>` : html`<p class="mq-none"><span class="chip">명부에 같은 이름 후보 없음</span></p>`}
      ${many && cs.length ? html`<p class="note" data-act-note role="status">${n ? `고른 ${n}건만 정합니다. 나머지 ${tests.length - n}건은 남아 이어서 정할 수 있습니다.` : `응시 ${tests.length}건을 모두 한 학생의 것으로 정합니다.${isMixed(it) ? " 응시일이나 시험지가 다르니, 이름이 같은 다른 학생의 응시가 섞였으면 그 학생의 것만 골라 주세요." : ""}`}</p>` : nothing}
      <div class="mq-acts">
        ${cs.map((c, i) => html`<button type="button" class=${c.rec === "same" ? "btn pri mq-act" : "btn mq-act"} data-same=${c.id} ?disabled=${o.busy || !tests.length} @click=${() => o.same(c.id)}>${what}같은 학생으로 합치기
          <small><span>${cs.length === 1 ? "같은 사람" : `후보 ${i + 1}`}</span><span class="mq-dot"> · </span><span>${nm(c.name, c.name_no)}</span></small></button>`)}
        <button type="button" class="btn mq-act" data-act="separate" ?disabled=${o.busy || !tests.length} @click=${o.separate}>${what}다른 학생으로 두기<small><span>다른 사람</span><span class="mq-dot"> · </span><span>응시자로 둠</span></small></button>
        <button type="button" class="btn mq-act" data-act="later" ?disabled=${o.busy} @click=${o.later}>나중에<small>목록 맨 뒤로</small></button>
      </div>
    </div></div>`;
}
