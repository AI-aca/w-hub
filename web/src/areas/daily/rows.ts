// 일일보고 › 일별 보고의 입력 표 두 개: '그날 줄'(구분·유형·학생·학교·학년·학급·금액·기록·삭제) · '비용 지출'(구분·금액·내용·삭제).
// 공용 입력 표(shared/ui/grid: 머리 고정·Enter·화살표 이동). 칸을 고치면(change) 그 줄을 저장(save.ts).
// 구분 규칙(서버와 같음): 진단 = 유형 잠금·비움, 금액 이름 '진단비'(설정의 기본 금액이 미리 들어감) · 가등록 = 금액 잠금 · 그 밖 = '수강료'.
//   구분을 진단 ↔ 그 밖으로 바꾸는 순간 금액을 새 구분에 맞게 다시 채워(진단 → 기본 진단비, 그 밖 → 비움) 구분과 금액을 한 번에 보낸다.
//   수강료가 비면 그 칸에 '수강료 필요'(칸 폭 안에 다 보이게). 진단에서 신규 등으로 바꾸면 유형을 고를 때까지 기다렸다가 구분·유형·금액을 같이 보낸다.
// 뒤에 마감한 달이 있는 날(later_closed): 학생수를 바꾸는 것만 미리 끈다(서버 chainOpen) — 저장한 신규·재등록·퇴원·휴원 줄의 들어옴↔나감·진단·가등록으로 바꾸기·유형·삭제,
//   진단·가등록 줄과 새 줄을 신규 등으로 바꾸기. 끈 칸에는 까닭(title)을, 표 위에는 한 줄 까닭을 보인다(view.ts). 학생·학교·금액·기록 칸은 그대로 고칠 수 있다.
// 학생 칸: 글자로 받고, 후보(① 명부 학생 '이름 · 명부 · 학교' ② 전에 적은 같은 이름)를 고르면 ①은 명부와 잇고 ②는 학교·학년·학급을 채운다(빈 칸만).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { href } from "../../shared/core/route";
import { drafts } from "../../shared/ui/drafts";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { leftPick, seenPick, seePick } from "../../shared/ui/pick_seen";
import { mdw, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { chainWhy, sideOf } from "./period";
import { editEntry, editExpense, deleteEntry, deleteExpense, heldRow, onceBusy, seeing, sendingRow, unseeing } from "./save";
import {
  clientKey, COURSE_OPTS, type Course, curE, curX, D, EMPTY, entryMissing, type EntryVals, type ERow, expMissing, feeMissing, type Help, holdHelp, loadHelp, newKey, overOf, rosterLabel,
  type Type, TYPE_KO, TYPE_OPTS, waitingE, waitingX, waitWhy, waitWhyX, type XRow,
} from "./state";

const num = (s: string): number | null => { const t = s.replace(/[,\s원]/g, ""); return t === "" ? null : /^\d+$/.test(t) ? Number(t) : NaN; };
const money = (n: number | null | undefined): string => (n == null ? "" : n.toLocaleString());
const feeName = (t: Type) => (t === "diag" ? "진단비" : t === "pre" ? "금액(가등록은 없음)" : "수강료");
// 쓰는 중인 글 보관(공용 drafts): 다른 줄 저장 응답으로 표를 다시 그려도 쓰던 글이 지워지지 않게. 고침(change)은 곧바로 그 줄의 내 고침(un)이 된다
const DR = drafts();
//   쓰기 시작할 때 보던 값도 적어 둔다(seeing): 쓰는 사이 다른 분 값이 실려 와도 그 값을 보고 고친 것으로 치지 않게
const keep = (r: ERow | XRow, f: string, saved: string) => {
  const k = `${r.key}:${f}`, input = DR.input(k), blur = DR.blur(k, saved);
  return { was: saved, v: live(DR.value(k, saved)), input: (e: Event) => { seeing(r, f); input(e); }, blur: () => { unseeing(r, f); blur(); } };
};
// 고르기 칸: 펼칠 때 보던 줄 전체를 적어 두었다가 고른 때 그 값으로 견준다(펼쳐 둔 사이 실려 온 다른 분 값을 말없이 덮지 않게 — 틀362). 구분을 고르면 유형 · 금액도 함께 바뀌어 줄 전체를 적는다
const pick = (r: ERow | XRow, f: string, go: (e: KeyboardEvent) => void) => {
  const k = `daily:${r.key}:${f}`, see = (e: Event) => seePick(e, k, JSON.stringify({ ...r.srv, ...r.un }), 0);
  return { down: see, key: (e: KeyboardEvent) => { see(e); go(e); }, seen: () => { const s = seenPick(k); return s ? JSON.parse(s.val) as Record<string, unknown> : undefined; } };
};
const cellCls = (base: string, r: { key: string }, kind: "e" | "x") => `${base} ${sendingRow(kind, r.key) ? "saving" : ""} ${heldRow(kind, r.key) ? "over" : ""}`;

/** 구분을 바꿀 때 같이 바뀌는 칸(서버 규칙과 같게) */
export function typePatch(v: EntryVals, to: Type, diagFee: number): Partial<EntryVals> {
  const p: Partial<EntryVals> = { type: to };
  if (to === "diag") { p.course = null; p.student_id = null; if (v.type !== "diag") p.amount = diagFee; }
  else if (to === "pre") { p.amount = null; p.student_id = null; }
  else if (v.type === "diag") p.amount = null; // 진단비가 수강료로 남지 않게 — 비우고 '수강료 필요'(칸 폭 안에 다 보이게)
  return p;
}

/** 전에 적은 이름 후보의 고르는 글: 학교가 다른 같은 이름이 있으면(명부까지 봄) 뒤에 학교 · 학년 · 학급을 붙여 갈라 고르게 한다. 하나뿐이면 이름만 */
const schoolsOf = (name: string): Set<string> => new Set([...(D.help?.past ?? []).filter((x) => x.student_name === name), ...(D.help?.students ?? []).filter((x) => x.name === name)].map((x) => x.school_name).filter(Boolean));
const pastMore = (p: Help["past"][number]) => [p.school_name, p.grade ? `${p.grade}학년` : "", p.class_name].filter(Boolean).join(" · ");
const pastLabel = (p: Help["past"][number]): string => (schoolsOf(p.student_name).size > 1 && pastMore(p) ? `${p.student_name} · ${pastMore(p)}` : p.student_name);
/** 학교 · 학년 · 학급을 후보의 것으로: 빈 칸과, 앞 후보가 채운 그대로인 칸만(손으로 쓴 글은 그대로). swap = 명부에 이은 학생을 다른 학생으로 바꿈 → 학교는 새 학생 것 */
function fillFrom(r: ERow, v: EntryVals, c: Pick<Partial<EntryVals>, "school_name" | "grade" | "class_name">, p: Partial<EntryVals>, swap = false): void {
  const was = r.auto ?? {}, put = p as Record<string, unknown>, got: Record<string, unknown> = {};
  for (const f of ["school_name", "grade", "class_name"] as const) {
    const auto = f in was && was[f] === v[f], now = c[f] || (f === "grade" ? null : "");
    if (v[f] && !auto && !(swap && f === "school_name")) continue;
    if (now !== v[f]) put[f] = now;
    if (now) got[f] = now;
  }
  r.auto = got as Partial<EntryVals>;
}

/** 학생 이름을 고침: 명부 후보 글자면 잇기, 전에 적은 이름이면 빈 칸(학교·학년·학급)을 채움(학교가 다른 같은 이름이 둘 이상이면 고른 후보로만) */
function studentPatch(r: ERow, v: EntryVals, raw: string): Partial<EntryVals> {
  const s = raw.trim();
  const h = D.help;
  const ros = h?.students.find((x) => rosterLabel(x) === s);
  if (ros) {
    const p: Partial<EntryVals> = { student_name: ros.name + (ros.name_no ? `(${ros.name_no})` : "") };
    if (v.type !== "diag" && v.type !== "pre") p.student_id = ros.id;
    fillFrom(r, v, { school_name: ros.school_name }, p, !!v.student_id && v.student_id !== ros.id);
    return p;
  }
  const past = h?.past.find((x) => pastLabel(x) === s);
  const p: Partial<EntryVals> = { student_name: past?.student_name ?? s, ...(v.student_id ? { student_id: null } : {}) };
  if (past) fillFrom(r, v, past, p);
  return p;
}

export function addEntryRow(app: App, n = 1): void {
  // 학생수를 바꿀 수 없는 날이면 새 줄은 진단으로 시작(신규 등은 꺼져 있으므로)
  const first: EntryVals = chainWhy(D.data?.later_closed, can(app, "daily", "admin")) ? { ...EMPTY, ...typePatch(EMPTY, "diag", D.data?.settings.diag_fee ?? 20000) } : { ...EMPTY };
  for (let i = 0; i < n; i++) D.rows.push({ key: newKey("n"), id: null, day: D.day, ver: 0, srv: { ...first }, un: {}, meta: null, ck: clientKey() });
  app.redraw();
  const last = D.rows.length - n;
  requestAnimationFrame(() => document.querySelector<HTMLSelectElement>(`[data-gr="${last}"][data-gc="1"]`)?.focus());
}
export function addExpenseRow(app: App): void {
  D.exps.push({ key: newKey("y"), id: null, day: D.day, ver: 0, srv: { method: D.data?.settings.expense_methods[0] ?? "", amount: null, note: "" }, un: {}, ck: clientKey() });
  app.redraw();
}

function entryRow(app: App, r: ERow, i: number, ed: boolean, toStu: boolean): TemplateResult {
  const v = curE(r), m = r.meta, fee = D.data?.settings.diag_fee ?? 20000;
  const lab = (f: string) => `${i + 1}번째 줄 ${f}`;
  const miss = entryMissing(v), long = new Set(overOf(r.un).map((x) => x.f));
  const inv = (f: string) => (long.has(f) ? "true" : nothing); // 한도를 넘은 칸(까닭은 그 줄 아래)
  const legacyType = v.type === "in" || v.type === "out";
  const lockedPre = !!m?.linked_id; // 등록으로 바꾼 가등록: 구분·삭제 잠금(이어진 등록 줄을 먼저 삭제)
  const fromPre = m?.pre_id != null; // 가등록에서 바꾼 등록 줄: 신규·재등록만
  const typeOpts = TYPE_OPTS.filter(([t]) => !fromPre || t === "new" || t === "re");
  // 뒤에 마감한 달: 저장된 쪽(들어옴·나감·학생수 밖)과 다른 쪽으로 바꾸는 구분은 끄고, 학생수에 드는 저장된 줄은 유형·삭제도 끈다
  const chain = ed ? chainWhy(D.data?.later_closed, can(app, "daily", "admin")) : ""; // 까닭 한마디는 권한별(입력은 관리 권한이 있는 분이 풀어야 한다고)
  const side0 = r.id == null ? "" : sideOf(r.srv.type);
  const fixed = !!chain && side0 !== "";
  const optOff = (t: Type) => !!chain && sideOf(t) !== side0;
  const typeTitle = lockedPre ? "등록으로 바꾼 가등록은 구분을 바꿀 수 없습니다" : chain ? `${chain} 꺼진 구분은 고를 수 없습니다.` : "";
  const mv = (c: number) => (e: KeyboardEvent) => gridMove(e, i, c);
  const txt = (f: "school_name" | "class_name" | "memo", c: number, label: string, extra: TemplateResult | typeof nothing = nothing, list = "") => { const d = keep(r, f, v[f] ?? ""); return html`<td class=${cellCls("inp l", r, "e")}>
    <input aria-label=${lab(label)} aria-invalid=${inv(f)} ?disabled=${!ed} data-gr=${i} data-gc=${c} list=${list || nothing} data-was=${d.was} .value=${d.v} @input=${d.input} @blur=${d.blur} @keydown=${mv(c)}
      @change=${(e: Event) => editEntry(app, r, { [f]: (e.target as HTMLInputElement).value.trim() })}>${extra}</td>`; };
  const kd = pick(r, "type", mv(1)), co = pick(r, "course", mv(2)), gr = pick(r, "grade", mv(5));
  const ds = keep(r, "student_name", v.student_name), da = keep(r, "amount", money(v.amount));
  const amountBad = feeMissing(v);
  return html`<tr data-row=${r.key} class=${r.id == null ? "draft" : ""}>
    <td class=${cellCls("inp", r, "e")}>${legacyType ? html`<span title="옮겨 온 자료의 구분(지금은 고를 수 없음)">${TYPE_KO[v.type]}</span>` : html`
      <select aria-label=${lab("구분")} ?disabled=${!ed || lockedPre} data-gr=${i} data-gc=${1} @mousedown=${kd.down} @keydown=${kd.key} @blur=${leftPick}
        title=${typeTitle}
        @change=${(e: Event) => editEntry(app, r, typePatch(v, (e.target as HTMLSelectElement).value as Type, fee), kd.seen())}>
        ${typeOpts.map(([t, l]) => html`<option value=${t} .selected=${live(v.type === t)} ?disabled=${optOff(t) && v.type !== t}>${l}</option>`)}</select>`}</td>
    <td class=${cellCls(`inp ${miss === "course" ? "need" : ""}`, r, "e")}>${v.type === "diag" ? html`<span class="note" title="진단은 유형을 고르지 않습니다">없음(진단)</span>` : html`
      <select aria-label=${lab("유형")} ?disabled=${!ed || fixed} title=${fixed ? chain : ""} data-gr=${i} data-gc=${2} @mousedown=${co.down} @keydown=${co.key} @blur=${leftPick}
        @change=${(e: Event) => editEntry(app, r, { course: ((e.target as HTMLSelectElement).value || null) as Course | null }, co.seen())}>
        <option value="" .selected=${live(!v.course)}>유형 고르기</option>
        ${COURSE_OPTS.map(([c, l]) => html`<option value=${c} .selected=${live(v.course === c)}>${l}</option>`)}</select>`}</td>
    <td class=${cellCls(`inp l ${miss === "student_name" ? "need" : ""}`, r, "e")}><div class="name-wrap"><div>
      <input aria-label=${lab("학생")} aria-invalid=${inv("student_name")} ?disabled=${!ed} data-gr=${i} data-gc=${3} list="daily-stu" placeholder=${miss === "student_name" ? "학생 이름" : ""} data-was=${ds.was} .value=${ds.v} @blur=${ds.blur}
        @keydown=${mv(3)} @input=${(e: Event) => { ds.input(e); const q = (e.target as HTMLInputElement).value.trim(); if (!ed || !q) return; if (q.includes("·")) holdHelp(); else void loadHelp(q, app.redraw); }}
        @change=${(e: Event) => editEntry(app, r, studentPatch(r, v, (e.target as HTMLInputElement).value))}></div>
      ${v.student_id && toStu ? html`<a class="lnk" data-name=${v.student_name} href=${href(app.ws, "students", v.student_id)} data-sheet=${v.student_id} title="명부에서 고른 학생 — 학생 요약 보기" aria-label=${`${v.student_name} 학생 요약`}>요약</a>` : nothing}</div></td>
    ${txt("school_name", 4, "학교")}
    <td class=${cellCls("inp", r, "e")}><select aria-label=${lab("학년")} ?disabled=${!ed} data-gr=${i} data-gc=${5} @mousedown=${gr.down} @keydown=${gr.key} @blur=${leftPick}
      @change=${(e: Event) => { const g = (e.target as HTMLSelectElement).value; editEntry(app, r, { grade: g ? Number(g) : null }, gr.seen()); }}>
      <option value="" .selected=${live(v.grade == null)}>-</option>${[1, 2, 3, 4, 5, 6].map((g) => html`<option value=${String(g)} .selected=${live(v.grade === g)}>${g}학년</option>`)}</select></td>
    ${txt("class_name", 6, "학급", nothing, "daily-cls")}
    <td class=${cellCls(`inp amt ${amountBad ? "need" : ""}`, r, "e")} title=${feeName(v.type)}>
      <input aria-label=${lab(feeName(v.type))} aria-invalid=${inv("amount")} inputmode="numeric" list=${v.type === "diag" ? nothing : "daily-amt"} ?disabled=${!ed || v.type === "pre"} data-gr=${i} data-gc=${7}
        placeholder=${v.type === "pre" ? "없음" : amountBad ? "수강료 필요" : v.type === "diag" ? "진단비" : "수강료"} data-was=${da.was} .value=${da.v} @input=${da.input} @blur=${da.blur} @keydown=${mv(7)}
        @change=${(e: Event) => {
          const el = e.target as HTMLInputElement, n = num(el.value);
          if (Number.isNaN(n)) { el.value = money(v.amount); toast("금액은 숫자(원 단위)로 넣으세요.", "bad"); return; }
          editEntry(app, r, { amount: n });
        }}></td>
    ${txt("memo", 8, "기록")}
    <td class="act">${m?.linked_day ? html`<span class="chip info" title="이 가등록을 등록으로 바꾼 날">등록 ${mdw(m.linked_day)}</span>` : nothing}
      ${m?.pre_day ? html`<span class="chip" title="가등록한 날">가등록 ${mdw(m.pre_day)}</span>` : nothing}
      ${ed ? html`<button class="btn sm bad" ?disabled=${lockedPre || fixed || onceBusy()} title=${lockedPre ? "이어진 등록 줄을 먼저 삭제하세요" : fixed ? chain : ""} aria-label=${`${i + 1}번째 줄 삭제`}
        @click=${() => void deleteEntry(app, r)}>삭제</button>` : nothing}</td>
  </tr>${waitingE(r) ? html`<tr class="daily-wait-row"><td colspan="9" class=${`daily-wait ${r.id == null && !long.size ? "soft" : ""}`} role="note" data-testid="daily-wait">${waitWhy(r, i + 1)}</td></tr>` : nothing}`;
}

/** 카드 '그날 줄' 의 표(빈 날이면 안내 한 줄) */
export function entryGrid(app: App, ed: boolean): TemplateResult {
  const rows = D.rows.filter((r) => r.day === D.day);
  const toStu = can(app, "students", "viewer");
  const h = D.help;
  const lists = html`<datalist id="daily-stu">${(h?.students ?? []).map((s) => html`<option value=${rosterLabel(s)}></option>`)}
      ${(h?.past ?? []).map((p) => html`<option value=${pastLabel(p)}>${pastMore(p)}</option>`)}</datalist>
    <datalist id="daily-cls">${(h?.classes ?? []).map((c) => html`<option value=${c.class_name}></option>`)}</datalist>
    <datalist id="daily-amt">${(h?.amounts ?? []).map((a) => html`<option value=${a.toLocaleString()}></option>`)}</datalist>`;
  const body = rows.length ? html`${repeat(rows, (r) => r.key, (r, i) => entryRow(app, r, i, ed, toStu))}`
    : html`<tr><td colspan="9" class="daily-empty">이 날 넣은 줄이 없습니다. ${ed ? html`<b>+ 그날 줄</b>을 눌러 넣으세요.` : ""}</td></tr>`;
  return html`${lists}${inputGrid({
    label: "그날 줄", cls: `daily-g full ${rows.length ? "daily-ent" : ""}`,
    cols: rows.length ? html`<colgroup><col style="width:var(--dc-kind,92px)"><col style="width:108px"><col style="width:var(--dc-name,150px)"><col style="width:var(--dc-sch,120px)"><col style="width:var(--dc-gr,80px)">
      <col style="width:var(--dc-cls,130px)"><col style="width:var(--dc-amt,120px)"><col style="min-width:var(--dc-memo,180px)"><col style="width:var(--dc-del,96px)"></colgroup>` : undefined, // 줄 없는 날은 칸 너비를 걸지 않아 빈 안내가 좁은 화면 안에 보임 · 유형 108px = 굵은 '유형 고르기'가 잘리지 않게(92px 이면 3px 잘림)
    head: html`<tr><th>구분</th><th>유형</th><th>학생</th><th>학교</th><th>학년</th><th>학급</th><th>금액</th><th>기록</th><th>${ed ? "삭제" : "등록"}</th></tr>`, // 열람은 이 칸에 등록·가등록 날짜 표시만 남는다
    body,
  })}`;
}

function expRow(app: App, r: XRow, i: number, ed: boolean): TemplateResult {
  const v = curX(r), miss = expMissing(v), long = new Set(overOf(r.un, true).map((x) => x.f)), methods = D.data?.settings.expense_methods ?? [];
  const da = keep(r, "amount", money(v.amount)), dn = keep(r, "note", v.note);
  const opts = v.method && !methods.includes(v.method) ? [...methods, v.method] : methods;
  const g = 100 + i; // 그날 줄 표와 다른 줄 번호(화살표 이동이 섞이지 않게)
  const mv = (c: number) => (e: KeyboardEvent) => gridMove(e, g, c), me = pick(r, "method", mv(1));
  return html`<tr data-row=${r.key}>
    <td class=${cellCls("inp", r, "x")}><select aria-label=${`비용 ${i + 1}번째 줄 구분`} ?disabled=${!ed} data-gr=${g} data-gc=${1} @mousedown=${me.down} @keydown=${me.key} @blur=${leftPick}
      @change=${(e: Event) => editExpense(app, r, { method: (e.target as HTMLSelectElement).value }, me.seen())}>
      ${opts.map((m) => html`<option value=${m} .selected=${live(v.method === m)}>${m}</option>`)}</select></td>
    <td class=${cellCls(`inp amt ${miss === "amount" || miss === "zero" ? "need" : ""}`, r, "x")}><input aria-label=${`비용 ${i + 1}번째 줄 금액`} aria-invalid=${long.has("amount") ? "true" : nothing} inputmode="numeric" ?disabled=${!ed} data-gr=${g} data-gc=${2}
      placeholder=${v.amount == null ? "금액을 넣으세요" : ""} data-was=${da.was} .value=${da.v} @input=${da.input} @blur=${da.blur} @keydown=${mv(2)}
      @change=${(e: Event) => { const el = e.target as HTMLInputElement, n = num(el.value); if (Number.isNaN(n)) { el.value = money(v.amount); toast("금액은 숫자(원 단위)로 넣으세요.", "bad"); return; } editExpense(app, r, { amount: n }); }}></td>
    <td class=${cellCls("inp l", r, "x")}><input aria-label=${`비용 ${i + 1}번째 줄 내용`} aria-invalid=${long.has("note") ? "true" : nothing} ?disabled=${!ed} data-gr=${g} data-gc=${3} data-was=${dn.was} .value=${dn.v} @input=${dn.input} @blur=${dn.blur} @keydown=${mv(3)}
      @change=${(e: Event) => editExpense(app, r, { note: (e.target as HTMLInputElement).value.trim() })}></td>
    ${ed ? html`<td class="act"><button class="btn sm bad" ?disabled=${onceBusy()} aria-label=${`비용 ${i + 1}번째 줄 삭제`} @click=${() => void deleteExpense(app, r)}>삭제</button></td>` : nothing}
  </tr>${waitingX(r) ? html`<tr class="daily-wait-row"><td colspan=${ed ? 4 : 3} class=${`daily-wait ${r.id == null && miss !== "zero" && !long.size ? "soft" : ""}`} role="note" data-testid="daily-wait-x">${waitWhyX(r, i + 1)}</td></tr>` : nothing}`;
}
export function expenseGrid(app: App, ed: boolean): TemplateResult {
  const rows = D.exps.filter((r) => r.day === D.day);
  const body = rows.length ? html`${repeat(rows, (r) => r.key, (r, i) => expRow(app, r, i, ed))}`
    : html`<tr><td colspan=${ed ? 4 : 3} class="daily-empty">이 날 비용 지출이 없습니다.</td></tr>`;
  return inputGrid({
    label: "비용 지출", cls: `daily-g full ${rows.length ? "daily-exp" : ""}`,
    cols: rows.length ? html`<colgroup><col style="width:130px"><col style="width:130px"><col style="min-width:200px">${ed ? html`<col style="width:80px">` : nothing}</colgroup>` : undefined,
    head: html`<tr><th>구분</th><th>금액</th><th>내용</th>${ed ? html`<th>삭제</th>` : nothing}</tr>`, // 삭제 칸은 입력 권한일 때만
    body,
  });
}
