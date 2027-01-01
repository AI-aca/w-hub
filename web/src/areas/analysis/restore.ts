// 기출 분석 › 문항 입력: 지운 시험 [되살리기]. 시험을 지우면 서버에 지우기 직전 내용이 시험마다 한 벌 남는다(anaDelete → anaSheet 의 backup).
//   같은 시험을 골랐는데 시험이 없고 남은 내용이 있을 때만 표 위에 한 줄. 새로 넣은 문항이 있으면(시험이 다시 생김) 줄이 없다 — 덮어쓰지 않게.
//   서버 anaRestore 는 입력 권한, base 0 · base_id 0 = '시험이 없는 것을 보고 누름'(그사이 다른 분이 만들었으면 conflict).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { saidAs } from "../../shared/ui/net_lost";
import { ask, errMsg, toast, ymdhm } from "../../shared/ui/ui";
import { can, type App } from "../../shell/app";
import { E, onPaper, openEditor, paperHere, QK } from "./editor";
import { loadList, loadMarks } from "./state";

export async function deletePaper(app: App): Promise<void> {
  if (!E.paper || E.busy) return;
  const at = paperHere();
  if (!(await ask("시험 삭제", `이 시험의 문항 ${E.rows.filter((r) => r.id).length}개와 총평 · 메모를 모두 삭제할까요? 삭제한 뒤 이 화면의 [되살리기]로 되돌릴 수 있습니다(같은 시험을 새로 만들면 되돌릴 수 없습니다).`, "삭제"))) return;
  if (E.busy || !onPaper(at)) return; // 묻는 동안 다른 일이 시작됐으면 겹쳐 보내지 않는다 · 다른 시험으로 옮겼으면 그 시험을 지우지 않는다
  E.busy = true; app.redraw();
  try {
    const r = await api<{ conflict?: boolean }>("anaDelete", { ws: at.ws, ...at.args, base: E.ver, base_id: at.id });
    if (r.conflict) { toast(saidAs("다른 분이 먼저 고쳤습니다. 최신 내용을 불러옵니다."), "bad"); await openEditor(app, true); return; }
    QK.forget(`${at.id}:`); toast("삭제했습니다.", "ok");
    void loadMarks(app, true); void loadList(app, true, false);
    await openEditor(app);
  } catch (e) { toast(errMsg(e), "bad"); } finally { E.busy = false; app.redraw(); }
}

async function restore(app: App): Promise<void> {
  if (E.busy || E.pend || E.paper) return;
  const at = paperHere();
  E.busy = true; app.redraw();
  try {
    const r = await api<{ conflict?: boolean; n: number }>("anaRestore", { ws: at.ws, ...at.args, base: 0, base_id: 0 });
    if (r.conflict) toast(saidAs("그사이 다른 분이 이 시험을 만들었습니다. 최신 내용을 불러옵니다."), "bad");
    else toast(`문항 ${r.n}개와 총평 · 비고를 되살렸습니다.`, "ok");
    void loadMarks(app, true); void loadList(app, true, false);
    await openEditor(app);
  } catch (e) { toast(errMsg(e), "bad"); } finally { E.busy = false; app.redraw(); }
}

export function restoreBar(app: App): TemplateResult | typeof nothing {
  const b = E.backup;
  if (!b || E.paper || E.loading || E.err || !can(app, "analysis", "editor")) return nothing;
  return html`<div class="callout al-in" role="status" data-testid="ana-restore"><span>삭제한 시험의 내용이 남아 있습니다: 문항 ${b.n}개 · ${ymdhm(b.backup_at)} 삭제</span>
    <button class="btn sm" ?disabled=${E.busy || !!E.pend} @click=${() => void restore(app)}>되살리기</button></div>`;
}
