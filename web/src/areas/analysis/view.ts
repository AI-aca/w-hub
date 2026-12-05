// 분석(영역 analysis) › 문항: 왼쪽 = 센터·학년도·과목·학교급·학교(시험 건수)·학년·시험 4개(학기×중간/기말, ● 문항 수·총평), 오른쪽 = 탭
// [문항 입력 | 문항 리포트 | 출제 통계 | 시험 목록 | 설정(관리)]. 원본 내신 사이트 '문항 분석' 모드(53번 V-03~V-08·B-08~B-43). 5-D.
// 주소: #/<작업공간>/analysis/<탭>. 영역이 꺼져 있으면(ready=false) 메뉴에 나오지 않는다(운영 화면 변화 없음).
import { html, nothing, type TemplateResult } from "lit-html";
import { go, href } from "../../shared/core/route";
import { LEVEL_NAME, PAPER_SLOTS } from "../../shared/core/paper_calc";
import { thisSchoolYear } from "../../shared/core/naesin_calc";
import type { App, View } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { A, activeSubjects, centerName, keyStr, loadBoot, loadList, type PaperItem, paperIn, picked, resetA, savePick, schoolOf, schoolsOf } from "./state";
import { E, ensureStamp, leaveOk, openEditor } from "./editor";
import { inputMain } from "./input";
import { reportMain, staleReport } from "./report";
import { listMain, statsMain } from "./stats";
import { settingsMain } from "./settings";
import { analysisHelp } from "./help";
import "./analysis.css";

const TABS = [{ key: "input", label: "문항 입력" }, { key: "report", label: "문항 리포트" }, { key: "stats", label: "출제 통계" }, { key: "list", label: "시험 목록" },
  { key: "settings", label: "설정", admin: true }];
const tabOf = (app: App): string => { const t = app.route.parts[0] ?? ""; return TABS.some((x) => x.key === t) ? t : "input"; };

export function analysisView(app: App): View {
  if (A.ws !== app.ws) resetA(app.ws);
  const empty = (msg: string) => ({ side: html``, main: html`${head({ crumb: "분석", title: "문항 분석" })}<div class="content"><div class="card"><div class="empty">${msg}</div></div></div>` });
  if (A.err && !A.boot) return empty(A.err);
  if (!A.boot) { void loadBoot(app); return { side: html``, main: html`<div class="loading">불러오는 중…</div>` }; }
  const b = A.boot;
  if (!b.centers.length) return empty("볼 수 있는 센터가 없습니다. 원장님께 담당 센터를 요청하세요.");
  if (!b.centers.some((c) => c.id === A.center)) A.center = b.centers[0].id;
  if (!A.year) A.year = thisSchoolYear();
  const subs = activeSubjects();
  if (!subs.some((s) => s.name === A.subject)) A.subject = subs.length === 1 ? subs[0].name : (subs[0]?.name ?? "");
  const lvls = ["중", "고"].filter((l) => schoolsOf().some((s) => s.active && s.level === l));
  if (!lvls.includes(A.level)) A.level = lvls.length === 1 ? lvls[0] : (schoolOf()?.level ?? lvls[0] ?? "");
  if (A.school && (!schoolOf() || schoolOf()!.level !== A.level)) A.school = 0;
  if (A.subject && A.listKey !== `${A.center}|${A.year}|${A.subject}`) void loadList(app);
  const tab = tabOf(app);
  if (tab === "input" && picked()) { if (E.key !== keyStr()) void openEditor(app); else ensureStamp(app); }
  // 설정 탭: 시험 고르기(학년도·과목·학교·학년·시험)는 설정과 상관없어 숨기고, 설정이 센터마다 다른 것(과목·표시 이름·가져오기)만 고르게 센터만 남긴다
  if (tab === "settings") return { side: settingsSide(app), main: main(app, tab) };
  return { side: side(app, lvls), main: main(app, tab) };
}

function settingsSide(app: App): TemplateResult | undefined {
  const b = A.boot!;
  if (b.centers.length < 2 || app.ws === "yonsei") return undefined;
  return html`<div class="s1"><div class="lab">센터</div>
    <select class="sel" aria-label="센터" @change=${(e: Event) => { const v = Number((e.target as HTMLSelectElement).value); void pick(app, () => { A.center = v; A.school = 0; A.sem = 0; A.period = ""; }); }}>
      ${b.centers.map((c) => html`<option value=${String(c.id)} ?selected=${c.id === A.center}>${c.name}</option>`)}</select>
    <div class="note">과목·가져오기·학원 표시 이름은 고른 센터에 들어갑니다. 선택 목록은 모든 센터 공통입니다.</div></div>`;
}

/** 사이드바 고르기: 저장 안 된 문항 입력이 있으면 먼저 묻는다(B-28) */
async function pick(app: App, fn: () => void): Promise<void> {
  if (!(await leaveOk())) { app.redraw(); return; }
  fn(); savePick(); staleReport(); app.redraw();
}

function side(app: App, lvls: string[]): TemplateResult {
  const b = A.boot!;
  const sch = schoolsOf().filter((s) => s.active && s.level === A.level);
  const cnt = (id: number) => (A.list ?? []).filter((p) => p.school_id === id).length;
  const chips = (lab: string, opts: [string, string][], cur: string, on: (v: string) => void) => html`<div class="seg" role="tablist" aria-label=${lab}>${opts.map(([v, l]) =>
    html`<button role="tab" class=${cur === v ? "on" : ""} aria-selected=${cur === v} @click=${() => void pick(app, () => on(v))}>${l}</button>`)}</div>`;
  const years = (() => { const s = new Set<number>(b.years); for (let v = 2025; v <= thisSchoolYear() + 1; v++) s.add(v); return [...s].sort((x, y) => y - x); })();
  return html`
    <div class="s1">
      ${b.centers.length > 1 && app.ws !== "yonsei" ? html`<div class="lab">센터</div>
        <select class="sel" aria-label="센터" @change=${(e: Event) => { const v = Number((e.target as HTMLSelectElement).value); void pick(app, () => { A.center = v; A.school = 0; A.sem = 0; A.period = ""; }); }}>
          ${b.centers.map((c) => html`<option value=${String(c.id)} ?selected=${c.id === A.center}>${c.name}</option>`)}</select>` : nothing}
      <div class="lab">학년도</div>
      <select class="sel" aria-label="학년도" @change=${(e: Event) => { const v = Number((e.target as HTMLSelectElement).value); void pick(app, () => { A.year = v; }); }}>
        ${years.map((y) => html`<option value=${String(y)} ?selected=${y === A.year}>${y}학년도</option>`)}</select>
      <div class="lab">과목</div>
      ${activeSubjects().length ? chips("과목", activeSubjects().map((s) => [s.name, s.name]), A.subject, (v) => { A.subject = v; }) : html`<div class="note">활성 과목이 없습니다</div>`}
      ${lvls.length > 1 ? html`<div class="lab">학교급</div>${chips("학교급", lvls.map((l) => [l, LEVEL_NAME(l)]), A.level, (v) => { if (A.level !== v) { A.school = 0; A.sem = 0; A.period = ""; } A.level = v; })}` : nothing}
      <div class="lab">학교</div>
      ${!A.subject || !A.level ? html`<select class="sel" disabled aria-label="학교"><option>${A.subject ? "학교급을 먼저 고르세요" : "과목을 먼저 고르세요"}</option></select>`
        : sch.length ? html`<select class="sel" aria-label="학교" @change=${(e: Event) => { const v = Number((e.target as HTMLSelectElement).value); void pick(app, () => { A.school = v; }); }}>
            <option value="0" ?selected=${!A.school}>학교를 선택하세요</option>
            ${sch.map((s) => html`<option value=${String(s.id)} ?selected=${s.id === A.school}>${s.name}${cnt(s.id) ? ` · ${cnt(s.id)}건` : ""}</option>`)}</select>`
        : html`<div class="note">등록된 학교가 없습니다</div>`}
      <div class="lab">학년</div>
      ${chips("학년", [["1", "1학년"], ["2", "2학년"], ["3", "3학년"]], String(A.grade), (v) => { A.grade = Number(v); })}
    </div>
    <div class="s2" aria-label="시험 목록">
      <div class="grp">시험</div>
      ${!A.subject || !A.school ? html`<div class="note" style="padding:6px 4px">${!A.subject ? "과목을 먼저 선택하세요" : !A.level ? "학교급을 먼저 선택하세요" : "학교를 먼저 선택하세요"}</div>`
        : PAPER_SLOTS.map(([s, t]) => {
          const p = paperIn(A.school, A.grade, s, t), on = A.sem === s && A.period === t;
          return html`<a class="item nav ${on ? "on" : ""}" href="#" aria-current=${on ? "page" : "false"} @click=${(ev: Event) => { ev.preventDefault(); void pick(app, () => { A.sem = s; A.period = t; }); }}>
            <span class="tx">${p ? "● " : ""}${s}학기 ${t}</span><small>${p ? `${p.n}문항${p.has_comment ? " · 총평" : ""}` : "기록 없음"}</small></a>`;
        })}
    </div>
    <div class="s3"><button class="btn wide" @click=${analysisHelp}>사용법 안내</button></div>`;
}

/** 아직 고를 것이 남았을 때 안내(원본 guideHtml, B-68) */
function guide(): TemplateResult {
  if (!activeSubjects().length) return html`<div class="an-guide"><h3>이 센터에 사용 중인 과목이 없습니다</h3><p>설정(관리)에서 과목을 추가해 주세요.</p></div>`;
  if (!schoolsOf().some((s) => s.active)) return html`<div class="an-guide"><h3>이 센터에 등록된 학교가 없습니다</h3><p>관리 › 센터·학교에서 학교를 추가해 주세요.</p></div>`;
  const sc = schoolOf();
  const steps: [string, string, boolean][] = [["학년도", `${A.year}학년도`, true], ["과목", A.subject, !!A.subject], ["학교급", A.level ? LEVEL_NAME(A.level) : "", !!A.level],
    ["학교", sc?.name ?? "", !!sc], ["학년", `${A.grade}학년`, true], ["시험", A.sem ? `${A.sem}학기 ${A.period}` : "", !!A.sem]];
  const next = steps.find((x) => !x[2]);
  return html`<div class="an-guide"><h3>왼쪽 사이드바에서 <b>${next ? next[0] : "시험"}</b>${next && ["시험", "과목", "학교급"].includes(next[0]) ? "을" : "를"} 선택하세요</h3>
    <p>학년도 → 과목 → 학교급 → 학교 → 학년 → 시험(학기·중간/기말) 순서로 고르면 내용이 나타납니다.</p>
    <ol>${steps.map(([k, v, ok], i) => html`<li class=${ok ? "ok" : next && next[0] === k ? "now" : ""}><span>${ok ? "✓" : i + 1}</span><b>${k}</b><em>${ok ? v : "선택 필요"}</em></li>`)}</ol></div>`;
}

function main(app: App, tab: string): TemplateResult {
  const adm = can(app, "analysis", "admin");
  const sc = schoolOf();
  const title = picked() ? `${sc?.name ?? ""} ${A.grade}학년 ${A.sem}학기 ${A.period}고사` : `${A.year}학년도 문항 분석`;
  const hd = head({
    crumb: `분석 › 문항${app.ws === "yonsei" ? "" : ` › ${centerName()}`}${A.subject ? ` › ${A.subject}` : ""}`, title,
    tabs: TABS.filter((t) => !t.admin || adm).map((t) => ({ key: t.key, label: t.label, href: href(app.ws, "analysis", t.key) })), tab,
  });
  const body = (t: TemplateResult) => html`${hd}<div class="content ana">${t}</div>`;
  if (tab === "settings") return body(adm ? settingsMain(app) : html`<div class="card"><div class="empty">설정은 관리 권한이 있는 분만 쓸 수 있습니다.</div></div>`);
  if (!A.subject) return body(guide());
  if (tab === "stats") return body(statsMain(app));
  if (tab === "list") return body(listMain(app, (p: PaperItem) => void openFromList(app, p)));
  if (!picked()) return body(guide());
  return body(tab === "report" ? reportMain(app) : inputMain(app));
}

/** 시험 목록 줄을 누르면 그 시험을 골라 문항 리포트로(B-36) */
async function openFromList(app: App, p: PaperItem): Promise<void> {
  await pick(app, () => { A.school = p.school_id; A.level = p.level; A.grade = p.grade; A.sem = p.semester; A.period = p.period; });
  go(app.ws, "analysis", "report");
}
