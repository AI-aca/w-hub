// 내신 › 이름 칸: 명부에서 학생 고르기(원본 이름 자동완성 B-49·C-23 자리, D-03·D-04) · 명부에 없으면 새 학생 만들기(내신 입력 권한만으로 — 원장님 결정 2026-12-28).
// 원본은 같은 학교의 옛 성적 이름을 후보로 썼지만 W-HUB 는 명부가 기준: 같은 센터·같은 학교 학생이 먼저, 이름 뒤 번호는 명부 번호(X-04).
// 늦게 온 찾기 응답은 버린다(찾기 번호). 목록은 마우스를 누를 때 고르게 해(mousedown) 칸에서 커서가 떠나기 전에 처리한다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../../shared/core/api";
import { isNamed } from "../../../shared/core/name_find";
import { lostKeys, sendKeys } from "../../../shared/core/resend";
import { withTag } from "../../../shared/core/same_name";
import { refused } from "../../../shared/ui/save_state";
import { errMsg, openDialog, savingLeave, toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { examId, examName, keyOf, N } from "./state";

export interface Cand { id: string; name: string; name_no: number; /** 같은 이름 구별 글 */ tag: string; center: string; center_id: number | null; school_name: string; entry_year: number | null; in_exam: string }
/** 고른 학생. school_name 은 명부의 학교(새로 만든 학생은 없음 — 줄의 학교로 만든다) */
export interface Picked { id: string; label: string; name: string; tag?: string; entry_year: number | null; school_name?: string; /** 고르기 시작할 때 그 줄에 있던 학생 */ was?: string }
const PK = { target: "", q: "", rows: [] as Cand[], idx: 0, seq: 0, wait: false, got: "", go: null as null | (() => void), x: 0, y: 0, up: false, h: 300 };
/** 쓰고 고르지 않은 채 떠난 이름 칸(칸 → 쓴 글). 글을 지우지 않고 남겨 "목록에서 골라 주세요"를 보인다(찾기 시험 A06 — 전엔 말없이 지워짐) */
const LEFT = new Map<string, string>();
/** 이름 칸 → 쓰기 시작할 때 그 줄에 있던 학생(번호). 쓰고 떠난 글이 남아 있으면 그 글을 쓰기 시작한 때의 것 */
const WAS = new Map<string, string>();
const began = (o: { k: string; id?: string }): void => { if (o.id !== undefined && !LEFT.has(o.k)) WAS.set(o.k, o.id); };
/** 그 이름 칸에 쓰고 고르지 않은 글. typing = 지금 쓰는 중인 글도 */
export const leftName = (k: string, typing = true): string => (PK.target === k ? (typing ? PK.q.trim() : "") : LEFT.get(k) ?? "");
/** 붙여넣은 이름을 그 칸에 적는다. 학생은 고르지 않는다 — 커서가 그 칸에 있으면 목록을 열고, 아니면 "목록에서 골라 주세요"로 남긴다 */
export function putName(app: App, k: string, q: string, school: number): void {
  if (PK.target !== k) { LEFT.set(k, q); return; }
  PK.q = q; void search(app, school);
}
/** 목록 자리: 표가 스크롤되는 상자(overflow) 밖으로 나와도 보이게 화면 기준(fixed)으로 칸 바로 아래.
 *  아래 자리가 모자라고 위가 더 넓으면 칸 바로 위로 열고, 높이는 그쪽 남은 자리까지만 — 목록 전체가 화면 안에(항목 117 총괄 msg_99c5b47c37f8) */
const at = (el: HTMLElement) => {
  const b = el.getBoundingClientRect(), below = innerHeight - b.bottom - 10, above = b.top - 10;
  PK.x = Math.round(b.left); PK.up = below < 300 && above > below;
  PK.y = Math.round(PK.up ? innerHeight - b.top + 2 : b.bottom + 2); PK.h = Math.max(120, Math.min(300, Math.floor(PK.up ? above : below)));
};
const lab = (c: { name: string; tag?: string }) => withTag(c.name, c.tag);
/** 친 글이 가리키는 학생이 여럿인 수(한 명이거나 없으면 0) — 그때는 아무도 미리 골라 두지 않아 Enter 로 들어가지 않는다 */
const many = (): number => { const n = PK.rows.filter((c) => isNamed(PK.q, c)).length; return n > 1 ? n : 0; };
const unit = () => (examId() ? { id: examId() } : { center_id: N.center, school_year: N.year });

/** 새 답을 기다리는 동안, 보이는 옛 목록(got 으로 찾은 것)만으로 지금 친 이름이 한 명인 것이 확실하면 그 학생. 목록이 30명(서버 한도)에서 잘렸거나 숫자(동명이인 번호) · 괄호(구별 글)가 있으면 모름 */
function sure(): Cand | null {
  const q = PK.q.trim(), hit = PK.got && q.startsWith(PK.got) && PK.rows.length < 30 && !/[\d()]/.test(q) ? PK.rows.filter((c) => c.name.startsWith(q)) : [];
  return hit.length === 1 ? hit[0] : null;
}
async function search(app: App, school: number, find?: string): Promise<void> {
  const seq = ++PK.seq, q = (find ?? PK.q).trim();
  PK.go = null;
  if (!q) { PK.rows = []; PK.wait = false; app.redraw(); return; }
  PK.wait = true;
  try {
    const r = await api<{ rows: Cand[] }>("naesinStudents", { ...unit(), q, school_id: school || "" });
    if (seq !== PK.seq) return;
    PK.rows = r.rows; PK.got = q; PK.idx = many() ? -1 : 0; PK.wait = false;
    const go = PK.go as null | (() => void); PK.go = null; go?.();
  } catch { if (seq === PK.seq) { PK.rows = []; PK.wait = false; PK.go = null; } }
  app.redraw();
}

/** 이름 칸 하나. k = 칸 이름(줄마다 다름), now = 지금 보이는 이름 글자, find = 그대로 두고 찾을 때의 글(학교까지 — 이름이 같은 학생이 여럿이어도 지금 학생 한 명), school = 그 줄의 학교(같은 학교 먼저), onPick = 고른 학생 */
export function nameCell(app: App, o: { k: string; /** 지금 그 줄의 학생 번호(저장된 줄만) */ id?: string; now: string; find?: string; school: number; grade: string; disabled: boolean; label: string; r?: number; c?: number; onKey?: (e: KeyboardEvent) => void; onPaste?: (e: ClipboardEvent) => void; onPick: (p: Picked) => void }): TemplateResult {
  const open = PK.target === o.k;
  const left = LEFT.get(o.k);
  const pick = (c: Cand) => { PK.target = ""; LEFT.delete(o.k); o.onPick({ was: WAS.get(o.k), id: c.id, label: lab(c), name: c.name, tag: c.tag, entry_year: c.entry_year, school_name: c.school_name }); };
  const items = PK.rows.length + (PK.q.trim() ? 1 : 0);
  const seek = PK.wait && !PK.rows.length; // 답이 오기 전: '없습니다'와 '새 학생으로 만들기'를 보이지 않는다(명부에 있는 학생을 또 만들게 됨)
  const key = (e: KeyboardEvent) => {
    if (!open || !PK.q.trim()) { o.onKey?.(e); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); PK.idx = Math.max(0, Math.min(items - 1, PK.idx + (e.key === "ArrowDown" ? 1 : -1))); app.redraw(); }
    // 찾는 중에 누른 Enter 는 기다린다: 보이는 목록은 앞 글자까지의 옛 답이라 고르면 다른 학생이 들어간다(틀66). 옛 목록만으로도 한 명이 확실하면 바로, 아니면 답이 왔을 때 한 명이면 고른다. 여럿이거나 없으면 목록을 보고 다시 누른다
    else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); if (PK.wait) { const c = sure(); if (c) pick(c); else PK.go = () => { if (PK.target === o.k && PK.rows.length === 1) pick(PK.rows[0]); }; return; } if (PK.idx < 0) return; if (PK.idx < PK.rows.length) pick(PK.rows[PK.idx]); else newStudent(app, o); }
    else if (e.key === "Escape") { PK.target = ""; app.redraw(); }
  };
  return html`<div>
    <input aria-label=${o.label} autocomplete="off" placeholder="이름(명부에서 고르기)" ?disabled=${o.disabled} data-gr=${o.r ?? nothing} data-gc=${o.c ?? nothing} .value=${open ? PK.q : left ?? o.now}
      aria-invalid=${!open && left !== undefined ? "true" : "false"}
      @focus=${(e: Event) => { at(e.target as HTMLElement); began(o); PK.target = o.k; PK.q = LEFT.get(o.k) ?? o.now; PK.rows = []; PK.wait = !!PK.q; (e.target as HTMLInputElement).select(); app.redraw(); if (PK.q) void search(app, o.school, PK.q === o.now ? o.find : undefined); }}
      @input=${(e: Event) => { at(e.target as HTMLElement); if (PK.target !== o.k) began(o); PK.target = o.k; PK.q = (e.target as HTMLInputElement).value.replace(/\s+/g, ""); void search(app, o.school); }}
      @blur=${() => { if (PK.target === o.k) { const q = PK.q.trim(); if (q && q !== o.now) LEFT.set(o.k, q); else LEFT.delete(o.k); PK.target = ""; app.redraw(); } }} @keydown=${key} @paste=${o.onPaste ?? null}>
    ${open && PK.q.trim() ? html`<div role="listbox" aria-label="명부 학생" style=${`position:fixed;left:${PK.x}px;${PK.up ? "bottom" : "top"}:${PK.y}px;z-index:50;min-width:280px;max-height:${PK.h}px;overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:8px;box-shadow:0 6px 18px color-mix(in srgb,var(--ink) 15%,transparent);padding:4px 0;text-align:left;white-space:normal`}>
      ${PK.rows.map((c, i) => html`<div role="option" aria-selected=${i === PK.idx} style=${`padding:6px 10px;cursor:pointer;font-size:var(--fs-s);${i === PK.idx ? "background:var(--brand-soft)" : ""}`}
          @mousedown=${(e: Event) => { e.preventDefault(); pick(c); }}>
        <b>${lab(c)}</b> <span class="note">· ${c.center || "센터 없음"}${c.school_name ? ` · ${c.school_name}` : ""}${c.in_exam ? ` · 이 시험에 있음(${c.in_exam})` : ""}</span></div>`)}
      ${many() ? html`<div class="note" style="padding:6px 10px">같은 이름이 ${many()}명입니다. 센터와 학교를 보고 고르세요.</div>` : nothing}
      ${seek ? html`<div class="note" style="padding:6px 10px">명부에서 찾는 중입니다.</div>` : !PK.rows.length ? html`<div class="note" style="padding:6px 10px">명부에 '${PK.q}' 학생이 없습니다.</div>` : nothing}
      ${seek ? nothing : html`<div role="option" aria-selected=${PK.idx === PK.rows.length} style=${`padding:6px 10px;cursor:pointer;font-size:var(--fs-s);border-top:1px solid var(--line);${PK.idx === PK.rows.length ? "background:var(--brand-soft)" : ""}`}
          @mousedown=${(e: Event) => { e.preventDefault(); newStudent(app, o); }}>＋ 명부에 새 학생으로 만들기: <b>${PK.q}</b></div>`}
    </div>` : nothing}
    ${!open && left !== undefined ? html`<div class="note" role="alert" style="color:var(--bad);text-align:left">목록에서 골라 주세요</div>` : nothing}
  </div>`;
}

const KEYS = sendKeys();
/** 새 학생 만들기 창: 이름(끝 숫자는 동명이인 번호)·학교·학년은 그 줄 값. 같은 이름이 있으면 서버가 빈 번호를 권한다.
 *  답만 잃은 뒤 이름을 고쳐 다시 만들면 앞서 만든 학생을 고친다(shared/core/resend.ts) — 잘못 적은 이름의 학생이 명부에 남지 않게 */
function newStudent(app: App, o: { k: string; school: number; grade: string; onPick: (p: Picked) => void }): void {
  const f = { name: PK.q.trim(), err: "", busy: false }, keys = lostKeys(KEYS), at = keyOf(), exam = examName(), was = WAS.get(o.k); // 창을 연 때의 시험 · 학생
  PK.target = ""; app.redraw();
  const sc = N.boot?.schools.find((s) => s.id === o.school);
  openDialog("명부에 새 학생 만들기", (close, redraw) => html`<div class="db">
      ${!sc || !o.grade ? html`<p class="note" style="color:var(--bad)"><b>먼저 그 줄의 학교와 학년을 고르세요.</b></p>` : html`
      <div class="frm"><label>이름 <input class="sel" aria-label="새 학생 이름" .value=${f.name} @input=${(e: Event) => { f.name = (e.target as HTMLInputElement).value; }}></label></div>
      <p class="note">센터 ${N.boot?.centers.find((c) => c.id === N.center)?.name ?? ""} · ${sc.name} · ${o.grade}. 이름 끝 숫자(예: 김가현2)는 동명이인 번호로 저장되고, 괄호 숫자는 저장하지 않습니다.
        중학생 입학 연도는 학년도로 정하고, 고등학생 입학 연도는 비워 둡니다(규칙을 정한 뒤 학생 탭에서 넣음).</p>`}
      ${f.err ? html`<div class="note" style="color:var(--bad)"><b>${f.err}</b></div>` : nothing}
    </div>
    <div class="df"><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${f.busy || !sc || !o.grade} @click=${async () => {
        const p = { ...unit(), name: f.name, school_id: o.school, grade_at: o.grade };
        f.busy = true; f.err = ""; redraw();
        try {
          const r = await api<{ student: { id: string; name: string; name_no: number; tag: string } }>("naesinStudentAdd", { ...p, ...keys.of(p) });
          keys.done(p); close();
          // 만드는 사이 다른 시험으로 옮겼으면 고르지 않는다: 고르면 그 줄이 지금 연 시험에 점수와 함께 들어간다
          if (keyOf() !== at) { toast(`[${exam}] ${lab(r.student)} 학생을 명부에 만들었습니다. 시험을 옮겨서 줄에는 넣지 않았으니, 그 시험을 열어 이름 칸에서 골라 주세요.`, "bad", { keep: true }); return; }
          o.onPick({ was, id: r.student.id, label: lab(r.student), name: r.student.name, tag: r.student.tag, entry_year: null });
        } catch (e) { keys.lost(p, refused(e)); f.err = e instanceof ApiError ? e.message : errMsg(e); f.busy = false; redraw(); }
      }}>만들고 고르기</button></div>`, { leave: savingLeave(() => f.busy), lock: () => f.busy });
}
