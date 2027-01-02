// 온라인 진단 › 채점 관리 › [다시 채점]: 시험지의 정답을 바로잡은 뒤, 이미 낸 답의 객관식을 지금 정답으로 다시 매긴다(옛 사이트에는 없던 기능).
//   누르면 먼저 점수가 바뀌는 응시와 앞 → 뒤 점수를 보인다. [n건 바꾸기]를 눌러야 바뀐다. 그사이 점수나 정답이 달라졌으면 바꾸지 않고 새로 보인다.
//   서버: diagRegrade(supabase/functions/api/areas/diag/grade.ts · lib/diag_regrade.ts).
import { html, nothing } from "lit-html";
import { api } from "../../shared/core/api";
import { busyFlag, errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { leftScreen } from "../../shared/ui/leave_wait";
import { gradeChip, pt } from "./common";
import { REGRADE_ALL } from "./reach";

interface Row { id: number; taker_name: string; grade: string; class_name: string; grade_status: string; from: number; to: number; max: number; items: { no: number; from: number; to: number }[] }
interface Plan { paper: { name: string }; rows: Row[]; questions: { no: number; key: string; up: number; down: number }[]; kept: number; nokey: number[]; sig: string; conflict?: boolean; done?: number }

export async function regradeDialog(paperId: number, after: () => void): Promise<void> {
  let p: Plan;
  try { p = await api<Plan>("diagRegrade", { paper_id: paperId }); } catch (e) { toast(errMsg(e), "bad"); return; }
  if (leftScreen("view")) return; // 답을 기다리는 사이 화면을 옮겼으면 그 위에 열지 않는다(할 일 142번)
  const sv = busyFlag();
  let err = "", moved = false;
  const go = async (redraw: () => void, close: () => void) => {
    err = "";
    try {
      const r = await sv.run(redraw, () => api<Plan>("diagRegrade", { paper_id: paperId, sig: p.sig }));
      if (!r) return;
      if (r.conflict) { p = r; moved = true; redraw(); return; }
      toast(`${r.done ?? 0}건의 점수를 바꿨습니다.`, "ok"); close(); after();
    } catch (e) { err = errMsg(e); redraw(); }
  };
  openDialog("다시 채점", (close, redraw, cancel) => {
    const n = p.rows.length, up = p.rows.filter((r) => r.to > r.from).length, conf = p.rows.filter((r) => r.grade_status === "confirmed").length;
    return html`<div class="db" data-testid="diag-regrade">
      <p class="diag-lead"><b>${p.paper.name}</b> · 이미 낸 답의 객관식을 지금 정답으로 다시 매깁니다.</p>
      <p class="note diag-gap">${REGRADE_ALL}</p>
      ${moved ? html`<div class="callout al-in" role="status">그사이 점수나 정답이 바뀌어 아직 바꾸지 않았습니다. 새로 셈한 것을 보고 다시 눌러 주세요.</div>` : nothing}
      ${n ? html`<p class="diag-gap">점수가 바뀌는 응시 <b>${n}건</b> · 오름 ${up} · 내림 ${n - up}${conf ? ` · 이 가운데 확정한 응시 ${conf}건(확정은 그대로)` : ""}</p>
        <p class="note">${p.questions.map((q, i) => html`${i ? " · " : ""}<span class="nw">${q.no}번(지금 정답 ${q.key}) ${[q.up ? `맞음으로 ${q.up}` : "", q.down ? `틀림으로 ${q.down}` : ""].filter(Boolean).join(", ")}</span>`)}</p>
        <div class="tbox diag-gap"><table class="t"><thead><tr><th class="l">이름</th><th>학년</th><th>학급</th><th>상태</th><th>바뀌는 문항</th><th>점수(앞 → 뒤)</th></tr></thead>
        <tbody>${p.rows.map((r) => html`<tr data-testid="diag-regrade-row"><td class="l"><b>${r.taker_name}</b></td><td>${r.grade || "-"}</td><td>${r.class_name || "-"}</td><td>${gradeChip(r.grade_status)}</td>
          <td>${r.items.map((i) => `${i.no}번`).join(", ")}</td><td><span class="nw">${pt(r.from)} → <b>${pt(r.to)}</b> / ${pt(r.max)}</span></td></tr>`)}</tbody></table></div>`
        : html`<p class="diag-gap" data-testid="diag-regrade-none"><b>점수가 바뀌는 응시가 없습니다.</b></p>`}
      <p class="note diag-gap">선생님이 손으로 고친 점수${p.kept ? ` ${p.kept}개` : ""}, 서술형 점수, 직접 넣은 점수, 옮겨 온 기록은 그대로 둡니다. 써 둔 코멘트도 그대로이니 필요하면 성적표에서 고쳐 주세요.${n ? " 정답이 아니라 보기의 차례를 바꾼 문항이면 다시 채점하지 마세요. 학생이 고른 번호는 응시한 때의 차례입니다." : ""}</p>
      ${p.nokey.length ? html`<p class="note">정답이 비어 매기지 않는 객관식: ${p.nokey.map((x) => `${x}번`).join(", ")}</p>` : nothing}
      ${err ? html`<div class="diag-err diag-gap" role="alert">${err}</div>` : nothing}</div>
    <div class="df">${sv.busy ? html`<span class="note" role="status">보내는 중…</span>` : nothing}<div class="sp"></div>
      <button class="btn" @click=${cancel}>${n ? "취소" : "닫기"}</button>
      ${n ? html`<button class="btn pri" data-testid="diag-regrade-go" ?disabled=${sv.busy} @click=${() => void go(redraw, close)}>${n}건 바꾸기</button>` : nothing}</div>`;
  }, { size: "l", leave: savingLeave(() => sv.busy) });
}
