// 기출 분석 › 문항 입력: 지운 시험 [되살리기]. 시험을 지우면 서버에 지우기 직전 내용이 시험마다 한 벌 남는다(anaDelete → anaSheet 의 backup).
//   같은 시험을 골랐는데 시험이 없고 남은 내용이 있을 때만 표 위에 한 줄. 새로 넣은 문항이 있으면(시험이 다시 생김) 줄이 없다 — 덮어쓰지 않게.
//   서버 anaRestore 는 입력 권한, base 0 · base_id 0 = '시험이 없는 것을 보고 누름'(그사이 다른 분이 만들었으면 conflict).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg, toast, ymdhm } from "../../shared/ui/ui";
import { can, type App } from "../../shell/app";
import { E, openEditor } from "./editor";
import { keyArgs, loadList, loadMarks } from "./state";

async function restore(app: App): Promise<void> {
  if (E.busy || E.pend || E.paper) return;
  E.busy = true; app.redraw();
  try {
    const r = await api<{ conflict?: boolean; n: number }>("anaRestore", { ...keyArgs(), base: 0, base_id: 0 });
    if (r.conflict) toast("그사이 다른 분이 이 시험을 만들었습니다. 최신 내용을 불러옵니다.", "bad");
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
