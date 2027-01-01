// 관리 › 같은 학생 확인 — 그리기만(상태·서버는 merge.ts).
//   왼쪽 = 건 목록(이름 · 까닭 한마디 · 추천), 오른쪽 = 고른 건. 남은 건은 '이 기록'과 후보를 한 표에 나란히(같음·다름을 색과 글로),
//   표 바로 아래 한 줄에 고르는 단추(후보마다 같은 사람 · 다른 사람 · 나중에)를 같은 크기로. 고른 건은 무엇을 골랐는지와 [되돌리기],
//   되돌리기가 막힌 것을 알면 [되돌리기] 자리에 까닭과 먼저 되돌릴 건으로 가는 단추(눌릴 것 같은 단추를 남기지 않음).
import { html, nothing, type TemplateResult } from "lit-html";
import { gradeOf } from "../../shared/core/grade";
import { ymd } from "../../shared/ui/ui";

export interface MCand {
  /** student = 명부 학생, record = 같은 센터·이름의 다른 확인 건(아직 학생 없음 — 합치면 새 학생 하나로) */
  kind: "student" | "record"; id: string; name: string; name_no: number; center_id: number | null; center: string; school: string; entry: number | null;
  naesin: number; mock: number; years: string; overlap: number; clash: number; rec: "" | "same" | "diff"; why: string;
}
export interface MDecision { kind: "same" | "separate" | "split"; to: string | null; /** 두 사람으로 나눴을 때 둘째 학생 */ to2?: string | null; /** 한 번에 확정한 묶음 */ batch?: string | null; rows: number; created: boolean; archived: boolean; sib: number | null; by_queue: number | null }
/** 내신 권하는 답의 갈래(서버 lib/merge_plan.ts) */
export type MGrp = "over" | "gap" | "school" | "one" | "split" | "same" | "slip";
export interface MItem {
  /** 내신만: 규칙으로 나온 답(없으면 직접 볼 것) · 학교별로 두 사람으로 나눌 수 있음 */
  plan?: { grp: MGrp; kind: string; to: string | null; adds: number; /** 앞 건에 딸린 짝(표에는 앞 건 한 줄) */ lead?: number } | null; can_split?: boolean;
  id: number; source: "naesin" | "mock" | "diag"; code: string; status: string; done_at: string | null; later: boolean;
  name: string; no: number; center_id: number | null; center: string; entry: number | null; school: string; schools: string[];
  exams: number; first_year: number | null; last_year: number | null; last_grade: string; rows_n: number;
  own: MCand | null; cands: MCand[]; rec: "" | "same" | "diff"; rec_to: string; decision: MDecision | null;
  /** 온라인 진단만: 응시한 것(최근부터) · 한 번에 잇기 대상 학생(없으면 "") · 1·2월 응시라 학년 해가 분명하지 않음(entries = 볼 수 있는 입학 학년도 둘) */
  tests?: { id: number; title: string; date: string; grade: string; cls: string }[]; entries?: number[]; bulk_to?: string; unsure?: boolean;
}
export interface MTarget { id: string; name: string; name_no: number; status: string }
/** 되돌리기가 막힌 까닭(서버 글에서 남은 자료 목록만)과 먼저 되돌릴 건 */
export interface MBlock { id: number; why: string; first: { label: string; href: string }[] }

/** 옮기기 도구가 남긴 까닭(코드)을 한마디로 */
const WHY: Record<string, string> = {
  q_alias: "다른 학생 둘에 이어짐", q_a1: "학교가 둘", q_a2: "같은 시험 점수가 둘", q_a3: "중 · 고 학년이 안 맞음",
  q_roster: "명부 학생과 학년이 다름", q_name_no: "명부 학생과 번호가 다름", q_multi: "학년이 다른 같은 이름 여럿",
  q_elsewhere: "다른 센터·명단에서 뺀 학생에 같은 이름", q_entry: "기록마다 학년이 안 맞음", m_digit: "이름 끝에 숫자", m_center: "다른 센터에 같은 이름",
  d_one: "이름·학년이 같은 학생 한 명", d_season: "1·2월 응시라 학년이 분명하지 않음", d_multi: "이름·학년이 같은 학생 여럿", d_arch: "명단에서 뺀 학생에도 같은 이름·학년",
  d_grade: "이름은 같고 학년이 다름", d_nograde: "응시한 학년이나 날짜를 모름",
};
export const whyOf = (code: string) => WHY[code] ?? "같은 사람인지 확인";
export const nm = (name: string, no: number) => (no ? `${name}${no}` : name);
const grade = (entry: number | null) => (entry == null ? "모름" : gradeOf(entry) || "모름");
export const gradeKo = grade;
const dash = (s: string) => s || "-";
/** 두 값을 다 알면 같음(eq)·다름(ne) */
const cmp = (a: unknown, b: unknown) => (a == null || a === "" || b == null || b === "" ? "" : a === b ? "eq" : "ne");
const mark = (k: string) => (k === "eq" ? html`<small class="mq-mk">같음</small>` : k === "ne" ? html`<small class="mq-mk">다름</small>` : nothing);
/** 목록 줄 이름: 내신은 같은 이름·번호가 입학 학년도로 갈리므로 지금 학년을 붙여 구별 */
export const label = (it: MItem) => nm(it.name, it.no) + (it.source !== "mock" && it.entry != null ? ` · ${grade(it.entry)}` : "");
const recText = (r: "" | "same" | "diff") => (r === "same" ? "같은 사람 추천" : r === "diff" ? "다른 사람 추천" : "");

/** 왼쪽 목록 한 줄 */
export interface Row { id: number; href: string; on: boolean; name: string; sub: string; tag: string; rec: "" | "same" | "diff" }
export function sideList(rows: Row[], empty: string): TemplateResult {
  if (!rows.length) return html`<p class="note mq-empty">${empty}</p>`;
  return html`<ul class="mq-list">${rows.map((r) => html`<li><a href=${r.href} class=${r.on ? "on" : ""} aria-current=${r.on ? "true" : "false"} data-item=${r.id}>
    <b>${r.name}</b><small>${r.sub}</small>${r.tag ? html`<span class="mq-tag" data-rec=${r.rec}>${r.tag}</span>` : nothing}</a></li>`)}</ul>`;
}
export const openRow = (it: MItem, href: string, on: boolean): Row =>
  ({ id: it.id, href, on, name: label(it), sub: whyOf(it.code) + (it.later ? " · 나중에" : ""), tag: recText(it.rec), rec: it.rec });

/** 단추 작은 글 "누구 · 무엇": 넓은 폭은 한 줄, 좁은 폭은 '·' 자리에서 두 줄(말 중간에서 꺾이지 않게) */
const sub = (who: string, what: string) => html`<small><span>${who}</span><span class="mq-dot"> · </span><span>${what}</span></small>`;

export interface CardOpt { pos: string; busy: boolean; same: (to: string) => void; separate: () => void; later: () => void; split?: () => void }

/** 남은 건 하나: 비교 표 + 바로 아래 고르는 단추 한 줄 */
export function compareCard(it: MItem, o: CardOpt): TemplateResult {
  const kindKo = it.source === "naesin" ? "내신" : "모의고사";
  const cs = it.cands;
  const itemSchool = it.schools.length ? it.schools.join(" · ") : it.school;
  const exams = (c: MCand) => [c.naesin ? `내신 ${c.naesin}개` : "", c.mock ? `모의 ${c.mock}개` : ""].filter(Boolean).join(" · ") || "없음";
  const row = (label: string, mine: TemplateResult | string, other: (c: MCand) => [TemplateResult | string, string]) => html`<tr>
    <th scope="row">${label}</th><td class="mq-me">${mine}</td>
    ${cs.map((c) => { const [v, k] = other(c); return html`<td class=${k}>${v}${mark(k)}</td>`; })}</tr>`;
  const schoolK = (c: MCand) => (it.schools.length > 1 ? (it.schools.includes(c.school) ? "eq" : cmp("x", c.school)) : cmp(it.school, c.school));
  const one = cs.length === 1;
  const sameBtn = (c: MCand, i: number) => html`<button type="button" class=${c.rec === "same" ? "btn pri mq-act" : "btn mq-act"} data-same=${c.id}
    ?disabled=${o.busy || c.overlap > 0} @click=${() => o.same(c.id)}>같은 학생으로 합치기
    ${c.overlap > 0 ? sub("같은 시험에 둘 다", "못 합침")
      : sub(one ? "같은 사람" : `후보 ${i + 1}`, c.kind === "record" ? "새 학생 하나로" : `${nm(c.name, c.name_no)}에 합침`)}</button>`;
  const sepSub = sub(it.code === "q_a1" ? "한 사람" : "다른 사람", it.own ? "지금 학생 그대로" : it.rows_n ? "새 학생으로" : "확인만 표시");
  return html`<div class="card mq-card" data-item=${it.id}>
    <div class="ch"><h3>${nm(it.name, it.no)}</h3><span class="chip">${o.pos}</span><span class="chip">${whyOf(it.code)}</span>
      ${it.rec ? html`<span class=${it.rec === "same" ? "chip ok" : "chip warn"} data-rec=${it.rec}>${recText(it.rec)}(참고)</span>` : nothing}
      ${it.later ? html`<span class="chip">나중에 보기로 한 건</span>` : nothing}</div>
    <div class="cb">
      ${cs.length ? html`<div class="tbox mq-box"><table class="mq-cmp">
        <thead><tr><th>항목</th><th class="mq-me">이 기록<small>옮겨 온 ${kindKo}</small></th>
          ${cs.map((c, i) => html`<th data-kind=${c.kind}>후보 ${i + 1}<small>${c.kind === "record" ? "다른 기록(학생 없음)" : "명부 학생"}</small>${c.why ? html`<small class="mq-why">${c.why}</small>` : nothing}</th>`)}</tr></thead>
        <tbody>
          ${row("이름", nm(it.name, it.no), (c) => [nm(c.name, c.name_no), ""])}
          ${row("센터", dash(it.center), (c) => [dash(c.center), cmp(it.center_id, c.center_id)])}
          ${row("학교", dash(itemSchool), (c) => [dash(c.school), schoolK(c)])}
          ${row("학년(지금)", html`${grade(it.entry)}${it.last_grade ? html`<small>마지막 ${it.last_year} ${it.last_grade}</small>` : nothing}`, (c) => [grade(c.entry), cmp(it.entry, c.entry)])}
          ${row("성적 있는 시험", it.exams ? `${it.source === "naesin" ? "내신" : "모의"} ${it.exams}개` : "없음", (c) => [exams(c), ""])}
          ${row("기록 기간", it.first_year ? (it.first_year === it.last_year ? `${it.first_year}` : `${it.first_year}~${it.last_year}`) : "-", (c) => [c.years || "-", ""])}
          ${row("같은 시험에 둘 다", "-", (c) => [c.overlap ? `${c.overlap}개` : "없음", c.overlap ? "ne" : ""])}
          ${row("같은 해 다른 학년", "-", (c) => [c.clash ? `${c.clash}개 해` : "없음", c.clash ? "ne" : ""])}
        </tbody></table></div>` : html`<p class="mq-none"><span class="chip">명부에 같은 이름 후보 없음</span></p>`}
      <div class="mq-acts">
        ${cs.map(sameBtn)}
        <button type="button" class=${it.rec === "diff" ? "btn pri mq-act" : "btn mq-act"} data-act="separate" ?disabled=${o.busy} @click=${o.separate}>다른 학생으로 두기${sepSub}</button>
        ${it.can_split && o.split ? html`<button type="button" class=${it.plan?.grp === "split" ? "btn pri mq-act" : "btn mq-act"} data-act="split" ?disabled=${o.busy} @click=${o.split}>두 학생으로 나누기${sub("두 사람", "학교별로")}</button>` : nothing}
        <button type="button" class="btn mq-act" data-act="later" ?disabled=${o.busy} @click=${o.later}>나중에<small>목록 맨 뒤로</small></button>
      </div>
    </div></div>`;
}

/** 고른 건의 한 줄 요약(목록·오른쪽 머리) */
export function whatOf(it: MItem, targets: MTarget[]): string {
  const d = it.decision;
  if (!d) return it.status === "ignored" ? "확인함" : "-";
  const t = targets.find((x) => x.id === d.to);
  const tn = t ? nm(t.name, t.name_no) + (t.status === "active" ? "" : "(명단에서 뺌)") : "";
  if (it.source === "diag") return d.kind === "same" ? `같은 사람 — ${tn}에 이음` : "다른 사람 — 응시자로 둠";
  if (d.kind === "same") return d.created || d.by_queue ? `같은 사람 — 새 학생 ${tn}` : `같은 사람 — ${tn}에 합침`;
  if (d.kind === "split") { const u = targets.find((x) => x.id === d.to2); return `두 사람 — 새 학생 ${tn} · ${u ? nm(u.name, u.name_no) + (u.status === "active" ? "" : "(명단에서 뺌)") : ""}`; }
  return d.created ? `${it.code === "q_a1" ? "한 사람" : "다른 사람"} — 새 학생 ${tn}` : "다른 사람 — 그대로 둠";
}
/** 고른 건 목록 한 줄: 내신은 입학 학년도가 다르면 같은 이름 두 줄이 구별되게 지금 학년을 붙인다 */
export const doneRow = (it: MItem, targets: MTarget[], href: string, on: boolean): Row =>
  ({ id: it.id, href, on, name: label(it), sub: whatOf(it, targets), tag: "", rec: "" });

export interface DoneOpt { busy: boolean; undo: () => void; block: MBlock | null; mate: MItem | null; /** 이 건이 든 '한 번에 확정' 묶음의 건수와 모두 되돌리기 */ batch: { n: number; undo: () => void } | null }
/** 고른 건 하나: 무엇을 골랐는지 + [되돌리기] + (막혔으면) 까닭·먼저 되돌릴 건 */
export function doneCard(it: MItem, targets: MTarget[], o: DoneOpt): TemplateResult {
  const b = o.block && o.block.id === it.id ? o.block : null;
  const mateName = o.mate ? label(o.mate) : "";
  return html`<div class="card mq-card" data-item=${it.id}>
    <div class="ch"><h3>${nm(it.name, it.no)}</h3><span class="chip">${whyOf(it.code)}</span></div>
    <div class="cb">
      <div class="tbox mq-box"><table class="mq-facts"><tbody>
        <tr><th scope="row">정한 것</th><td>${whatOf(it, targets)}</td></tr>
        ${o.mate ? html`<tr><th scope="row">함께 정한 건</th><td>${mateName}</td></tr>` : nothing}
        <tr><th scope="row">학년(지금)</th><td>${grade(it.entry)}</td></tr>
        ${it.source === "diag" ? html`<tr><th scope="row">응시한 것</th><td>${(it.tests ?? []).map((t) => html`<div>${ymd(t.date)} ${t.grade} · ${t.title}</div>`)}</td></tr>`
          : html`<tr><th scope="row">센터</th><td>${dash(it.center)}</td></tr>`}
        <tr><th scope="row">정한 날</th><td>${it.done_at ? ymd(it.done_at) : "-"}</td></tr>
      </tbody></table></div>
      ${b ? html`<div class="mq-block" role="alert"><b>되돌릴 수 없습니다</b><span>${b.why}</span>
        ${b.first.length ? html`<div class="mq-first">${b.first.map((f) => html`<a class="btn sm" href=${f.href}>먼저 되돌릴 건: ${f.label}</a>`)}</div>` : nothing}</div>`
        : html`<div class="mq-acts mq-one"><button type="button" class="btn mq-act" data-act="undo" ?disabled=${o.busy || !it.decision} @click=${o.undo}>이 결정 되돌리기<small>${o.mate ? "함께 정한 건도 같이" : "다시 고를 수 있게"}</small></button></div>`}
      ${o.batch ? html`<p class="note mq-batch">한 번에 정한 ${o.batch.n}건 가운데 하나입니다. <button type="button" class="btn sm" data-act="undo-batch" ?disabled=${o.busy} @click=${o.batch.undo}>${o.batch.n}건 모두 되돌리기</button></p>` : nothing}
    </div></div>`;
}
