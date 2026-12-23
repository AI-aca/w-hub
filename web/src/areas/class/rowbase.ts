// 고치기 창이 409(다른 분이 먼저 고침)를 만났을 때: 창을 닫지 않고 지금 값을 보이고, 내가 고친 칸만 얹어 다시 저장(시간표 줄 · 특이사항 · 요청).
import { html, nothing } from "lit-html";

/** 줄 고치기 창의 바탕 줄(ver · 칸). 처음에는 창을 연 줄로 보낸다(그사이 다른 분이 고쳤으면 서버가 409 — 쓴 값으로 말없이 덮지 않음).
 *  409 로 학기를 다시 받았으면 after() 가 새 줄을 바탕으로 삼고 clash 로 지금 값을 창에 보인다. 창 칸(f)은 내가 고친 칸만 쓴 값 그대로,
 *  손대지 않은 칸은 새 줄 값으로 바꾼다(다시 [저장]해도 안 고친 칸으로 다른 분 고침을 되돌리지 않게). 다시 [저장]하면 새 줄의 ver · 칸으로.
 *  칸은 이 창에서 고치지 않으므로 늘 바탕 줄의 칸을 보낸다(옛 칸으로 다른 분 칸을 되돌리지 않게) */
export function rowBase<R extends { id: number; ver: number }, F extends object>(s: R | null, f: F, find: (id: number) => R | undefined) {
  let row = s, clash: R | null = null, seen = { ...f };
  return {
    row: () => row,
    clash: () => clash,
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
/** 창 안 안내: 다른 분이 먼저 고쳤음 · 지금 값 */
export const clashBox = (now: string | null) => now == null ? nothing
  : html`<div class="callout al-in" role="alert" data-testid="tt-clash"><b>다른 분이 먼저 고쳤습니다.</b> 지금 값: ${now}. 내가 고친 칸은 쓴 값 그대로, 손대지 않은 칸은 지금 값으로 바꿨습니다 — 확인한 뒤 [저장]을 다시 누르세요.</div>`;
