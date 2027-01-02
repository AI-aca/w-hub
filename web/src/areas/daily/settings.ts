// 일일보고 › 일일보고 설정(관리). 옛 시트에서 손으로 고치던 값을 여기서 고친다(설계 3-3 · 대조표 D-0).
// 카드 셋: ① 학생수 기준값(시작 기준값 + 학생수 보정) ② 일별 보고 입력 도움(진단비 기본 금액 · 비용 구분 목록 · 유형 안내 글) ③ 마감한 달.
// 조건 줄 없음(볼 것을 고르는 화면이 아님 — 화면_기준 2장 '조건이 없는 화면은 조건 줄을 두지 않는다'). 자료·저장은 setup.ts.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { href, withQ } from "../../shared/core/route";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { saveState } from "../../shared/ui/save_state";
import { type Col, table, type TableState } from "../../shared/ui/table";
import { longCells } from "../../shared/ui/long_cells";
import { qtip } from "../../shared/ui/qtip";
import { grow } from "../../shared/ui/textbox";
import { ask, dtcell, errMsg, nw, openDialog, savingLeave, toast, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { head, withHead } from "../../shell/layout";
import { monthTitle } from "./export";
import { openLog } from "./log";
import { closedWhy, halfDay, monthWhy } from "./period";
import { addBase, affected, type Base, type Closed, closedMonths, countAt, countsKo, deleteBase, dropLong, DV, editBase, isLong, loadSetup, longWhy, openClosed, refreshSetup, saveSetting, ST, setupRetry, tooLong, type SetupResp, typing } from "./setup";
import { keepCursor, methodKeys, methodRenamed } from "./settings_row";
import { type Counts, nowDay } from "./state";
import { josa } from "../../shared/core/josa";

const C3 = [["regular", "정규"], ["special", "특강"], ["separate", "별도"]] as const;
const num = (s: string): number | null => { const t = s.replace(/[,\s원명]/g, ""); return t === "" ? null : /^\d+$/.test(t) ? Number(t) : NaN; };
const val = (k: string, saved: string) => live(DV.get(k) ?? saved);
const keep = (k: string) => (e: Event) => { const x = e.target as HTMLInputElement; typing(k, x.value, x.dataset.was ?? ""); };
/** 비용 구분 새 줄(아직 이름을 넣지 않음) */
const NEWM: { k: number; t: string }[] = [];
/** 글자 수 한도(서버 areas/daily/settings.ts 와 같음) */
const MEMO_MAX = 200, METH_MAX = 20, HELP_MAX = 1000;
/** 표의 칸: 까닭은 그 줄 바로 밑 한 줄에(칸 안에 두면 옆 칸 위로 겹친다 — 내신 성적 · 모의고사 설정 표와 같은 모양) */
const whyRow = (key: string, span: number) => (isLong(key) ? html`<tr class="row-note bad"><td colspan=${span}>${longWhy(key)}</td></tr>` : nothing);
const L = longCells("daily-base", { memo: ["까닭은", MEMO_MAX] }); // 넣기 창의 까닭 칸
let nk = 0;
/** 마감한 달 목록 정렬(공용 목록 표). 처음은 최근 달부터 */
const CSORT: TableState = { sort: "month", desc: true };

// ---- ① 학생수 기준값 ----
function baseRow(app: App, b: Base, i: number): TemplateResult {
  const k = (f: string) => `b:${b.id}:${f}`;
  /** 마감한 달이거나 그 뒤에 마감한 달이 있으면 날짜·숫자·삭제 잠금(서버도 거절) — 까닭은 표 위에. 까닭(메모) 칸은 그 날의 달이 마감일 때만 잠금(숫자가 그대로) */
  const lock = closedWhy(b.day, closedMonths()), own = monthWhy(b.day, closedMonths());
  const mv = (c: number) => (e: KeyboardEvent) => gridMove(e, 300 + i, c);
  const undo = (f: string) => { DV.delete(k(f)); app.redraw(); };
  const numCell = (f: "regular" | "special" | "separate", lab: string, c: number) => html`<td class="inp num"><input inputmode="numeric" aria-label=${`${ymd(b.day)} 기준값 ${lab}`}
    data-gr=${300 + i} data-gc=${c} @keydown=${mv(c)} ?disabled=${!!lock} title=${lock} data-was=${String(b[f])} .value=${val(k(f), String(b[f]))} @input=${keep(k(f))}
    @change=${(e: Event) => {
      const n = num((e.target as HTMLInputElement).value);
      if (n == null || Number.isNaN(n) || n > 9999) { toast(`${lab} 학생수는 0부터 9999까지 정수로 넣으세요.`, "bad"); return undo(f); }
      void editBase(app, b, { [f]: n }, [k(f)]);
    }}></td>`;
  return html`<tr data-testid="daily-base-row">
    <td>${b.first ? html`<span class="chip info">시작 기준값</span>` : html`<span class="chip">학생수 보정</span>`}</td>
    <td class="inp"><input type="date" aria-label=${`${b.first ? "시작 기준값" : "학생수 보정"} 날짜`} max=${nowDay()} data-gr=${300 + i} data-gc=${1} @keydown=${mv(1)} ?disabled=${!!lock} title=${lock}
      data-was=${b.day} .value=${val(k("day"), b.day)} @input=${keep(k("day"))}
      @change=${(e: Event) => {
        const d = (e.target as HTMLInputElement).value;
        if (!d) { toast("날짜를 넣으세요.", "bad"); return undo("day"); }
        if (halfDay(d)) return;
        void editBase(app, b, { day: d }, [k("day")]);
      }} @blur=${(e: Event) => { if (halfDay((e.target as HTMLInputElement).value)) undo("day"); }}></td>
    ${C3.map(([f, l], c) => numCell(f, l, c + 2))}
    <td class="num"><b>${b.total.toLocaleString()}</b></td>
    <td class="inp"><input aria-label=${`${ymd(b.day)} 기준값 까닭`} data-max=${MEMO_MAX} aria-invalid=${isLong(`base:${b.id}:${k("memo")}`)} placeholder="예: 출석부로 다시 셈" data-gr=${300 + i} data-gc=${5} @keydown=${mv(5)} ?disabled=${!!own} title=${[b.memo, own].filter(Boolean).join(" — ")}
      data-was=${b.memo} .value=${val(k("memo"), b.memo)} @input=${keep(k("memo"))}
      @change=${(e: Event) => { const t = (e.target as HTMLInputElement).value; if (!tooLong(app, `base:${b.id}:${k("memo")}`, `${ymd(b.day)} 기준값 까닭`, t, MEMO_MAX)) void editBase(app, b, { memo: t }, [k("memo")]); }}></td>
    <td>${nw(b.updated_by_name || "-")}</td>
    <td class="act">${b.first ? html`<span class="note" title="시작 기준값은 삭제할 수 없습니다(날짜·숫자는 고칠 수 있음)">-</span>`
      : html`<button class="btn sm bad" aria-label=${`${ymd(b.day)} 학생수 보정 삭제`} ?disabled=${!!lock} title=${lock} @click=${() => void deleteBase(app, b)}>삭제</button>`}</td>
  </tr>${whyRow(`base:${b.id}:${k("memo")}`, 9)}`;
}

function baseCard(app: App, s: SetupResp): TemplateResult {
  const bs = s.baselines;
  const cm = closedMonths();
  const locked = bs.filter((b) => closedWhy(b.day, cm));
  const whys = [...new Set(locked.map((b) => closedWhy(b.day, cm)))];
  return html`<div class="card" data-testid="daily-base"><div class="ch"><h3>학생수 기준값</h3>
      <span class="note">그 날 마감 뒤 인원 · 맨 위가 시작 기준값, 그 아래는 학생수 보정(그 날부터 새 기준)</span></div>
    <div class="cb">${locked.length ? html`<div class="daily-lock" role="note" data-testid="daily-base-locked">${locked.map((b) => ymd(b.day)).join(" · ")} 기준값은 지금 날짜·숫자를 고치거나 삭제할 수 없습니다${locked.some((b) => !monthWhy(b.day, cm)) ? "(뒤에 마감한 달만 있는 줄은 까닭 칸을 고칠 수 있음)" : ""}. ${whys.join(" ")}</div>` : nothing}
      ${bs.length ? html`${inputGrid({
      label: "학생수 기준값", cls: "daily-g daily-base",
      cols: html`<colgroup><col style="width:96px"><col style="width:132px"><col style="width:64px"><col style="width:64px"><col style="width:64px"><col style="width:70px"><col style="min-width:200px"><col style="width:110px"><col style="width:84px"></colgroup>`,
      head: html`<tr><th>구분</th><th>날짜</th><th>정규</th><th>특강</th><th>별도</th><th>계</th><th>까닭</th><th>고친 사람</th><th>삭제</th></tr>`,
      body: html`${repeat(bs, (b) => b.id, (b, i) => baseRow(app, b, i))}`,
    })}<div class="daily-tip">${qtip("고치면 바뀌는 기간을 먼저 보여 묻습니다(자세히는 위 띠 ‘사용 안내’).")}</div>`
      : html`<div class="daily-msg" role="note" data-testid="daily-base-none">시작 기준값이 아직 없습니다. 위의 <b>시작 기준값 넣기</b>를 누르고, 시작하는 날 마감 뒤의 정규·특강·별도 인원을 넣으세요.
        그 뒤의 학생수는 일별 보고에 넣은 줄로 저절로 셉니다.</div>`}</div></div>`;
}

/** 새 기준값 창(등록 창 — 넣기 단추로 한 번에). 날짜를 고르면 그 날 끝 학생수를 지금 자료로 세어 보여 주고 칸에 미리 넣는다 */
export function baseDialog(app: App): void {
  const s = ST.data!, first = !s.baselines.length, today = nowDay();
  const f = { day: today, n: { regular: "", special: "", separate: "" } as Record<string, string>, memo: "", now: undefined as Counts | null | undefined, err: "", busy: false };
  let seq = 0;
  const look = async (redraw: () => void) => {
    if (first || !f.day) return;
    const my = ++seq; f.now = undefined; redraw();
    try { const c = await countAt(f.day); if (my !== seq) return; f.now = c; if (c) for (const [k] of C3) f.n[k] = String(c[k]); } catch (e) { if (my === seq) { f.now = null; f.err = errMsg(e); } }
    redraw();
  };
  const dlg = openDialog(first ? "시작 기준값 넣기" : "학생수 보정 넣기", (close, redraw) => {
    const v = C3.map(([k]) => num(f.n[k]));
    const ok3 = v.every((n) => n != null && !Number.isNaN(n) && n <= 9999);
    const total = ok3 ? (v as number[]).reduce((a, b) => a + b, 0) : null;
    const dup = !f.busy && (ST.data ?? s).baselines.some((b) => b.day === f.day); // 거절된 뒤 새로 받은 목록으로(다른 분이 먼저 넣은 날)
    const lock = f.day ? closedWhy(f.day, closedMonths()) : "";
    const diff = f.now && total != null ? total - f.now.total : null;
    const submit = async () => {
      f.err = dup ? `${ymd(f.day)} 기준값이 이미 있습니다. 목록에서 그 줄을 고치세요.` : lock ? lock : !f.day ? "날짜를 넣으세요." : f.day > today ? "오늘보다 뒤 날은 넣을 수 없습니다." : !ok3 ? "정규·특강·별도 학생수를 0부터 9999까지 정수로 모두 넣으세요." : "";
      // 까닭만 넘겼으면 칸 아래 글로 충분하다. 다른 칸도 틀렸을 때만 창 위 띠로 모아 알린다
      if (f.err && L.bad("memo") === "true") toast(`넣지 않았습니다. 고칠 칸이 여럿입니다: ${!f.day || f.day > today ? "날짜" : "학생수"} · 까닭`, "bad");
      if (f.err) return redraw();
      if (L.stop("memo", true)) return;
      f.busy = true; redraw();
      const [regular, special, separate] = v as number[];
      try { if (await addBase(app, { day: f.day, regular, special, separate, memo: f.memo.trim() })) return close(); } finally { f.busy = false; }
      f.err = "넣지 못했습니다. 위 알림을 확인하세요."; redraw();
    };
    return html`<div class="db" style="max-width:560px" data-testid="daily-base-dlg">
      <p class="note" style="margin:0 0 12px">${first ? "시작하는 날 마감 뒤 인원(그 날 넣은 줄까지 반영한 학생수, 아침 인원이 아님)을 넣습니다. 그 뒤 날의 학생수는 일별 보고에 넣은 줄로 저절로 셉니다. 이 날보다 앞 날에는 학생수가 나오지 않습니다."
        : "출석부 등으로 센 실제 학생수가 다를 때 그 날 마감 뒤 인원(그 날 넣은 줄까지 반영한 학생수, 아침 인원이 아님)을 넣습니다. 그 날부터 새 기준이 되고, 일별 보고에 ‘맞춤’으로 보입니다."}</p>
      <div class="form">
        <label class="fld full"><span>날짜(그 날 끝)</span><input type="date" aria-label=${`${first ? "시작 기준값" : "학생수 보정"} 날짜(그 날 끝)`} max=${today} .value=${live(f.day)} @change=${(e: Event) => { f.day = (e.target as HTMLInputElement).value; f.err = ""; void look(redraw); }}></label>
        ${C3.map(([k, l]) => html`<label class="fld"><span>${l}</span><input inputmode="numeric" aria-label=${`${l} 학생수`} .value=${live(f.n[k])} @input=${(e: Event) => { f.n[k] = (e.target as HTMLInputElement).value; redraw(); }}></label>`)}
        <label class="fld"><span>까닭(고른 것)</span><input aria-invalid=${L.bad("memo")} placeholder=${first ? "예: 시작" : "예: 출석부로 다시 셈"} .value=${live(f.memo)} @input=${(e: Event) => { f.memo = (e.target as HTMLInputElement).value; L.input("memo", f.memo, redraw); }}>${L.why("memo")}</label>
      </div>
      ${first ? nothing : html`<div class="daily-sum" data-testid="daily-base-now">${f.now === undefined ? "이 날 끝 학생수를 세는 중…" : f.now === null ? "이 날은 시작 기준값보다 앞이라 지금 센 학생수가 없습니다."
        : html`지금 센 이 날 끝 학생수: <b>${countsKo(f.now)}</b>`}</div>
        ${f.now && total != null && !lock ? html`<div class="daily-lock" role="note" data-testid="daily-base-effect">넣으면 ${affected(f.day)}의 학생수가 ${diff === 0 ? "그대로입니다(숫자가 같음)" : `계 ${Math.abs(diff!)}명 ${diff! > 0 ? "늘어납니다" : "줄어듭니다"}`}. 넣은 줄은 그대로입니다.</div>` : nothing}`}
      ${dup ? html`<div class="daily-errs" role="alert">${ymd(f.day)} 기준값이 이미 있습니다. 목록에서 그 줄을 고치세요.</div>`
        : lock ? html`<div class="daily-errs" role="alert" data-testid="daily-base-dlg-lock">${lock}</div>` : f.err ? html`<div class="daily-errs" role="alert">${f.err}</div>` : nothing}
    </div>
    <div class="df"><button class="btn" @click=${close}>취소</button><button class="btn pri" ?disabled=${f.busy || dup || !!lock} @click=${() => void submit()}>넣기</button></div>`;
  }, { leave: savingLeave(() => f.busy), lock: () => f.busy, onClose: L.clear });
  void look(dlg.redraw);
}

// ---- ② 일별 보고 입력 도움 ----
/** 비용 구분 이름을 바꾸는 저장이 도는 동안: 그 줄이 지나온 이름들(names) · 가장 새로 친 이름(to) · 남은 저장 수(n). 목록은 답이 와야 바뀌므로 그 전에는 이것으로 견주고 그린다(틀129) */
const REN: { first: string; names: Set<string>; to: string; n: number }[] = [];
const renOf = (m: string) => REN.find((x) => x.names.has(m));
function methodsBox(app: App, ms: string[]): TemplateResult {
  /** 그 줄의 칸 이름: 저장이 도는 동안 목록의 이름이 바뀌어도 쓰던 글이 그 칸에 남게 처음 이름으로 */
  const kOf = (m: string) => `m:${renOf(m)?.first ?? m}`;
  /** 보낼 때의 목록에서 그 줄 찾기(앞에 보낸 이름 바꾸기가 끝나 이름이 달라져 있을 수 있다) */
  const isRow = (x: string) => { const r = renOf(x); return (m: string) => m === x || !!r?.names.has(m); };
  /** 목록 고침은 이름으로 적어 두고 보낼 때의 목록에 얹는다(내 앞 저장을 덮지 않게 — PR #147 검수 낮음 2) */
  const saveList = (op: (cur: string[]) => string[], dk: string) => saveSetting(app, "expense_methods", (c) => op(c.expense_methods), dk);
  const rename = (i: number, raw: string) => {
    const t = raw.trim(), k = kOf(ms[i]); // 칸 이름은 줄 자리가 아니라 구분 이름으로 — 남은 글이 있는 채 순서를 바꿔도 다른 줄로 옮겨 가지 않게
    if (tooLong(app, `set:${k}`, `비용 구분 ‘${ms[i]}’`, t, METH_MAX)) return;
    if (!t) { DV.delete(k); toast("이름을 비우려면 ‘빼기’를 누르세요.", "bad"); return app.redraw(); }
    if (ms.some((m, j) => j !== i && m === t)) { DV.delete(k); toast(`${josa(`‘${t}’`, "은")} 이미 목록에 있습니다.`, "bad"); return app.redraw(); }
    const old = ms[i], was = renOf(old);
    if (t === (was?.to ?? old)) return; // 보내는 중이면 목록이 아니라 보내는 중인 이름과 견준다
    const r = was ?? { first: old, names: new Set([old]), to: old, n: 0 };
    if (!was) REN.push(r);
    r.names.add(t); r.to = t; r.n++;
    void saveList((cur) => cur.map((m) => (r.names.has(m) ? t : m)), k).finally(() => {
      if (--r.n) return;
      REN.splice(REN.indexOf(r), 1);
      if (ST.data?.settings.expense_methods.includes(r.to)) methodRenamed(r.first, r.to);
      const left = DV.get(k); // 저장하는 동안 그 칸에 더 쓴 글은 새 이름의 칸으로 옮긴다
      if (left !== undefined && r.to !== r.first && ST.data?.settings.expense_methods.includes(r.to)) { DV.delete(k); DV.set(`m:${r.to}`, left); }
      app.redraw();
    });
  };
  const move = (i: number, d: -1 | 1) => {
    const x = ms[i], y = ms[i + d];
    const px = isRow(x), py = isRow(y);
    void saveList((cur) => { const a = [...cur], p = a.findIndex(px), q = a.findIndex(py); if (p >= 0 && q >= 0) [a[p], a[q]] = [a[q], a[p]]; return a; }, "m:move");
  };
  const remove = async (i: number) => {
    if (await ask("비용 구분 빼기", `${josa(`‘${ms[i]}’`, "을")} 비용 구분 목록에서 뺍니다. 이미 넣은 비용 줄의 구분은 그대로 남습니다(그 줄을 고칠 때도 그대로 고를 수 있음). 뺄까요?`, "빼기")) { const x = ms[i], px = isRow(x); DV.delete(kOf(x)); dropLong(`set:m:${x}`); void saveList((cur) => cur.filter((m) => !px(m)), "m:del"); }
  };
  const mv = (r: number) => (e: KeyboardEvent) => gridMove(e, 400 + r, 0), keys = methodKeys(ms, (m) => renOf(m)?.first ?? m);
  return html`<div class="daily-methw">${inputGrid({
    label: "비용 구분 목록", cls: "daily-g daily-meth",
    head: html`<tr><th>구분 이름</th><th>올리기</th><th>내리기</th><th>빼기</th></tr>`, // 칸 하나에 단추 하나(항목 117 짜임 글 25 · 총괄 msg_8d4680aa2bfc)
    body: html`
    ${repeat(ms, (_, i) => keys[i], (m, i) => html`<tr><td class="inp"><input aria-label=${`비용 구분 ${i + 1}`} data-max=${METH_MAX} aria-invalid=${isLong(`set:m:${m}`)} data-gr=${400 + i} data-gc="0" @keydown=${mv(i)} data-was=${renOf(m)?.to ?? m} .value=${val(kOf(m), renOf(m)?.to ?? m)} @input=${keep(kOf(m))}
        @change=${(e: Event) => rename(i, (e.target as HTMLInputElement).value)}></td>
      <td class="act"><button class="btn sm" aria-label=${`${m} 위로`} ?disabled=${i === 0} @click=${() => move(i, -1)}>위로</button></td><td class="act"><button class="btn sm" aria-label=${`${m} 아래로`} ?disabled=${i === ms.length - 1} @click=${() => move(i, 1)}>아래로</button></td>
      <td class="act"><button class="btn sm bad" aria-label=${`${m} 빼기`} ?disabled=${ms.length < 2} title=${ms.length < 2 ? "하나는 있어야 합니다" : ""} @click=${() => void remove(i)}>빼기</button></td></tr>${whyRow(`set:m:${m}`, 4)}`)}
    ${repeat(NEWM, (n) => n.k, (n, j) => html`<tr class="draft"><td class="inp"><input aria-label="새 비용 구분" data-max=${METH_MAX} aria-invalid=${isLong(`set:new:${n.k}`)} placeholder="이름을 넣으면 저장" .value=${live(n.t)} @input=${(e: Event) => { n.t = (e.target as HTMLInputElement).value; }} data-gr=${400 + ms.length + j} data-gc="0" @keydown=${mv(ms.length + j)}
        @change=${(e: Event) => {
          const t = (e.target as HTMLInputElement).value.trim();
          if (tooLong(app, `set:new:${n.k}`, "새 비용 구분", t, METH_MAX) || !t) return;
          if (ms.includes(t)) { toast(`${josa(`‘${t}’`, "은")} 이미 목록에 있습니다.`, "bad"); return; }
          NEWM.splice(NEWM.indexOf(n), 1);
          void saveList((cur) => (cur.includes(t) ? cur : [...cur, t]), "m:new");
        }}></td><td class="act">-</td><td class="act">-</td><td class="act"><button class="btn sm bad" @click=${() => { tooLong(app, `set:new:${n.k}`, "", "", METH_MAX); NEWM.splice(NEWM.indexOf(n), 1); app.redraw(); }}>빼기</button></td></tr>${whyRow(`set:new:${n.k}`, 4)}`)}`,
  })}</div>
    <button class="btn sm daily-addm" ?disabled=${ms.length + NEWM.length >= 20} @click=${() => { NEWM.push({ k: ++nk, t: "" }); app.redraw(); }}>+ 구분 추가</button>`;
}

function helpCard(app: App, s: SetupResp): TemplateResult {
  const st = s.settings;
  const feeRaw = DV.get("diag_fee"), feeBad = feeRaw != null && (num(feeRaw) == null || Number.isNaN(num(feeRaw)!) || num(feeRaw)! > 1_000_000);
  const help = DV.get("type_help") ?? st.type_help;
  return html`<div class="card" data-testid="daily-helpset"><div class="ch"><h3>일별 보고 입력 도움</h3><span class="note">앞으로 넣는 줄에만 쓰입니다 · 이미 넣은 줄의 금액·구분은 바뀌지 않습니다</span></div>
    <div class="cb"><div class="form daily-form">
      <div class="fld"><span>진단비 기본 금액</span>
        <span class="daily-fee"><input inputmode="numeric" aria-label="진단비 기본 금액" aria-invalid=${feeBad ? "true" : "false"} data-was=${String(st.diag_fee)} .value=${val("diag_fee", st.diag_fee.toLocaleString())}
          @input=${(e: Event) => { keep("diag_fee")(e); app.redraw(); }}
          @change=${(e: Event) => { const n = num((e.target as HTMLInputElement).value); if (n == null || Number.isNaN(n) || n > 1_000_000) return; void saveSetting(app, "diag_fee", n); }}> 원</span>
        ${feeBad ? html`<div class="daily-ferr" role="alert">0부터 1,000,000까지 숫자(원 단위)로 넣으세요. 이 값은 아직 저장하지 않았습니다.</div>` : nothing}
        ${qtip("일별 보고에서 구분을 ‘진단’으로 고르면 금액 칸에 미리 들어갑니다(무료 진단이면 그 줄에서 0으로).")}</div>
      <div class="fld"><span>비용 구분 목록</span>${methodsBox(app, st.expense_methods)}
        ${qtip("맨 위 구분이 새 비용 줄에 먼저 들어갑니다. 이름을 바꾸거나 빼도 이미 넣은 비용 줄은 그대로입니다.")}</div>
      <div class="fld full"><span>유형 안내 글</span>
        <textarea class="ta" ${grow()} aria-label="유형 안내 글" data-max=${HELP_MAX} aria-invalid=${isLong("set:type_help")} placeholder="예: [정규] 정규 수업 · [특강] 문법특강·내신특강 · [별도] … · 진단은 유형을 고르지 않음"
          data-was=${st.type_help} .value=${live(help)} @input=${(e: Event) => { keep("type_help")(e); app.redraw(); }}
          @change=${(e: Event) => { const t = (e.target as HTMLTextAreaElement).value; if (!tooLong(app, "set:type_help", "유형 안내 글", t, HELP_MAX)) void saveSetting(app, "type_help", t); }}></textarea>${longWhy("set:type_help")}
        <div class="note">일별 보고 ‘그날 줄’ 표 위에 그대로(줄바꿈 포함) 보입니다. ${help.length.toLocaleString()} / 1,000자</div></div>
    </div></div></div>`;
}

// ---- ③ 마감한 달 ----
function closedCard(app: App, s: SetupResp): TemplateResult {
  const cs = s.closed;
  const cols: Col<Closed>[] = [
    { key: "month", label: "달", value: (c) => c.month, cell: (c) => html`<a href=${withQ(href(app.ws, "daily", "month"), { d: c.month })} title="이 달 월별 보고">${nw(monthTitle(c.month))}</a>` },
    { key: "by", label: "마감한 사람", value: (c) => c.closed_by_name || "-", cell: (c) => nw(c.closed_by_name || "-") },
    { key: "at", label: "마감한 때", value: (c) => c.closed_at, cell: (c) => dtcell(c.closed_at) },
    { key: "open", label: "마감 풀기", value: () => null, cell: (c) => html`<button class="btn sm" aria-label=${`${monthTitle(c.month)} 마감 풀기`} @click=${(e: Event) => { e.stopPropagation(); void openClosed(app, c.month, monthTitle(c.month)); }}>마감 풀기</button>` },
  ];
  return html`<div class="card" data-testid="daily-closed-list"><div class="ch"><h3>마감한 달</h3><span class="chip">${cs.length}개</span>
      <span class="note">마감한 달과 그 앞 날짜는 고칠 수 없습니다.</span></div>
    <div class="cb">${cs.length ? table(cs, cols, CSORT, { redraw: app.redraw })
      : html`<div class="empty">마감한 달이 없습니다. 월별 보고에서 <b>이 달 마감</b>을 누르면 여기에 보입니다.</div>`}</div></div>`;
}

const SEEN = newSeen();
/** 일일보고 설정 본문(머리 포함) */
export function setupMain(app: App): TemplateResult {
  const s = ST.data && ST.ws === app.ws ? ST.data : null, back = cameBack(SEEN);
  if (!s && !ST.err) void loadSetup(app);
  else if (s && back) void refreshSetup(app);
  const hd = head({
    title: "일일보고 설정", save: saveState(ST.sv, { retry: setupRetry, detail: ST.svMsg }),
    primary: html`<button class="btn pri" ?disabled=${!s} @click=${() => baseDialog(app)}>${s && !s.baselines.length ? "시작 기준값 넣기" : "+ 학생수 보정"}</button>`,
    actions: html`<button class="btn" @click=${() => openLog({ setup: true })}>바뀐 내역</button>`,
  });
  if (ST.err && !s) return withHead(hd, html`<div class="content"><div class="card"><div class="empty" role="alert">${ST.err}
    <div style="margin-top:10px"><button class="btn" @click=${() => { ST.err = ""; void loadSetup(app); }}>다시 불러오기</button></div></div></div></div>`);
  if (!s) return withHead(hd, html`<div class="loading">불러오는 중…</div>`);
  keepCursor();
  return withHead(hd, html`<div class="content daily">${baseCard(app, s)}${helpCard(app, s)}${closedCard(app, s)}</div>`);
}
