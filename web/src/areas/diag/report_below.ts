// 온라인 진단 › 성적표 보기 창의 종이 아래(인쇄 안 됨): 평균 보이기 · 인쇄 모양 · 등록 학급 · 코멘트 고치기와 AI 로 만들기.
//   평균 보이기(원본 setReportAvgMode 6393 '모두 · 전체만 · 학급만' + 최저학급 칸) · 인쇄 모양(원본 printReport 9572 의 가로/세로) · 문항별 정답표(원본 '문항별 상세 보기').
//   등록 학급(원본 warnClassChange05 6315 · saveReportData 의 SAVE_STUDENT_CLASS): 고르면 그 학급 평균으로 바로 다시 그리고, 추천 학급과 다르면 먼저 묻는다.
//     [등록 학급 저장] = 응시 기록의 학급을 바꿔 저장(diagAttemptSave — 편집 권한, 응시 기록 판(ver)으로 그사이 바뀜을 막음). 보기 권한은 비교만.
//   코멘트: 칸마다 [저장](판으로 그사이 바뀜을 막음) · 종합·영역 칸마다 [AI 로 다시 만들기](원본 regenerateSectionComment 9941 · regenerateOverallComment 10091) ·
//     [AI 로 모두 만들기](원본 regenerateAllComments 10121 — 영역 먼저, 종합은 그 영역 코멘트를 넣어). 만들기 전에 기준 학급을 묻고(원본 confirmAndSyncClass05 6334),
//     AI 글은 빈 칸·AI 칸에만 바로 들어가고, 선생님이 쓴 칸·그사이 바뀐 칸에는 제안으로 보인다 — [이 글로 바꾸기](판 확인) · [제안 버리기].
//     [바뀐 내역] = 서버에 남은 바뀌기 전 글들(diagCommentHistory, 0035). [이 글을 칸에 넣기] 뒤 [저장]을 눌러야 되돌린다(판 확인).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { SECTIONS } from "../../shared/core/diag_calc";
import { noPicText } from "../../shared/core/nopic";
import { ask } from "../../shared/ui/dialog";
import { quietly } from "../../shared/ui/net";
import { redrawViewer, reloadViewer } from "../../shared/ui/paper_viewer";
import { grow } from "../../shared/ui/textbox";
import { saidAs } from "../../shared/ui/net_lost";
import { errMsg, toast, ymdhm } from "../../shared/ui/ui";
import { MORE } from "../../shared/ui/typed_more";
import type { App } from "../../shell/app";
import { diagAiWhy } from "./ai_why";
import { can } from "../../shell/app";
import { type AvgMode, type Comment, commentOf, NOTE_KO, type Rep, V, OVERALL_KO } from "./report_data";
import { josa } from "../../shared/core/josa";

interface Sug { kind: string; section: string; body: string; why: "teacher" | "changed" }
interface Hist { id: number; body: string; source: string; why: string; replaced_at: string }
/** 보기 창 상태: 학생마다 고른 학급 · 받은 성적표 · 고치던 코멘트(열쇠 = 응시 id|kind|section) · AI 제안(아직 안 들어간 글) · 펼친 바뀐 내역 */
export const R = { cls: new Map<string, string>(), cache: new Map<string, Rep>(), edit: new Map<string, string>(), /** 그 칸을 고치기 시작할 때의 판 — 다른 칸을 저장한 답으로 새 판이 실려 와도 이것을 보낸다(목록 98) */ seen: new Map<string, number>(), sug: new Map<string, Sug>(), hist: new Map<string, Hist[] | null>(), err: new Map<string, string>(), aiing: "", busy: false };
/** R.err·R.aiing 의 열쇠: [AI 로 … 모두 만들기] (칸 열쇠는 응시 id|kind|section) */
const AI_ALL = "*all";
/** [저장]으로 보내고 답을 기다리는 글(열쇠는 R.edit 과 같음) */
const sending = new Map<string, string>();
/** 고치던 글을 지움(저장됨 · 버림) */
const drop = (k: string): void => { R.edit.delete(k); R.seen.delete(k); };
/** 지금 보이는 학생(옮기거나 닫으면 빈 글 → 다음 그리기에서 새 학생) */
let shown = "";
/** 학생을 옮기거나 창을 닫을 때 비움(제안은 서버에 없음 — 다시 만들면 됨). 떠나는 학생의 글만 지우고, 보내는 중인 글은 둔다 — 거절되면 그 학생을 다시 열었을 때 남아 있게 */
export const clearBelow = (): void => { for (const [k, v] of [...R.edit]) if (k.split("|")[0] === shown && sending.get(k) !== v) drop(k); shown = ""; R.sug.clear(); R.hist.clear(); R.err.clear(); };
/** 등록 학급을 저장했을 때 목록 줄도 바꾸게(report.ts 가 넣음) */
export const hooks = { classSaved: (_id: number, _cls: string, _ver: number): void => {} };

/** 보기 창 아래에서 고치고 저장하지 않은 코멘트가 있는지(지금 보이는 학생). leaving = 학생을 옮기거나 창을 닫을 때: 이미 보낸 글은 빼고 본다(저장은 끝까지 간다) */
export const commentDirty = (leaving = false): boolean => [...R.edit].some(([k, v]) => {
  if (k.split("|")[0] !== shown || (leaving && sending.get(k) === v)) return false;
  const [id, kind, section] = k.split("|"), r = R.cache.get(id);
  return v !== ((r && commentOf(r, kind, section)?.body) ?? "");
});

const MODES: { k: AvgMode; label: string }[] = [{ k: "all", label: "모두" }, { k: "overall", label: "전체만" }, { k: "class", label: "학급만" }];

export function below(app: App, key: string): TemplateResult {
  const r = R.cache.get(key);
  shown = key;
  if (!r) return html``;
  const ed = can(app, "scores_diag", "editor"), a = r.attempt;
  const picked = R.cls.get(key) ?? r.chosen;
  const opts = [...new Set([...r.classes, a.class_name, r.chosen].filter(Boolean))];
  const pick = async (v: string) => {
    if (v && r.recommend && v !== r.recommend && !(await ask("학급 고르기", `추천 학급은 ‘${r.recommend}’입니다. ${josa(`‘${v}’`, "으로")} 고를까요?`, "고르기"))) { redrawViewer(); return; }
    R.cls.set(key, v); reloadViewer();
  };
  const saveClass = async () => {
    if (R.busy) return;
    R.busy = true; redrawViewer();
    try {
      const x = await api<{ conflict?: boolean }>("diagAttemptSave", { id: a.id, ver: a.ver, values: { class_name: picked } });
      if (x.conflict) toast(saidAs("그사이 다른 분이 이 응시 기록을 고쳤습니다. 다시 불러온 뒤 고르세요."), "bad");
      else { toast(`학급을 ${josa(`‘${picked || "없음"}’`, "으로")} 저장했습니다.`, "ok"); hooks.classSaved(a.id, picked, a.ver + 1); }
      if ((R.cls.get(key) ?? picked) === picked) R.cls.delete(key); // 저장하는 동안 다른 학급을 골랐으면 그대로
      reloadViewer();
    } catch (e) { toast(errMsg(e), "bad"); } finally { R.busy = false; redrawViewer(); }
  };
  return html`<div class="dr-below" data-testid="diag-report-below">
    <div class="diag-row"><span class="cf-l">평균 보이기</span>
      <div class="seg" role="group" aria-label="평균 보이기">${MODES.map((m) => html`<button class=${V.mode === m.k ? "on" : ""} aria-pressed=${V.mode === m.k ? "true" : "false"}
        @click=${() => { V.mode = m.k; reloadViewer(); }}>${m.label}</button>`)}</div>
      <label class="diag-inline"><input type="checkbox" .checked=${live(V.lowest)} @change=${(e: Event) => { V.lowest = (e.target as HTMLInputElement).checked; reloadViewer(); }}>최저학급 평균과 비교</label></div>
    <div class="diag-row"><span class="cf-l">인쇄 모양</span>
      <div class="seg" role="group" aria-label="인쇄 방향">${[{ k: false, label: "세로" }, { k: true, label: "가로" }].map((o) => html`<button class=${V.land === o.k ? "on" : ""}
        aria-pressed=${V.land === o.k ? "true" : "false"} @click=${() => { V.land = o.k; reloadViewer(); }}>${o.label}</button>`)}</div>
      <label class="diag-inline"><input type="checkbox" data-testid="diag-report-qtable" .checked=${live(V.qtable)} @change=${(e: Event) => { V.qtable = (e.target as HTMLInputElement).checked; reloadViewer(); }}>문항별 정답표 넣기</label>${r.items.length ? nothing : html`<span class="note">영역별 점수만 넣은 기록이라 문항별 정답표가 없습니다.</span>`}</div>
    <div class="diag-row"><label class="diag-inline"><span class="cf-l">학급</span>
      <select class="sel" aria-label="학급" data-testid="diag-report-class" .value=${live(picked)} @change=${(e: Event) => void pick((e.target as HTMLSelectElement).value)}>
        <option value="">(없음)</option>${opts.map((c) => html`<option value=${c} ?selected=${c === picked}>${c}${c === r.recommend ? " (추천)" : ""}</option>`)}</select></label>
      <span class="note">지금 등록: ${a.class_name || "없음"}${r.recommend ? ` · 추천: ${r.recommend}` : ""}</span>
      ${ed ? html`<button class="btn sm" data-testid="diag-report-class-save" ?disabled=${R.busy || picked === a.class_name} @click=${() => void saveClass()}>학급 저장</button>` : nothing}</div>
    ${ed ? comments(app, key, r) : nothing}
  </div>`;
}

/** 바뀐 내역 펼치기·접기(펼칠 때마다 새로 받음) */
async function toggleHist(kk: string, kind: string, section: string): Promise<void> {
  if (R.hist.has(kk)) { R.hist.delete(kk); redrawViewer(); return; }
  R.hist.set(kk, null); redrawViewer();
  try { R.hist.set(kk, (await quietly(() => api<{ rows: Hist[] }>("diagCommentHistory", { attempt_id: Number(kk.split("|")[0]), kind, section }))).rows); R.err.delete(kk); }
  catch (e) { R.hist.delete(kk); R.err.set(kk, `바뀐 내역을 불러오지 못했습니다: ${errMsg(e)}`); }
  redrawViewer();
}

function comments(app: App, key: string, r: Rep): TemplateResult {
  const kinds = [{ kind: "overall", section: "", label: OVERALL_KO }, ...SECTIONS.map((s) => ({ kind: "section", section: s, label: r.sections.find((x) => x.key === s)?.ko ?? s, none: !r.sections.some((x) => x.key === s && (x.m > 0 || x.s > 0)) })), { kind: "note", section: "", label: NOTE_KO }] as { kind: string; section: string; label: string; none?: boolean }[]; // none = 시험지에 문항이 없는 영역
  const k = (kind: string, section: string) => `${key}|${kind}|${section}`;
  const verOf = (kind: string, section: string) => commentOf(r, kind, section)?.ver ?? 0;
  /** 칸에 글을 씀: 처음이면 지금 보이는 글의 판을 적어 둔다 */
  const write = (kk: string, v: string, ver: number) => { if (!R.edit.has(kk)) R.seen.set(kk, ver); R.edit.set(kk, v); redrawViewer(); };
  /** 칸 하나 저장(판 확인). sug = AI 제안을 그대로 넣기.
   *  실패·충돌은 그 칸 [저장] 바로 아래 글로 알린다(빨강 알림 없음) — 성적표 창의 알림은 창 아래 오른쪽에 떠 아래쪽 칸(선생님 한마디)의 [저장]을 덮어,
   *  다시 누르려면 알림을 먼저 닫아야 했다(저장 걷기 CI). 창 맨 위 오류 줄과 겹쳐 같은 글이 두 번 보이던 것도 없앰.
   *  요청은 조용히(quietly) 보낸다 — 공용 연결 띠(맨 위 빨간 띠)가 칸 아래 글과 다른 글로 같이 뜨거나, 느린 PC 에서 앞 차례 글이 띠에 남던 것(12-23 총괄).
   *  '저장됐는지 모름'(시간 넘김)은 칸 아래 글 자체가 "저장됐을 수 있으니 새로 고침해 확인"이라 알린다(api.ts) */
  const saveOne = async (kind: string, section: string, sug?: Sug) => {
    if (R.busy) return;
    const kk = k(kind, section), was = R.edit.get(kk), ver = (was !== undefined ? R.seen.get(kk) : undefined) ?? verOf(kind, section);
    R.busy = true; redrawViewer();
    if (!sug) sending.set(kk, was ?? "");
    /** 저장되지 않음: 그 칸 아래 글로. 그사이 다른 학생으로 옮겼으면 그 글이 안 보이므로 누구의 것인지 알림도 */
    const fail = (why: string) => { R.err.set(kk, why); if (shown !== key) toast(`‘${r.attempt.taker_name}’ 코멘트가 저장되지 않았습니다: ${why} 쓴 글은 그 학생 성적표에 남아 있습니다.`, "bad"); };
    try {
      const x = await quietly(() => api<{ comments: Comment[]; conflict?: boolean }>("diagCommentSave", { attempt_id: Number(key), kind, section, body: sug ? sug.body : R.edit.get(kk) ?? "", ver, ...(sug ? { from_ai: true } : {}) }));
      r.comments = x.comments; R.hist.delete(kk);
      if (x.conflict) {
        const now = commentOf(r, kind, section)?.body ?? "", my = R.edit.get(kk);
        if (my === now) drop(kk); // 다른 분이 똑같은 글을 먼저 저장함 — 고를 것이 없다
        if (my === now && !sug) { R.err.delete(kk); toast("다른 분이 이미 같은 글을 저장했습니다.", "ok"); }
        else fail(`그사이 다른 분이 이 코멘트를 고쳤습니다. ${my === undefined || my === now ? "칸에 보이는 그 글을 읽고 다시 눌러 주세요." : "아래에 보이는 그 글을 읽고 골라 주세요."}`);
      }
      else { const more = R.edit.has(kk) && R.edit.get(kk) !== was; R.err.delete(kk); if (more) R.seen.set(kk, verOf(kind, section)); else drop(kk); if (sug) R.sug.delete(kk); toast(more ? MORE : sug ? "AI 제안으로 바꿨습니다. 바꾸기 전 글은 [바뀐 내역]에 있습니다." : "저장했습니다.", more ? "warn" : "ok"); }
      reloadViewer();
    } catch (e) { fail(errMsg(e)); } finally { sending.delete(kk); R.busy = false; redrawViewer(); }
  };
  /** only = "" 모두 · "overall" · 영역 이름 */
  const ai = async (only: string) => {
    if (R.busy) return;
    const want = only ? [only === "overall" ? k("overall", "") : k("section", only)] : [k("overall", ""), ...SECTIONS.map((s) => k("section", s))];
    const cls = R.cls.get(key) ?? r.chosen;
    if (!(await ask("AI 코멘트 만들기", `${cls ? `‘${cls}’ 학급을 기준으로` : "학급을 고르지 않고"} 코멘트를 만듭니다. 빈 칸·AI 가 쓴 칸은 새 글로 바꾸고(바꾸기 전 글은 [바뀐 내역]에 남음), 선생님이 쓴 칸은 바꾸지 않고 제안으로 보여 줍니다. 만들까요?`, "만들기"))) return;
    if (R.busy) return;
    // 실패·일부만 만듦 까닭은 그 칸 아래(한 칸) 또는 [모두 만들기] 옆(모두)에 — 빨강 알림·맨 위 띠 없음(saveOne 과 같은 까닭).
    //   조용히 보내므로 8초 '오래 걸림' 안내가 없다 — 누른 단추가 '만드는 중…'으로 기다림을 보인다
    const at = only ? want[0] : AI_ALL;
    R.err.delete(at); R.busy = true; R.aiing = at; redrawViewer();
    const was = new Map(R.edit), ver = new Map(want.map((w) => [w, verOf(w.split("|")[1], w.split("|")[2])])); // 만드는 동안 더 쓴 글은 버리지 않는다
    try {
      const x = await quietly(() => api<{ comments: Comment[]; warn?: string; suggest?: Sug[] }>("diagCommentAi", { attempt_id: Number(key), cls, ...(only ? { only } : {}) }));
      r.comments = x.comments;
      for (const w of want) { R.sug.delete(w); R.hist.delete(w); }
      const sg = x.suggest ?? [];
      for (const g of sg) { const w = k(g.kind, g.section); R.sug.set(w, g); }
      for (const w of want) { // 바로 들어간 칸만 고치던 글을 버림(제안 칸 · 만들지 못한 칸은 고치던 글 그대로). 만드는 동안 더 쓴 글은 그 AI 글 위에 쓴 것으로
        const now = commentOf(r, w.split("|")[1], w.split("|")[2]);
        if (R.sug.has(w) || !R.edit.has(w) || now?.source !== "ai" || now.ver === ver.get(w)) continue;
        if (R.edit.get(w) === was.get(w)) drop(w); else R.seen.set(w, now.ver);
      }
      if (x.warn) R.err.set(at, x.warn); // 일부만 읽었으면 못 만든 칸과 지시문 확인 까닭
      else toast(sg.length ? `AI 코멘트를 만들었습니다. 선생님이 쓴 글이 있거나 그사이 바뀐 ${sg.length}칸은 제안으로 보여 줍니다.` : "AI 코멘트를 만들었습니다.", "ok");
      reloadViewer();
    } catch (e) { R.err.set(at, errMsg(e)); } finally { R.busy = false; R.aiing = ""; redrawViewer(); }
  };
  const noScore = r.attempt.total == null, noAi = noScore || !!r.comment_ai; // 누르면 늘 거절되는 단추는 잠그고 까닭을 위에 글로
  return html`<div class="diag-row diag-gap"><b>코멘트 고치기</b><div class="sp"></div>
      <button class="btn" data-testid="diag-comment-ai" ?disabled=${R.busy || noAi} @click=${() => void ai("")}>${R.aiing === AI_ALL ? "AI 가 만드는 중…" : `AI 로 ${OVERALL_KO}·영역 코멘트 모두 만들기`}</button></div>
    ${diagAiWhy(app, r.comment_ai)}
    ${R.err.has(AI_ALL) ? html`<div class="dr-err dr-err-all" role="alert" data-testid="diag-comment-err-all">${R.err.get(AI_ALL)}</div>` : nothing}
    ${kinds.map((c) => {
      const kk = k(c.kind, c.section), cur = commentOf(r, c.kind, c.section), v = R.edit.get(kk) ?? cur?.body ?? "", dirty = R.edit.has(kk) && v !== (cur?.body ?? "");
      const taken = dirty && cur && (R.seen.get(kk) ?? cur.ver) !== cur.ver ? cur : null; // 내가 쓰기 시작한 뒤 다른 분이 고친 글
      const id = `${c.kind}${c.section ? `-${c.section}` : ""}`, sug = R.sug.get(kk), hist = R.hist.get(kk);
      return html`<div class="dr-edit"><span class="cf-l">${c.label}${cur?.source === "ai" ? html` <span class="chip">AI</span>` : nothing}</span>
        <textarea ${grow()} class="ta-full" aria-label=${c.kind === "overall" ? c.label : `${c.label} 코멘트`} placeholder=${c.none ? "이 시험지에 문항이 없는 영역" : nothing} data-testid=${`diag-comment-${id}`} data-max="10000" .value=${live(v)}
          @input=${(e: Event) => write(kk, (e.target as HTMLTextAreaElement).value, cur?.ver ?? 0)}></textarea>
        <div class="dr-acts">${c.none && cur?.source === "ai" ? html`<span class="note" style="margin-right:auto">이 시험지에 문항이 없는 영역(AI 글은 인쇄하지 않음)</span>` : nothing}${c.kind !== "note" && !c.none ? html`<button class="lnk" data-testid=${`diag-comment-ai-${id}`} ?disabled=${R.busy || noAi} @click=${() => void ai(c.kind === "overall" ? "overall" : c.section)}>${R.aiing === kk ? "AI 가 만드는 중…" : "AI 로 다시 만들기"}</button>` : nothing}
          <button class="lnk" data-testid=${`diag-comment-hist-${id}`} aria-expanded=${R.hist.has(kk) ? "true" : "false"} @click=${() => void toggleHist(kk, c.kind, c.section)}>바뀐 내역</button>
          <button class="btn sm pri" ?disabled=${R.busy || !dirty} @click=${() => void saveOne(c.kind, c.section)}>저장</button></div>
        ${R.err.has(kk) ? html`<div class="dr-err" role="alert" data-testid=${`diag-comment-err-${id}`}>${R.err.get(kk)}</div>` : nothing}
        ${taken ? html`<div class="dr-sug" role="status" data-testid=${`diag-comment-theirs-${id}`}><b>그사이 다른 분이 쓴 글</b> <span class="note">위 칸은 내가 쓴 글이고 아직 저장하지 않았습니다.</span>
          <p>${noPicText(taken.body) || "(비어 있음)"}</p><div class="diag-row"><button class="btn sm pri" ?disabled=${R.busy} @click=${() => { R.seen.set(kk, taken.ver); void saveOne(c.kind, c.section); }}>내 글로 바꾸기</button>
          <button class="btn sm" ?disabled=${R.busy} @click=${() => { drop(kk); R.err.delete(kk); redrawViewer(); }}>다른 분 글로 두기</button></div></div>` : nothing}
        ${sug ? html`<div class="dr-sug" role="status" data-testid=${`diag-comment-sug-${id}`}><b>AI 제안</b> <span class="note">${sug.why === "teacher" ? "선생님이 쓴 글이 있어 바로 바꾸지 않았습니다." : "AI 를 기다리는 사이 다른 분이 이 칸을 고쳐 바로 바꾸지 않았습니다."}</span>
          <p>${noPicText(sug.body)}</p><div class="diag-row"><button class="btn sm pri" data-testid=${`diag-comment-take-${id}`} ?disabled=${R.busy} @click=${() => void saveOne(c.kind, c.section, sug)}>이 글로 바꾸기</button>
          <button class="btn sm" ?disabled=${R.busy} @click=${() => { R.sug.delete(kk); redrawViewer(); }}>제안 버리기</button></div></div>` : nothing}
        ${hist === undefined ? nothing : html`<div class="dr-hist" data-testid=${`diag-comment-hists-${id}`}>${hist === null ? html`<span class="note">불러오는 중…</span>` : hist.length ? hist.map((h) => html`<div class="dr-hrow">
            <span class="note">${ymdhm(h.replaced_at)}까지 · ${h.source === "ai" ? "AI 글" : h.source === "legacy" ? "옮겨 온 글" : "선생님 글"}</span><p>${noPicText(h.body)}</p>
            <button class="btn sm" ?disabled=${R.busy} @click=${() => { write(kk, h.body, cur?.ver ?? 0); toast("칸에 넣었습니다. [저장]을 누르면 이 글로 되돌립니다.", "ok"); }}>이 글을 칸에 넣기</button></div>`)
          : html`<span class="note">바뀐 내역이 없습니다.</span>`}</div>`}</div>`;
    })}`;
}
