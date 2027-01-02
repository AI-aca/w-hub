// 입시 네 목록(생기부 · 자소서 · 면접 · 지원·합격)으로 돌아올 때마다 뒤에서 새로 받기(할 일 목록 123번, 총괄 01-02).
//   전에는 이 창에서 저장이 있었을 때만 새로 받아, 다른 분이 바꾼 것이 새로 고칠 때까지 안 보였다.
//   보이던 줄은 그대로 두고 받은 것으로 갈아 끼운다(behind.ts) — 찾기 글 · 조건 · 고른 줄은 목록 자료와 따로 있어 남는다.
import { api } from "../../shared/core/api";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { behind } from "../../shared/ui/behind";
import { EL, type ERowL } from "./essaylist";
import { E } from "./essaystate";
import { AL, type AsgRow } from "./foreign_list";
import { type Contact, INFO } from "./infolist";
import { IL, type IqRowL } from "./iqlist";
import { Q } from "./iqstate";
import { L, type ListResp } from "./state";

const SEEN = newSeen();
let no = 0;
const byTrack = <T extends { track_id: number }>(rows: T[]): Map<number, T> => new Map(rows.map((x) => [x.track_id, x]));

/** 목록을 그리기 전에 부른다. sel = 연 목록(다른 목록으로 옮긴 것도 돌아온 것으로 본다). 받아 둔 것이 없으면 처음 받기(view.ts)가 한다 */
export function listBack(app: App, sel: string): void {
  if (!cameBack(SEEN, sel) || !L.data || L.loading) return;
  const my = ++no, ws = app.ws, done = L.withDone;
  /** 받아 둔 것 하나를 뒤에서 새로: 그사이 작업공간을 옮겼거나 그 목록을 따로 새로 받기 시작했으면 쓰지 않는다 */
  const swap = <T>(at: { ws: string; seq: number }, action: string, more: Record<string, unknown>, put: (d: T) => void): void => {
    const seq = at.seq;
    void behind(() => api<T>(action, { ws, ...more }), () => my === no && at.ws === ws && at.seq === seq).then((d) => { if (d) { put(d); app.redraw(); } });
  };
  swap<ListResp>(L, "admList", { include_done: done }, (d) => { L.data = d; });
  // 칸 자료는 지금 목록의 것만. seen = 학생 화면에서 불러온 횟수 — 여기서 새로 받으므로 view.ts 가 또 받지 않게 맞춘다
  const had = (at: { ws: string; done?: boolean; loading: boolean; data: unknown }): boolean => !!at.data && !at.loading && at.ws === ws && (at.done ?? done) === done;
  if (L.view === "essay" && had(EL)) { EL.seen = E.loads; swap<{ rows: ERowL[] }>(EL, "admEssayList", { include_done: done }, (d) => { EL.data = byTrack(d.rows); EL.err = ""; }); }
  if (L.view === "iq" && had(IL)) { IL.seen = Q.loads; swap<{ rows: IqRowL[] }>(IL, "admIqList", { include_done: done }, (d) => { IL.data = byTrack(d.rows); IL.err = ""; }); }
  if (L.view === "iq" && had(AL)) { AL.seen = Q.loads; swap<{ rows: AsgRow[] }>(AL, "admAsgList", {}, (d) => { AL.data = byTrack(d.rows); AL.err = ""; }); }
  // 연락처 표를 보고 있지 않으면 비워 두었다가 그 표를 열 때 받는다(infolist.ts)
  if (L.view === "sci" && had(INFO)) { if (INFO.on) swap<{ rows: Contact[] }>(INFO, "admContacts", { include_done: done }, (d) => { INFO.data = byTrack(d.rows); INFO.err = ""; }); else INFO.data = null; }
}
