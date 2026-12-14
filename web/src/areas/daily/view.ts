// 일일보고(위 메뉴, 영역 daily — 작업공간 B 운영실): 왼쪽 화면 목록 · 조건 줄(날짜) · 본문.
// 이 조각(D-3)은 화면 하나 `일별 보고`. 주별·월별 보고(D-4)와 설정(D-5)은 그 조각이 왼쪽 목록에 자기 줄을 더한다(아직 없는 줄을 미리 두지 않음).
// 주소: #/<작업공간>/daily/day?d=2026-12-10 — 날짜는 주소에 남아 새로 열어도 그대로. 날짜가 없으면 오늘(한국 시각).
// 권한: 열람 = 보기만(칸·단추 잠김, 까닭이 보임) · 입력 = 줄·비용·가등록 · 관리 = 그 위에 마감된 달의 '마감 풀기'(풀면 고칠 수 있음).
// 서버: areas/daily/view.ts dailyDay(하루 보고·줄·비용·등록 대기) · dailyLog(바뀐 내역) · entries/expenses/pre(저장).
import { html, nothing, type TemplateResult } from "lit-html";
import "./daily.css";
import { api } from "../../shared/core/api";
import { href, markQ, qChanged, withQ } from "../../shared/core/route";
import { openHistoryDrawer, type HistoryRow } from "../../shared/ui/history_drawer";
import { ask, mdw, ymd } from "../../shared/ui/ui";
import type { App, View } from "../../shell/app";
import { can } from "../../shell/app";
import { cf, condBar, head, screenNav } from "../../shell/layout";
import { unknownScreen } from "../../shell/denied";
import { countCard, deletedCard, helpDialog, parsePaste, pasteDialog, pendingCard, saveCountImage } from "./cards";
import { addEntryRow, addExpenseRow, entryGrid, expenseGrid } from "./rows";
import { openMonth, queueSize, resetSaveView, saveView, unsavedHere } from "./save";
import { addDays, D, isDay, loadDay, todayKst, waitingE, waitingX } from "./state";

export const DAILY_SCREENS = [{ key: "day", label: "일별 보고", icon: "doc" }] as const;
const AREA = "daily";

export function dailyView(app: App): View {
  const want = app.route.parts[0] ?? "";
  const nav = screenNav([{ items: DAILY_SCREENS.map((s) => ({ href: withQ(href(app.ws, "daily", s.key), D.day ? { d: D.day } : {}), label: s.label, icon: s.icon, on: s.key === (want || "day") })) }], { label: "일일보고 화면" });
  const missing = unknownScreen("일일보고", want, DAILY_SCREENS.map((s) => s.key), { href: href(app.ws, "daily"), label: "‘일별 보고’ 화면으로 가기" });
  if (missing) return { side: nav, main: missing };
  // 날짜: 주소(?d=)가 바뀌었을 때만 읽는다(화면 안에서 바꾼 날짜를 옛 주소로 되돌리지 않게)
  if (qChanged("daily", app.route.q) || D.ws !== app.ws || !D.day) {
    const q = app.route.q.d;
    const day = isDay(q) ? q : D.ws === app.ws && D.day ? D.day : todayKst();
    if (day !== D.day || D.ws !== app.ws || !D.data) { resetSaveView(); void loadDay(app, day); }
  }
  if (D.day) markQ("daily", { d: D.day });
  return { side: nav, main: dayMain(app) };
}

/** 날짜를 옮긴다(주소에 남김). 이 날 아직 저장되지 않은 줄이 있으면 먼저 묻는다(취소하면 그대로).
 *  옮겨도 그 줄은 버리지 않는다 — 그 날로 돌아오면 그대로 보이고, 끊겨 보관 중인 줄은 연결되면 들어간다 */
async function goDay(app: App, day: string, el?: HTMLInputElement): Promise<void> {
  if (!isDay(day) || day === D.day) { if (el) el.value = D.day; return; }
  const n = unsavedHere();
  if (n && !(await ask("저장 안 된 줄", `이 날에 아직 저장되지 않은 줄이 ${n}개 있습니다(칸이 비었거나 연결이 끊김). 날짜를 옮겨도 그 줄은 화면에 남아 이 날로 돌아오면 이어서 고칠 수 있지만, 저장되기 전까지는 학생수에 들어가지 않습니다. 날짜를 옮길까요?`, "옮기기"))) {
    if (el) el.value = D.day;
    return;
  }
  resetSaveView();
  markQ("daily", { d: day });
  void loadDay(app, day);
  app.redraw();
}

function cond(app: App): TemplateResult {
  const day = D.day, today = D.data?.today ?? todayKst();
  return condBar(app, { summary: ymd(day), body: html`${cf(html`<span class="daily-date">
    <button class="btn sm" aria-label="앞 날" title="앞 날" @click=${() => void goDay(app, addDays(day, -1))}>◀</button>
    <input class="sel" type="date" aria-label="날짜" .value=${day} max=${today} @change=${(e: Event) => { const el = e.target as HTMLInputElement; void goDay(app, el.value, el); }}>
    <span class="daily-wd" aria-hidden="true">(${ymd(day).slice(-2, -1)})</span>
    <button class="btn sm" aria-label="다음 날" title=${day >= today ? "오늘보다 뒤 날에는 넣을 수 없습니다" : "다음 날"} ?disabled=${day >= today} @click=${() => void goDay(app, addDays(day, 1))}>▶</button>
    <button class="btn sm" ?disabled=${day === today} @click=${() => void goDay(app, today)}>오늘</button></span>`, "날짜")}` });
}

function openLog(): void {
  const day = D.day;
  let before: number | null = null;
  openHistoryDrawer({
    title: "바뀐 내역", subtitle: `일별 보고 · ${ymd(day)}`, empty: "이 날 바뀐 내역이 아직 없습니다.",
    load: async ({ more }) => {
      if (!more) before = null;
      const r = await api<{ rows: { id: number; at: string; by_name: string; kind_ko: string; target_ko: string; field_ko: string; label: string; before: unknown; after: unknown; before_ko: string | null; after_ko: string | null }[]; next: number | null }>(
        "dailyLog", { day, ...(before ? { before } : {}), limit: 50 });
      before = r.next;
      const show = (v: unknown, ko: string | null) => ko ?? (v == null || v === "" ? "빈칸" : typeof v === "object" ? "" : typeof v === "boolean" ? (v ? "예" : "아니오") : String(v));
      const rows: HistoryRow[] = r.rows.map((l) => ({
        id: l.id, at: l.at, who: l.by_name || "-", action: l.kind_ko, target: [l.target_ko, l.label].filter(Boolean).join(" · "), field: l.field_ko,
        diff: l.field_ko ? `${show(l.before, l.before_ko)} → ${show(l.after, l.after_ko)}` : "", undoable: false,
      }));
      return { rows, more: r.next != null };
    },
    note: "지운 줄은 화면 아래 ‘삭제한 줄’에서 되살립니다.",
  });
}

/** 칸이 잠긴 까닭(열람 · 마감된 달 · 앞날) — 보이는 한 줄 */
function lockWhy(app: App): string {
  const d = D.data!;
  if (!can(app, AREA, "editor")) return "보기만 할 수 있는 권한(열람)입니다. 줄을 넣거나 고치려면 원장님께 입력 권한을 요청하세요.";
  if (d.closed) return d.can.admin ? "마감된 달이라 고칠 수 없습니다. 고치려면 머리의 ‘마감 풀기’를 먼저 누르세요." : "마감된 달이라 고칠 수 없습니다. 고쳐야 하면 원장님께 마감 풀기를 요청하세요.";
  if (d.can.future) return "오늘보다 뒤 날에는 넣을 수 없습니다. ‘오늘’을 누르세요.";
  return "";
}

function dayMain(app: App): TemplateResult {
  const d = D.data && D.data.day === D.day ? D.data : null;
  const ed = !!d?.can.edit;
  const pasteFromGrid = (e: ClipboardEvent) => {
    const t = e.clipboardData?.getData("text/plain") ?? "";
    if (!ed || !/[\t\n]/.test(t.trim())) return; // 한 칸 붙여넣기는 그 칸에 그대로
    e.preventDefault();
    if (parsePaste(t).length) pasteDialog(app, t);
  };
  const hd = head({
    title: "일별 보고", cond: cond(app), save: saveView(app),
    chips: d?.closed ? html`<span class="chip warn" data-testid="daily-closed">마감된 달</span>` : undefined,
    primary: ed ? html`<button class="btn pri" @click=${() => addEntryRow(app)}>+ 1줄</button>` : undefined,
    actions: html`${d?.closed && d.can.admin ? html`<button class="btn" @click=${() => void openMonth(app)}>마감 풀기</button>` : nothing}
      ${ed ? html`<button class="btn" @click=${() => pasteDialog(app)}>엑셀에서 붙여넣기</button>` : nothing}
      <button class="btn" ?disabled=${!d} @click=${() => void saveCountImage()}>이미지로 저장</button>
      <button class="btn" @click=${openLog}>바뀐 내역</button><button class="btn" @click=${helpDialog}>사용법 안내</button>`,
  });
  if (D.err && !d) return html`${hd}<div class="content"><div class="card"><div class="empty" role="alert">${D.err}
    <div style="margin-top:10px"><button class="btn" @click=${() => void loadDay(app)}>다시 불러오기</button></div></div></div></div>`;
  if (!d) return html`${hd}<div class="loading">불러오는 중…</div>`;
  const why = lockWhy(app);
  const held = queueSize();
  const other = [...new Set([...D.rows.filter(waitingE), ...D.exps.filter(waitingX)].map((r) => r.day).filter((x) => x !== D.day))].sort();
  return html`${hd}<div class="content daily" @paste=${pasteFromGrid}>
    ${why ? html`<div class="daily-lock" role="note" data-testid="daily-lock">${why}</div>` : nothing}
    ${held ? html`<div class="daily-lock bad" role="alert">저장하지 못한 줄 ${held}개를 이 화면에 보관하고 있습니다. 연결되면 저절로 다시 보냅니다(머리의 ‘저장 안 됨’을 누르면 바로 보냄).</div>` : nothing}
    ${other.length ? html`<div class="daily-lock bad" role="note" data-testid="daily-wait-other">다른 날에 칸이 비어 아직 저장하지 않은 줄이 있습니다:
      ${other.map((x) => html`<button class="btn sm" @click=${() => void goDay(app, x)}>${mdw(x)}</button> `)}</div>` : nothing}
    ${countCard(d)}
    <div class="card"><div class="ch"><h3>그날 줄</h3><span class="chip">${D.rows.filter((r) => r.day === D.day).length}줄</span>
      <span class="note">구분이 진단이면 유형은 없음 · 금액은 진단비(기본 ${d.settings.diag_fee.toLocaleString()}원) · 가등록은 금액 없음 · 그 밖은 수강료</span></div>
      <div class="cb flush">${entryGrid(app, ed)}</div></div>
    <div class="card"><div class="ch"><h3>비용 지출</h3>${ed ? html`<button class="btn sm" @click=${() => addExpenseRow(app)}>+ 1줄</button>` : nothing}</div>
      <div class="cb flush">${expenseGrid(app, ed)}</div></div>
    ${pendingCard(app, d, ed)}
    ${deletedCard(app, d, ed)}
  </div>`;
}
