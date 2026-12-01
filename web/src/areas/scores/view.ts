// 성적 › 모의고사(영역 scores_mock): 왼쪽 = 학년도·시험(차수) 목록, 오른쪽 = 고른 시험의 탭.
// 주소: #/weiz/scores/<시험 id>/<탭>  탭 = input(성적 입력) · total(종합성적) · rank(순위별 정리) · report(성적표) · trend(성적 추이, 학년도 전체) ·
//       manage(시험 목록·가져오기, 가져오기는 관리) · settings(시험 설정, 관리) · log(칸 기록, 입력)
// 권한(Q-03): 보기 = 열람, 점수 입력 = 입력, 시험 만들기·설정·삭제·되돌리기 = 관리. 서버가 같은 규칙으로 막는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { go, href } from "../../shared/core/route";
import { errMsg, openDialog, toast } from "../../shared/ui/ui";
import { navItem } from "../../shared/ui/icons";
import type { App, View } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { ensureWatch, loadList, loadSheet, M, reset } from "./state";
import { clearQueue, inputMain } from "./input";
import { rankMain, totalMain } from "./results";
import { settingsMain } from "./settings";
import { logMain } from "./log";
import { reportMain } from "./report";
import { trendMain } from "./trend";
import { manageMain } from "./manage";
import { helpDialog } from "./help";
import { naesinView } from "./naesin/view";

const AREA = "scores_mock";
type Need = "viewer" | "editor" | "admin";
const TABS: { key: string; label: string; need: Need; icon: string }[] = [
  { key: "input", label: "성적 입력", need: "viewer", icon: "pencil" },
  { key: "total", label: "종합성적", need: "viewer", icon: "list" },
  { key: "rank", label: "순위별 정리", need: "viewer", icon: "bars" },
  { key: "report", label: "성적표", need: "viewer", icon: "doc" },
  { key: "trend", label: "성적 추이", need: "viewer", icon: "trend" },
  { key: "manage", label: "시험 목록·가져오기", need: "viewer", icon: "list" },
  { key: "settings", label: "시험 설정", need: "admin", icon: "sliders" },
  { key: "log", label: "칸 기록", need: "editor", icon: "history" },
];
let relisted = 0;
const thisYear = () => Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));

/** 영역이 이 작업공간에서 켜져 있고(ready) 볼 권한이 있는지. 꺼진 영역(운영의 scores_naesin)은 화면에 나오지 않는다. */
const areaOn = (app: App, area: string): boolean =>
  can(app, area, "viewer") && app.me.areas.some((a) => a.workspace_id === app.ws && a.area === area && a.ready);

/** 성적 메뉴: 모의고사 / 내신. 내신 영역이 켜져 있을 때만 왼쪽 위에 고르기가 생긴다(꺼져 있으면 지금 화면 그대로). */
export function scoresView(app: App): View {
  const mockOn = can(app, AREA, "viewer"), naesinOn = areaOn(app, "scores_naesin");
  const isNaesin = naesinOn && (app.route.parts[0] === "naesin" || !mockOn);
  if (!naesinOn || !mockOn) return isNaesin ? naesinView(app, html``) : mockView(app);
  const sw = html`<div class="s1"><div class="seg" role="tablist" aria-label="성적 종류">
    <button role="tab" class=${isNaesin ? "" : "on"} aria-selected=${!isNaesin} @click=${() => go(app.ws, "scores")}>모의고사</button>
    <button role="tab" class=${isNaesin ? "on" : ""} aria-selected=${isNaesin} @click=${() => go(app.ws, "scores", "naesin")}>내신</button></div></div>`;
  if (isNaesin) return naesinView(app, sw);
  const v = mockView(app);
  return { ...v, side: html`${sw}${v.side ?? nothing}` };
}

function mockView(app: App): View {
  if (!can(app, AREA, "viewer")) return { main: html`${head({ title: "성적" })}<div class="content"><div class="empty">볼 수 있는 성적 영역이 없습니다.</div></div>` };
  if (M.ws !== app.ws) { if (M.ws) clearQueue("작업공간을 바꿔"); reset(app.ws); }
  if (!M.list && !M.err) { void loadList(app); return { main: html`<div class="loading">불러오는 중…</div>` }; }
  const list = M.list ?? [];
  const tabs = TABS.filter((t) => can(app, AREA, t.need));
  const [idPart, want] = app.route.parts;
  const id = Number(idPart) || 0;
  const tab = tabs.some((t) => t.key === want) ? want : "input";
  const ex = list.find((e) => e.id === id);
  if (!M.year) M.year = ex?.school_year ?? Math.max(thisYear(), ...list.map((e) => e.school_year));
  if (!ex && id && relisted !== id) { relisted = id; void loadList(app); return { side: side(app, tab), main: html`<div class="loading">불러오는 중…</div>` }; } // 다른 분이 방금 만든 시험이면 목록을 한 번 새로 받음
  if (!ex) {
    const first = list.filter((e) => e.school_year === M.year).sort((a, b) => b.round - a.round)[0];
    if (first) { go(app.ws, "scores", String(first.id), tab); return { side: side(app, tab), main: html`<div class="loading">불러오는 중…</div>` }; }
    // 이 학년도 시험이 없어도 시험 목록·가져오기(첫 시험을 엑셀로 가져오기)와 성적 추이 탭은 열린다
    const yearTabs = tabs.filter((t) => t.key === "manage" || t.key === "trend").map((t) => ({ key: t.key, label: t.label, href: href(app.ws, "scores", "0", t.key) }));
    if (tab === "manage" || tab === "trend") return { side: side(app, tab), main: html`${head({ crumb: "성적 › 모의고사", title: `${M.year}학년도`, tabs: yearTabs, tab })}${tab === "trend" ? trendMain(app) : manageMain(app)}` };
    return { side: side(app, tab), main: html`${head({ crumb: "성적", title: "모의고사", tabs: yearTabs })}<div class="content"><div class="card"><div class="empty">
      ${M.year}학년도 시험이 없습니다.${can(app, AREA, "admin") ? html` 왼쪽 <b>+ 새 시험 만들기</b>로 만들거나 [시험 목록·가져오기]에서 엑셀로 가져오세요.` : " 관리 권한이 있는 분이 시험을 만들면 보입니다."}</div></div></div>` };
  }
  if (M.year !== ex.school_year) M.year = ex.school_year;
  if (M.id !== id && M.loadingId !== id) void loadSheet(app, id);
  else ensureWatch(app, id); // 다른 메뉴에 다녀오면 멈춘 5초 확인·함께 보는 중을 다시 켬
  const s = M.id === id ? M.sheet : null;
  const body: TemplateResult = tab === "trend" ? trendMain(app) : tab === "manage" ? manageMain(app)
    : M.sheetErr && M.loadingId === id ? html`<div class="content"><div class="card"><div class="empty">${M.sheetErr}</div></div></div>`
    : !s ? html`<div class="loading">불러오는 중…</div>`
    : tab === "total" ? totalMain(app, s) : tab === "rank" ? rankMain(app, s) : tab === "report" ? reportMain(app, s) : tab === "settings" ? settingsMain(app, s) : tab === "log" ? logMain(app, s) : inputMain(app, s);
  const title = `${ex.school_year}학년도 ${ex.round}차`;
  return {
    side: side(app, tab),
    main: html`${head({
      crumb: "성적 › 모의고사", title: html`${title} <span class="note" style="font-size:14px;font-weight:600">${ex.title}</span>`,
      chips: html`${ex.date ? html`<span class="chip">시행 ${ex.date}</span>` : nothing}${!ex.in_mock_total ? html`<span class="chip warn">모의 종합 반영 안 함</span>` : nothing}
        ${ex.class_session_id ? html`<span class="chip ok" title="실전특강 모의 회차의 모의 점수를 이 시험에서 읽습니다">실전특강 연결</span>` : nothing}
        ${M.viewers.length ? html`<span class="chip info" title="같은 시험을 보고 있는 분">함께 보는 중: ${M.viewers.join(", ")}</span>` : nothing}`,
      tabs: tabs.map((t) => ({ key: t.key, label: t.label, href: href(app.ws, "scores", String(id), t.key) })), tab,
    })}${body}`,
  };
}

function side(app: App, tab: string): TemplateResult {
  const list = M.list ?? [];
  const years = [...new Set([...list.map((e) => e.school_year), ...Array.from({ length: thisYear() + 2 - 2027 }, (_, i) => 2027 + i)])].sort((a, b) => b - a);
  const mine = list.filter((e) => e.school_year === M.year).sort((a, b) => a.round - b.round);
  const curId = Number(app.route.parts[0]) || 0;
  return html`
    <div class="s1">
      <div class="lab">학년도</div>
      <select class="sel" aria-label="학년도" @change=${(e: Event) => { M.year = Number((e.target as HTMLSelectElement).value); const f = list.filter((x) => x.school_year === M.year).sort((a, b) => b.round - a.round)[0]; go(app.ws, "scores", f ? String(f.id) : "", tab); app.redraw(); }}>
        ${years.map((y) => html`<option value=${String(y)} ?selected=${y === M.year}>${y}학년도 (총 ${list.filter((e) => e.school_year === y).length}회)</option>`)}
      </select>
    </div>
    <div class="s2" aria-label="시험 목록">
      <div class="grp">모의고사</div>
      ${mine.length ? mine.map((e) => navItem({ href: href(app.ws, "scores", String(e.id), tab), label: `${e.round}차 · ${e.title}`, icon: "doc", on: e.id === curId, badge: `${e.takers}명` }))
        : html`<div class="note" style="padding:8px 10px">이 학년도 시험이 없습니다.</div>`}
    </div>
    <div class="s3">${can(app, "scores_mock", "admin") ? html`<button class="btn wide pri" @click=${() => createDialog(app)}>+ 새 시험 만들기</button>` : html`<span class="note">시험 만들기는 관리 권한</span>`}
      <button class="btn wide" style="margin-top:6px" @click=${helpDialog}>사용법 안내</button></div>`;
}

/** 새 시험 만들기(관리, 원본 L837~L865): 학년도·차수(다음 번호)·이름, 앞 차수의 문항 구성·영역·배점 복사 */
function createDialog(app: App): void {
  const list = (M.list ?? []).filter((e) => e.school_year === M.year);
  const prev = [...list].sort((a, b) => b.round - a.round)[0];
  const f = { year: M.year, round: list.length ? Math.max(...list.map((e) => e.round)) + 1 : 1, title: "와이즈만 전국 모의고사", copy: false, err: "", busy: false };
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
          go(app.ws, "scores", String(r.id), "settings");
        } catch (e) { f.err = errMsg(e); f.busy = false; redraw(); }
      }}>만들기</button></div>`);
}
