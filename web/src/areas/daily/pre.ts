// 일일보고 › 등록 대기(가등록)에서 하는 일: 등록으로 바꾸기 · 오지 않음 · 그 [되돌리기].
// 되돌리기는 못 했으면 단추가 남아 다시 누를 수 있다. 답만 잃었으면(서버에는 됨) 다시 받은 등록 대기에 그 학생이 있으므로 된 것으로 알리고, 그것도 못 받았으면 다시 누를 때 서버가 준 줄을 보고 안다.
// 새로 고치거나 다른 날로 옮기면 단추가 없으므로 등록 대기 카드의 '오지 않음으로 둔 학생' 목록에서 되돌린다(cards.ts).
import { api } from "../../shared/core/api";
import { ask, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { mineDone, once, onceBusy, UI } from "./save";
import { D, type DayResp, type EntryOut } from "./state";

type Res = { row?: EntryOut | null; conflict?: boolean };
/** 가등록 줄의 지금 판: 같은 날 표에서 방금 고친 저장이 끝나기를 기다린 뒤의 것(되돌리기도 — 그사이 내가 기록을 고쳤으면 판이 올라가 있다) */
async function preVer(p: EntryOut): Promise<number> {
  const r = D.rows.find((x) => x.id === p.id);
  if (!r) return p.ver;
  await mineDone("e", r);
  return Math.max(r.ver, p.ver);
}
/** 되돌리기 한 번. pre = 가등록 줄 번호 · left = 다시 받은 화면에 되돌릴 것이 아직 있는지(없으면 단추를 거둔다) */
async function back(app: App, pre: number, send: () => Promise<Res>, left: (d: DayResp) => boolean): Promise<void> {
  if (onceBusy()) return;
  const seen = D.data, was = { saved: UI.saved, failed: UI.failed };
  const ok = await once(app, send, "");
  const d = D.data !== seen ? D.data : null; // 이번에 다시 받은 것만 믿는다
  const done = ok || !!d?.pending.rows.some((x) => x.id === pre);
  if (done) toast("되돌렸습니다. 다시 등록 대기에 있습니다.", "ok");
  if (done && !ok) Object.assign(UI, was); // 답만 잃은 일을 '저장 안 됨'으로 남기지 않는다
  if (D.undo?.pre === pre && (done || (d && !left(d)))) D.undo = null;
  app.redraw();
}

/** 가등록 → 지금 보는 날짜에 등록(신규) 줄. 끝나면 '되돌리기'(만든 등록 줄 삭제 → 다시 등록 대기) */
export async function convertPre(app: App, p: EntryOut): Promise<void> {
  const day = D.day;
  let made: EntryOut | null = null;
  const ok = await once(app, async () => {
    const r = await api<Res>("dailyPreConvert", { id: p.id, ver: await preVer(p), day });
    made = r.row ?? null;
    return r;
  }, "");
  if (!ok || !made) return;
  const m: EntryOut = made;
  D.undo = { pre: p.id, msg: `${p.student_name} 학생을 ${day} 등록(신규)으로 바꿨습니다. 수강료를 넣어 주세요.`, run: () => back(app, p.id, async () => {
    const cur = D.rows.find((x) => x.id === m.id);
    if (cur) await mineDone("e", cur);
    const r = await api<Res>("dailyEntryDelete", { id: m.id, ver: cur?.ver ?? m.ver });
    return r.conflict && r.row?.deleted ? {} : r; // 앞서 답을 잃은 되돌리기가 이미 지웠음
  }, (d) => d.rows.some((x) => x.id === m.id)) };
  toast("등록으로 바꿨습니다.", "ok");
  app.redraw();
}
/** 오지 않음(확인 창) → 등록 대기에서 빠짐. '되돌리기'로 다시 등록 대기 */
export async function closePre(app: App, p: EntryOut): Promise<void> {
  if (!(await ask("오지 않음", `${p.student_name} 학생을 ‘오지 않음’으로 둘까요? 등록 대기 목록에서 빠집니다(가등록 수는 그대로). 바로 아래 ‘되돌리기’로, 나중에는 ‘오지 않음으로 둔 학생’ 목록에서 되돌릴 수 있습니다.`, "오지 않음"))) return;
  let after: EntryOut | null = null;
  const ok = await once(app, async () => { const r = await api<Res>("dailyPreClose", { id: p.id, ver: await preVer(p) }); after = r.row ?? null; return r; }, "");
  if (!ok || !after) return;
  const a: EntryOut = after;
  D.undo = { pre: a.id, msg: `${p.student_name} 학생을 ‘오지 않음’으로 두었습니다.`, run: () => reopenPre(app, a) };
  app.redraw();
}
/** 오지 않음 되돌리기('되돌리기' 단추 · '오지 않음으로 둔 학생' 목록) */
export const reopenPre = (app: App, p: EntryOut): Promise<void> => back(app, p.id, async () => {
  const r = await api<Res>("dailyPreReopen", { id: p.id, ver: await preVer(p) }), n = r.row;
  if (r.conflict && n) p.ver = n.ver; // 그사이 바뀐 줄은 알린 뒤 다시 누르면 새 판으로 보낸다
  return r.conflict && n && !n.pre_closed && !n.deleted && n.linked_id == null ? {} : r; // 앞서 답을 잃은 되돌리기가 이미 됨
}, (d) => !!d.pending.closed?.some((x) => x.id === p.id));
