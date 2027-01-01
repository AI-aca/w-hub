// 묶음 창(문제은행 편집): 여러 문항이 같이 보는 질문·지문·그림·듣기 소리(최대 재생 횟수)와 묶을 문항.
// 한 문항은 한 묶음에만 — 다른 묶음에 있던 문항을 켜면 이 묶음으로 옮겨 온다. 묶음을 삭제해도 문항은 남고 묶음만 풀린다.
// 서버: bankBundleSave(새로 만들기는 다시 보내기 열쇠, 고치기는 ver) · bankBundleDelete. 응답은 시험지의 문항·묶음 전부.
import { html, nothing } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../../shared/core/api";
import { lostKeys, sendKeys } from "../../../shared/core/resend";
import { richEdit } from "../../../shared/ui/rich_edit";
import { saidAs } from "../../../shared/ui/net_lost";
import { ask, busyFlag, errMsg, openDialog, toast } from "../../../shared/ui/ui";
import { refused } from "../../../shared/ui/save_state";
import { moreNote, typedMore } from "../../../shared/ui/typed_more";
import type { App } from "../../../shell/app";
import { type Bundle, dropOldUrls, loadParts, type Parts, plain, S, setParts } from "./state";
import { mediaField, type Uploading, upLeave, upNote } from "./media";

const KEYS = sendKeys();
const CONFLICT = "그사이 다른 분이 이 묶음을 고쳐 저장하지 않았습니다. 창을 닫고 다시 열면 지금 내용이 보입니다.";
const DEL_CONFLICT = "그사이 다른 분이 이 묶음을 고쳐 삭제하지 않았습니다. 다시 불러온 내용을 보고 다시 해 주세요.";

export function bundleDialog(app: App, paperId: number, b: Bundle | null, no: number): void {
  const qs = S.parts?.questions ?? [];
  dropOldUrls();
  const f = {
    title: b?.title ?? "", body_html: b?.body_html ?? "", image_media_id: b?.image_media_id ?? null, audio_media_id: b?.audio_media_id ?? null,
    audio_max_play: String(b?.audio_max_play || 1), question_ids: qs.filter((q) => b && q.bundle_id === b.id).map((q) => q.id),
  };
  const sv = busyFlag(), up: Uploading = new Set();
  /** 답을 못 받은 앞 열쇠를 함께 보낸다 — 값을 고쳐 다시 보내도 둘이 되지 않고 앞서 들어간 것이 고쳐지게(shared/core/resend.ts) */
  const keys = lostKeys(KEYS);
  /** 지금 고치는 묶음(저장하는 동안 더 쓴 글이 남으면 저장된 판으로 바꿔 이어 저장한다). null 이면 아직 만들기 전 */
  let at = b ? { id: b.id, ver: b.ver } : null, kept = false;
  let err = "";
  const send = async (redraw: () => void, close: () => void, action: string, body: Record<string, unknown>, msg: string, done?: () => void, lost?: (e: unknown) => void) => {
    err = ""; kept = false;
    const more = typedMore(() => f), sentIds = f.question_ids;
    try {
      const r = await sv.run(redraw, async () => api<Parts>(action, body));
      if (!r) return;
      setParts(paperId, r);
      app.redraw();
      // 창은 연 때의 판을 들고 있어 다시 눌러도 막힌다 — 삭제는 창을 닫아 새 내용을 보게, 저장은 쓴 글이 남게 창 안에 알린다
      if (r.conflict && action === "bankBundleDelete") { toast(saidAs(DEL_CONFLICT), "bad"); close(); return; }
      if (r.conflict) { err = CONFLICT; redraw(); return; }
      done?.();
      toast(msg, "ok");
      const row = action === "bankBundleSave" && more() ? r.bundles.find((x) => x.id === r.id) : undefined;
      if (row) { at = { id: row.id, ver: row.ver }; picked0 = sentIds; kept = true; redraw(); return; } // 저장하는 동안 더 쓴 글이 있으면 닫지 않는다
      close();
    } catch (e) { err = errMsg(e); lost?.(e); redraw(); }
  };
  let picked0 = f.question_ids;
  /** 고치기는 내가 켜고 끈 문항만 보낸다(나머지는 서버가 그대로 둠) — 그사이 다른 분이 묶거나 다른 묶음으로 옮긴 문항을 말없이 되돌리지 않게 */
  const values = () => ({ ...f, audio_max_play: Number(f.audio_max_play), ...(at ? { question_ids: undefined, add_ids: f.question_ids.filter((x) => !picked0.includes(x)), remove_ids: picked0.filter((x) => !f.question_ids.includes(x)) } : {}) });
  openDialog(b ? `묶음 ${no} 고치기` : "새 묶음", (close, redraw) => html`<div class="db"><div class="form">
    <div class="fld full"><span>묶음 질문</span>${richEdit({ value: f.title, set: (v) => { f.title = v; }, label: "묶음 질문", testid: "diag-b-title", oneLine: true,
      placeholder: "예: 다음을 듣고 물음에 답하세요." })}</div>
    <div class="fld full"><span>지문</span>${richEdit({ value: f.body_html, set: (v) => { f.body_html = v; }, label: "묶음 지문", testid: "diag-b-body" })}</div>
    ${mediaField(app, { paperId, kind: "image", label: "묶음 그림", id: f.image_media_id, disabled: sv.busy, up, set: (id) => { f.image_media_id = id; }, redraw })}
    ${mediaField(app, { paperId, kind: "audio", label: "듣기 소리", id: f.audio_media_id, disabled: sv.busy, up, set: (id) => { f.audio_media_id = id; }, redraw })}
    <label class="fld"><span>최대 재생 횟수</span><input type="number" min="1" max="20" inputmode="numeric" .value=${live(f.audio_max_play)}
      @input=${(e: Event) => { f.audio_max_play = (e.target as HTMLInputElement).value; }}></label>
    <div class="fld full"><span>묶을 문항</span>${qs.length ? html`<div class="diag-qpick">${qs.map((q) => {
      const other = q.bundle_id && q.bundle_id !== at?.id;
      return html`<label class="diag-qp" title=${other ? "다른 묶음에 있는 문항 — 켜면 이 묶음으로 옮깁니다" : ""}><input type="checkbox" aria-label=${`${q.no}번 묶기`} .checked=${live(f.question_ids.includes(q.id))}
        @change=${(e: Event) => { const on = (e.target as HTMLInputElement).checked; f.question_ids = on ? [...f.question_ids, q.id] : f.question_ids.filter((x) => x !== q.id); }}>
        <b>${q.no}번</b> <span class="note">${plain(q.title_html, 24) || q.section}${other ? " · 다른 묶음" : ""}</span></label>`;
    })}</div>` : html`<span class="note">문항이 아직 없습니다. 문항을 먼저 추가한 뒤 묶을 수 있습니다.</span>`}</div>
    ${err ? html`<div class="fld full diag-err" role="alert">${err}</div>` : nothing}${moreNote(kept)}
  </div></div><div class="df">
    ${b ? html`<button class="btn bad" ?disabled=${sv.busy} @click=${async () => {
      if (await ask("묶음 삭제", `묶음 ${no}를 삭제할까요? 묶였던 문항은 남고 묶음만 풀립니다. ‘되살리기’에서 다시 묶을 수 있습니다.`, "삭제")) await send(redraw, close, "bankBundleDelete", { ...at }, "묶음을 삭제했습니다.");
    }}>삭제</button>` : nothing}
    <div class="sp"></div>${upNote(up)}<button class="btn" @click=${close}>취소</button>
    <button class="btn pri" data-testid="diag-b-save" ?disabled=${sv.busy || up.size > 0} @click=${async () => {
      const v = values();
      if (at) await send(redraw, close, "bankBundleSave", { ...at, values: v }, "저장했습니다.");
      else await send(redraw, close, "bankBundleSave", { paper_id: paperId, ...keys.of([paperId, v]), values: v }, "묶음을 만들었습니다.", () => keys.done([paperId, v]), (e) => {
        keys.lost([paperId, v], refused(e));
        if (e instanceof ApiError && e.sent) void loadParts(app, paperId); // 앞서 들어간 묶음이 바뀌어 있으면 창 뒤 목록도 새로
      });
    }}>${at ? "저장" : "만들기"}</button></div>`, { size: "l", leave: upLeave(up, () => sv.busy) });
}
