// 내신 › 우수자 이미지(명예의 전당, 원본 V-13·C-21, L2728~L2827).
//   대상 = 고른 학년도·학기·시험·과목·센터의 유효 점수 ≥ 기준(90 또는 만점). 학교·학년 고르기와 상관없이 센터 전체(원본과 같음).
//   묶음 중1·중2·중3·고등, 점수 → 학교 → 이름 순, 두 단. 문구 4칸(비우면 기본 문구). 계산·글자는 계산 파일(honorView·honorTexts).
//   이름: 저장 그림은 늘 가림. '실제 이름 확인'(화면만)은 관리 권한만(원본은 누구나 — '일부러 다름' D-09, Q-03).
//   저장: 흰·검은 배경 2장 / 흰만 / 검은만, 2배 크기 PNG, 파일 `학년도_학기_시험_내신우수_과목_배경.png`(원본 규칙). 글꼴·장식 그림은 저장소 안(Q-09·Q-17).
//   그림이 브라우저 캔버스 한도(image_save canvasFits)를 넘으면 학생 줄을 고르게 나눠 여러 쪽으로 저장(`…_1쪽_흰배경.png`, 그림 아래 '1/3'). 검수 L-2.
import { html, nothing, render, type TemplateResult } from "lit-html";
import { f1, HONOR_GROUPS, type HonorGroup, honorGroups, honorSplit, honorTexts, honorView, honorViewPages, maskName, nameDisp, type QRow } from "../../../shared/core/naesin_calc";
import { api } from "../../../shared/core/api";
import { krFontCss } from "../../../shared/core/font_kr";
import { href } from "../../../shared/core/route";
import { canvasFits, downloadUrl, imageName, imageOf, lastTheme, pngOf, rememberTheme, type Theme, TOO_BIG } from "../../../shared/ui/image_save";
import { openHonorsListPushModal, openHonorsPushModal, type PushOutcome } from "../../../shared/ui/homepage_push";
import { errMsg, openDialog, toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { N } from "./state";
import { centerName, qRows, wrap } from "./results";
import { honorPaper } from "./result_view";
import "./hof.css";
import HOF_CSS from "./hof.css?inline";

const GROUP_LABEL: Record<HonorGroup, string> = { 중1: "중1", 중2: "중2", 중3: "중3", 고등: "고등학교" };
const H = { cut: 90, groups: { 중1: true, 중2: true, 중3: true, 고등: true } as Record<HonorGroup, boolean>, t1: "", t2a: "", t2b: "", t3: "", show: false, theme: lastTheme(), save: "both", busy: false, pushing: false };
let fontAsked = false, WREATH = "";
const frame = () =>new Promise<void>((res) => requestAnimationFrame(() => res()));

export function honorMain(app: App): TemplateResult {
  // 글꼴·장식 그림은 이 탭을 처음 열 때 한 번만 불러온다(다른 화면을 여는 사람은 받지 않음). 미리 보기도 저장 그림과 같은 글꼴로
  if (!fontAsked) { fontAsked = true; void Promise.all([krFontCss(), import("./hof_wreath.webp?inline")]).then(([, w]) => { WREATH = w.default; app.redraw(); })
    .catch((e) => { fontAsked = false; toast(`그림 부품을 받지 못했습니다: ${errMsg(e)}`, "bad"); }); }
  if (!WREATH) return html`<div class="loading">불러오는 중…</div>`;
  const rows = qRows(app, false);
  if (!rows) return html`<div class="loading">불러오는 중…</div>`;
  const admin = can(app, "scores_naesin", "admin");
  const nm = centerName();
  const view = honorView(rows, N.sem, N.period, H.cut, H.groups, H.show && admin);
  const n = view.cols.flat().reduce((a, [, v]) => a + v.length, 0);
  const tx = honorTexts(nm, N.year, N.sem, N.period, H);
  const set = (k: "t1" | "t2a" | "t2b" | "t3") => (e: Event) => { H[k] = (e.target as HTMLInputElement).value.trim(); app.redraw(); };
  const fld = (lab: string, k: "t1" | "t2a" | "t2b" | "t3", ph: string, grow = false) =>
    html`<label class="fld ${grow ? "grow" : ""}"><span>${lab}</span><input .value=${H[k]} placeholder=${ph} aria-label=${lab} @change=${set(k)}></label>`;
  const save = async () => {
    if (H.busy) return;
    H.busy = true; app.redraw();
    try { await saveImages(app, nm); } catch (e) { toast(errMsg(e), "bad"); }
    H.busy = false; app.redraw();
  };
  const canPush = app.ws === "weiz" && admin, pushOk = PUSH_SUBJECTS.includes(N.subject);
  const push = async () => {
    if (H.busy || H.pushing) return;
    H.pushing = true; app.redraw();
    try { await pushHonors(app, nm); } catch (e) { toast(errMsg(e), "bad"); }
    H.pushing = false; app.redraw();
  };
  const rawGroups = H.show && admin ? honorGroups(rows, N.sem, N.period, H.cut, H.groups) : [];
  const stuLinks = rawGroups.flatMap(([, list]) => list).filter((r) => !!r.student_id);
  return wrap(html`
    <div class="card" style="margin-bottom:14px"><div class="cb">
      <div class="nr-set">
        <label class="fld"><span>대상</span><select aria-label="대상" @change=${(e: Event) => { H.cut = Number((e.target as HTMLSelectElement).value) || 90; app.redraw(); }}>
          <option value="90" ?selected=${H.cut < 100}>90점 이상</option><option value="100" ?selected=${H.cut >= 100}>만점만</option></select></label>
        <div class="fld"><span>넣을 묶음</span><div class="nr-chk">${HONOR_GROUPS.map((k) => html`<label><input type="checkbox" .checked=${H.groups[k]} aria-label=${`묶음 ${GROUP_LABEL[k]}`}
          @change=${(e: Event) => { H.groups[k] = (e.target as HTMLInputElement).checked; app.redraw(); }}>${GROUP_LABEL[k]}</label>`)}</div></div>
        ${fld("맨 위 문구", "t1", `${nm} 명예의 전당`, true)}${fld("가운데 큰 글씨 1줄", "t2a", nm)}${fld("가운데 큰 글씨 2줄", "t2b", "내신우수")}${fld("리본 문구", "t3", `${N.year}학년도 ${N.sem}학기 ${N.period}고사`)}
      </div>
      <div class="nr-bar" style="margin-top:12px">
        <div class="seg" role="tablist" aria-label="보기 배경" style="flex:none">${(["dark", "light"] as Theme[]).map((t) => html`<button role="tab" class=${H.theme === t ? "on" : ""} aria-selected=${H.theme === t}
          @click=${() => { H.theme = t; rememberTheme(t); app.redraw(); }}>${t === "dark" ? "검은 배경 보기" : "흰 배경 보기"}</button>`)}</div>
        ${admin ? html`<label class="nr-chk"><input type="checkbox" .checked=${H.show} aria-label="실제 이름 확인" @change=${(e: Event) => { H.show = (e.target as HTMLInputElement).checked; app.redraw(); }}>
          <b>실제 이름 확인 (화면만, 저장 이미지는 항상 가림)</b></label>` : html`<span class="note">이름은 가려서 보입니다(실제 이름 확인은 관리 권한).</span>`}
        <div class="sp"></div>
        <span class="chip">${n}명</span>
        <select class="sel" style="width:auto" aria-label="저장 종류" @change=${(e: Event) => { H.save = (e.target as HTMLSelectElement).value; }}>
          <option value="both" ?selected=${H.save === "both"}>흰·검은 배경 2장</option><option value="light" ?selected=${H.save === "light"}>흰 배경만</option><option value="dark" ?selected=${H.save === "dark"}>검은 배경만</option></select>
        ${canPush ? html`<button class="btn" ?disabled=${!n || H.busy || H.pushing || !pushOk} title=${pushOk ? "가명 이미지를 홈페이지 검토 대기로 보냅니다" : "홈페이지에는 수학·과학만 보낼 수 있습니다"}
          @click=${push}>${H.pushing ? "이미지 만드는 중…" : "홈페이지로 보내기"}</button>
          <button class="btn" ?disabled=${!n || H.busy || H.pushing || !pushOk} title=${pushOk ? "가린 이름 명단을 홈페이지 검토 대기로 보냅니다" : "홈페이지에는 수학·과학만 보낼 수 있습니다"}
          @click=${() => pushHonorsList(app, nm)}>명단으로 홈페이지 보내기</button>` : nothing}
        <button class="btn pri" ?disabled=${!n || H.busy || H.pushing} @click=${save}>${H.busy ? "저장 중…" : "이미지로 저장"}</button>
      </div></div></div>
    ${n ? html`<div class="nr-stagebox print">${honorPaper(H.theme, tx, nm, view.groups, view.cols, WREATH)}</div>`
      : html`<div class="card"><div class="empty">${H.cut >= 100 ? "만점" : `${H.cut}점 이상`} 학생이 없습니다</div></div>`}
    ${stuLinks.length ? html`<div class="card nr-mt"><div class="ch"><h3>우수자 학생 바로가기</h3><span class="note">${stuLinks.length}명</span></div>
      <div class="cb nr-stulinks">${stuLinks.map((r) => html`<a href=${href(app.ws, "students", r.student_id!)}>${nameDisp(r.name, r.name_no)} <span class="note">(${r.school_name} · ${f1(Number(r.score))})</span></a>`)}</div></div>` : nothing}`);
}

type View = ReturnType<typeof honorView>;
type Texts = ReturnType<typeof honorTexts>;
const offStage = (): HTMLDivElement => { const s = document.createElement("div"); s.className = "nr-off"; document.body.appendChild(s); return s; };
const dropStage = (s: HTMLDivElement) => { render(nothing, s); s.remove(); };
/** 화면 밖 무대에 그림 한 장(늘 가림 view)을 그리고 글꼴까지 기다린다 */
async function drawn(stage: HTMLDivElement, t: Theme, tx: Texts, nm: string, v: View, page: string): Promise<HTMLElement> {
  render(honorPaper(t, tx, nm, v.groups, v.cols, WREATH, page), stage);
  await frame();
  await document.fonts.ready;
  return stage.firstElementChild as HTMLElement;
}
/** 모든 쪽이 캔버스 한도 안에 드는 가장 적은 쪽 수(쪽 수를 하나씩 늘려 봄). 못 맞추면 TOO_BIG */
async function pageCount(rows: QRow[], tx: Texts, nm: string, stage: HTMLDivElement): Promise<number> {
  for (let n = 1; n <= 40; n++) {
    const vs = honorViewPages(rows, N.sem, N.period, H.cut, H.groups, false, n);
    let ok = true;
    for (const v of vs) {
      const el = await drawn(stage, "light", tx, nm, v, vs.length > 1 ? `${vs.length}/${vs.length}` : "");
      if (!canvasFits(el.offsetWidth, el.offsetHeight)) { ok = false; break; }
    }
    if (ok) return vs.length;
    if (vs.length < n) break; // 학생 수보다 더 나눌 수 없음
  }
  throw new Error(TOO_BIG);
}

/** 화면 밖에 다시 그려(이름은 늘 가림) 배경마다 PNG 로 저장. 한 장이 캔버스 한도를 넘으면 쪽 수를 늘려 다시 나눔 */
async function saveImages(app: App, nm: string): Promise<void> {
  const rows = qRows(app, false) ?? [];
  const tx = honorTexts(nm, N.year, N.sem, N.period, H);
  const kinds = (["light", "dark"] as Theme[]).filter((t) => H.save === "both" || H.save === t);
  const css = HOF_CSS + (await krFontCss());
  const base = `${N.year}학년도_${N.sem}학기_${N.period}_내신우수_${N.subject}`;
  const stage = offStage();
  try {
    const pages = honorViewPages(rows, N.sem, N.period, H.cut, H.groups, false, await pageCount(rows, tx, nm, stage));
    for (const [i, v] of pages.entries()) for (const t of kinds) {
      const page = pages.length > 1 ? `${i + 1}/${pages.length}` : "";
      downloadUrl(await pngOf(await drawn(stage, t, tx, nm, v, page), css, t), imageName(pages.length > 1 ? `${base}_${i + 1}쪽` : base, t));
    }
    const what = kinds.length === 2 ? "흰 배경·검은 배경" : `${kinds[0] === "light" ? "흰" : "검은"} 배경`;
    toast(pages.length > 1 ? `학생이 많아 ${pages.length}쪽으로 나눠 ${what} 이미지 ${pages.length * kinds.length}장을 저장했습니다.`
      : kinds.length === 2 ? "흰 배경·검은 배경 이미지 2장을 저장했습니다." : `${what} 이미지를 저장했습니다.`, "ok");
  } finally { dropStage(stage); }
}

// ---- [홈페이지로 보내기](항목 99) ----
const PUSH_SUBJECTS = ["수학", "과학"];
/** 받는 쪽 합의 표기: 학교 하나면 그 이름, 여럿이면 "센터 전체" / 학년 하나면 "중2"·"고1", 여럿이면 중학생만 "중등 전체", 그 밖 "전체" */
export function pushLabels(rows: QRow[]): { school: string; grade: string } {
  const one = (xs: string[]) => (new Set(xs).size === 1 ? xs[0] : null);
  return { school: one(rows.map((r) => r.school_name)) ?? "센터 전체", grade: one(rows.map((r) => `${r.level}${r.grade}`)) ?? (rows.every((r) => r.level === "중") ? "중등 전체" : "전체") };
}
/** 여러 쪽으로 나뉠 때 보낼 쪽 고르기(받는 쪽은 한 번에 그림 한 장). 취소 = -1(✕ 로 닫으면 아무것도 하지 않음) */
function pickPage(counts: number[]): Promise<number> {
  return new Promise((res) => {
    openDialog("보낼 쪽 고르기", (close) => html`<div class="db"><p style="margin:0 0 12px">학생이 많아 이미지가 ${counts.length}쪽으로 나뉩니다. 홈페이지에는 한 번에 한 쪽씩 보냅니다.</p>
      <div style="display:flex;flex-wrap:wrap;gap:8px">${counts.map((c, i) => html`<button class="btn" @click=${() => { close(); res(i); }}>${i + 1}쪽 (${c}명)</button>`)}</div></div>
      <div class="df"><button class="btn" @click=${() => { close(); res(-1); }}>취소</button></div>`);
  });
}
/** 보내기 창 열기: 이름은 늘 가린 그림(real = false)만 만든다 — 화면의 실제 이름 확인과 상관없음. 그림은 WebP 먼저(imageOf) */
async function pushHonors(app: App, nm: string): Promise<void> {
  const rows = qRows(app, false) ?? [];
  const tx = honorTexts(nm, N.year, N.sem, N.period, H);
  const css = HOF_CSS + (await krFontCss());
  const stage = offStage();
  let np = 1;
  try { np = await pageCount(rows, tx, nm, stage); } finally { dropStage(stage); }
  const views = honorViewPages(rows, N.sem, N.period, H.cut, H.groups, false, np);
  const parts = honorSplit(honorGroups(rows, N.sem, N.period, H.cut, H.groups), np).map((g) => g.flatMap(([, v]) => v));
  H.pushing = false; app.redraw();
  const i = parts.length > 1 ? await pickPage(parts.map((p) => p.length)) : 0;
  if (i < 0) return;
  const { school, grade } = pushLabels(parts[i]), page = parts.length > 1 ? `${i + 1}/${parts.length}` : "";
  const k = { center_id: N.center, school_year: N.year, semester: N.sem, period: N.period, subject: N.subject }; // 창을 연 때의 시험(열린 동안 화면을 바꿔도 그대로)
  openHonorsPushModal({ center: nm, year: k.school_year, semester: `${k.semester}학기`, exam: `${k.period}고사`, subject: k.subject, people: parts[i].length, school, grade },
    async (t) => { const st = offStage(); try { return await imageOf(await drawn(st, t, tx, nm, views[i], page), css, t); } finally { dropStage(st); } },
    (a) => api<PushOutcome>("naesinPushHonors", { ...k, school_name: school, grade, ...a }));
}
/** 명단으로 보내기(exam_honors_list): 미리 보기는 화면 자료를 가린 이름으로(같은 계산 honorGroups·maskName), 보낼 때는 시험·기준·묶음만 보내고
 *  명단은 서버가 성적 자료에서 다시 만든다(이름·점수를 화면이 보내지 않음) */
function pushHonorsList(app: App, nm: string): void {
  const raw = honorGroups(qRows(app, false) ?? [], N.sem, N.period, H.cut, H.groups);
  const groups = raw.map(([label, rs]) => ({ label, rows: rs.map((r) => ({ name: maskName(r.name), school: r.school_name, grade: `${r.level}${r.grade}`, score: Number(r.score) })) }));
  const { school, grade } = pushLabels(raw.flatMap(([, v]) => v));
  const k = { center_id: N.center, school_year: N.year, semester: N.sem, period: N.period, subject: N.subject, cut: H.cut >= 100 ? 100 : 90,
    groups: groups.map((g) => g.label) }; // 창을 연 때의 시험·기준·묶음(열린 동안 화면을 바꿔도 그대로)
  openHonorsListPushModal({ center: nm, year: k.school_year, semester: `${k.semester}학기`, exam: `${k.period}고사`, subject: k.subject,
    criteria: k.cut >= 100 ? "만점" : "90점 이상", school, grade, groups },
  (a) => api<PushOutcome>("naesinPushHonorsList", { ...k, ...a }));
}
