// 모의고사(위 메뉴, 영역 scores_mock): 왼쪽 = 화면 목록 8개, 조건 줄 = 학년도 · 시험(차수), 본문 = 고른 화면(docs/화면_기준.md 1-2·3-0).
// 주소: #/weiz/mock/<시험 id>/<화면>  화면 = input(성적 입력) · total(종합성적) · rank(순위별 정리) · report(성적표) · trend(성적 추이, 학년도 전체) ·
//       manage(시험 목록 — 엑셀 가져오기·내보내기 포함, 가져오기는 관리) · settings(시험 설정, 관리) · log(바뀐 내역 = 옛 '칸 기록', 입력, 목록 맨 끝)
// 고른 시험은 주소의 <시험 id> 로 남는다(화면을 옮겨도 이어짐).
// 옛 주소 #/weiz/scores/… 는 shared/core/route.ts legacyRoute 가 여기로 옮긴다.
// 권한(Q-03): 보기 = 열람, 점수 입력 = 입력, 시험 만들기·설정·삭제·되돌리기 = 관리. 서버가 같은 규칙으로 막는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { go, href } from "../../shared/core/route";
import { errMsg, openDialog, toast, ymd } from "../../shared/ui/ui";
import type { App, View } from "../../shell/app";
import { unknownScreen } from "../../shell/denied";
import { can, wsName } from "../../shell/app";
import { cf, condBar, head, screenNav } from "../../shell/layout";
import { ensureWatch, loadList, loadSheet, M, reset } from "./state";
import { clearQueue, inputMain, mockSave } from "./input";
import { rankMain, totalMain } from "./results";
import { settingsMain } from "./settings";
import { logMain } from "./log";
import { reportMain } from "./report";
import { trendMain } from "./trend";
import { manageMain } from "./manage";
import { helpDialog } from "./help";

const AREA = "scores_mock";
type Need = "viewer" | "editor" | "admin";
// g = 왼쪽 묶음(화면 8개라 7개를 넘어 묶음 제목을 보인다: 성적 / 시험)
const TABS: { key: string; label: string; need: Need; icon: string; g: string }[] = [
  { g: "성적", key: "input", label: "성적 입력", need: "viewer", icon: "pencil" },
  { g: "성적", key: "total", label: "종합성적", need: "viewer", icon: "list" },
  { g: "성적", key: "rank", label: "순위별 정리", need: "viewer", icon: "bars" },
  { g: "성적", key: "report", label: "성적표", need: "viewer", icon: "doc" },
  { g: "성적", key: "trend", label: "성적 추이", need: "viewer", icon: "trend" },
  { g: "시험", key: "manage", label: "시험 목록", need: "viewer", icon: "list" },
  { g: "시험", key: "settings", label: "시험 설정", need: "admin", icon: "sliders" },
];
/** 바뀐 내역(옛 '칸 기록' 탭) — 왼쪽 목록 맨 끝(입력 권한) */
const LOG = { g: "시험", key: "log", label: "바뀐 내역", need: "editor" as Need, icon: "history" };
let relisted = 0;
const thisYear = () => Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));

/** 머리 오른쪽 단추: 사용법(보조) · + 새 시험 만들기(주 단추, 관리). 주 단추는 화면에 하나라(화면_기준 3-3)
 *  새 시험 만들기는 [시험 목록]과 시험이 하나도 없는 학년도 안내에서만 보인다(미리 훑기 ⑦) */
const headBtns = (app: App, make: boolean) => ({
  actions: html`<button class="btn" @click=${helpDialog}>사용법 안내</button>`,
  primary: make && can(app, AREA, "admin") ? html`<button class="btn pri" @click=${() => createDialog(app)}>+ 새 시험 만들기</button>` : undefined,
});

export function mockView(app: App): View {
  if (!can(app, AREA, "viewer")) return { main: html`${head({ title: "모의고사" })}<div class="content"><div class="empty">모의고사를 볼 권한이 없습니다. 원장님께 요청하세요.</div></div>` };
  if (M.ws !== app.ws) { if (M.ws) clearQueue("작업공간을 바꿔"); reset(app.ws); }
  if (!M.list && !M.err) { void loadList(app); return { main: html`<div class="loading">불러오는 중…</div>` }; }
  const list = M.list ?? [];
  const tabs = [...TABS, LOG].filter((t) => can(app, AREA, t.need));
  const [idPart, want] = app.route.parts;
  const id = Number(idPart) || 0;
  const tab = tabs.some((t) => t.key === want) ? want : "input";
  // 화면 목록에 없는 세부 주소는 안내(실전특강·내신·관리와 같은 판정, shell/denied.ts unknownScreen)
  const back = { href: href(app.ws, "mock"), label: "‘성적 입력’ 화면으로 가기" };
  const missing = unknownScreen("모의고사", want, [...TABS, LOG].map((t) => t.key), back)
    ?? (idPart && !/^\d+$/.test(idPart) ? unknownScreen("모의고사", idPart, [], back) : null);
  if (missing) return { side: nav(app, "", id, true), main: missing };
  const ex = list.find((e) => e.id === id);
  if (!M.year) M.year = ex?.school_year ?? Math.max(thisYear(), ...list.map((e) => e.school_year));
  if (!ex && id && relisted !== id) { relisted = id; void loadList(app); return { side: nav(app, tab, id, true), main: html`<div class="loading">불러오는 중…</div>` }; } // 다른 분이 방금 만든 시험이면 목록을 한 번 새로 받음
  if (!ex) {
    const first = list.filter((e) => e.school_year === M.year).sort((a, b) => b.round - a.round)[0];
    // 메뉴 주소만(#/<ws>/mock)이면 첫 시험으로 바꿔 넣는다 — 방문 기록을 쌓으면 [뒤로]가 다시 여기로 와 갇힌다(미리 훑기 ①)
    if (first) { location.replace(href(app.ws, "mock", String(first.id), tab)); return { side: nav(app, tab, id, true), main: html`<div class="loading">불러오는 중…</div>` }; }
    // 이 학년도 시험이 없어도 시험 목록·가져오기(첫 시험을 엑셀로 가져오기)와 성적 추이 화면은 열린다(왼쪽 목록도 그 둘만)
    if (tab === "manage" || tab === "trend") return { side: nav(app, tab, 0, false), main: html`${head({ title: tab === "trend" ? "성적 추이" : "시험 목록", cond: cond(app, tab, 0), ...headBtns(app, tab === "manage") })}${tab === "trend" ? trendMain(app) : manageMain(app)}` };
    return { side: nav(app, tab, 0, false), main: html`${head({ title: "모의고사", cond: cond(app, tab, 0), ...headBtns(app, true) })}<div class="content"><div class="card"><div class="empty">
      ${M.year}학년도 시험이 없습니다.${can(app, AREA, "admin") ? html` 오른쪽 위 <b>+ 새 시험 만들기</b>로 만들거나 [시험 목록]에서 엑셀로 가져오세요.` : " 관리 권한이 있는 분이 시험을 만들면 보입니다."}</div></div></div>` };
  }
  if (M.year !== ex.school_year) M.year = ex.school_year;
  if (M.id !== id && M.loadingId !== id) void loadSheet(app, id);
  else ensureWatch(app, id); // 다른 메뉴에 다녀오면 멈춘 5초 확인·함께 보는 중을 다시 켬
  const s = M.id === id ? M.sheet : null;
  const body: TemplateResult = tab === "trend" ? trendMain(app) : tab === "manage" ? manageMain(app)
    : M.sheetErr && M.loadingId === id ? html`<div class="content"><div class="card"><div class="empty">${M.sheetErr}</div></div></div>`
    : !s ? html`<div class="loading">불러오는 중…</div>`
    : tab === "total" ? totalMain(app, s) : tab === "rank" ? rankMain(app, s) : tab === "report" ? reportMain(app, s) : tab === "settings" ? settingsMain(app, s) : tab === "log" ? logMain(app, s) : inputMain(app, s);
  const onTab = tabs.find((t) => t.key === tab)!;
  return {
    side: nav(app, tab, id, true),
    main: html`${head({
      title: onTab.label, // 제목 = 화면 이름. 학년도·차수·시험 이름은 조건 줄이 보인다(화면_기준 3장 3번)
      chips: html`${ex.date ? html`<span class="chip">시행 ${ymd(ex.date)}</span>` : nothing}${!ex.in_mock_total ? html`<span class="chip warn">모의 종합 반영 안 함</span>` : nothing}
        ${M.viewers.length ? html`<span class="chip info" title="같은 시험을 보고 있는 분">함께 보는 중: ${M.viewers.join(", ")}</span>` : nothing}`,
      ...headBtns(app, tab === "manage"), save: tab === "input" && s ? mockSave(app) : undefined, cond: cond(app, tab, id),
    })}${body}`,
  };
}

/** 왼쪽 = 화면 목록(바뀐 내역은 맨 끝). 시험이 없는 학년도면 시험 목록·성적 추이만 */
function nav(app: App, tab: string, id: number, hasExam: boolean): TemplateResult {
  const items = [...TABS, LOG].filter((t) => can(app, AREA, t.need) && (hasExam || t.key === "manage" || t.key === "trend"))
    .map((t) => ({ g: t.g, href: href(app.ws, "mock", String(id), t.key), label: t.label, icon: t.icon, on: t.key === tab }));
  return screenNav(["성적", "시험"].map((g) => ({ title: g, items: items.filter((i) => i.g === g) })), { label: "모의고사 화면" });
}

/** 조건 줄 = 학년도 · 시험(차수). 학년도를 바꾸면 그 해 마지막 차수로 */
function cond(app: App, tab: string, id: number): TemplateResult {
  const list = M.list ?? [];
  const years = [...new Set([...list.map((e) => e.school_year), ...Array.from({ length: thisYear() + 2 - 2027 }, (_, i) => 2027 + i)])].sort((a, b) => b - a);
  const mine = list.filter((e) => e.school_year === M.year).sort((a, b) => a.round - b.round);
  const ex = mine.find((e) => e.id === id);
  const pickYear = (y: number) => { M.year = y; const f = list.filter((x) => x.school_year === y).sort((a, b) => b.round - a.round)[0]; go(app.ws, "mock", f ? String(f.id) : "0", tab); app.redraw(); };
  return condBar(app, { summary: [`${M.year}학년도`, ex ? `${ex.round}차 · ${ex.title}` : "시험 없음"].join(" · "), body: html`
    ${cf(html`<select class="sel" aria-label="학년도" @change=${(e: Event) => pickYear(Number((e.target as HTMLSelectElement).value))}>
      ${years.map((y) => html`<option value=${String(y)} ?selected=${y === M.year}>${y}학년도 (총 ${list.filter((e) => e.school_year === y).length}회)</option>`)}</select>`)}
    ${mine.length ? cf(html`<select class="sel" aria-label="시험" @change=${(e: Event) => go(app.ws, "mock", (e.target as HTMLSelectElement).value, tab)}>
      ${mine.map((e) => html`<option value=${String(e.id)} ?selected=${e.id === id}>${e.round}차 · ${e.title} · ${e.takers}명</option>`)}</select>`)
      : html`<span class="note">이 학년도 시험이 없습니다.</span>`}` });
}

/** 새 시험 만들기(관리, 원본 L837~L865): 학년도·차수(다음 번호)·이름, 앞 차수의 문항 구성·영역·배점 복사 */
function createDialog(app: App): void {
  const list = (M.list ?? []).filter((e) => e.school_year === M.year);
  const prev = [...list].sort((a, b) => b.round - a.round)[0];
  const f = { year: M.year, round: list.length ? Math.max(...list.map((e) => e.round)) + 1 : 1, title: `${wsName(app)} 전국 모의고사`, copy: false, err: "", busy: false };
  openDialog("새 시험 만들기", (close, redraw) => html`<div class="db">
      <div class="frm">
        <label>학년도 <input class="sel" type="number" aria-label="학년도" .value=${String(f.year)} @input=${(e: Event) => { f.year = Number((e.target as HTMLInputElement).value); }}></label>
        <label>차수 <input class="sel" type="number" aria-label="차수" .value=${String(f.round)} @input=${(e: Event) => { f.round = Number((e.target as HTMLInputElement).value); }}></label>
        <label>시험 이름 <input class="sel" aria-label="시험 이름" .value=${f.title} @input=${(e: Event) => { f.title = (e.target as HTMLInputElement).value; }}></label>
      </div>
      ${prev ? html`<label style="display:flex;gap:6px;align-items:center;margin-top:12px"><input type="checkbox" .checked=${f.copy} @change=${(e: Event) => { f.copy = (e.target as HTMLInputElement).checked; }}>
        ${prev.round}차 시험의 문항 구성·영역·배점·환산 비율 복사(커트라인 값·시행일은 비움)</label>` : nothing}
      <p class="note">문항 구성·배점·커트라인은 만든 뒤 [시험 설정]에서 입력합니다.</p>
      ${f.err ? html`<div class="note" style="color:var(--bad)"><b>${f.err}</b></div>` : nothing}
    </div>
    <div class="df"><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${f.busy} @click=${async () => {
        f.busy = true; redraw();
        try {
          const r = await api<{ id: number }>("mockCreate", { school_year: f.year, round: f.round, title: f.title, copy_from: f.copy && prev ? prev.id : null });
          close(); M.year = f.year; await loadList(app); toast("시험을 만들었습니다. 문항 구성을 입력하세요.", "ok");
          go(app.ws, "mock", String(r.id), "settings");
        } catch (e) { f.err = errMsg(e); f.busy = false; redraw(); }
      }}>만들기</button></div>`);
}
