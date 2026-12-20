// 일일보고 › 카드: 학생수(보고 표 세 덩어리 — 일별·주별·월별이 같이 씀) · 등록 대기(가등록) · 삭제한 줄 · 엑셀에서 붙여넣기 창 · 사용법 · 이미지로 저장.
// 보고 표는 공용 모양 하나(app.css table.t.rep — 머리·칸 모두 가운데 정렬, 화면_기준 4-3)를 쓴다. 숫자는 서버가 준 그대로(화면에서 셈하지 않음).
import { html, nothing, type TemplateResult } from "lit-html";
import { ref } from "lit-html/directives/ref.js";
import { api } from "../../shared/core/api";
import { href, withQ } from "../../shared/core/route";
import { krFontCss } from "../../shared/core/font_kr";
import APP_CSS from "../../shared/styles/app.css?inline";
import DAILY_CSS from "./daily.css?inline";
import { downloadUrl, imageName, pngOf } from "../../shared/ui/image_save";
import { paperSheet } from "../../shared/ui/paper";
import { openPaperOne } from "../../shared/ui/paper_one";
import { grow } from "../../shared/ui/textbox";
import { dt, errMsg, mdw, nw, openDialog, openHelp, savingLeave, toast } from "../../shared/ui/ui";
import { type App, can, wsName } from "../../shell/app";
import { chainWhy, mko, sideOf, unlockMsg } from "./period";
import { closePre, convertPre, onceBusy, restoreEntry, restoreExpense } from "./save";
import { sendKeys } from "../../shared/core/resend";
import { type Counts, COURSE_KO, D, type DayResp, type EntryOut, loadDay, NAV, type Report, type Type, TYPE_KO } from "./state";

const ROWS: [keyof Counts, string][] = [["regular", "정규"], ["special", "특강"], ["separate", "별도"], ["total", "계"]];
const n = (v: number) => v.toLocaleString();

/** 보고 표 한 덩어리(구분 | 값…). cols = [머리 이름, 그 칸의 Counts] */
export function block(title: string, cols: [string, Counts][], label: string): TemplateResult {
  return html`<div class="tbox"><table class="t rep" aria-label=${label}>
    <thead><tr><th colspan=${cols.length + 1}>${title}</th></tr><tr><th>구분</th>${cols.map(([h]) => html`<th>${h}</th>`)}</tr></thead>
    <tbody>${ROWS.map(([k, l]) => html`<tr class=${k === "total" ? "sum" : ""}><td>${l}</td>${cols.map(([, c]) => html`<td>${n(c[k])}</td>`)}</tr>`)}</tbody>
  </table></div>`;
}
/** 학생수 카드에 넘기는 것: 세 덩어리 이름(앞 학생수 · 변화 · 끝 학생수), 기간 이름(이 날·이 주·이 달) */
export interface CountOpt {
  report: Report; needs_start: boolean; start: string | null; labels: [string, string, string]; what: "이 날은" | "이 주는" | "이 달은";
  /** 일별: 그 날(기준값을 맞춘 날이면 칩) · 주·달: 없음(기간 안 기준값 날을 칩으로) */
  day?: string; range?: TemplateResult | string; sum?: boolean;
}
const signed = (v: number) => (v > 0 ? `+${n(v)}` : n(v));
/** 학생수 카드 안쪽(세 덩어리 + 안내). 일별·주별·월별이 같은 부품·같은 말을 쓴다 */
export function countBody(o: CountOpt): TemplateResult {
  const r = o.report, [pl, cl, ul] = o.labels;
  if (o.needs_start) return html`<div class="daily-msg" role="note">시작 기준값이 아직 없습니다. ${NAV.setup ? html`<a href=${NAV.setup} data-testid="daily-go-setup">일일보고 설정</a>` : html`<b>일일보고 설정</b>`}에서 한 번 넣으면 학생수가 나옵니다(관리 권한).</div>`;
  if (!r.cur) return html`<div class="daily-msg" role="note">${dt(`${o.what} 시작 기준값(${o.start})보다 앞이라 학생수가 없습니다. 그 뒤 날짜를 고르세요.`)}</div>`;
  const a = r.adjust, moved = !o.day && a && (a.regular || a.special || a.separate);
  // 앞 학생수가 없으면(시작 기준값 날) 알림은 표 위 한 줄, 두 표가 카드 폭을 나눔(항목 117 총괄 판정 msg_834934aba1dd 2)
  return html`${r.prev ? nothing : html`<div class="daily-msg daily-msg-top">${dt(`${pl} 없음(시작 기준값 ${o.start})`)}</div>`}<div class="daily-rep" data-testid="daily-rep">
    ${r.prev ? block(pl, [["학생수", r.prev]], pl) : nothing}
    ${block(cl, [["신규 및 재등록", r.inc], ["퇴원 및 휴원", r.dec], ["계", r.change]], cl)}
    ${block(ul, [["학생수", r.cur]], ul)}</div>
    ${moved && a ? html`<p class="note daily-why" role="note" style="margin:10px 0 0">학생수 보정으로 생긴 차이(끝 학생수에 들어 있음): 정규 ${signed(a.regular)} · 특강 ${signed(a.special)} · 별도 ${signed(a.separate)} · 계 ${signed(a.total)}</p>` : nothing}`;
}
/** 진단·가등록·비용 한 줄(일별·주별). '이름 숫자단위' 묶음마다 줄을 바꾸지 않는다 — 390 줄 끝에서 '비용 지출' / '0원' 으로 갈리던 것(항목 117 D3). 묶음 사이 ' · ' 에서만 바뀜 */
export const sumLine = (r: Report): TemplateResult => {
  const it = (label: string, v: number, unit: string) => html`<span class="nw">${label} <b>${n(v)}</b>${unit}</span>`;
  return html`<div class="daily-sum" data-testid="daily-sum">${it("진단", r.diag, "건")} · ${it("진단비", r.diagFee, "원")} · ${it("가등록", r.pre, "명")} · ${it("비용 지출", r.expense, "원")}</div>`;
};
/** 카드 '학생수'. 기준값을 맞춘 날이면 칩(일별: 그 날, 주·달: 기간 안의 날들) */
export function countCard(o: CountOpt, id = "daily-count"): TemplateResult {
  const r = o.report;
  const bd = o.day ? (r.baselineDays.includes(o.day) ? [o.day] : []) : r.baselineDays;
  const chip = bd.length ? html`<span class="chip info" title="이 날 끝 학생수를 기준값(시작 기준값 또는 학생수 보정)으로 맞췄습니다">${bd.every((x) => x === o.start) ? "시작 기준값" : "보정"}${o.day ? "" : ` ${bd.map((x) => mdw(x)).join(" · ")}`}</span>` : nothing;
  return html`<div class="card" id=${id}><div class="ch"><h3>학생수</h3>${o.range ? html`<span class="chip">${o.range}</span>` : nothing}${chip}
      <span class="note"><span class="noprint">넣은 줄대로 바로 바뀝니다 · </span>진단·가등록은 학생수에 넣지 않습니다</span></div>
    <div class="cb">${countBody(o)}${o.sum ? sumLine(r) : nothing}</div></div>`;
}
/** 일별 보고의 학생수 카드 */
export const dayCountCard = (d: DayResp): TemplateResult =>
  countCard({ report: d.report, needs_start: d.needs_start, start: d.start, labels: ["전일 학생수", "당일 변화", "당일 학생수"], what: "이 날은", day: d.day, sum: true });

/** 마감을 푼 달을 보는 동안의 한 줄(일별·월별): 고친 뒤 다시 마감하도록(12-15 확인 검수 낮음 3). 다시 마감은 관리자만 */
export function reopenedNote(admin: boolean, close: () => void): TemplateResult {
  return html`<div class="daily-lock" role="note" data-testid="daily-reopened">이 달은 마감이 풀려 있습니다 — ${admin
    ? html`고친 뒤 <button class="btn sm" ?disabled=${onceBusy()} @click=${close}>다시 마감</button>`
    : "고친 뒤 다시 마감합니다(관리 권한)."}</div>`;
}

/** 작업공간에서 마감을 풀어 둔 달(보고 있는 달은 빼고 — 그 달은 reopenedNote): 일별·주별·월별 어느 달을 보든 한 줄로 보인다.
 *  앞 달을 고치려고 뒤 달을 풀면 일은 앞 달 화면에서 하므로, 거기서도 다시 마감할 달이 보이게(#147 두 번째 확인 검수 낮음 1) */
export function reopenedMonthsNote(app: App, months: string[] | undefined, here: string[]): TemplateResult | typeof nothing {
  const left = (months ?? []).filter((m) => !here.includes(m));
  if (!left.length) return nothing;
  return html`<div class="daily-lock" role="note" data-testid="daily-reopened-months">마감이 풀린 달: ${left.map((m, i) => html`${i ? " · " : ""}${nw(mko(m))}
    <a class="btn sm" href=${withQ(href(app.ws, "daily", "month"), { d: m })}>그 달로 가기</a>`)}</div>`;
}

/** 카드 '등록 대기(가등록)': 아직 등록·오지 않음이 아닌 가등록 모두(날짜 상관없이).
 *  '오지 않음'은 숫자·표를 바꾸지 않아 달 마감과 상관없이 늘 된다(입력 권한이면 — 서버 pre.ts). '등록으로 바꾸기'는 지금 보는 날짜에 신규 줄을 만들므로
 *  그 날을 고칠 수 없으면(마감한 달·뒤에 마감한 달·앞날) 꺼 두고 까닭을 카드 위에 보인다 */
export function pendingCard(app: App, d: DayResp, ed: boolean): TemplateResult {
  const rows = d.pending.rows;
  const undo = D.undo;
  const pe = !!d.can.pre;
  const adm = can(app, "daily", "admin"); // 마감을 푸는 곳 한마디는 권한별(period.ts unlockMsg)
  const dayWhy = d.closed ? `지금 보는 날짜(${mdw(d.day)})의 달이 마감돼 있어 등록 줄을 만들 수 없습니다. ${unlockMsg("", adm)}`
    : d.can.future ? "오늘보다 뒤 날에는 등록 줄을 만들 수 없습니다. ‘오늘’을 누르세요."
    : chainWhy(d.later_closed, adm);
  const line = (p: EntryOut) => {
    const early = d.day < p.day;
    const why = dayWhy || (early ? `가등록한 날(${mdw(p.day)})이 지금 보는 날짜보다 뒤라 바꿀 수 없습니다` : "");
    // 한 칸에 단추 한 종류 · 칸 제목 = 하는 일(항목 117 목록 표 규칙) — 두 단추 칸을 학생 바로 뒤에 둬 390 에서도 옆으로 밀지 않고 보임
    return html`<tr>
      <td>${p.student_name}</td>
      ${pe ? html`<td class="act"><button class="btn sm" ?disabled=${!!why || onceBusy()} title=${why} aria-label=${`${p.student_name} 등록으로 바꾸기`} @click=${() => void convertPre(app, p)}>바꾸기</button></td>
        <td class="act"><button class="btn sm" ?disabled=${onceBusy()} aria-label=${`${p.student_name} 오지 않음`} @click=${() => void closePre(app, p)}>오지 않음</button></td>` : nothing}
      <td>${nw(mdw(p.day))}</td><td>${p.course ? COURSE_KO[p.course] : ""}</td><td>${p.school_name}</td><td>${p.grade ? `${p.grade}학년` : ""}</td><td>${p.class_name}</td>
    </tr>`;
  };
  return html`<div class="card"><div class="ch"><h3>등록 대기(가등록)</h3><span class="chip">${rows.length}${d.pending.more ? "+" : ""}명</span>
      <span class="note">${pe ? `‘등록으로 바꾸기’는 지금 보는 날짜(${mdw(d.day)})에 신규 줄을 만듭니다` : "아직 등록하지 않은 가등록 학생"}</span></div>
    <div class="cb">
      ${pe && dayWhy && rows.length ? html`<p class="note daily-why" role="note" data-testid="daily-pre-why">${dt(`‘등록으로 바꾸기’가 꺼져 있습니다. ${dayWhy} ‘오지 않음’은 됩니다.`)}</p>` : nothing}
      ${pe && !dayWhy && ed && rows.some((p) => d.day < p.day) ? html`<p class="note daily-why" role="note">${dt(`‘등록으로 바꾸기’가 꺼진 학생은 가등록한 날이 지금 보는 날짜(${mdw(d.day)})보다 뒤입니다. 가등록한 날이나 그 뒤 날짜로 옮겨 바꾸세요.`)}</p>` : nothing}
      ${undo ? html`<div class="daily-undo" role="status">${undo.msg}<button class="btn sm" ?disabled=${onceBusy()} @click=${() => void undo.run()}>되돌리기</button></div>` : nothing}
      ${rows.length ? html`<div class="tbox"><table class="t daily-pend" aria-label="등록 대기">
        <thead><tr><th>학생</th>${pe ? html`<th>등록으로 바꾸기</th><th>오지 않음</th>` : nothing}<th>가등록한 날</th><th>유형</th><th>학교</th><th>학년</th><th>학급</th></tr></thead>
        <tbody>${rows.map(line)}</tbody></table></div>` : html`<div class="note">등록 대기 중인 가등록 학생이 없습니다.</div>`}
      ${d.pending.more ? html`<div class="note" style="margin-top:8px">먼저 가등록한 500명까지 보입니다.</div>` : nothing}
    </div></div>`;
}

/** 삭제한 줄(이 날) — 되살리기 */
export function deletedCard(app: App, d: DayResp, ed: boolean): TemplateResult | typeof nothing {
  const e = d.deleted_rows, x = d.deleted_expenses;
  const chain = ed ? chainWhy(d.later_closed, can(app, "daily", "admin")) : ""; // 학생수에 드는 줄을 되살리면 뒤에 마감한 달 숫자가 바뀐다
  if (!e.length && !x.length) return nothing;
  return html`<div class="card"><div class="ch"><h3>삭제한 줄</h3><span class="chip">${e.length + x.length}개</span>
      <button class="btn sm" aria-expanded=${D.showDeleted ? "true" : "false"} @click=${() => { D.showDeleted = !D.showDeleted; app.redraw(); }}>${D.showDeleted ? "접기" : "펼치기"}</button></div>
    ${D.showDeleted ? html`<div class="cb"><div class="tbox"><table class="t" aria-label="삭제한 줄">
      <thead><tr><th>무엇</th><th>구분</th><th>학생·내용</th><th>금액</th>${ed ? html`<th></th>` : nothing}</tr></thead>
      <tbody>${e.map((o) => html`<tr><td>그날 줄</td><td>${TYPE_KO[o.type as Type]}</td><td>${o.student_name}</td><td>${o.amount == null ? "" : `${n(o.amount)}원`}</td>
        ${ed ? html`<td><button class="btn sm" ?disabled=${(!!chain && !!sideOf(o.type)) || onceBusy()} title=${chain && sideOf(o.type) ? chain : ""} aria-label=${`${o.student_name} 되살리기`} @click=${() => void restoreEntry(app, o)}>되살리기</button></td>` : nothing}</tr>`)}
      ${x.map((o) => html`<tr><td>비용 지출</td><td>${o.method}</td><td data-wrap>${o.note}</td><td>${n(o.amount)}원</td>
        ${ed ? html`<td><button class="btn sm" ?disabled=${onceBusy()} aria-label=${`비용 ${o.method} 되살리기`} @click=${() => void restoreExpense(app, o)}>되살리기</button></td>` : nothing}</tr>`)}</tbody>
    </table></div></div>` : nothing}</div>`;
}

// ---- 엑셀에서 붙여넣기 ----
const TYPE_IN: Record<string, string> = { 신규: "new", 재등록: "re", 퇴원: "quit", 휴원: "pause", 진단: "diag", 가등록: "pre", "가등록(등록예약)": "pre" };
const COURSE_IN: Record<string, string> = { 정규: "regular", 특강: "special", 별도: "separate" };
/** 붙여 넣은 글(엑셀·시트에서 복사: 칸은 탭, 줄은 줄바꿈) → 서버에 보낼 줄. 칸 차례 = 표와 같음(구분·유형·학생·학교·학년·학급·금액·기록) */
export function parsePaste(text: string): Record<string, unknown>[] {
  return text.replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "").map((l) => {
    const c = l.split("\t").map((s) => s.trim());
    const g = (c[4] ?? "").replace(/학년$/, "");
    return {
      type: TYPE_IN[c[0] ?? ""] ?? c[0] ?? "", course: c[1] ? COURSE_IN[c[1]] ?? c[1] : null, student_name: c[2] ?? "", school_name: c[3] ?? "",
      grade: g === "" ? null : g, class_name: c[5] ?? "", amount: c[6] ? c[6] : null, memo: c[7] ?? "",
    };
  });
}
/** 여러 줄 붙여넣기: 전부 아니면 없음 — 한 줄이라도 틀리면 아무것도 넣지 않고 몇 번째 줄 어느 칸이 왜 틀렸는지 보인다 */
export function pasteDialog(app: App, first = ""): void {
  // 보낸 화면 열쇠: 이 창에서 같은 글을 다시 넣으면(응답을 못 받아 다시 누름) 같은 열쇠라 서버가 두 번 넣지 않는다(항목 128).
  //   글마다 열쇠를 기억한다 — 글을 고쳤다가 처음 글로 되돌려 넣어도 처음 열쇠로 간다(검수 지적 5)
  const st = { text: first, busy: false, errors: [] as { row: number; field_ko: string; error: string }[], keys: sendKeys() };
  const go = async (close: () => void, redraw: () => void) => {
    const rows = parsePaste(st.text);
    if (!rows.length) { toast("붙여 넣은 줄이 없습니다.", "bad"); return; }
    st.busy = true; st.errors = []; redraw();
    try {
      const ck = st.keys.of(st.text);
      const r = await api<{ added: number; errors: typeof st.errors; again?: boolean }>("dailyEntryPaste", { day: D.day, rows, client_key: ck });
      if (r.errors.length) { st.errors = r.errors; st.busy = false; redraw(); return; }
      toast(r.again ? `이 ${r.added}줄은 앞서 이미 넣었습니다(다시 넣지 않았습니다).` : `${r.added}줄을 넣었습니다.`, "ok"); close(); void loadDay(app);
    } catch (e) { toast(errMsg(e), "bad"); st.busy = false; redraw(); }
  };
  const chain = chainWhy(D.data?.later_closed, can(app, "daily", "admin"));
  /** 뒤에 마감한 달이 있는 날: 신규·재등록·퇴원·휴원 줄이 들어 있으면 넣기를 끄고 까닭(서버 chainOpen) */
  const chainBad = () => !!chain && parsePaste(st.text).some((r) => sideOf(String(r.type)) !== "");
  openDialog("엑셀에서 붙여넣기", (close, redraw) => html`<div class="db">
    <p class="note" style="margin:0 0 8px">엑셀·시트에서 줄을 복사해 아래에 붙여 넣으세요. 칸 차례: 구분 · 유형 · 학생 · 학교 · 학년 · 학급 · 금액 · 기록. 한 줄이라도 틀리면 하나도 넣지 않습니다.</p>
    <textarea ${grow()} class="daily-paste" aria-label="붙여 넣을 줄" .value=${st.text} @input=${(e: Event) => { st.text = (e.target as HTMLTextAreaElement).value; st.errors = []; redraw(); }}></textarea>
    <p class="note" style="margin:8px 0 0">${parsePaste(st.text).length}줄 · ${dt(D.day)} 에 넣습니다.</p>
    ${chainBad() ? html`<div class="daily-errs" role="alert" data-testid="daily-paste-chain">${chain} 붙여 넣은 줄에 신규·재등록·퇴원·휴원이 있어 넣을 수 없습니다(진단·가등록 줄만 됩니다).</div>` : nothing}
    ${st.errors.length ? html`<div class="daily-errs" role="alert"><b>넣지 않았습니다. 고칠 곳 ${st.errors.length}개:</b><ul>${st.errors.slice(0, 20).map((x) =>
      html`<li>${x.row}번째 줄${x.field_ko ? ` ${x.field_ko}` : ""}: ${x.error}</li>`)}</ul></div>` : nothing}</div>
    <div class="df"><button class="btn" @click=${close}>취소</button><button class="btn pri" ?disabled=${st.busy || !st.text.trim() || chainBad()} @click=${() => void go(close, redraw)}>넣기</button></div>`, { leave: savingLeave(() => st.busy) });
}

export function helpDialog(): void {
  openHelp("일별 보고 사용법", () => html`<div class="db" style="max-width:720px;line-height:1.7">
    <p style="margin:0 0 8px"><b>하루 한 화면.</b> 위 날짜 칸에서 날을 고르고(◀ ▶ 로 하루씩, ‘오늘’로 오늘), 그날 있었던 일을 ‘그날 줄’에 한 줄씩 넣습니다.</p>
    <ul style="margin:0 0 8px;padding-left:20px">
      <li>‘+ 그날 줄’을 누르고 구분 · 유형 · 학생 · 학교 · 학년 · 학급 · 금액 · 기록을 넣습니다. 칸을 고치면 바로 저장됩니다(머리 오른쪽 ‘저장됨’).</li>
      <li>진단은 유형을 고르지 않고, 금액 칸에 진단비가 미리 들어갑니다(무료면 0). 가등록은 금액이 없습니다. 그 밖은 수강료를 넣습니다.</li>
      <li>학생 칸에 이름을 치면 전에 적은 같은 이름과 학생 명부 후보가 뜹니다. ‘명부’ 후보를 고르면 명부의 학생과 이어집니다.</li>
      <li>학생수 표는 넣은 줄대로 저절로 셉니다. 지난 날을 고치면 그 뒤 날의 학생수도 함께 바뀝니다.</li>
      <li>가등록 학생이 실제로 등록하면 ‘등록 대기’에서 ‘등록으로 바꾸기’를 누릅니다(지금 보는 날짜에 신규 줄이 생김). 오지 않으면 ‘오지 않음’.</li>
      <li>엑셀에서 여러 줄을 복사해 ‘엑셀에서 붙여넣기’로 한 번에 넣을 수 있습니다.</li>
      <li>마감된 달은 고칠 수 없습니다. 관리자가 마감을 풀면 고칠 수 있습니다. 누가 무엇을 바꿨는지는 ‘바뀐 내역’에서 봅니다.</li>
    </ul></div>`);
}

/** 화면 한 부분을 PNG 로 저장(공용 이미지 저장 부품, 흰 배경). 일별 = 학생수 카드, 주별·월별 = 보고 카드 묶음.
 *  그림만 받아 보는 사람도 무슨 보고인지·언제 것인지 알게 맨 위에 제목 줄(head)을 붙인 사본을 화면 밖에 그려 저장한다.
 *  모양은 app.css + daily.css(세 표 나란히 — app.css 만 넣으면 표가 세로로 쌓여 그림 아래가 잘렸다) · 화면에서 누르는 안내(.noprint)는 뺀다(출력물 둘러보기 12-17) */
export async function saveImage(id: string, base: string, headText: string): Promise<void> {
  const el = document.getElementById(id);
  if (!el) return;
  const box = document.createElement("div");
  box.className = "daily daily-img";
  box.style.width = `${el.offsetWidth}px`;
  const h = document.createElement("div");
  h.className = "daily-img-h";
  h.textContent = headText;
  const c = el.cloneNode(true) as HTMLElement;
  c.removeAttribute("id");
  c.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
  box.append(h, c);
  const hold = document.createElement("div"); // 화면 밖 자리(그림에는 box 만 들어간다)
  hold.className = "daily-img-hold";
  hold.append(box);
  document.body.append(hold);
  try {
    const css = APP_CSS + DAILY_CSS + (await krFontCss());
    downloadUrl(await pngOf(box, css, "light"), imageName(base, "light"));
  } catch (e) { toast(errMsg(e), "bad"); } finally { hold.remove(); }
}
export const saveCountImage = (): Promise<void> => saveImage("daily-count", `일별 보고_${D.day}`, `일별 보고 · ${D.day} · 학생수`);

/** 보고 카드를 공용 보기 창(종이 · 인쇄)으로 — 그림 저장(saveImage)은 그대로 두고 나란히(총괄 결정). 종이 안은 화면 카드를 그대로 옮겨 담는다(값·칸이 화면과 같음).
 *  id = 화면 카드(묶음이면 안의 카드 모두, 이어지는 종이 한 장), base = 그림 파일 이름 */
export function openDailyPaper(app: App, o: { title: string; info: string; id: string; base: string }): void {
  const src = document.getElementById(o.id);
  if (!src) return;
  const kids = src.classList.contains("card") ? [src] : [...src.children]; // 카드 하나(일별 학생수)면 그 카드, 묶음(주별·월별)이면 그 안 카드들
  const meta = { ws: app.ws, org: wsName(app), title: o.title, info: o.info };
  // 옮겨 담을 때 id 는 뺀다(화면에 같은 id 가 둘이 되지 않게). 단추·링크(요일로 가기 등)는 종이에서 눌러도 아무 일이 없으므로
  // 묶음 전체를 inert(누를 수도 초점이 갈 수도 없음)로 두고 모양은 글자로(daily.css .daily-paper)
  const fill = (el: Element | undefined) => { if (!el) return; el.replaceChildren(...kids.map((k) => { const c = k.cloneNode(true) as Element; c.removeAttribute("id"); c.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id")); return c; })); };
  // 이어지는 종이 한 장(.paper.flow): 주별·월별은 카드 수·날짜 줄 수가 달라 쪽 높이를 정해 두면 잘린다. 인쇄는 카드 단위로 쪽이 넘어간다(paper.css)
  const pages = () => paperSheet(meta, html`<div class="daily daily-paper" inert ${ref((el) => fill(el))}></div>`, { page: 1, pages: 1, cls: "daily-sheet flow" });
  openPaperOne({ title: o.title, label: o.info, pages, more: () => html`<button class="btn" @click=${() => void saveImage(o.id, o.base, `${o.title} · ${o.info}`)}>이미지로 저장</button>` });
}
