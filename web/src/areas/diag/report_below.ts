// 온라인 진단 › 성적표 보기 창의 종이 아래(인쇄 안 됨): 평균 보이기 · 인쇄 모양 · 등록 학급 · 코멘트 고치기와 AI 로 만들기.
//   평균 보이기(원본 setReportAvgMode 6393 '모두 · 전체만 · 학급만' + 최저학급 칸) · 인쇄 모양(원본 printReport 9572 의 가로/세로) · 문항별 정답표(원본 '문항별 상세 보기').
//   등록 학급(원본 warnClassChange05 6315 · saveReportData 의 SAVE_STUDENT_CLASS): 고르면 그 학급 평균으로 바로 다시 그리고, 추천 학급과 다르면 먼저 묻는다.
//     [등록 학급 저장] = 응시 기록의 학급을 바꿔 저장(diagAttemptSave — 편집 권한, 응시 기록 판(ver)으로 그사이 바뀜을 막음). 보기 권한은 비교만.
//   코멘트: 칸마다 [저장](판으로 그사이 바뀜을 막음) · 종합·영역 칸마다 [AI 로 다시 만들기](원본 regenerateSectionComment 9941 · regenerateOverallComment 10091) ·
//     [AI 로 모두 만들기](원본 regenerateAllComments 10121 — 영역 먼저, 종합은 그 영역 코멘트를 넣어). 만들기 전에 기준 학급을 묻고(원본 confirmAndSyncClass05 6334),
//     만든 뒤에는 바로 앞 글로 [이전 글 되살리기](칸에 옛 글을 넣음 — [저장]을 눌러야 바뀜).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { SECTIONS } from "../../shared/core/diag_calc";
import { ask } from "../../shared/ui/dialog";
import { redrawViewer, reloadViewer } from "../../shared/ui/paper_viewer";
import { grow } from "../../shared/ui/textbox";
import { errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { type AvgMode, type Comment, commentOf, type Rep, V } from "./report_sheet";

/** 보기 창 상태: 학생마다 고른 학급 · 받은 성적표 · 고치던 코멘트(열쇠 = 응시 id|kind|section) · AI 직전 글 */
export const R = { cls: new Map<string, string>(), cache: new Map<string, Rep>(), edit: new Map<string, string>(), prev: new Map<string, string>(), busy: false };
/** 등록 학급을 저장했을 때 목록 줄도 바꾸게(report.ts 가 넣음) */
export const hooks = { classSaved: (_id: number, _cls: string, _ver: number): void => {} };

/** 보기 창 아래에서 고치고 저장하지 않은 코멘트가 있는지 */
export const commentDirty = (): boolean => [...R.edit].some(([k, v]) => {
  const [id, kind, section] = k.split("|"), r = R.cache.get(id);
  return v !== ((r && commentOf(r, kind, section)?.body) ?? "");
});

const MODES: { k: AvgMode; label: string }[] = [{ k: "all", label: "모두" }, { k: "overall", label: "전체만" }, { k: "class", label: "학급만" }];

export function below(app: App, key: string): TemplateResult {
  const r = R.cache.get(key);
  if (!r) return html``;
  const ed = can(app, "scores_diag", "editor"), a = r.attempt;
  const picked = R.cls.get(key) ?? r.chosen;
  const opts = [...new Set([...r.classes, a.class_name, r.chosen].filter(Boolean))];
  const pick = async (v: string) => {
    if (v && r.recommend && v !== r.recommend && !(await ask("학급 고르기", `추천 학급은 ‘${r.recommend}’입니다. ‘${v}’(으)로 고를까요?`, "고르기"))) { redrawViewer(); return; }
    R.cls.set(key, v); reloadViewer();
  };
  const saveClass = async () => {
    R.busy = true; redrawViewer();
    try {
      const x = await api<{ conflict?: boolean }>("diagAttemptSave", { id: a.id, ver: a.ver, values: { class_name: picked } });
      if (x.conflict) toast("그사이 다른 분이 이 응시 기록을 고쳤습니다. 다시 불러온 뒤 고르세요.", "bad");
      else { toast(`등록 학급을 ‘${picked || "없음"}’(으)로 저장했습니다.`, "ok"); hooks.classSaved(a.id, picked, a.ver + 1); }
      R.cls.delete(key); reloadViewer();
    } catch (e) { toast(errMsg(e), "bad"); }
    R.busy = false; redrawViewer();
  };
  return html`<div class="dr-below" data-testid="diag-report-below">
    <div class="diag-row"><span class="cf-l">평균 보이기</span>
      <div class="seg" role="group" aria-label="평균 보이기">${MODES.map((m) => html`<button class=${V.mode === m.k ? "on" : ""} aria-pressed=${V.mode === m.k ? "true" : "false"}
        @click=${() => { V.mode = m.k; reloadViewer(); }}>${m.label}</button>`)}</div>
      <label class="diag-inline"><input type="checkbox" .checked=${live(V.lowest)} @change=${(e: Event) => { V.lowest = (e.target as HTMLInputElement).checked; reloadViewer(); }}>최저학급 평균과 비교</label></div>
    <div class="diag-row"><span class="cf-l">인쇄 모양</span>
      <div class="seg" role="group" aria-label="인쇄 방향">${[{ k: false, label: "세로" }, { k: true, label: "가로" }].map((o) => html`<button class=${V.land === o.k ? "on" : ""}
        aria-pressed=${V.land === o.k ? "true" : "false"} @click=${() => { V.land = o.k; reloadViewer(); }}>${o.label}</button>`)}</div>
      <label class="diag-inline"><input type="checkbox" data-testid="diag-report-qtable" .checked=${live(V.qtable)} @change=${(e: Event) => { V.qtable = (e.target as HTMLInputElement).checked; reloadViewer(); }}>문항별 정답표 넣기</label></div>
    <div class="diag-row"><label class="diag-inline"><span class="cf-l">${ed ? "등록 학급" : "비교 학급"}</span>
      <select class="sel" aria-label=${ed ? "등록 학급" : "비교 학급"} data-testid="diag-report-class" .value=${live(picked)} @change=${(e: Event) => void pick((e.target as HTMLSelectElement).value)}>
        <option value="">(없음)</option>${opts.map((c) => html`<option value=${c} ?selected=${c === picked}>${c}${c === r.recommend ? " (추천)" : ""}</option>`)}</select></label>
      <span class="note">지금 등록: ${a.class_name || "없음"}${r.recommend ? ` · 추천: ${r.recommend}` : ""}</span>
      ${ed ? html`<button class="btn sm" data-testid="diag-report-class-save" ?disabled=${R.busy || picked === a.class_name} @click=${() => void saveClass()}>등록 학급 저장</button>` : nothing}</div>
    ${ed ? comments(key, r) : nothing}
  </div>`;
}

function comments(key: string, r: Rep): TemplateResult {
  const kinds = [{ kind: "overall", section: "", label: "종합" }, ...SECTIONS.map((s) => ({ kind: "section", section: s, label: r.sections.find((x) => x.key === s)?.ko ?? s })), { kind: "note", section: "", label: "기타사항" }];
  const k = (kind: string, section: string) => `${key}|${kind}|${section}`;
  const saveOne = async (kind: string, section: string) => {
    const cur = commentOf(r, kind, section);
    R.busy = true; redrawViewer();
    try {
      const x = await api<{ comments: Comment[]; conflict?: boolean }>("diagCommentSave", { attempt_id: Number(key), kind, section, body: R.edit.get(k(kind, section)) ?? "", ver: cur?.ver ?? 0 });
      r.comments = x.comments; R.edit.delete(k(kind, section)); R.prev.delete(k(kind, section));
      if (x.conflict) toast("그사이 다른 분이 이 코멘트를 고쳤습니다. 새 글을 보고 다시 고쳐 주세요.", "bad"); else toast("저장했습니다.", "ok");
      reloadViewer();
    } catch (e) { toast(errMsg(e), "bad"); }
    R.busy = false; redrawViewer();
  };
  /** only = "" 모두 · "overall" · 영역 이름 */
  const ai = async (only: string) => {
    const want = only ? [only === "overall" ? k("overall", "") : k("section", only)] : [k("overall", ""), ...SECTIONS.map((s) => k("section", s))];
    const cls = R.cls.get(key) ?? r.chosen;
    if (!(await ask("AI 코멘트 만들기", `${cls ? `‘${cls}’ 학급을 기준으로` : "비교 학급 없이"} 코멘트를 만듭니다. ${only ? "이 칸의 글을" : "종합·영역 코멘트를"} 새 글로 바꿉니다. 만들까요?`, "만들기"))) return;
    if (want.some((w) => R.edit.has(w) && R.edit.get(w) !== (commentOf(r, ...(w.split("|").slice(1) as [string, string]))?.body ?? ""))
      && !(await ask("고치던 글", "저장하지 않고 고치던 글이 있습니다. 버리고 새로 만들까요?", "버리고 만들기"))) return;
    const before = new Map(want.map((w) => [w, commentOf(r, ...(w.split("|").slice(1) as [string, string]))?.body ?? ""]));
    R.busy = true; redrawViewer();
    try {
      const x = await api<{ comments: Comment[]; warn?: string }>("diagCommentAi", { attempt_id: Number(key), cls, ...(only ? { only } : {}) });
      r.comments = x.comments;
      for (const w of want) {
        R.edit.delete(w);
        const now = commentOf(r, ...(w.split("|").slice(1) as [string, string]))?.body ?? "", old = before.get(w) ?? "";
        if (old && old !== now) R.prev.set(w, old); else R.prev.delete(w);
      }
      if (x.warn) toast(x.warn, "bad"); else toast("AI 코멘트를 만들었습니다.", "ok"); // 일부만 읽었으면 못 만든 칸과 지시문 확인 까닭
      reloadViewer();
    } catch (e) { toast(errMsg(e), "bad"); }
    R.busy = false; redrawViewer();
  };
  const noScore = r.attempt.total == null;
  return html`<div class="diag-row diag-gap"><b>코멘트 고치기</b><div class="sp"></div>
      <button class="btn" data-testid="diag-comment-ai" ?disabled=${R.busy || noScore} @click=${() => void ai("")}>AI 로 종합·영역 코멘트 모두 만들기</button></div>
    ${kinds.map((c) => {
      const kk = k(c.kind, c.section), cur = commentOf(r, c.kind, c.section), v = R.edit.get(kk) ?? cur?.body ?? "", dirty = R.edit.has(kk) && v !== (cur?.body ?? "");
      const id = `${c.kind}${c.section ? `-${c.section}` : ""}`, prev = R.prev.get(kk);
      return html`<div class="dr-edit"><span class="cf-l">${c.label}${cur?.source === "ai" ? html` <span class="chip">AI</span>` : nothing}</span>
        <textarea ${grow()} aria-label=${`${c.label} 코멘트`} data-testid=${`diag-comment-${id}`} maxlength="10000" .value=${live(v)}
          @input=${(e: Event) => { R.edit.set(kk, (e.target as HTMLTextAreaElement).value); redrawViewer(); }}></textarea>
        <div class="dr-acts"><button class="btn sm" ?disabled=${R.busy || !dirty} @click=${() => void saveOne(c.kind, c.section)}>저장</button>
          ${c.kind !== "note" ? html`<button class="btn sm" data-testid=${`diag-comment-ai-${id}`} ?disabled=${R.busy || noScore} @click=${() => void ai(c.kind === "overall" ? "overall" : c.section)}>AI 로 다시 만들기</button>` : nothing}
          ${prev ? html`<button class="btn sm" data-testid=${`diag-comment-prev-${id}`} ?disabled=${R.busy} @click=${() => { R.edit.set(kk, prev); R.prev.delete(kk); redrawViewer(); }}>이전 글 되살리기</button>` : nothing}</div></div>`;
    })}`;
}
