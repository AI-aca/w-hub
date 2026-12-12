// 모의고사 › 성적표(원본 성적표 출력 탭 L1678~L1784): 학생 1명 = A4 2쪽. 학생 고르기(이름 찾기 · 학생 · ◀ ▶)는 조건 줄 끝(cond.ts),
// 센터·학년·과거 자료 보기도 조건 줄 하나에서 고른다(본문에 고르기 칸을 겹쳐 두지 않음). 본문 = 평균 칩 · 내보내기 단추 두 묶음 · 성적표.
//   이 학생: [인쇄] [PDF로 저장] [이미지로 저장] · 일괄 (N명): [일괄 PDF (ZIP)] [일괄 ZIP 이미지] — 원본 1d05daa 의 두 묶음(문서 64)
// 숫자·글자는 report_view.ts(원본과 같은 구조), 계산은 계산 파일. 석차·백분위·기본 평균은 늘 시험 전체(전 센터·보존용 기록 포함).
// 평균을 직접 고르면 고른 평균이 모든 학생·일괄 내보내기에 똑같이 들어간다(C-15). 다른 시험을 열면 기본값으로 돌아간다(원본과 같음).
import { html, type TemplateResult } from "lit-html";
import { ref } from "lit-html/directives/ref.js";
import { avgList } from "../../shared/core/mock_calc";
import { ask, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { type Opt, stuPick } from "./cond";
import { calcOf, labelOf, M, type Sheet, shown, stuKey, toCalc, visible } from "./state";
import { avgBar, fitPages, reportPages } from "./report_view";
import { frame, print, RP, saveImages, savePdf, whoOf, zipAll } from "./report_export";
import "./report.css";

/** 학생 목록(가나다순): list = 조건 줄의 센터·학년 안, all = 이름 찾기(전체 센터, 과거 자료는 보기를 켤 때만) */
function people(s: Sheet): { list: (Opt & { i: number })[]; all: Opt[] } {
  const opt = (i: number) => ({ i, key: stuKey(s.takers[i]), label: `${labelOf(s.takers[i])} (${s.takers[i].center})`, center: s.takers[i].center });
  const by = (a: Opt, b: Opt) => a.label.localeCompare(b.label, "ko");
  const idx = s.takers.map((_, i) => i);
  return { list: idx.filter((i) => shown(s.takers[i])).map(opt).sort(by), all: idx.filter((i) => visible(s.takers[i])).map(opt).sort(by) };
}
function current(s: Sheet): { list: (Opt & { i: number })[]; all: Opt[]; cur: (Opt & { i: number }) | undefined } {
  const p = people(s);
  return { ...p, cur: p.list.find((x) => x.key === M.stu) ?? p.list[0] };
}

/** 조건 줄 끝의 학생 고르기 + 요약 글 */
export function reportCond(app: App, s: Sheet): { extra: TemplateResult; label: string } {
  const { list, all, cur } = current(s);
  return { extra: stuPick(app, { all, list, cur: cur?.key ?? "", id: "mk-rp-names" }), label: cur ? cur.label : "" };
}
/** 성적표 머리의 주 단추는 두지 않는다(내보내기 다섯 단추는 같은 무게로 본문 두 묶음에) */
export const reportPrimary = (_app: App, _s: Sheet): TemplateResult | undefined => undefined;

export function reportMain(app: App, s: Sheet): TemplateResult {
  if (RP.examId !== s.exam.id) Object.assign(RP, { examId: s.exam.id, mode: "default", sel: [] });
  const k = calcOf(s), ex = toCalc(s);
  if (!k.N) return html`<div class="content"><div class="card"><div class="empty">입력된 학생이 없습니다. [성적 입력]에서 + 학생 넣기로 응시자를 넣고 점수를 입력하세요.</div></div></div>`;
  const { list, cur } = current(s);
  const ids = list.map((p) => p.i);
  const bar = html`<div class="mk-pbar no-print">
      <span class="mk-grp" role="group" aria-label="이 학생"><span class="note">이 학생</span>
        <button class="btn" ?disabled=${!cur} @click=${() => print(app)}>인쇄</button>
        <button class="btn" ?disabled=${!cur || RP.busy} @click=${() => cur && savePdf(app, ex, k, s, cur.i)}>PDF로 저장</button>
        <button class="btn" title="이 학생 성적표를 문자·카톡용 JPG 2장(1쪽·2쪽)으로 저장" ?disabled=${!cur || RP.busy} @click=${() => cur && saveImages(app, ex, k, s, cur.i)}>이미지로 저장</button></span>
      <span class="mk-grp" role="group" aria-label="일괄"><span class="note">일괄 (${list.length}명)</span>
        <button class="btn" title="고른 센터·학년 학생 PDF를 ZIP으로" ?disabled=${!list.length || RP.busy} @click=${() => zipAll(app, s, ex, k, ids, "pdf")}>일괄 PDF (ZIP)</button>
        <button class="btn" title="문자·카톡 전송용: 고른 센터·학년 학생마다 JPG 2장(1쪽·2쪽)을 ZIP으로" ?disabled=${!list.length || RP.busy} @click=${() => zipAll(app, s, ex, k, ids, "img")}>일괄 ZIP 이미지</button></span>
      ${RP.busy ? html`<span class="note" role="status">만드는 중…</span>` : ""}
    </div>`;
  if (!cur) return html`<div class="content">${bar}<div class="card"><div class="empty">고른 센터·학년에 해당하는 학생이 없습니다. 위 조건 줄에서 [전체 센터]·[전체 학년]을 고르세요.</div></div></div>`;
  const onPick = async (key: string, e: Event) => {
    const cb = e.target as HTMLInputElement;
    if (key === "default") { // 기본값으로 되돌리기
      if (RP.mode === "default") { cb.checked = true; return; }
      RP.mode = "default"; toast("기본값으로 돌아갔습니다."); app.redraw(); return;
    }
    const box = cb.closest(".avgbar")!;
    const sel = [...box.querySelectorAll<HTMLInputElement>("input[data-avg]:checked")].map((x) => x.dataset.avg!).filter((x) => x !== "default");
    if (!sel.length) { cb.checked = true; toast("평균은 하나 이상 골라야 합니다."); return; }
    if (RP.mode === "default") {
      cb.checked = !cb.checked; // 확인 전에는 그대로
      if (!(await ask("평균 직접 고르기", "기본값은 학생마다 '자기 학년 평균 + 윗학년 평균'이 자동으로 들어갑니다(학년이 없으면 전체 평균). 평균을 직접 고르면 고른 평균이 모든 학생 성적표에 똑같이 들어갑니다(일괄 PDF·이미지 포함). 직접 고르시겠습니까? [기본값]을 누르면 언제든 되돌릴 수 있습니다.", "직접 고르기"))) return;
      RP.mode = "pick";
    }
    RP.sel = sel; app.redraw();
  };
  const AVS = avgList(ex, k, cur.i, RP.mode, RP.sel);
  return html`<div class="content">${bar}
    ${avgBar(ex, k, cur.i, { mode: RP.mode, sel: RP.sel }, onPick)}
    <p class="note no-print" style="margin:0 0 8px">백분위는 석차 ÷ 응시자 수입니다(작을수록 상위, 예: 3.0% = 상위 3%). 석차·백분위·평균은 이 시험 응시자 전체(전 센터) 기준입니다.</p>
    <div class="mrp-wrap" ${ref((el) => { if (el) void frame().then(() => fitPages(el as HTMLElement)); })}>${reportPages(ex, k, cur.i, AVS, whoOf(s, cur.i))}</div>
  </div>`;
}
