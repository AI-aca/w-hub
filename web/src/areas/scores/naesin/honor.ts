// 내신 › 우수자 명단(원본 V-13·C-21 의 대상 고르기, L2728~L2827).
//   우수자 그림(명예의 전당 이미지 만들기·저장)은 없앴다 — 원장님 결정 2026-12-14(12-15 다시 확인): 홈페이지에는 가린 명단 자료만 보내고 글·표는 홈페이지가 만든다.
//   이 화면은 기준 점수로 거른 숫자와 명단을 확인하고, [홈페이지로 명단 보내기]로 가린 명단을 보낸다.
//   대상 = 고른 학년도·학기·시험·과목·센터의 유효 점수 ≥ 기준 점수(기본 90, 직접 넣기 · '만점만' 빠른 고르기). 센터 전체(원본과 같음) — 그래서 조건 줄에 학교·학년 칸을 두지 않는다(효과 없는 칸은 보이지 않음, 화면_기준 3-0).
//   학교별 표의 줄을 누르면 명단만 그 학교로 거른다(다시 누르면 풀림). 기준 점수(cut)·거른 학교(hs)는 주소에 남는다. 작업공간·센터를 바꾸면 기본(90 · 거르지 않음)으로.
//   묶음 중1·중2·중3·고등(넣을 묶음 고르기), 점수 → 학교 → 이름 순. 계산은 계산 파일(honorGroups) 하나.
//   이름: 늘 가림(김O현). '실제 이름 확인'(화면만)은 관리 권한만(원본은 누구나 — '일부러 다름' D-09, Q-03). 실제 이름일 때 이름을 누르면 학생 요약 옆 창.
//   홈페이지 규격은 기준이 '90점 이상' 또는 '만점'뿐이다(서버 naesinPushHonorsList 가 그 밖의 값은 거절) → 기준 점수가 90·100 이 아니면 보내기 단추를 막고 까닭을 보인다.
import { html, nothing, type TemplateResult } from "lit-html";
import { href, withQ } from "../../../shared/core/route";
import { stuHref } from "../../../shared/core/sturoute";
import { f1, HONOR_GROUPS, type HonorGroup, honorGroups, honorListPreview, isValid, maskName, type QRow, rowName } from "../../../shared/core/naesin_calc";
import { api } from "../../../shared/core/api";
import { duo } from "../../../shared/ui/duo";
import { openHonorsListPushModal, PUSH_AREA, pushNo, type PushOutcome } from "../../../shared/ui/homepage_push";
import { toast } from "../../../shared/ui/ui";
import { leftScreen } from "../../../shared/ui/leave_wait";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { N, nameBy } from "./state";
import { honorReady } from "./out_ready";
import { centerName, fewWhy, inputGo, manyTakers, qRows, takersOf, wrap } from "./results";
import { stuSees } from "../../../shell/studentreg";
import { stuName } from "../../../shared/ui/stuname";
import { type SortBox, sortBack, sortBy, sortTh } from "../../../shared/ui/sort_rows";

const GROUP_LABEL: Record<HonorGroup, string> = { 중1: "중1", 중2: "중2", 중3: "중3", 고등: "고등학교" };
const FULL = 100, BASE = 90;
/** 홈페이지 명단 규격의 기준 값(받는 쪽과 맞춘 것 — 바꾸지 않음) */
const PUSH_CUTS = [BASE, FULL];
const H = { cut: BASE, school: 0, key: "", groups: { 중1: true, 중2: true, 중3: true, 고등: true } as Record<HonorGroup, boolean>, show: false };
const cutText = (c: number): string => (c >= FULL ? "만점" : `${f1(c)}점 이상`);

/** 작업공간·센터가 바뀌었으면 기본(90 · 모든 학교)으로 — 우수자 명단을 그리기 전(다른 센터에 자료가 없어 화면이 안 그려져도)에도 */
function follow(ws: string, center: number): void {
  const here = `${ws}|${center}`;
  if (H.key !== here) { H.key = here; H.cut = BASE; H.school = 0; }
}
/** 주소 조건(조건 줄 주소에 덧붙임): 기본값(90 · 모든 학교)은 적지 않는다 */
export function honorQ(ws: string, center: number): Record<string, string | number> {
  follow(ws, center);
  return { cut: H.cut === BASE ? "" : String(H.cut), hs: H.school };
}
/** 주소에서 읽기(새로 고침·주소를 받아 열 때). 틀린 값은 기본으로. key = 이 값이 속한 작업공간·센터 */
export function applyHonorQ(q: Record<string, string>, ws: string, center: number): void {
  const c = (q.cut ?? "").trim();
  H.cut = /^\d{1,3}(\.\d)?$/.test(c) && Number(c) <= FULL ? Number(c) : BASE;
  H.school = Number(q.hs) > 0 ? Number(q.hs) : 0;
  H.key = `${ws}|${center}`;
}

const SLOTS_NEW = ["2-기말", "2-중간", "1-기말", "1-중간"]; // 최근 시험부터
const honorN = (rows: QRow[], e: string): number => honorGroups(rows, Number(e.split("-")[0]), e.split("-")[1], H.cut, H.groups).reduce((a, [, rs]) => a + rs.length, 0);
/** 이 화면을 처음 열 때의 시험(찾기 시험 A07): 들고 온 시험(base)에 지금 기준에 드는 학생이 있으면 그대로, 없으면 이 학년도에서 그런 학생이 있는 가장 최근 시험.
 *  응시가 아주 적은 시험은 뒤로 미룬다(성적 통계와 같은 규칙 — results.ts manyTakers. 응시가 많은 시험에 한 명도 없을 때만 연다).
 *  한 시험도 없을 때만 점수가 있는 가장 최근 시험. 자료를 받는 중이거나 없으면 null(정하지 않음) */
export function honorExam(app: App, base: string): { to: string; why: string } | null {
  follow(app.ws, N.center);
  const rows = qRows(app, false), m = manyTakers(app);
  if (!rows?.length || !m) return null;
  const ko = (e: string) => e.replace("-", "학기 "), order = [base, ...SLOTS_NEW];
  const has = (e: string) => honorN(rows, e) > 0, hit = order.find((e) => m.ok.has(e) && has(e)) ?? order.find(has);
  const late = hit ? SLOTS_NEW.slice(0, SLOTS_NEW.indexOf(hit)).some(has) : false; // 응시가 적어 건너뛴 더 최근 시험이 있음
  if (hit) return { to: hit, why: has(base) ? fewWhy(m, base, hit) : late ? `${ko(base)}에는 ${cutText(H.cut)} 학생이 없어, 응시가 많은 시험 가운데 가장 최근인 ${ko(hit)}을 열었습니다.` : `${ko(base)}에는 ${cutText(H.cut)} 학생이 없어, 있는 시험 가운데 가장 최근인 ${ko(hit)}을 열었습니다.` };
  const to = order.find((e) => rows.some((r) => `${r.semester}-${r.period}` === e && isValid(r))) ?? base;
  return { to, why: `${ko(base)}에는 점수가 없어, 점수가 있는 가장 최근 시험(${ko(to)})을 열었습니다.` };
}

/** 기준 점수 칸: 0~100, 소수 한 자리까지(점수 칸 규칙과 같음). 틀린 값은 알리고 앞 값으로 돌린다 */
function setCut(app: App, raw: string, el?: HTMLInputElement): void {
  const v = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(v) || v < 0 || v > FULL || !/^\d{1,3}(\.\d)?$/.test(raw.trim())) {
    toast("기준 점수는 0~100 사이 숫자(소수 한 자리까지)로 넣어 주세요.", "bad");
    if (el) el.value = String(H.cut);
    return;
  }
  H.cut = v;
  app.redraw();
}

/** 홈페이지로는 가린 명단만 보낸다(홈페이지 보내기 권한 · 작업공간 A — 권한이 없으면 단추는 꺼 두고 까닭을 글로, 원장님 12-24). 기준은 규격 값(90점 이상 · 만점)만 */
function pushState(app: App): { shown: boolean; canPush: boolean; subjOk: boolean; pushWhy: string } {
  const subjOk = PUSH_SUBJECTS.includes(N.subject), cutOk = PUSH_CUTS.includes(H.cut);
  const no = pushNo(can(app, PUSH_AREA, "admin"), N.pushReady), canPush = !no;
  return { shown: app.ws === "weiz", canPush, subjOk,
    pushWhy: no ? no : !subjOk ? "홈페이지에는 수학·과학만 보낼 수 있습니다" : !cutOk ? "홈페이지로는 기준 '90점 이상' 또는 '만점'만 보낼 수 있습니다" : "" };
}
/** 머리 주된 단추(항목 117 — 이 화면의 주된 일): [홈페이지에 명단 보내기]. 보낼 사람이 없거나 규격 밖이면 막고 까닭은 마우스를 올리면 */
export function honorPushBtn(app: App): TemplateResult | undefined {
  const { shown, pushWhy } = pushState(app), rows = qRows(app, false);
  if (!shown || !rows) return undefined;
  const n = honorGroups(rows, N.sem, N.period, H.cut, H.groups).reduce((a, [, rs]) => a + rs.length, 0);
  return html`<button class="btn pri" ?disabled=${!n || !!pushWhy} aria-describedby=${pushWhy ? "nr-push-no" : !n ? "nr-push-why" : nothing} title=${pushWhy || (!n ? "명단이 비어 보낼 것이 없습니다" : "") || "가린 이름 명단을 홈페이지 검토 대기로 보냅니다"}
    @click=${() => void pushHonorsList(app, centerName())}>홈페이지에 명단 보내기</button>`;
}

/** 두 표에 고른 정렬 */
const HS = { school: { sort: null } as SortBox, list: { sort: null } as SortBox };
export function honorMain(app: App, why?: TemplateResult): TemplateResult {
  const rows = qRows(app, false);
  if (!rows) return html`<div class="loading">불러오는 중…</div>`;
  follow(app.ws, N.center);
  const admin = can(app, "scores_naesin", "admin");
  const real = H.show && admin;
  const groups = honorGroups(rows, N.sem, N.period, H.cut, H.groups);
  const list = groups.flatMap(([g, rs]) => rs.map((r) => ({ g, r })));
  const n = list.length;
  // 학교별 숫자: 학교 × 묶음(켠 묶음만), 많은 학교부터
  const on = HONOR_GROUPS.filter((g) => H.groups[g]);
  const bySchool = new Map<string, Record<HonorGroup, number>>(), idOf = new Map<string, number>();
  for (const { g, r } of list) {
    const c = bySchool.get(r.school_name) ?? { 중1: 0, 중2: 0, 중3: 0, 고등: 0 };
    c[g]++;
    bySchool.set(r.school_name, c); idOf.set(r.school_name, r.school_id);
  }
  const sum = (c: Record<HonorGroup, number>) => on.reduce((a, g) => a + c[g], 0);
  const schools = [...bySchool.entries()].sort((a, b) => sum(b[1]) - sum(a[1]) || a[0].localeCompare(b[0]));
  // 거른 학교가 지금 기준에서 0명이면(기준을 올림 등) 거르지 않고 모두 보인다
  const only = H.school ? list.filter((x) => x.r.school_id === H.school) : [], filtered = only.length > 0, picked = filtered ? only : list;
  const pickedName = picked[0]?.r.school_name ?? "";
  const toggle = (id: number) => { H.school = H.school === id ? 0 : id; app.redraw(); };
  const countOf = (g: HonorGroup) => groups.find(([k]) => k === g)?.[1].length ?? 0;
  const tot = html`<tfoot><tr><td class="l"><b>합계</b></td>${on.map((g) => html`<td class="c num"><b>${countOf(g)}</b></td>`)}<td class="c num"><b>${n}</b></td></tr></tfoot>`; // 묶음마다 · 모두의 수는 이 줄 하나(옛 숫자 카드 다섯 장 대신 — 같은 수 한 곳)

  // 칸 머리 정렬(처음 차례: 학교별 = 많은 학교부터, 명단 = 묶음 차례). 이름을 가린 동안은 보이는 글자로 — 차례로 실제 이름을 알 수 없게
  const ss = HS.school.sort, sg = on.find((g) => g === ss?.key);
  const schoolRows = ss && (sg || ss.key === "sum" || ss.key === "name") ? sortBy(schools, ([s, c]) => (sg ? c[sg] : ss.key === "sum" ? sum(c) : s), ss.asc) : schools;
  const ls = HS.list.sort, listVal = (r: QRow) => (ls?.key === "score" ? Number(r.score) : ls?.key === "grade" ? (r.level === "고" ? 10 : 0) + r.grade : ls?.key === "school" ? r.school_name : real ? rowName(r) : maskName(r.name));
  const rowsNow = ls ? sortBy(picked, ({ r }) => listVal(r), ls.asc) : picked;

  const { shown, canPush, subjOk, pushWhy } = pushState(app);
  const nameCell = (r: QRow) => {
    if (!real) return maskName(r.name);
    return stuName(r.tag ? nameBy({ name: r.name, tag: r.tag }, r.school_name) : rowName(r), r.student_id && stuSees(app, N.center) ? stuHref(app.ws, "naesin", r.student_id) : "", { sheet: r.student_id ?? undefined, label: rowName(r) });
  };
  // [만점만] 하나만(총괄 판정 — 기준 점수 칸과 같은 정보를 두 번 보이지 않음): 누르면 기준이 만점, 켜진 채 다시 누르면 90점 이상
  const full = H.cut >= FULL;
  const fullBtn = html`<button class="btn" data-cut="full" aria-pressed=${full ? "true" : "false"} title=${full ? "다시 누르면 90점 이상" : "기준 점수를 만점으로"}
    @click=${() => { H.cut = full ? BASE : FULL; app.redraw(); }}>만점만</button>`;

  // 짜임(항목 117 판): 왼쪽 = 기준(점수 · 묶음 · 실제 이름) 위 + 학교별 수 아래, 오른쪽 = 명단. 주된 일 [홈페이지에 명단 보내기]는 머리(honorPushBtn)
  const bar = html`<div class="card" role="group" aria-label="우수자 기준"><div class="cb"><div class="nr-bar">
      <label class="cf"><span class="cf-l">기준 점수</span><input class="sel nr-cut" type="number" min="0" max="100" step="0.1" inputmode="decimal"
        aria-label="기준 점수" .value=${String(H.cut)} @change=${(e: Event) => { const el = e.target as HTMLInputElement; setCut(app, el.value, el); }}><span class="cf-l">점 이상</span></label>
      ${fullBtn}
      <div class="nr-chk" role="group" aria-label="넣을 묶음">${HONOR_GROUPS.map((k) => html`<label><input type="checkbox" .checked=${H.groups[k]} aria-label=${`묶음 ${GROUP_LABEL[k]}`}
        @change=${(e: Event) => { H.groups[k] = (e.target as HTMLInputElement).checked; app.redraw(); }}>${GROUP_LABEL[k]}</label>`)}</div>
      ${admin ? html`<label class="nr-chk"><input type="checkbox" .checked=${H.show} aria-label="이름 다 보기" @change=${(e: Event) => { H.show = (e.target as HTMLInputElement).checked; app.redraw(); }}>
        <b>이름 다 보기${shown ? " (홈페이지에는 가려서 나감)" : ""}</b></label>` : html`<span class="note">이름은 가려서 보입니다(이름 다 보기는 관리 권한).</span>`}
      ${shown && pushWhy && (subjOk || !canPush) ? html`<span class="note" id="nr-push-no">${pushWhy}</span>` : nothing}
    </div></div></div>`;
  return wrap(html`${why ?? nothing}${n ? duo([bar, html`
      <div class="card"><div class="ch"><h3>학교별</h3><span class="note">${schools.length}곳 · 줄을 누르면 명단을 그 학교만으로</span><span class="sp"></span>${sortBack(app, HS.school)}</div>
        <div class="cb flush"><div class="tbox"><table class="t nr-tbl" aria-label="학교별 우수자 수"><thead><tr>${sortTh(app, HS.school, "name", "학교")}${on.map((g) => sortTh(app, HS.school, g, GROUP_LABEL[g], { big: true }))}${sortTh(app, HS.school, "sum", "합계", { big: true })}</tr></thead>
          <tbody>${schoolRows.map(([s, c]) => { const id = idOf.get(s) ?? 0, on1 = filtered && H.school === id; return html`<tr class=${on1 ? "click pick" : "click"} tabindex="0" aria-pressed=${on1 ? "true" : "false"}
            title=${on1 ? "다시 누르면 모든 학교" : "명단을 이 학교만으로 거르기"} @click=${() => toggle(id)} @keydown=${(e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(id); } }}><td class="l">${s}</td>${on.map((g) => html`<td class="c num">${c[g] || 0}</td>`)}<td class="c num"><b>${sum(c)}</b></td></tr>`; })}</tbody>${tot}</table></div></div></div>`], html`
      <div class="card"><div class="ch"><h3>명단</h3>${filtered ? html`<span class="chip info">${pickedName}만 · ${picked.length}명</span><button class="btn sm" @click=${() => toggle(H.school)}>모든 학교 보기</button>` : nothing}<span class="note">${real ? "실제 이름(화면만) · 이름을 누르면 학생 요약" : "이름 가림"}</span><span class="sp"></span>${sortBack(app, HS.list)}</div>
        <div class="cb flush"><div class="tbox"><table class="t nr-tbl" aria-label="우수자 명단"><thead><tr>${sortTh(app, HS.list, "name", "이름")}${sortTh(app, HS.list, "school", "학교")}${sortTh(app, HS.list, "grade", "학년")}${sortTh(app, HS.list, "score", "점수", { big: true })}</tr></thead>
          <tbody>${rowsNow.map(({ r }) => html`<tr><td class="l">${nameCell(r)}</td><td class="l">${r.school_name}</td>
            <td class="c">${r.level}${r.grade}</td><td class="c num">${Number(r.score) >= FULL ? html`<b>${f1(Number(r.score))}</b>` : f1(Number(r.score))}</td></tr>`)}</tbody></table></div></div></div>`, "6+6")
    : html`${bar}<div class="card nr-mt"><div class="empty blank"><p>${cutText(H.cut)} 학생이 없습니다.</p>${otherExams(app, rows)}${takersOf(app, { sem: N.sem, period: N.period, school: 0, grade: 0, level: "" }) === 0 ? inputGo(app) : nothing}
      ${shown && !pushWhy ? html`<p class="note full" id="nr-push-why">명단이 비어 [홈페이지에 명단 보내기]는 꺼져 있습니다.</p>` : nothing}</div></div>`}`);
}

/** 빈 명단 아래: 지금 기준 점수에 드는 학생이 있는 이 학년도의 다른 시험 — 누르면 그 시험(찾기 시험 A07: 글로만 적혀 있어 위 시험 탭을 찾아 다시 골라야 했음). 최근 시험부터 */
function otherExams(app: App, rows: QRow[]): TemplateResult | typeof nothing {
  const o = SLOTS_NEW.filter((e) => e !== `${N.sem}-${N.period}`).map((e) => ({ e, l: e.replace("-", "학기 "), n: honorN(rows, e) })).filter((x) => x.n > 0);
  return o.length ? html`<div class="nr-bar" data-testid="honor-others"><span class="note">다른 시험의 ${cutText(H.cut)} 학생</span>${o.map((x) => html`<a class="btn" href=${withQ(href(app.ws, "naesin", "honor"), { ...app.route.q, e: x.e, h: 1 })}>${x.l} · ${x.n}명</a>`)}</div>` : nothing;
}

// ---- [홈페이지로 보내기](항목 99) ----
const PUSH_SUBJECTS = ["수학", "과학"];
/** 받는 쪽 합의 표기: 학교 하나면 그 이름, 여럿이면 "센터 전체" / 학년 하나면 "중2"·"고1", 여럿이면 중학생만 "중등 전체", 그 밖 "전체" */
export function pushLabels(rows: QRow[]): { school: string; grade: string } {
  const one = (xs: string[]) => (new Set(xs).size === 1 ? xs[0] : null);
  return { school: one(rows.map((r) => r.school_name)) ?? "센터 전체", grade: one(rows.map((r) => `${r.level}${r.grade}`)) ?? (rows.every((r) => r.level === "중") ? "중등 전체" : "전체") };
}
/** 명단으로 보내기(exam_honors_list): 미리 보기는 화면 자료를 서버가 보내는 줄과 같게(같은 계산 honorGroups → honorListPreview: 가린 이름 ·
 *  보내는 점수 · 보내는 순서 — 검수 Rv137 참고 2), 보낼 때는 시험·기준·묶음만 보내고
 *  명단은 서버가 성적 자료에서 다시 만든다(이름·점수를 화면이 보내지 않음). 기준은 규격 값(90 · 100)일 때만 부른다(단추가 막음) */
async function pushHonorsList(app: App, nm: string): Promise<void> {
  if (!PUSH_CUTS.includes(H.cut)) return;
  const rows = await honorReady(app);
  if (!rows || !PUSH_CUTS.includes(H.cut)) return;
  if (leftScreen("save")) return;
  const raw = honorGroups(rows, N.sem, N.period, H.cut, H.groups);
  const groups = honorListPreview(raw);
  const { school, grade } = pushLabels(raw.flatMap(([, v]) => v));
  const k = { center_id: N.center, school_year: N.year, semester: N.sem, period: N.period, subject: N.subject, cut: H.cut >= FULL ? FULL : BASE,
    groups: groups.map((g) => g.label) }; // 창을 연 때의 시험·기준·묶음(열린 동안 화면을 바꿔도 그대로)
  openHonorsListPushModal({ center: nm, year: k.school_year, semester: `${k.semester}학기`, exam: `${k.period}고사`, subject: k.subject,
    criteria: k.cut >= FULL ? "만점" : "90점 이상", school, grade, groups },
  (a) => api<PushOutcome>("naesinPushHonorsList", { ...k, ...a }));
}
