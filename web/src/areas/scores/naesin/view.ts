// 성적 › 내신(영역 scores_naesin): 왼쪽 = 센터·학년도·과목·학교급·학교·학년·시험 4개(학기×중간/기말, 줄 수), 오른쪽 = 탭 [성적 입력 | 통계 | 학교별 추이 | 학생별 추이 | 우수자 이미지 | 변경 기록].
// 원본 학생 성적 모드의 사이드바(B-44)·성적 입력(V-09)·통계(V-10)·학교별 추이(V-11)·학생별 추이(V-12)·우수자 이미지(V-13)·변경 기록(V-14). 탭 순서는 원본과 같음.
// 주소: #/<작업공간>/scores/naesin/<탭>. 연세국제는 센터가 하나라 센터 고르기를 두지 않는다(57번 4절).
import { html, nothing, type TemplateResult } from "lit-html";
import { examName, thisSchoolYear } from "../../../shared/core/naesin_calc";
import { href } from "../../../shared/core/route";
import type { App, View } from "../../../shell/app";
import { head } from "../../../shell/layout";
import { ensureWatch, keyOf, loadBoot, loadList, loadSheet, N, resetN, savePick, schoolsOf, SLOTS, subjectsOf } from "./state";
import { clearQueue } from "./save";
import { inputMain } from "./input";
import { logMain } from "./log";
import { markStale, resetResults, schoolMain, statsMain, studentMain } from "./results";
import { honorMain } from "./honor";
import { naesinHelp } from "./help";

const TABS = [{ key: "input", label: "성적 입력" }, { key: "stats", label: "통계" }, { key: "school", label: "학교별 추이" }, { key: "student", label: "학생별 추이" },
  { key: "honor", label: "우수자 이미지" }, { key: "log", label: "변경 기록" }];

export function naesinView(app: App, switcher: TemplateResult): View {
  if (N.ws !== app.ws) { if (N.ws) clearQueue("작업공간을 바꿔"); resetN(app.ws); resetResults(); }
  if (N.err) return { side: html`${switcher}`, main: html`${head({ crumb: "성적", title: "내신" })}<div class="content"><div class="card"><div class="empty">${N.err}</div></div></div>` };
  if (!N.boot) { void loadBoot(app); return { side: html`${switcher}`, main: html`<div class="loading">불러오는 중…</div>` }; }
  const b = N.boot;
  if (!b.centers.length) return { side: html`${switcher}`, main: html`${head({ crumb: "성적", title: "내신" })}<div class="content"><div class="card"><div class="empty">볼 수 있는 센터가 없습니다. 원장님께 담당 센터를 요청하세요.</div></div></div>` };
  if (!b.centers.some((c) => c.id === N.center)) N.center = b.centers[0].id;
  if (!N.year) N.year = Math.max(thisSchoolYear(), ...b.years);
  const subs = subjectsOf(N.center);
  if (!subs.some((s) => s.name === N.subject)) N.subject = subs[0]?.name ?? "";
  if (N.school && !schoolsOf(N.center).some((s) => s.id === N.school)) N.school = 0;
  if (N.listKey !== `${N.center}|${N.year}`) void loadList(app);
  if (N.subject && N.sheetKey !== keyOf()) void loadSheet(app);
  else ensureWatch(app); // 다른 메뉴에 다녀오면 멈춘 5초 확인·함께 보는 중을 다시 켬(4-B 검수 D)
  return { side: side(app, switcher), main: main(app) };
}

function side(app: App, switcher: TemplateResult): TemplateResult {
  const b = N.boot!;
  const years = [...new Set([...b.years, thisSchoolYear() + 1, thisSchoolYear(), thisSchoolYear() - 1])].sort((x, y) => y - x);
  const subs = subjectsOf(N.center), schools = schoolsOf(N.center);
  const lvls = ["중", "고"].filter((l) => schools.some((s) => s.level === l));
  const rows = N.sheet?.rows ?? [];
  const cnt = (id: number) => rows.filter((r) => r.school_id === id).length;
  const pickC = (id: number) => { N.center = id; N.school = 0; savePick(); app.redraw(); };
  const seg = (lab: string, opts: [string, string][], cur: string, on: (v: string) => void) => html`<div class="seg" role="tablist" aria-label=${lab}>${opts.map(([v, l]) =>
    html`<button role="tab" class=${cur === v ? "on" : ""} aria-selected=${cur === v} @click=${() => { on(v); app.redraw(); }}>${l}</button>`)}</div>`;
  return html`${switcher}
    <div class="s1">
      ${b.centers.length > 1 && app.ws !== "yonsei" ? html`<div class="lab">센터</div>
        <select class="sel" aria-label="센터" @change=${(e: Event) => pickC(Number((e.target as HTMLSelectElement).value))}>
          ${b.centers.map((c) => html`<option value=${String(c.id)} ?selected=${c.id === N.center}>${c.name}</option>`)}</select>` : nothing}
      <div class="lab">학년도</div>
      <select class="sel" aria-label="학년도" @change=${(e: Event) => { N.year = Number((e.target as HTMLSelectElement).value); app.redraw(); }}>
        ${years.map((y) => html`<option value=${String(y)} ?selected=${y === N.year}>${y}학년도</option>`)}</select>
      <div class="lab">과목</div>
      ${subs.length ? seg("과목", subs.map((s) => [s.name, s.name]), N.subject, (v) => { N.subject = v; savePick(); })
        : html`<div class="note">이 센터에 쓰는 과목이 없습니다.</div>`}
      ${lvls.length > 1 ? html`<div class="lab">학교급</div>${seg("학교급", [["", "전체"], ["중", "중학교"], ["고", "고등학교"]], N.level, (v) => { N.level = v; if (N.school && schools.find((s) => s.id === N.school)?.level !== v && v) N.school = 0; })}` : nothing}
      <div class="lab">학교</div>
      <select class="sel" aria-label="학교" @change=${(e: Event) => { N.school = Number((e.target as HTMLSelectElement).value); app.redraw(); }}>
        <option value="0" ?selected=${!N.school}>전체 학교 (모두 보기) · ${rows.length}건</option>
        ${schools.filter((s) => (!N.level || s.level === N.level) && (s.active || cnt(s.id))).map((s) => html`<option value=${String(s.id)} ?selected=${s.id === N.school}>${s.name}${s.active ? "" : " (사용 안 함)"} · ${cnt(s.id)}건</option>`)}</select>
      <div class="lab">학년</div>
      ${seg("학년", [["0", "전체"], ["1", "1학년"], ["2", "2학년"], ["3", "3학년"]], String(N.grade), (v) => { N.grade = Number(v); })}
    </div>
    <div class="s2" aria-label="시험 목록">
      <div class="grp">시험</div>
      ${SLOTS.map((t) => {
        const e = (N.list ?? []).find((x) => x.semester === t.sem && x.period === t.period && x.subject === N.subject);
        const on = t.sem === N.sem && t.period === N.period;
        return html`<a class="item nav ${on ? "on" : ""}" href="#" aria-current=${on ? "page" : "false"} @click=${(ev: Event) => { ev.preventDefault(); N.sem = t.sem; N.period = t.period; app.redraw(); }}>
          <span class="tx">${t.sem}학기 ${t.period}</span>${e && e.rows ? html`<small>${e.rows}명</small>` : nothing}</a>`;
      })}
    </div>
    <div class="s3"><button class="btn wide" @click=${naesinHelp}>사용법 안내</button></div>`;
}

function main(app: App): TemplateResult {
  const center = N.boot!.centers.find((c) => c.id === N.center);
  const title = N.subject ? `${examName(N.year, N.sem, N.period)} ${N.subject}` : `${N.year}학년도`;
  const p1 = app.route.parts[0] === "naesin" ? app.route.parts[1] : "";
  const tab = TABS.some((t) => t.key === p1) ? p1 : "input";
  const hd = head({
    crumb: `성적 › 내신${app.ws === "yonsei" ? "" : ` › ${center?.name ?? ""}`}`, title,
    chips: N.viewers.length ? html`<span class="chip info" title="같은 시험을 보고 있는 분">함께 보는 중: ${N.viewers.join(", ")}</span>` : undefined,
    tabs: N.subject ? TABS.map((t) => ({ key: t.key, label: t.label, href: href(app.ws, "scores", "naesin", t.key) })) : undefined, tab,
  });
  if (!N.subject) return html`${hd}<div class="content"><div class="card"><div class="empty">과목이 없습니다. 관리 권한이 있는 분이 과목을 만들면 보입니다.</div></div></div>`;
  if (tab === "stats") return html`${hd}${statsMain(app)}`;
  if (tab === "school") return html`${hd}${schoolMain(app)}`;
  if (tab === "student") return html`${hd}${studentMain(app)}`;
  if (tab === "honor") return html`${hd}${honorMain(app)}`;
  markStale(); // 입력·기록 탭에 있으면 결과 탭을 다시 열 때 새로 받음
  const s = N.sheet;
  if (!s || N.loading) return html`${hd}<div class="loading">불러오는 중…</div>`;
  return html`${hd}${tab === "log" ? logMain(app) : inputMain(app, s.rows)}`;
}
