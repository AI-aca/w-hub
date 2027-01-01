// 입시 › 설정 › 학교별 자소서 문항의 칸들: 학교 하나 고치기(sciset.ts)와 여러 학교 한 번에 고치기(sciset_all.ts)가 같이 쓴다.
//   학교 이름 · 적용 학년도 · 띄어쓰기 · 문항(이름 · 글자 수 · 내용) · 작은 문항, 저장 전에 알릴 것(빠진 문항 이름 · 글자 수를 넘는 글 수).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { grow } from "../../shared/ui/textbox";

interface Detail { title: string; limit_chars: number | null }
interface Question { label: string; content: string; limit_chars: number | null; details: Detail[] }
export interface School { id: number; school_name: string; school_year: number | null; include_spaces: boolean; sort: number; ver: number; updated_at: string; by_name: string; questions: Question[] }
export interface Resp { schools: School[]; lens?: Record<string, Record<string, [number, number][]>>; sms_notice: string; sms_max: number; updated_at: string | null; sms_head?: string; sms_head_max?: number }
/** 고치는 중인 학교(글자 칸은 문자열로) */
export interface Edit { id: number | null; ver: number; name: string; year: string; spaces: boolean; qs: { label: string; content: string; limit: string; details: { title: string; limit: string }[] }[]; old: string[] }

const lim = (v: number | null) => (v == null ? "" : String(v));
const num = (v: string) => (v.trim() === "" ? null : Number(v));
const flat = (v: string) => v.trim().replace(/\s+/g, " ");

export const editOf = (s: School): Edit => ({
  id: s.id, ver: s.ver, name: s.school_name, year: lim(s.school_year), spaces: s.include_spaces, old: s.questions.map((q) => q.label),
  qs: s.questions.map((q) => ({ label: q.label, content: q.content, limit: lim(q.limit_chars), details: q.details.map((d) => ({ title: d.title, limit: lim(d.limit_chars) })) })),
});
/** 서버에 보낼 모양 */
export const bodyOf = (e: Edit) => ({
  school_name: e.name, school_year: num(e.year), include_spaces: e.spaces,
  questions: e.qs.map((q) => ({ label: q.label, content: q.content, limit_chars: num(q.limit), details: q.details.map((d) => ({ title: d.title, limit_chars: num(d.limit) })) })),
});
/** 이름이 바뀌거나 빠진 문항(학생이 쓴 글은 문항 이름으로 이어지므로 저장 전에 알린다) */
export const goneOf = (e: Edit): string[] => { const now = e.qs.map((q) => flat(q.label)); return e.old.filter((l) => !now.includes(l)); };

/** 끄는 중인 문항(어느 학교의 몇 번째) — 같은 학교 안에서만 놓인다(옛 과학고 사이트 script.js 3617~3648 · 옛 외고 사이트 script.js 3888~3928 과 같음) */
let drag: { e: Edit; i: number } | null = null;
const mark = (ev: DragEvent, on: boolean) => (ev.currentTarget as HTMLElement).classList.toggle("drop", on);
/** 문항을 그 자리로 옮김(차례는 저장할 때 통째로 실려 감) */
const moveQ = (e: Edit, from: number, to: number) => { if (from !== to && e.qs[from] && e.qs[to]) e.qs.splice(to, 0, ...e.qs.splice(from, 1)); };
/** 칸들. kind = 학교 낱말(과학고 · 학교), pre = 한 창에 학교가 여럿일 때 칸 이름 앞에 붙는 학교 이름, type = 글자를 칠 때마다 부를 것(고친 표시) */
export function formOf(e: Edit, kind: string, rd: () => void, pre = "", type: () => void = () => {}): TemplateResult {
  const p = (l: string) => (pre ? `${pre} ${l}` : l);
  const txt = (lab: string, v: string, set: (x: string) => void, o: { max?: number; w?: string; type?: string } = {}) => html`<input aria-label=${p(lab)} placeholder=${lab}
    type=${o.type ?? "text"} data-max=${o.max ?? 40} class=${o.w ? "" : "sci-in"} style=${o.w ? `width:${o.w}` : ""} .value=${live(v)} @input=${(ev: Event) => { set((ev.target as HTMLInputElement).value); type(); }}>`;
  return html`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      ${txt(`${kind}명`, e.name, (x) => { e.name = x; }, { max: 60 })}
      ${txt("적용 학년도", e.year, (x) => { e.year = x; }, { w: "120px", type: "number" })}
      <label style="display:inline-flex;gap:4px;align-items:center"><input type="checkbox" .checked=${live(e.spaces)} @change=${(ev: Event) => { e.spaces = (ev.target as HTMLInputElement).checked; type(); }}>띄어쓰기도 글자 수로 셈</label>
    </div>
    ${e.qs.map((q, i) => html`<div class="sci-q" @dragover=${(ev: DragEvent) => { if (drag?.e === e && drag.i !== i) { ev.preventDefault(); mark(ev, true); } }}
      @dragleave=${(ev: DragEvent) => { if (!(ev.currentTarget as HTMLElement).contains(ev.relatedTarget as Node | null)) mark(ev, false); }}
      @drop=${(ev: DragEvent) => { mark(ev, false); if (drag?.e !== e) return; ev.preventDefault(); moveQ(e, drag.i, i); drag = null; rd(); }}>
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><b class="sci-grip" draggable=${e.qs.length > 1 ? "true" : "false"} title="끌어서 순서 바꾸기"
          @dragstart=${(ev: DragEvent) => { drag = { e, i }; ev.dataTransfer?.setData("text/plain", String(i + 1)); }} @dragend=${() => { drag = null; }}>${i + 1}.</b>
        ${txt(`${i + 1}번 문항 이름`, q.label, (x) => { q.label = x; })}
        ${txt(`${i + 1}번 글자 수`, q.limit, (x) => { q.limit = x; }, { w: "110px", type: "number" })}
        <button class="btn sm" aria-label=${p(`${i + 1}번 문항 위로`)} ?disabled=${i === 0} @click=${() => { moveQ(e, i, i - 1); rd(); }}>위로</button>
        <button class="btn sm" aria-label=${p(`${i + 1}번 문항 아래로`)} ?disabled=${i === e.qs.length - 1} @click=${() => { moveQ(e, i, i + 1); rd(); }}>아래로</button>
        <button class="btn sm" aria-label=${p(`${i + 1}번 문항 빼기`)} ?disabled=${e.qs.length < 2} @click=${() => { e.qs.splice(i, 1); rd(); }}>빼기</button></div>
      <textarea ${grow()} class="adm-ta" aria-label=${p(`${i + 1}번 문항 내용`)} placeholder="문항 내용" data-max="3000" .value=${live(q.content)} @input=${(ev: Event) => { q.content = (ev.target as HTMLTextAreaElement).value; type(); }}></textarea>
      ${q.details.map((d, j) => html`<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding-left:18px">└
        ${txt(`${i + 1}번 작은 문항 ${j + 1} 제목`, d.title, (x) => { d.title = x; }, { max: 200 })}
        ${txt(`${i + 1}번 작은 문항 ${j + 1} 글자 수`, d.limit, (x) => { d.limit = x; }, { w: "110px", type: "number" })}
        <button class="btn sm" aria-label=${p(`${i + 1}번 작은 문항 ${j + 1} 빼기`)} @click=${() => { q.details.splice(j, 1); rd(); }}>빼기</button></div>`)}
      <div><button class="btn sm" @click=${() => { q.details.push({ title: "", limit: "" }); rd(); }}>+ 작은 문항 추가</button>
        ${q.details.length ? html`<span class="note">문항 글자 수를 비우면 작은 문항 글자 수를 더한 값이 됩니다.</span>` : nothing}</div>
    </div>`)}
    <div><button class="btn sm" ?disabled=${e.qs.length >= 20} @click=${() => { e.qs.push({ label: "", content: "", limit: "", details: [] }); rd(); }}>+ 문항 추가</button></div>`;
}
/** 문항 제한 글자(서버 questionLimit 과 같음): 문항 글자수가 0 보다 크면 그것, 아니면 소문항 글자수 합 */
const qLim = (limit: number | null, details: (number | null)[]) => (limit != null && limit > 0 ? limit : details.reduce<number>((a, d) => a + (d ?? 0), 0));
/** 글자수 · 공백 규칙을 바꾸면 이미 쓴 자소서의 넘음 표시가 바뀐다 → 문항마다 "이미 쓴 n건 가운데 새 글자수를 넘는 것 m건"(총괄 결정 12-23).
 *  서버가 준 글 길이(lens — 배포 전이면 없음 → 묻지 않음)로 센다. 쓴 글이 없는 문항은 말하지 않는다 */
export function limitHit(e: Edit, data: Resp | null): string {
  const old = e.id ? data?.schools.find((x) => x.id === e.id) : null;
  const lens = e.id ? data?.lens?.[String(e.id)] : undefined;
  if (!old || !lens) return "";
  const lines = e.qs.flatMap((q) => {
    const label = flat(q.label), was = old.questions.find((x) => x.label === label), ls = lens[label] ?? [];
    if (!was || !ls.length) return [];
    const a = qLim(was.limit_chars, was.details.map((d) => d.limit_chars)), b = qLim(num(q.limit), q.details.map((d) => num(d.limit)));
    if (a === b && old.include_spaces === e.spaces) return [];
    const over = (lim: number, sp: boolean) => (lim > 0 ? ls.filter(([x, y]) => (sp ? x : y) > lim).length : 0);
    const how = [a !== b ? `글자 수 ${a || "제한 없음"} → ${b || "제한 없음"}` : "", old.include_spaces !== e.spaces ? `띄어쓰기 ${old.include_spaces ? "포함" : "제외"} → ${e.spaces ? "포함" : "제외"}` : ""].filter(Boolean).join(" · ");
    return [`· ${label}(${how}): 이미 쓴 자소서 ${ls.length}건 가운데 새 글자 수를 넘는 것 ${over(b, e.spaces)}건(지금은 ${over(a, old.include_spaces)}건)`];
  });
  return lines.join("\n");
}
