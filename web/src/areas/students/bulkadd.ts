// 학생 › 학생 등록 › 여러 명(원본 생기부분석 viewNew '학생 등록(여러 명)': 처음 3줄 · [+ 1줄] · [+ 5줄] · 줄 ✕ · 기본 센터 + 줄마다 센터 · 한 번에 등록).
// 서버 studentBulkSave 가 줄마다 한 명 만들기(studentSave 와 같은 길)를 부른다 — 권한·센터 범위·같은 학생 규칙이 한 명 등록과 같다.
// 원본과 다르게 한 곳(52번 4-8a):
//   - 줄에 '학년'(초5~중3)을 둔다. 명부 칸은 '중1 입학 연도'라 올해(한국 시간) 기준으로 바꿔 저장한다(내신 입력 화면과 같은 셈: 학년 = 올해 − 입학 연도 + 1).
//   - '영재학교·과학고 입시 등록까지 함께'를 켜면 입시 학년도 하나를 모든 줄에 적용해 등록까지 한다(관리 권한, 한 명 화면의 입시 등록과 같음).
//     실전특강·내신은 저장하는 구분이 아니라(반 등록·내신 성적에서 계산) 고르지 않는다.
//     입시 등록을 켜면 '입시 관리 / 생기부 분석만'을 고른다(항목 116, 0025). 입시 화면에서 오면 그 목록이 주소 ?w= 로 미리 고른다.
//   - 같은 학생으로 보이는 줄은 원본처럼 '이미 등록됨'으로 건너뛰지 않고 사람이 고른다: 이미 있는 학생으로 · 동명이인으로 새로(동명 번호) · 빼기.
//   - 한 줄이 실패해도 나머지는 저장(원본과 같음). 저장된 줄은 표에서 빠지고 남은 줄 옆에 사유가 보인다(원본과 같음).
// 좁은 화면(390px)에서는 한 줄의 칸들이 아래로 접힌다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { href } from "../../shared/core/route";
import { errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can, centersOf, myCenters } from "../../shell/app";
import { thisYear } from "./tracks";
import { gradeYear } from "../../shared/core/grade";
import { grow } from "../../shared/ui/textbox";

/** 학년 고르기(빈칸 = 모름). 값 = 올해 기준 학년 */
export const GRADES = [["", "학년 모름"], ["p5", "초5"], ["p6", "초6"], ["m1", "중1"], ["m2", "중2"], ["m3", "중3"]] as const;
type Grade = typeof GRADES[number][0];
/** 학년 → 중1 입학 연도(학년 해 year 기준 — shared/core/grade.ts gradeYear). 중g = year − g + 1, 초g = year + 7 − g. 모르면 null */
export function entryOf(g: Grade | string, year: number): number | null {
  const m = /^(p|m)([1-6])$/.exec(g);
  if (!m) return null;
  const n = Number(m[2]);
  return m[1] === "m" ? year - n + 1 : year + 7 - n;
}

interface Same { id: string; name: string; name_no: number; school_name: string; center_id: number | null }
interface Line {
  key: string; name: string; school: string; grade: Grade | string; center: string;
  /** 한 명 탭에만 있는 칸(옛 한 명 등록 화면의 칸 — 연락처 둘·중1 입학 연도 직접·메모). entry 가 비면 학년으로 셈 */
  sp: string; pp: string; entry: string; memo: string;
  msg: string; same: Same | null; next_no: number; choice: "" | "existing" | "new" | "skip";
}
type Result = { key: string; result: "saved" | "existing" | "no_name" | "same" | "failed"; id?: string; sci?: boolean; message?: string; same?: Same; next_no?: number };

let seq = 0;
const line = (): Line => ({ key: `n${++seq}`, name: "", school: "", grade: "", center: "", sp: "", pp: "", entry: "", memo: "", msg: "", same: null, next_no: 0, choice: "" });
const blank = (l: Line) => !l.name.trim() && !l.school.trim() && !l.grade;

const M = { ws: "", mode: "", lines: [] as Line[], center: "", sci: false, year: "", work: "manage" as "manage" | "record", busy: false, note: "" };

/** 입시 화면 [+ 학생 등록] 창에서 열 때(항목 117): 한 명 탭 = 한 줄·줄 더하기 없음 · 입시 등록을 켜 두고(관리 권한일 때) 그 메뉴의 구분·학년도를 미리 고름 · 취소 = 창 닫기 */
export interface BulkOpt { one?: boolean; sci?: boolean; work?: "manage" | "record"; year?: string; cancel?: () => void }
let opt: BulkOpt = {};
/** 어느 자리의 칸인지(학생 › 등록 화면 / 창의 한 명 탭 / 창의 여러 명 탭) — 자리가 바뀌면 칸을 새로 */
const modeOf = (o: BulkOpt) => (o.one ? "one" : o.cancel ? "dlg" : "page");
/** 새로 열 때(작업공간이 바뀌었거나 처음) — 원본처럼 처음 3줄(한 명 탭은 1줄) */
export function bulkReset(app: App, o: BulkOpt = {}): void {
  opt = o; M.mode = modeOf(o);
  Object.assign(M, { ws: app.ws, lines: o.one ? [line()] : [line(), line(), line()], center: String(myCenters(app, "students")[0]?.id ?? ""),
    sci: !!o.sci && app.ws === "weiz" && can(app, "students", "admin"), year: o.year || String(Number(thisYear()) + 1),
    work: o.work ?? (app.route.q.w === "record" ? "record" : "manage"), busy: false, note: "" });
}

/** done: 한 명이라도 저장한 뒤(명단 새로 불러오기·이동은 부르는 쪽) — 저장한 사람 수·입시 등록 여부·표가 다 비었는지(다 비면 이동) */
export function bulkForm(app: App, done: (saved: number, sci: boolean, finished: boolean) => void, o: BulkOpt = {}): TemplateResult {
  if (M.ws !== app.ws || !M.lines.length || M.mode !== modeOf(o)) bulkReset(app, o);
  const cens = myCenters(app, "students"), oneCenter = centersOf(app).length <= 1;
  const admin = can(app, "students", "admin"), weiz = app.ws === "weiz";
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "센터 없음";
  const redraw = () => app.redraw();
  const add = (n: number) => { for (let i = 0; i < n; i++) M.lines.push(line()); redraw(); };
  const del = (l: Line) => { if (M.lines.length > 1) M.lines = M.lines.filter((x) => x !== l); else Object.assign(l, line(), { key: l.key }); redraw(); };
  const fld = (l: Line, k: "name" | "school") => (e: Event) => { l[k] = (e.target as HTMLInputElement).value; if (l.msg && !l.same) l.msg = ""; };
  // 한 명 탭: 꼭 쓸 칸(이름·학교·학년·센터) 아래에 나머지 칸을 다 보이게(접지 않음). 입학 연도는 비우면 학년으로 셈(그 값을 흐린 글로 보임)
  const txt = (l: Line, k: "sp" | "pp" | "entry" | "memo") => (e: Event) => { l[k] = (e.target as HTMLInputElement).value; };
  const more = (l: Line) => html`<div style="flex:1 1 100%;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:6px var(--sp-3);margin-top:var(--sp-2)">
      <label class="fld"><span>학생 연락처</span><input aria-label="학생 연락처" maxlength="30" .value=${live(l.sp)} @input=${txt(l, "sp")}></label>
      <label class="fld"><span>학부모 연락처</span><input aria-label="학부모 연락처" maxlength="30" .value=${live(l.pp)} @input=${txt(l, "pp")}></label>
      <label class="fld"><span>중1 입학 연도 <small class="note">비우면 학년으로</small></span><input aria-label="중1 입학 연도" type="number" min="2000" max="2100"
        placeholder=${String(entryOf(l.grade, gradeYear()) ?? "")} .value=${live(l.entry)} @input=${txt(l, "entry")}></label>
      <label class="fld" style="grid-column:1/-1"><span>메모</span><textarea ${grow()} aria-label="메모" maxlength="2000" .value=${live(l.memo)} @input=${txt(l, "memo")}></textarea></label>
    </div>`;
  const sameText = (s: Same) => `${s.name}${s.name_no ? ` (${s.name_no})` : ""}${s.school_name ? ` · ${s.school_name}` : ""} · ${cn(s.center_id)}`;
  return html`<div class="card" aria-label="여러 명 등록" style="max-width:980px"><div class="cb">
    ${opt.one ? nothing : html`<p class="note" style="margin:0 0 10px">한 명이든 여러 명이든 아래 표에 입력하고 한 번에 등록합니다. 이름만 꼭 넣으면 됩니다. 빈 줄은 건너뜁니다.</p>`}
    <div style="display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;margin-bottom:10px">
      ${oneCenter ? html`<label style="display:flex;gap:6px;align-items:center"><b style="white-space:nowrap">센터</b>
        <input aria-label="센터" style="max-width:200px;margin:0" .value=${live(cn(M.center ? Number(M.center) : null))} disabled></label>` : html`<label style="display:flex;gap:6px;align-items:center"><b style="white-space:nowrap">기본 센터</b>
        <select class="sel" aria-label="기본 센터" style="max-width:200px;margin:0" .value=${live(M.center)} @change=${(e: Event) => { M.center = (e.target as HTMLSelectElement).value; }}>
          ${cens.length === centersOf(app).length ? html`<option value="">(센터 없음)</option>` : nothing}
          ${cens.map((c) => html`<option value=${String(c.id)}>${c.name}</option>`)}</select></label>
        <span class="note">줄마다 센터를 따로 고르지 않으면 이 센터로 등록합니다.</span>`}
    </div>
    ${weiz ? html`<div style="display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin-bottom:4px">
        <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" aria-label="영재학교·과학고 입시 등록까지 함께" .checked=${live(M.sci)} ?disabled=${!admin}
          @change=${(e: Event) => { M.sci = (e.target as HTMLInputElement).checked; redraw(); }}><b>영재학교·과학고 입시 등록까지 함께</b></label>
        ${M.sci ? html`<label style="display:flex;gap:6px;align-items:center">입시 학년도
          <input type="number" aria-label="입시 학년도" min="2000" max="2100" style="width:100px" .value=${live(M.year)} @input=${(e: Event) => { M.year = (e.target as HTMLInputElement).value; }}></label>
          <select class="sel" aria-label="입시 구분" style="margin:0" .value=${live(M.work)} @change=${(e: Event) => { M.work = (e.target as HTMLSelectElement).value as "manage" | "record"; }}>
            <option value="manage">입시 관리(생기부 + 자소서·면접·합불·링크)</option><option value="record">생기부 분석만</option></select>` : nothing}
        ${admin ? nothing : html`<span class="note">입시 등록은 관리 권한이 있어야 합니다.</span>`}
      </div>
      <p class="note" style="margin:0 0 10px">실전특강은 [실전특강]에서 반에 넣을 때, 내신은 성적을 넣을 때 저절로 붙습니다.</p>` : nothing}
    <div role="table" aria-label="등록할 학생" style="display:flex;flex-direction:column;gap:6px">
      ${M.lines.map((l, i) => html`<div role="row" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 0;border-top:1px solid var(--line)">
        <input aria-label=${`${i + 1}번째 줄 이름`} placeholder="이름 *" maxlength="40" style="flex:1 1 120px;min-width:0" .value=${live(l.name)} @input=${fld(l, "name")}>
        <input aria-label=${`${i + 1}번째 줄 학교`} placeholder="학교" maxlength="40" style="flex:1 1 140px;min-width:0" .value=${live(l.school)} @input=${fld(l, "school")}>
        <select class="sel" aria-label=${`${i + 1}번째 줄 학년`} style="flex:0 1 110px;margin:0" .value=${live(l.grade)} @change=${(e: Event) => { l.grade = (e.target as HTMLSelectElement).value; if (opt.one) redraw(); }}>
          ${GRADES.map(([v, t]) => html`<option value=${v}>${t}</option>`)}</select>
        ${oneCenter ? nothing : html`<select class="sel" aria-label=${`${i + 1}번째 줄 센터`} style="flex:0 1 130px;margin:0" .value=${live(l.center)} @change=${(e: Event) => { l.center = (e.target as HTMLSelectElement).value; }}>
          <option value="">기본 센터</option>${cens.map((c) => html`<option value=${String(c.id)}>${c.name}</option>`)}</select>`}
        <button class="btn sm" type="button" aria-label=${`${i + 1}번째 줄 삭제`} title="이 줄 삭제" @click=${() => del(l)}>✕</button>
        ${opt.one ? more(l) : nothing}
        ${l.msg ? html`<div role="status" style="flex:1 1 100%;color:var(--bad);font-size:13px">${l.msg}</div>` : nothing}
        ${l.same ? html`<div style="flex:1 1 100%;display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:13px">
          <span>같은 학생으로 보입니다: <b>${sameText(l.same)}</b>. 어떻게 할까요?</span>
          ${([["existing", "이미 있는 학생으로(새로 만들지 않음)"], ["new", `동명이인으로 새로(동명 번호 ${l.next_no})`], ["skip", "빼기"]] as const).map(([v, t]) => html`
            <label style="display:flex;gap:4px;align-items:center"><input type="radio" name=${`same-${l.key}`} .checked=${live(l.choice === v)} @change=${() => { l.choice = v; redraw(); }}>${t}</label>`)}
        </div>` : nothing}
      </div>`)}
    </div>
    <div class="note" style="margin-top:6px">학년은 지금 학년(${gradeYear()}년 3월부터 셈) 기준으로 '중1 입학 연도'를 정해 저장합니다(예: 지금 중2 → ${gradeYear() - 1}년 입학).</div>
    ${M.note ? html`<div role="status" style="margin-top:8px;color:var(--bad)">${M.note}</div>` : nothing}
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">
      ${opt.one ? nothing : html`<button class="btn" type="button" @click=${() => add(1)}>+ 1줄</button>
      <button class="btn" type="button" @click=${() => add(5)}>+ 5줄</button>`}
      <span style="flex:1"></span>
      ${opt.cancel ? html`<button class="btn" type="button" @click=${opt.cancel}>취소</button>` : html`<a class="btn" href=${href(app.ws, "students")}>취소</a>`}
      <button class="btn pri" type="button" ?disabled=${M.busy} @click=${() => void submit(app, done)}>${M.busy ? "등록 중…" : "등록"}</button>
    </div>
  </div></div>`;
}

async function submit(app: App, done: (saved: number, sci: boolean, finished: boolean) => void): Promise<void> {
  if (M.busy) return;
  M.note = "";
  const send = M.lines.filter((l) => !blank(l) && l.choice !== "skip");
  if (!send.length) { M.note = "이름을 한 명 이상 입력하세요."; app.redraw(); return; }
  if (send.some((l) => l.same && !l.choice)) { M.note = "같은 학생으로 보이는 줄을 어떻게 할지 먼저 고르세요."; app.redraw(); return; }
  const y = Number(M.year);
  if (M.sci && (!Number.isInteger(y) || y < 2000 || y > 2100)) { M.note = "입시 학년도를 확인하세요(예: 2028)."; app.redraw(); return; }
  if (send.some((l) => l.entry.trim() && !/^\d{4}$/.test(l.entry.trim()))) { M.note = "중1 입학 연도를 확인하세요(예: 2024)."; app.redraw(); return; }
  const now = gradeYear(); // 학년은 3월에 오름(shared/core/grade.ts — 학생 화면 머리의 학년과 같은 셈)
  const rows = send.map((l) => {
    const c = l.center || M.center;
    return {
      key: l.key, name: l.name.trim(), school_name: l.school.trim(), entry_year: l.entry.trim() ? Number(l.entry) : entryOf(l.grade, now), center_id: c ? Number(c) : null,
      ...(l.sp.trim() || l.pp.trim() || l.memo.trim() ? { student_phone: l.sp.trim(), parent_phone: l.pp.trim(), memo: l.memo.trim() } : {}),
      ...(l.same && l.choice === "existing" ? { existing_id: l.same.id } : {}),
      ...(l.same && l.choice === "new" ? { name_no: l.next_no } : {}),
    };
  });
  M.busy = true; app.redraw();
  try {
    const r = await api<{ results: Result[] }>("studentBulkSave", { rows, sci: M.sci, ...(M.sci ? { school_year: y, adm_work: M.work } : {}) });
    const by = new Map(r.results.map((x) => [x.key, x]));
    let saved = 0;
    const skipped = M.lines.filter((l) => l.choice === "skip").length;
    M.lines = M.lines.filter((l) => {
      if (l.choice === "skip") return false;
      const x = by.get(l.key);
      if (!x) return !blank(l);
      if (x.result === "saved" || x.result === "existing") { saved++; return false; }
      l.same = x.result === "same" ? x.same ?? null : null;
      l.next_no = x.next_no ?? 0;
      l.choice = "";
      l.msg = x.result === "no_name" ? "이름 비어 있음" : x.result === "failed" ? x.message ?? "등록하지 못했습니다." : "";
      return true;
    });
    const left = M.lines.length;
    if (!left) {
      toast(`${saved}명을 등록했습니다.${M.sci ? ` (입시 ${y}학년도 등록까지)` : ""}${skipped ? ` 뺀 줄 ${skipped}개는 등록하지 않았습니다.` : ""}`, "ok");
      const sci = M.sci;
      bulkReset(app, opt);
      done(saved, sci, true);
    } else {
      M.note = saved ? `${saved}명을 등록했습니다. 표에 남은 ${left}줄은 등록되지 않았습니다(줄 아래 사유 확인).` : `등록한 학생이 없습니다. 표에 남은 ${left}줄의 줄 아래 사유를 확인하세요.`;
      if (saved) done(saved, M.sci, false);
    }
  } catch (e) { M.note = errMsg(e); }
  M.busy = false; app.redraw();
}
