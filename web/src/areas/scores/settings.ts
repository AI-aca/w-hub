// 모의고사 › 모의고사 설정(입력 권한, Q-03. 원본 L1091~L1206): 기본 정보·시행일(Q-08)·환산 비율·'모의 종합 반영 안 함'(Q-09)·
// 영역 이름·문항(번호·영역·배점)·학교별 합격 커트라인 줄. 실전특강 회차 연결(Q-01)·커트라인 그룹 번호(Q-10)는 없앴다. 실전특강 시험 = 모의고사(총괄 결정 12-19) — 실전특강이 학기에 이어 읽는다.
// 칸마다 자동 저장(setup_save.ts — 성적 입력과 같은 장치, 통째 저장 단추 없음). 배점을 줄여 넣은 점수가 넘치면 목록을 보이고 만점으로 맞출지 묻는다(원본과 같음 — 묻지 않고 깎지는 않는다).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { api } from "../../shared/core/api";
import { badRatios, fmax, parseRatio } from "../../shared/core/mock_calc";
import { cutLimit, dupCuts, dupNos, overCuts, type SetBad } from "../../shared/core/mock_dup";
import { FULL } from "../../shared/core/mock_full";
import { noneText, tell } from "../../shared/core/mock_tell";
import { dayOut } from "../../shared/core/mock_year";
import { go, href, onlyHere } from "../../shared/core/route";
import { gridMove } from "../../shared/ui/grid";
import { grow } from "../../shared/ui/textbox";
import { qtip } from "../../shared/ui/qtip";
import { ask, errMsg, personName, toast } from "../../shared/ui/ui";
import { type App, can } from "../../shell/app";
import { badNum } from "../../shared/ui/numguard";
import { leftPick, seePick, seenPick } from "../../shared/ui/pick_seen";
import { addItems, carryCut, carryCutLeave, commitCutoff, cur, delCutoff, delItem, heldInv, type Kind, moveRow, type NewCut, pasteSetup, saveSetup, SD, SET_DEL, SK, sKey, SSAVING } from "./setup_save";
import { labelOfCell, txt } from "./setup_value";
import { DEL_MOVED, loadList, M, savedFirst, scoredNow, type Sheet, type Subj, SUBJ_KO } from "./state";
import { yearText } from "./year_text";

/** 아직 서버에 없는 커트라인 새 줄(이름을 넣으면 만든다) */
const NEW: NewCut[] = [];
let nk = 0, newFor = 0; // newFor = NEW 가 속한 시험(시험을 바꾸면 비움)

/** 자동 저장 칸 하나(input). type 은 text·number·date */
function cell(app: App, kind: Kind, row: number, field: string, label: string, o: { type?: string; gr?: number; gc?: number; cls?: string; ph?: string } = {}): TemplateResult {
  const key = sKey(kind, row, field), saved = SK.raw(key, txt(cur(kind, row, field))), v = SD.value(key, saved);
  const day = o.type === "date"; // 날짜 칸은 max 가 없으면 연도를 여섯 자리까지 받아 20261212 를 이어 치면 '202612-12-' 로 남고 저장되지 않는다 → 네 자리로. 덜 채운 날짜는 떠날 때 알린다
  const cut = kind === "cutoff"; // 커트라인은 새 줄에서 커서가 옮겨 온 칸일 수 있다(carryCut)
  return html`<input data-f=${field} class=${o.cls ?? "sel"} type=${o.type ?? "text"} aria-label=${label} aria-invalid=${heldInv(key)} placeholder=${o.ph ?? nothing} max=${day ? "9999-12-31" : nothing}
    data-gr=${o.gr ?? nothing} data-gc=${o.gc ?? nothing} .value=${live(v)} @input=${(e: Event) => { SD.input(key)(e); if (cut && !badNum(e)) carryCut(app, row, field, (e.target as HTMLInputElement).value, label); }}
    @blur=${(e: Event) => { if (day && badNum(e)) toast(`${label}: 날짜가 덜 채워져 저장하지 않았습니다. 연 · 월 · 일을 모두 넣어 주세요.`, "bad"); SD.blur(key, saved)(); if (cut) carryCutLeave(row, field); }}
    @keydown=${o.gr != null ? (e: KeyboardEvent) => gridMove(e, o.gr!, o.gc!) : nothing}
    @change=${(e: Event) => void saveSetup(app, kind, row, field, (e.target as HTMLInputElement).value, label)}>`;
}
/** 위로 · 아래로: 줄을 번호로 그리므로(치던 칸이 옆 줄 것이 되지 않게) 옮겨 간 줄에 있던 커서는 브라우저가 놓는다 → 그 칸 · 그 단추로 돌려준다 */
async function move(...a: Parameters<typeof moveRow>): Promise<void> {
  let at = document.activeElement; const see = (e: FocusEvent) => { at = e.target as Element; };
  document.addEventListener("focusin", see);
  try { await moveRow(...a); } finally { document.removeEventListener("focusin", see); }
  if (at instanceof HTMLElement && at.isConnected && document.activeElement === document.body) at.focus();
}
const tdCls = (kind: Kind, row: number, field: string) => `inp${SSAVING.has(sKey(kind, row, field)) ? " saving" : ""}`;

/** 막지 않고 알리기만 하는 줄(없으면 그리지 않음) */
const warnBox = (id: string, l: string[]) => (l.some(Boolean) ? html`<div class="callout al-in" role="status" data-testid=${id}><span>${yearText(l.filter(Boolean).join(". "))}</span></div>` : nothing);
/** 전에 저장된 시험에 같은 문항번호 · 같은 이름 커트라인 · 만점보다 큰 커트라인이 있으면 알린다(새로 저장하는 것은 서버가 막음 — mock_dup.ts) */
const badBox = (id: string, l: SetBad[]) => warnBox(id, l.length ? [...l.map((x) => x.text), "고쳐 주세요"] : []);

function basic(app: App, s: Sheet): TemplateResult {
  const e = s.exam, f = (field: string, type = "text") => html`<label>${labelOfCell("exam", field)}${cell(app, "exam", e.id, field, labelOfCell("exam", field), { type })}${SK.why(sKey("exam", e.id, field))}</label>`;
  const t = tell(s.items, e.areas, e.conv), mt = t.max.math, st = t.max.sci, full = t.full ?? FULL, none = noneText(t.none); // 점수에 드는 문항만(영역이 빈 문항은 결과 · 실전특강에서도 빠진다)
  const ok = !badRatios(e.conv).length, km = ok ? parseRatio(e.conv.math) : NaN, ks = ok ? parseRatio(e.conv.sci) : NaN, mk = sKey("exam", e.id, "memo"), was = SK.raw(mk, e.memo ?? ""), memo = SD.value(mk, was);
  return html`<div class="mk-cols">
    <div class="card"><div class="ch"><h3>기본 정보</h3></div><div class="cb frm">
      ${f("school_year", "number")}${f("round", "number")}${f("title")}${f("date", "date")}${warnBox("year-out", [dayOut(e.school_year, e.date)])}${f("conv.math")}${f("conv.sci")}
      <label>메모${SK.why(mk)}<textarea ${grow()} class="cellta" aria-label="메모" aria-invalid=${heldInv(mk)} .value=${live(memo)} @input=${SD.input(mk)} @blur=${SD.blur(mk, was)}
        @change=${(ev: Event) => void saveSetup(app, "exam", e.id, "memo", (ev.target as HTMLTextAreaElement).value, "메모")}></textarea></label>
      <div class="note">성적표 제목: [ ${e.school_year}학년도 영재학교 대비 ] ${e.title} [${e.round}차] 결과표</div>
      <div class="note">환산 만점: 수학 ${fmax(mt * km)} + 과학 ${fmax(st * ks)} = <b>${fmax(mt * km + st * ks)}</b>${mt + st ? nothing : html` <span class="chip warn">배점 없음</span>`}</div>
      ${none ? html`<div class="callout al-in" role="status" data-testid="area-none">${none}</div>` : nothing}
      ${full === FULL ? nothing : html`<div class="callout al-in" role="status" data-testid="full-odd"><span>이 시험의 환산 만점은 <b>${full}점</b>입니다. 보통은 ${FULL}점입니다(처음 값 수학 100 × 1.2 + 과학 120 × 2/3). 배점과 위의 환산 비율이 맞는지 확인하세요. 커트라인을 이미 넣은 시험은 비율을 고치면 환산 점수만 바뀌어 커트라인과 눈금이 어긋날 수 있습니다.</span></div>`}
    </div></div>
    <div class="card"><div class="ch"><h3>모의 종합 반영</h3></div><div class="cb frm">
      <label class="mk-chk"><input type="checkbox" aria-invalid=${heldInv(sKey("exam", e.id, "in_mock_total"))} .checked=${live(e.in_mock_total)}
        @change=${(ev: Event) => void saveSetup(app, "exam", e.id, "in_mock_total", (ev.target as HTMLInputElement).checked ? "1" : "0", "모의 종합 반영")}> 모의 종합에 반영(형성평가 등은 끄세요)</label>
      <div class="note">끄면 실전특강 평가에도 들어가지 않습니다. 학생 리포트에는 [리포트 만들기]에서 직접 고르면 넣을 수 있습니다.</div>
      <div class="note">점수·커트라인은 모의고사에서만 넣습니다 ${qtip("모의고사 점수·커트라인은 여기(모의고사)에서만 넣습니다. 실전특강은 그 학기 기간에 봤고 과정 학생의 점수가 있는 시험을 평가·학생 리포트에서 읽기만 합니다. 커트라인 줄은 학교마다 이름에 그 학교가 든 줄 하나를 읽으니, 한 학교를 두 줄에 넣지 마세요.")}</div>
      <h3 class="mk-sub">영역 이름 ${qtip("쉼표로 구분, 과목마다 10개까지(순서대로 성적표에 표시). 같은 자리의 이름을 바꾸면 그 영역 문항도 함께 바뀝니다.")}</h3>
      ${f("areas.math")}${f("areas.sci")}
    </div></div>
  </div>`;
}

function itemTable(app: App, s: Sheet, sb: Subj): TemplateResult {
  const its = s.items[sb], areas = s.exam.areas[sb], base = sb === "math" ? 0 : 20;
  const total = tell(s.items, s.exam.areas, s.exam.conv).max[sb];
  const area = (id: number, was: string, i: number) => {
    const k = sKey("item", id, "area"), x = SD.value(k, was); // 저장되는 동안 · 못 보낸 동안에도 고른 값이 보이게. 고치기 전 값은 칸을 펼칠 때 보던 값(pick_seen) — 펼쳐 둔 사이 다른 분이 바꾼 영역을 묻지 않고 덮지 않게
    const label = `${SUBJ_KO[sb]} ${its[i].no}번 영역`;
    return html`<select class="sel" aria-label=${label} aria-invalid=${heldInv(k)} data-gr=${i} data-gc=${base + 1} @mousedown=${(e: Event) => seePick(e, k, x, 0)} @blur=${leftPick}
      @keydown=${(e: KeyboardEvent) => { seePick(e, k, x, 0); gridMove(e, i, base + 1); }}
      @input=${(e: Event) => { const o = seenPick(k); if (o && SD.from(k) === undefined) SD.value(k, o.val); SD.input(k)(e); }} @change=${(e: Event) => void saveSetup(app, "item", id, "area", (e.target as HTMLSelectElement).value, label)}>
      <option value="" .selected=${live(!x)}>-</option>${areas.map((a) => html`<option .selected=${live(a === x)}>${a}</option>`)}${x && !areas.includes(x) ? html`<option .selected=${live(true)}>${x}</option>` : nothing}</select>`;
  };
  return html`<div class="card"><div class="ch"><h3>${SUBJ_KO[sb]} 문항</h3><span class="note">${its.length}문항 · 만점 ${fmax(total)}</span><div class="sp"></div>
      <button class="btn sm" @click=${() => void addItems(app, sb, 1)}>+ 문항</button><button class="btn sm" @click=${() => void addItems(app, sb, 10)}>+ 10문항</button></div>
    <div class="cb"><div class="gridwrap tbox mk-setbox"><table class="g mk-items" aria-label=${`${SUBJ_KO[sb]} 문항`}>
      <thead><tr><th>번호</th><th>영역</th><th>배점</th><th class="mk-act">올리기</th><th class="mk-act">내리기</th><th class="mk-act">삭제</th></tr></thead><tbody>
      ${repeat(its, (x) => x.id, (x, i) => { const id = x.id!; const rl = `${SUBJ_KO[sb]} ${x.no}번`; return html`<tr>
        <td class=${tdCls("item", id, "no")} @paste=${(e: ClipboardEvent) => void pasteSetup(app, "item", sb, i, 0, e)}>${cell(app, "item", id, "no", `${SUBJ_KO[sb]} ${i + 1}번째 문항번호`, { gr: i, gc: base, cls: "" })}</td>
        <td class=${tdCls("item", id, "area")}>${area(id, x.area, i)}</td>
        <td class=${tdCls("item", id, "max")} @paste=${(e: ClipboardEvent) => void pasteSetup(app, "item", sb, i, 2, e)}>${cell(app, "item", id, "max", `${rl} 배점`, { type: "number", gr: i, gc: base + 2, cls: "" })}</td>
        <td class="mk-act"><button class="btn sm" aria-label=${`${rl} 위로`} ?disabled=${i === 0} @click=${() => void move(app, "item", id, "up", its[i - 1].id!)}>위로</button></td><td class="mk-act"><button class="btn sm" aria-label=${`${rl} 아래로`} ?disabled=${i === its.length - 1} @click=${() => void move(app, "item", id, "down", its[i + 1].id!)}>아래로</button></td><td class="mk-act"><button class="btn sm bad" ?disabled=${SET_DEL.busy} aria-label=${`${rl} 문항 삭제`} @click=${() => void delItem(app, x, sb)}>삭제</button></td></tr>`; })}
    </tbody></table></div>${badBox(`dup-${sb}`, dupNos(its, SUBJ_KO[sb]))}${its.length ? html`<div class="note" style="margin-top:6px">엑셀에서 번호·영역·배점을 복사해 번호 칸에 붙여넣으면 한 번에 들어갑니다(넘친 줄은 새 문항으로).</div>` : html`<div class="empty">문항이 없습니다. [+ 문항]·[+ 10문항]으로 문항을 추가하세요.</div>`}</div></div>`;
}

function cutTable(app: App, s: Sheet): TemplateResult {
  const cs = s.cutoffs, full = cs.length + NEW.length >= 20;
  const make = (n: NewCut) => commitCutoff(app, n, () => { const i = NEW.indexOf(n); if (i >= 0) NEW.splice(i, 1); });
  return html`<div class="card" style="margin-top:12px"><div class="ch"><h3>학교별 합격 커트라인(환산 점수)</h3><span class="note">최대 20줄</span><div class="sp"></div>
      <button class="btn sm" ?disabled=${full} @click=${() => { NEW.push({ k: ++nk, name: "", math: "", sci: "" }); app.redraw(); }}>+ 커트라인</button></div>
    <div class="cb"><div class="gridwrap tbox mk-setbox"><table class="g mk-cut" aria-label="합격 커트라인">
      <thead><tr><th>구분(학교)</th><th>수학 환산</th><th>과학 환산</th><th>환산 총점</th><th class="mk-act">올리기</th><th class="mk-act">내리기</th><th class="mk-act">삭제</th></tr></thead><tbody>
      ${repeat(cs, (c) => c.id, (c, i) => { const id = c.id!; const rl = `커트라인 ${i + 1}`; return html`<tr data-cut=${id}>
        <td class=${tdCls("cutoff", id, "name")} @paste=${(e: ClipboardEvent) => void pasteSetup(app, "cutoff", "math", i, 0, e)}>${cell(app, "cutoff", id, "name", `${rl} 이름`, { gr: 1000 + i, gc: 40, cls: "" })}</td>
        <td class=${tdCls("cutoff", id, "math")} @paste=${(e: ClipboardEvent) => void pasteSetup(app, "cutoff", "math", i, 1, e)}>${cell(app, "cutoff", id, "math", `${rl} 수학`, { type: "number", gr: 1000 + i, gc: 41, cls: "" })}</td>
        <td class=${tdCls("cutoff", id, "sci")} @paste=${(e: ClipboardEvent) => void pasteSetup(app, "cutoff", "math", i, 2, e)}>${cell(app, "cutoff", id, "sci", `${rl} 과학`, { type: "number", gr: 1000 + i, gc: 42, cls: "" })}</td>
        <td class="num">${c.math == null && c.sci == null ? "-" : fmax((c.math ?? 0) + (c.sci ?? 0))}</td>
        <td class="mk-act"><button class="btn sm" aria-label=${`${rl} 위로`} ?disabled=${i === 0} @click=${() => void move(app, "cutoff", id, "up", cs[i - 1].id!)}>위로</button></td><td class="mk-act"><button class="btn sm" aria-label=${`${rl} 아래로`} ?disabled=${i === cs.length - 1} @click=${() => void move(app, "cutoff", id, "down", cs[i + 1].id!)}>아래로</button></td><td class="mk-act"><button class="btn sm bad" ?disabled=${SET_DEL.busy} aria-label=${`${rl} 삭제`} @click=${() => void delCutoff(app, c)}>삭제</button></td></tr>
        ${SK.get(sKey("cutoff", id, "name")) ? html`<tr class="row-note bad"><td colspan="7">${SK.why(sKey("cutoff", id, "name"))}</td></tr>` : nothing}`; })}
      ${repeat(NEW, (n) => n.k, (n) => { const rl = `새 커트라인 줄`; const inp = (k: "name" | "math" | "sci", lab: string, type = "text") => html`<input data-f=${k} type=${type} aria-label=${`${rl} ${lab}`} placeholder=${k === "name" ? "학교 이름" : ""} .value=${live(n[k])}
          @input=${(e: Event) => { n[k] = (e.target as HTMLInputElement).value; }} @change=${() => void make(n)}>`;
        return html`<tr class="mk-new" data-newcut=${n.k}><td class="inp">${inp("name", "이름")}</td><td class="inp">${inp("math", "수학", "number")}</td><td class="inp">${inp("sci", "과학", "number")}</td><td class="note">${n.busy ? "저장 중…" : "이름을 넣으면 저장"}</td><td class="mk-act">-</td><td class="mk-act">-</td>
          <td class="mk-act"><button class="btn sm bad" ?disabled=${!!n.busy} @click=${() => { NEW.splice(NEW.indexOf(n), 1); app.redraw(); }}>빼기</button></td></tr>`; })}
    </tbody></table></div>${badBox("bad-cut", [...dupCuts(cs), ...overCuts(cs, cutLimit(s.items, s.exam.areas, s.exam.conv))])}${cs.length || NEW.length ? nothing : html`<div class="empty">커트라인 줄이 없습니다. [+ 커트라인]을 누르고 학교 이름을 넣으세요.</div>`}</div></div>`;
}

export function settingsMain(app: App, s: Sheet): TemplateResult {
  const e = s.exam;
  if (newFor !== e.id) { NEW.length = 0; newFor = e.id; }
  return html`<div class="content mk-set">
    <div class="pickbar"><span class="note">칸을 고치고 다른 칸으로 옮기면 바로 저장됩니다. 마지막으로 고친 사람: ${personName(e.updated_by, e.updated_by_name, app.me.user) || "-"}</span></div>
    ${basic(app, s)}
    <div class="mk-cols" style="margin-top:12px">${itemTable(app, s, "math")}${itemTable(app, s, "sci")}</div>
    ${cutTable(app, s)}
    <p class="note" style="margin-top:12px">다음 할 일: 문항·배점을 다 넣었으면 <a href=${href(app.ws, "mock", String(e.id), "input")}>성적 입력</a>에서 [+ 학생 넣기]로 응시 학생을 넣고 점수를 넣습니다.</p>
    <!-- [시험 삭제]는 내신 문항 입력과 같은 자리 — 본문 맨 아래 오른쪽(항목 117 총괄 판정 msg_d25bb3d6a1a7). 삭제는 관리 권한만(서버 mockDelete · 시험 목록과 같게) -->
    ${!can(app, "scores_mock", "admin") ? nothing : html`<div class="mk-danger"><button class="btn bad" ?disabled=${SET_DEL.busy} @click=${async () => {
      if (SET_DEL.busy) return;
      const was = await savedFirst(s.exam.id).catch((err) => { toast(errMsg(err), "bad"); return null; });
      if (!was) return; // 방금 고친 칸이 저장된 뒤의 판으로 묻는다(앞 판을 보내면 내가 고친 것을 '다른 분이 고쳐 삭제하지 않았습니다'라고 말한다)
      const e = M.id === s.exam.id && M.sheet ? M.sheet.exam : s.exam;
      if (SET_DEL.busy || !(await ask("시험 삭제", `${e.school_year}학년도 ${e.round}차 시험(넣은 점수 ${was.n.toLocaleString()}칸)을 목록에서 삭제합니다. 모든 화면에서 사라지고 실전특강 연결도 풀립니다. 응시자·점수 기록은 남지만, 화면에서 되살리는 기능은 없습니다. 삭제할까요?`, "삭제"))) return;
      const here = onlyHere();
      await SET_DEL.run(() => app.redraw(), async () => {
        try {
          if ((await scoredNow(e.id)).sig !== was.sig) { toast(DEL_MOVED, "bad"); return; } // 묻는 사이 다른 분이 점수를 넣음
          await api("mockDelete", { id: e.id, ver: e.ver, scores: was.n }); toast("시험을 삭제했습니다.", "ok"); SK.forget(`${e.id}:`);
          M.list = M.list?.filter((x) => x.id !== e.id) ?? null;
          if (M.id === e.id) { M.id = 0; M.sheet = null; } // 그사이 다른 시험을 열었으면 그 화면은 그대로
          here(() => go(app.ws, "mock")); // 다른 화면으로 갔으면 끌고 가지 않는다(틀109)
          await loadList(app);
        } catch (err) { toast(errMsg(err), "bad"); }
      });
    }}>시험 삭제</button></div>`}
  </div>`;
}
