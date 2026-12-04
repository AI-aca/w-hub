// 성적 › 내신 › 우수자 이미지(명예의 전당, 원본 V-13·C-21, L2728~L2827).
//   대상 = 고른 학년도·학기·시험·과목·센터의 유효 점수 ≥ 기준(90 또는 만점). 학교·학년 고르기와 상관없이 센터 전체(원본과 같음).
//   묶음 중1·중2·중3·고등, 점수 → 학교 → 이름 순, 두 단. 문구 4칸(비우면 기본 문구). 계산·글자는 계산 파일(honorView·honorTexts).
//   이름: 저장 그림은 늘 가림. '실제 이름 확인'(화면만)은 관리 권한만(원본은 누구나 — '일부러 다름' D-09, Q-03).
//   저장: 흰·검은 배경 2장 / 흰만 / 검은만, 2배 크기 PNG, 파일 `학년도_학기_시험_내신우수_과목_배경.png`(원본 규칙). 글꼴·장식 그림은 저장소 안(Q-09·Q-17).
import { html, nothing, render, type TemplateResult } from "lit-html";
import { examName, HONOR_GROUPS, type HonorGroup, honorTexts, honorView } from "../../../shared/core/naesin_calc";
import { krFontCss } from "../../../shared/core/font_kr";
import { downloadUrl, imageName, lastTheme, pngOf, rememberTheme, type Theme } from "../../../shared/ui/image_save";
import { errMsg, toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { N } from "./state";
import { centerName, qRows, wrap } from "./results";
import { honorPaper } from "./result_view";
import "./hof.css";
import HOF_CSS from "./hof.css?inline";

const H = { cut: 90, groups: { 중1: true, 중2: true, 중3: true, 고등: true } as Record<HonorGroup, boolean>, t1: "", t2a: "", t2b: "", t3: "", show: false, theme: lastTheme(), save: "both", busy: false };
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
  return wrap(html`<div class="nr-ptitle"><h2>우수자 이미지 (명예의 전당)</h2><span class="note">${N.subject} · ${examName(N.year, N.sem, N.period)} · ${nm} · ${n}명</span></div>
    <div class="card" style="margin-bottom:14px"><div class="cb">
      <div class="nr-set">
        <label class="fld"><span>대상</span><select aria-label="대상" @change=${(e: Event) => { H.cut = Number((e.target as HTMLSelectElement).value) || 90; app.redraw(); }}>
          <option value="90" ?selected=${H.cut < 100}>90점 이상</option><option value="100" ?selected=${H.cut >= 100}>만점만</option></select></label>
        <div class="fld"><span>넣을 묶음</span><div class="nr-chk">${HONOR_GROUPS.map((k) => html`<label><input type="checkbox" .checked=${H.groups[k]} aria-label=${`묶음 ${k}`}
          @change=${(e: Event) => { H.groups[k] = (e.target as HTMLInputElement).checked; app.redraw(); }}>${k}</label>`)}</div></div>
        ${fld("맨 위 문구", "t1", `${nm} 명예의 전당`, true)}${fld("가운데 큰 글씨 1줄", "t2a", nm)}${fld("가운데 큰 글씨 2줄", "t2b", "내신우수")}${fld("리본 문구", "t3", `${N.year}학년도 ${N.sem}학기 ${N.period}고사`)}
      </div>
      <div class="nr-bar" style="margin-top:12px">
        <div class="seg" role="tablist" aria-label="보기 배경" style="flex:none">${(["dark", "light"] as Theme[]).map((t) => html`<button role="tab" class=${H.theme === t ? "on" : ""} aria-selected=${H.theme === t}
          @click=${() => { H.theme = t; rememberTheme(t); app.redraw(); }}>${t === "dark" ? "검은 배경 보기" : "흰 배경 보기"}</button>`)}</div>
        ${admin ? html`<label class="nr-chk"><input type="checkbox" .checked=${H.show} aria-label="실제 이름 확인" @change=${(e: Event) => { H.show = (e.target as HTMLInputElement).checked; app.redraw(); }}>
          <b>실제 이름 확인 (화면만, 저장 이미지는 항상 가림)</b></label>` : html`<span class="note">이름은 가려서 보입니다(실제 이름 확인은 관리 권한).</span>`}
        <div class="sp"></div>
        <select class="sel" style="width:auto" aria-label="저장 종류" @change=${(e: Event) => { H.save = (e.target as HTMLSelectElement).value; }}>
          <option value="both" ?selected=${H.save === "both"}>흰·검은 배경 2장</option><option value="light" ?selected=${H.save === "light"}>흰 배경만</option><option value="dark" ?selected=${H.save === "dark"}>검은 배경만</option></select>
        <button class="btn pri" ?disabled=${!n || H.busy} @click=${save}>${H.busy ? "저장 중…" : "이미지 저장"}</button>
      </div></div></div>
    ${n ? html`<div class="nr-stagebox">${honorPaper(H.theme, tx, nm, view.groups, view.cols, WREATH)}</div>`
      : html`<div class="card"><div class="empty">${H.cut >= 100 ? "만점" : `${H.cut}점 이상`} 학생이 없습니다</div></div>`}`);
}

/** 화면 밖에 다시 그려(이름은 늘 가림) 배경마다 PNG 로 저장 */
async function saveImages(app: App, nm: string): Promise<void> {
  const rows = qRows(app, false) ?? [];
  const view = honorView(rows, N.sem, N.period, H.cut, H.groups, false);
  const tx = honorTexts(nm, N.year, N.sem, N.period, H);
  const kinds = (["light", "dark"] as Theme[]).filter((t) => H.save === "both" || H.save === t);
  const css = HOF_CSS + (await krFontCss());
  const base = `${N.year}학년도_${N.sem}학기_${N.period}_내신우수_${N.subject}`;
  const stage = document.createElement("div");
  stage.className = "nr-off";
  document.body.appendChild(stage);
  try {
    for (const t of kinds) {
      render(honorPaper(t, tx, nm, view.groups, view.cols, WREATH), stage);
      await frame();
      await document.fonts.ready;
      downloadUrl(await pngOf(stage.firstElementChild as HTMLElement, css, t), imageName(base, t));
    }
    toast(kinds.length === 2 ? "흰 배경·검은 배경 이미지 2장을 저장했습니다." : `${kinds[0] === "light" ? "흰" : "검은"} 배경 이미지를 저장했습니다.`, "ok");
  } finally { render(nothing, stage); stage.remove(); }
}
