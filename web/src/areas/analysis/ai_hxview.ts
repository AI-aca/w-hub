// 시험지 사진·PDF 올려 분석(항목 150) — 한글 변환 전용(mode hwpx, 총괄 결정 1)의 검수 카드: ①② 뒤 ⑤ 원문 확인 → [한글 내려받기].
//   저장된 시험(문항 입력)은 바꾸지 않는다 — 확정 단추가 없다. 같은 원문으로 [분석·총평 이어 하기](anaAiRedo analyze — 서버가 mode 를 full 로 바꿈)를 누르면
//   ③ 문항 분석으로 이어지고 그 뒤는 보통 검수(ai_view.ts review)와 같다(④ 총평은 확정 뒤 확정한 문항으로). 이미 저장된 시험이 있으면 중복 경고를 한 번 묻는다(dup_ok).
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { AIS, follow, type Run } from "./ai_state";
import { checkNotes, gapNotes, pages } from "./ai_checks";
import { orientLine } from "./ai_words";
import { openTranscript } from "./ai_text";
import { downloadRunHwpx } from "./ai_hwpx";
import { cancelRun } from "./ai_view";

/** busy: 한글 파일 만들기·분석 이어 하기를 보내는 중 · making: 그중 한글 파일 만들기(단추 글자용) */
const HV = { busy: false, making: false };
const title = (r: Run) => `${r.school} ${r.grade}학년 ${r.semester}학기 ${r.period} ${r.subject}`;

export function hxReview(app: App, r: Run, ed: boolean): TemplateResult {
  const n = AIS.got?.checks?.points.n ?? 0;
  return html`<div class="card ai-card" role="region" aria-label="한글 변환 검수"><div class="ch"><h3>한글 변환 · ${title(r)}</h3>
    <span class="note">시험지 글자를 모두 읽었습니다. 원문을 확인한 뒤 한글 파일로 받으세요(저장된 시험은 바꾸지 않습니다).</span></div>
    <div class="cb">
    ${gapNotes().map((g) => html`<p class="ai-warn" role="alert">${g}</p>`)}
    ${checkNotes(r).map((g) => html`<p class=${g.warn ? "ai-warn" : "note"} role=${g.warn ? "alert" : "status"} data-testid="ai-check">${g.t}</p>`)}
    ${orientLine() ? html`<p class="note" role="status" data-testid="ai-orient">${orientLine()}</p>` : nothing}
    ${n ? nothing : html`<p class="ai-warn" role="alert">원문에서 문항을 찾지 못했습니다. [원문 보기·고치기]로 확인해 주세요.</p>`}
    <div class="an-tools" style="margin-top:12px">
      <button class="btn" @click=${() => void pages()}>쪽 그림 보기</button>
      <button class="btn" @click=${() => void openTranscript(app)}>${ed ? "원문 보기·고치기" : "원문 보기"}</button>
      <button class="btn pri" ?disabled=${HV.busy || !n} @click=${() => void hwpx(app, r)}>${HV.making ? "한글 파일 만드는 중…" : "한글 내려받기"}</button>
      ${ed ? html`<span class="sp"></span><button class="btn" ?disabled=${HV.busy || AIS.acting} @click=${() => void more(app)}>분석·총평 이어 하기</button>
        <button class="btn" ?disabled=${HV.busy || AIS.acting} @click=${() => void cancelRun(app)}>분석 취소</button>` : nothing}</div>
    </div></div>`;
}

async function hwpx(app: App, r: Run): Promise<void> {
  if (HV.busy) return;
  HV.busy = HV.making = true; app.redraw();
  try { await downloadRunHwpx(r); } catch (e) { toast(`한글 파일을 만들지 못했습니다: ${errMsg(e)}`, "bad"); } finally { HV.busy = HV.making = false; app.redraw(); }
}

/** 같은 원문으로 ③ 분석 · ④ 총평 이어 하기. 저장된 시험이 있으면 중복 경고를 보고 한 번 더 묻는다 */
async function more(app: App): Promise<void> {
  if (HV.busy || AIS.acting) return;
  if (!(await ask("분석·총평 이어 하기", "지금 원문으로 AI 문항 분석을 이어서 합니다. AI 요금이 듭니다. 끝나면 검수한 뒤 확정해야 문항 입력에 들어가고, 총평은 확정한 문항으로 씁니다.", "이어 하기"))) return;
  const id = AIS.runId;
  const go = async (dup: boolean): Promise<void> => {
    try {
      await api("anaAiRedo", { run_id: id, what: "analyze", dup_ok: dup });
      toast("분석을 시작했습니다.", "ok");
      if (AIS.runId === id) { AIS.draft = null; follow(app, id); } // 답을 기다리는 사이 다른 시험으로 옮겼으면 그 시험의 초안 · 카드는 그대로
    } catch (e) {
      if (!dup && e instanceof ApiError && e.code === "duplicate") {
        if (await ask("이미 등록된 시험입니다", `${errMsg(e)} 그래도 이 원문으로 분석할까요? 확정하면 지금 내용은 이전 버전으로 보관됩니다.`, "그래도 분석")) await go(true);
        return;
      }
      toast(errMsg(e), "bad");
    }
  };
  if (HV.busy || AIS.acting) return;
  HV.busy = true; app.redraw();
  try { await go(false); } finally { HV.busy = false; app.redraw(); }
}
