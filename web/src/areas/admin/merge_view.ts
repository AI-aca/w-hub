// 관리 › 같은 학생 확인 — 그리기만(상태·서버는 merge.ts). 한 건 = '이 기록'(옛 성적)과 후보 학생을 한 표에 나란히,
//   칸마다 같으면 초록·다르면 주황. 후보 머리에 추천(서버가 계산, 표시만). 고른 것 목록은 표 + 줄 옆 [되돌리기].
import { html, nothing, type TemplateResult } from "lit-html";
import { gradeOf } from "../../shared/core/grade";
import { ymd } from "../../shared/ui/ui";

export interface MCand {
  /** student = 명부 학생, record = 같은 센터·이름의 다른 확인 건(아직 학생 없음 — 합치면 새 학생 하나로) */
  kind: "student" | "record"; id: string; name: string; name_no: number; center_id: number | null; center: string; school: string; entry: number | null;
  naesin: number; mock: number; years: string; overlap: number; clash: number; rec: "" | "same" | "diff"; why: string;
}
export interface MItem {
  id: number; source: "naesin" | "mock"; code: string; status: string; done_at: string | null; later: boolean;
  name: string; no: number; center_id: number | null; center: string; entry: number | null; school: string; schools: string[];
  exams: number; first_year: number | null; last_year: number | null; last_grade: string; rows_n: number;
  own: MCand | null; cands: MCand[]; rec: "" | "same" | "diff"; rec_to: string;
  decision: { kind: "same" | "separate"; to: string | null; rows: number; created: boolean; archived: boolean } | null;
}
export interface MTarget { id: string; name: string; name_no: number; status: string }

/** 옮기기 도구가 남긴 까닭(코드)을 쉬운 말로 */
const WHY: Record<string, string> = {
  q_alias: "옮겨 온 기록이 이미 서로 다른 학생 둘에 이어져 있습니다.",
  q_a1: "같은 이름·번호인데 학교가 둘입니다(전학·입력 실수·동명이인).",
  q_a2: "한 시험에 같은 이름·번호 성적이 두 줄 있습니다(동명이인일 수 있음).",
  q_a3: "중학교·고등학교 기록의 학년이 이어지지 않습니다.",
  q_roster: "명단에 같은 이름·번호 학생이 있는데 학년이 다르거나 여럿입니다.",
  q_name_no: "명단에 같은 이름 학생이 있는데 번호가 다릅니다.",
  q_multi: "같은 이름·번호에 학년이 다른 사람이 여럿입니다.",
  q_elsewhere: "같은 이름 학생이 다른 센터나 보관 상태로 있습니다.",
  q_entry: "기록마다 학년이 서로 어긋납니다.",
  m_digit: "이름 끝에 숫자가 붙어 있습니다(동명이인 표시일 수 있음).",
  m_center: "같은 이름이 다른 센터에도 있습니다.",
};
const nm = (name: string, no: number) => (no ? `${name}${no}` : name);
const grade = (entry: number | null) => (entry == null ? "모름" : gradeOf(entry) || "모름");
const dash = (s: string) => s || "—";
/** 후보 칸 표시: 둘 다 아는 값이면 같음(eq)·다름(ne) */
const cmp = (a: unknown, b: unknown) => (a == null || a === "" || b == null || b === "" ? "" : a === b ? "eq" : "ne");

export interface CardOpt {
  pos: string; busy: boolean; prev: (() => void) | null; next: (() => void) | null;
  same: (to: string) => void; separate: () => void; later: () => void;
}

export function compareCard(it: MItem, o: CardOpt): TemplateResult {
  const kindKo = it.source === "naesin" ? "내신" : "모의고사";
  const recChip = it.rec === "same" ? html`<span class="chip ok" data-rec="same" title="센터·학교·학년만 같습니다. 동명이인일 수 있으니 확인해 주세요">추천(참고): 같은 사람</span>`
    : it.rec === "diff" ? html`<span class="chip warn" data-rec="diff">추천(참고): 다른 사람</span>` : html`<span class="chip">추천 없음 — 보고 골라 주세요</span>`;
  const cs = it.cands;
  const itemSchool = it.schools.length ? it.schools.join(" · ") : it.school;
  const exams = (c: MCand) => [c.naesin ? `내신 ${c.naesin}개` : "", c.mock ? `모의 ${c.mock}개` : ""].filter(Boolean).join(" · ") || "없음";
  const row = (label: string, mine: TemplateResult | string, other: (c: MCand) => [TemplateResult | string, string]) => html`<tr>
    <th scope="row">${label}</th><td class="mq-me">${mine}</td>
    ${cs.map((c) => { const [v, k] = other(c); return html`<td class=${k}>${v}</td>`; })}</tr>`;
  const sepNote = it.own ? "지금 이어진 학생을 그대로 둡니다" : it.rows_n ? "새 학생으로 등록해 이 성적을 잇습니다" : "확인했다고 표시만 합니다";
  return html`<div class="card mq-card" data-item=${it.id}>
    <div class="ch"><h3>${nm(it.name, it.no)}</h3><span class="chip">${o.pos}</span>${recChip}<div class="sp"></div>
      <button class="btn sm" ?disabled=${!o.prev} @click=${() => o.prev?.()} aria-label="앞 건">◀ 앞 건</button>
      <button class="btn sm" ?disabled=${!o.next} @click=${() => o.next?.()} aria-label="다음 건">다음 건 ▶</button></div>
    <div class="cb">
      <p class="mq-why">${WHY[it.code] ?? "같은 사람인지 확인이 필요합니다."}${it.later ? html` <span class="chip">나중에 보기로 한 건</span>` : nothing}</p>
      ${cs.length ? nothing : html`<p class="note mq-none">명단에 같은 이름 후보가 없습니다. 다른 사람으로 두거나 나중에 보세요.</p>`}
      <div class="tbox mq-box"><table class="mq-cmp">
        <thead><tr><th></th><th class="mq-me">이 기록<small>옮겨 온 ${kindKo} 성적</small></th>
          ${cs.map((c, i) => html`<th data-kind=${c.kind}>후보 ${i + 1}${c.rec === "same" ? html`<span class="chip ok mini">추천</span>` : c.rec === "diff" ? html`<span class="chip warn mini">다른 사람 같음</span>` : nothing}
            <small>${c.kind === "record" ? "다른 기록 · 아직 학생 없음" : "명단의 학생"}</small>${c.why ? html`<small>${c.why}</small>` : nothing}</th>`)}</tr></thead>
        <tbody>
          ${row("이름", nm(it.name, it.no), (c) => [nm(c.name, c.name_no), ""])}
          ${row("센터", dash(it.center), (c) => [dash(c.center), cmp(it.center_id, c.center_id)])}
          ${row("학교", dash(itemSchool), (c) => [dash(c.school), it.schools.length > 1 ? (it.schools.includes(c.school) ? "eq" : cmp("x", c.school)) : cmp(it.school, c.school)])}
          ${row("학년(지금)", html`${grade(it.entry)}${it.last_grade ? html`<small>마지막 기록 ${it.last_year}년 ${it.last_grade}</small>` : nothing}`, (c) => [grade(c.entry), cmp(it.entry, c.entry)])}
          ${row("성적 있는 시험", it.exams ? `${it.source === "naesin" ? "내신" : "모의"} ${it.exams}개` : "없음", (c) => [exams(c), ""])}
          ${row("기록 기간", it.first_year ? (it.first_year === it.last_year ? `${it.first_year}년` : `${it.first_year}~${it.last_year}년`) : "—", (c) => [c.years ? `${c.years}년` : "—", ""])}
          ${row("같은 시험에 둘 다", "—", (c) => [c.overlap ? html`<span class="chip bad mini">${c.overlap}개 — 합칠 수 없음</span>` : "없음", c.overlap ? "ne" : ""])}
          ${row("같은 해 다른 학년", "—", (c) => [c.clash ? html`<span class="chip warn mini">${c.clash}개 해</span>` : "없음", c.clash ? "ne" : ""])}
          <tr class="mq-pick"><th scope="row">고르기</th><td class="mq-me"></td>
            ${cs.map((c, i) => html`<td><button class=${c.rec === "same" ? "btn pri" : "btn"} data-same=${c.id} ?disabled=${o.busy || c.overlap > 0}
              aria-label=${`후보 ${i + 1}과 같은 사람 — 합치기`} @click=${() => o.same(c.id)}>같은 사람 — 합치기</button>
              ${c.kind === "record" ? html`<small>두 기록으로 새 학생 하나를 만듭니다</small>` : nothing}</td>`)}</tr>
        </tbody>
      </table></div>
      <div class="mq-acts">
        <button class="btn" data-act="separate" ?disabled=${o.busy} @click=${o.separate}>다른 사람 — 따로 두기</button><span class="note">${sepNote}</span>
        <button class="btn" data-act="later" ?disabled=${o.busy} @click=${o.later}>나중에</button>
      </div>
      <p class="note mq-foot">추천은 참고용입니다. 누르기 전에는 아무것도 바뀌지 않고, 고른 뒤에도 [되돌리기]로 되돌릴 수 있습니다.</p>
    </div></div>`;
}

/** 고른 것: 이름 · 센터 · 고른 것 · 고른 날 · [되돌리기] */
export function doneTable(items: MItem[], targets: MTarget[], undo: (id: number) => void): TemplateResult {
  if (!items.length) return html`<div class="card mq-empty"><div class="cb"><p class="note">아직 고른 건이 없습니다.</p></div></div>`;
  const tn = (id: string | null) => { const t = targets.find((x) => x.id === id); return t ? nm(t.name, t.name_no) + (t.status === "active" ? "" : " (보관)") : ""; };
  const what = (it: MItem) => {
    const d = it.decision;
    if (!d) return it.status === "ignored" ? "확인함" : "—";
    if (d.kind === "same") return d.created || !d.rows ? `같은 사람 — 새 학생 ${tn(d.to)}(으)로 함께` : `같은 사람 — ${tn(d.to)}에 합침`;
    return d.created ? `다른 사람 — 새 학생 ${tn(d.to)}` : "다른 사람 — 그대로 둠";
  };
  return html`<div class="tbox mq-box"><table class="mq-done">
    <thead><tr><th>이름</th><th>센터</th><th>고른 것</th><th>고른 날</th><th></th></tr></thead>
    <tbody>${items.map((it) => html`<tr data-item=${it.id}><td class="mq-name">${nm(it.name, it.no)}</td><td>${dash(it.center)}</td><td>${what(it)}</td>
      <td>${it.done_at ? ymd(it.done_at) : "—"}</td>
      <td>${it.decision ? html`<button class="btn sm" @click=${() => undo(it.id)}>되돌리기</button>` : nothing}</td></tr>`)}</tbody>
  </table></div>`;
}
