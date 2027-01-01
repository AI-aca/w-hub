// 고치기 창이 409(다른 분이 먼저 고침)를 만났을 때: 창을 닫지 않고 지금 값을 보이고, 내가 고친 칸만 얹어 다시 저장(시간표 줄 · 특이사항 · 요청).
//   알림은 창 안 노란 상자 하나 — 서버 글을 상자 첫 줄에 그대로 담아 알림(toast) · 창 안 빨간 줄 · 맨 위 실패 띠(net.ts)가 같은 일을 또 알리지 않는다(학생 정보 고치기 창과 같은 길, 총괄 12-24).
import { html, nothing, type TemplateResult } from "lit-html";
import { ApiError } from "../../shared/core/api";
import type { LostKeys } from "../../shared/core/resend";
import { errMsg, toast } from "../../shared/ui/ui";
import { refused } from "../../shared/ui/save_state";
import { isCode } from "./log";

/** 추가가 실패했을 때의 열쇠: 앞서 보낸 것이 들어갔다가 지워졌다는 답(서버 lib/class_mine.ts sentGone)이면 열쇠를 버린다 — 알림대로 한 번 더 누르면 새로 들어가게. 그 밖은 전과 같음 */
export const lostOr = (keys: LostKeys, p: unknown, e: unknown): void => { if (e instanceof ApiError && e.sent && e.code === "not_found") keys.done(p); else keys.lost(p, refused(e)); };

/** 줄 고치기 창의 바탕 줄(ver · 칸). 처음에는 창을 연 줄로 보낸다(그사이 다른 분이 고쳤으면 서버가 409 — 쓴 값으로 말없이 덮지 않음).
 *  409 로 학기를 다시 받았으면 after() 가 새 줄을 바탕으로 삼고 box 로 지금 값을 창에 보인다. 창 칸(f)은 내가 고친 칸만 쓴 값 그대로,
 *  손대지 않은 칸은 새 줄 값으로 바꾼다(다시 [저장]해도 안 고친 칸으로 다른 분 고침을 되돌리지 않게). 다시 [저장]하면 새 줄의 ver · 칸으로.
 *  칸은 이 창에서 고치지 않으므로 늘 바탕 줄의 칸을 보낸다(옛 칸으로 다른 분 칸을 되돌리지 않게) */
export function rowBase<R extends { id: number; ver: number }, F extends object>(s: R | null, f: F, find: (id: number) => R | undefined) {
  let row = s, clash: R | null = null, seen = { ...f }, msg = "", wait = false;
  const lost: F[] = []; // 보냈지만 답을 못 받은 값들(서버에는 들어갔을 수 있음)
  return {
    /** 고칠 때 같이 보낼 것: 답을 못 받은 앞 값들 — 지금 줄이 그 하나면 서버가 내 앞 저장으로 알아보고 '다른 분이 먼저'로 막지 않는다(서버 lib/class_mine.ts) */
    was: (): { was?: F[] } => (s && lost.length ? { was: lost.slice(-20) } : {}),
    /** 저장 실패가 409 이면 true(알림을 띄우지 말고 창을 다시 그림 — 최신 줄을 받는 동안도 상자가 그 글을 보인다) */
    hit(e: unknown): boolean {
      if (s && !refused(e)) lost.push({ ...f });
      if (!s || !isCode(e, "conflict")) return false;
      msg = errMsg(e); wait = true;
      return true;
    },
    /** 최신 줄을 받은 뒤: 바탕을 새 줄로. 못 받았으면 알림으로 */
    settle(sent: number | undefined): boolean {
      const got = this.after(sent);
      if (wait && !got) toast(msg, "bad");
      wait = false;
      return got;
    },
    /** 창 맨 위 상자(text = 지금 값을 사람이 읽는 글로) */
    box: (text: (r: R) => string): TemplateResult | typeof nothing => wait ? html`<div class="callout al-in" role="alert" data-testid="tt-clash"><b>${msg}</b> 다른 분이 바꾼 내용을 받는 중입니다…</div>`
      : clash ? html`<div class="callout al-in" role="alert" data-testid="tt-clash"><b>${msg}</b> 다시 불러왔습니다 — 지금 값: ${text(clash)}. 내가 고친 칸은 쓴 값 그대로, 손대지 않은 칸은 지금 값으로 바꿨습니다. 확인한 뒤 [저장]을 다시 누르세요.</div>` : nothing,
    row: () => row,
    /** after() 뒤: 창에 쓴 값이 모두 지금 값과 같은가(답이 끊겼지만 내 저장은 들어간 경우 등) */
    same: (): boolean => !!clash && Object.entries(f).every(([k, v]) => String(v).trim() === String((seen as Record<string, unknown>)[k]).trim()),
    /** 저장이 안 됐을 때: 다시 받은 줄의 ver 가 보낸 ver 와 다르면 그 줄로 바꾸고 true(창을 다시 그림) */
    after(sent: number | undefined): boolean {
      const x = s ? find(s.id) : undefined;
      if (!x || x.ver === sent) return false;
      const now = x as unknown as Record<string, unknown>, mine = f as Record<string, unknown>, was = seen as Record<string, unknown>;
      const srv = (k: string) => (k in now ? now[k] ?? (typeof was[k] === "string" ? "" : was[k]) : was[k]); // 서버 값(빈 값은 창 칸 모양으로)
      for (const k of Object.keys(mine)) if (mine[k] === was[k]) mine[k] = srv(k);
      seen = Object.fromEntries(Object.keys(mine).map((k) => [k, srv(k)])) as F;
      row = x; clash = x;
      return true;
    },
  };
}
