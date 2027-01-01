// 고치는 중인 칸의 글 보관. 칸은 보통 live(저장된 값) 으로 그리는데, 쓰는 도중에 다른 일(다른 줄 저장 응답,
// 왼쪽 경보 숫자 등)로 화면을 다시 그리면 쓰던 글이 저장된 값으로 돌아가고 change 가 일어나지 않아 저장이 빠진다.
// 그래서 입력한 글을 그 값의 저장이 끝날 때까지 따로 들고 있다가 그린다.
//   .value=${live(d.value(k, 저장값))} @input=${d.input(k)} @blur=${d.blur(k, 저장값)}
//   @change: d.sending(k) → 저장 → 성공 d.saved(k, 보낸 글) / 실패 d.drop(k) → 다시 그리기
// 보관을 지우는 때:
//   - 저장 성공: 보낸 글과 같으면 바로(서버가 앞뒤 공백을 자르거나 '85.50'→85.5 로 바꿔 돌려줘도 남지 않게. 저장 중에 더 쓴 글은 남김)
//   - 저장 실패: 바로(칸이 저장된 값으로 돌아가 보임)
//   - 원래 글로 되돌리고 나감(change 없음), 저장된 값과 같아짐
// 쓰기 시작할 때 보이던 값(from): 쓰는 동안 다른 분이 같은 칸을 바꿔 새 값이 실려 와도, 저장은 '내가 보고 고친 값'을 서버에 보내야 서버가 겹침을 알아챈다
//   (전에는 새로 실려 온 값을 보내 다른 분의 값을 말없이 덮었다 — 5초마다 새로 받는 성적 입력에서). 그 값은 여기서 붙잡고, 쓰는 동안 바뀐 것은 칸 아래에 알린다(cell_tip).
//   - 칸이 화면에서 사라졌거나 커서가 떠났는데 저장 중도 아님(커서를 둔 채 다른 화면으로 가 change 가 안 난 경우): 저장 안 된 글을 '저장됨'처럼 보이지 않게

import { hideTip, showTip } from "./cell_tip";

type Field = HTMLInputElement | HTMLTextAreaElement;

export interface Drafts {
  /** 그릴 값: 고치는 중인 글이 있으면 그것, 없으면 저장된 값 */
  value(key: string, saved: string): string;
  /** 쓰기 시작할 때 이 칸에 보이던 글(쓰는 중이 아니거나 방금 내 저장이 끝났으면 undefined = 지금 저장된 값을 쓰면 됨). 저장할 때 '고치기 전 값'으로 보낸다 */
  from(key: string): string | undefined;
  /** @input 에 다는 처리: 쓰는 글을 보관 */
  input(key: string): (e: Event) => void;
  /** @blur 에 다는 처리: 원래 글로 되돌려 놓고 나가면(change 없음) 보관도 지운다 */
  blur(key: string, saved: string): () => void;
  /** change 로 저장을 시작할 때(저장이 끝날 때까지 보관을 지키게) */
  sending(key: string): void;
  /** 저장 성공: 보관 글이 보낸 글과 같으면 지운다 */
  saved(key: string, sent: string): void;
  /** 저장 실패: 보관을 버린다. sent 를 주면 보낸 글일 때만 — 보내는 사이 더 쓴 글은 남긴다(늦게 온 거절이 뒤에 친 글을 지우지 않게) */
  drop(key: string, sent?: string): void;
  /** 다른 칸(새 줄)에 쓰던 글을 이 칸으로 이어받는다. el = 커서가 옮겨 간 칸(없으면 곧바로 sending 을 불러야 지켜진다) */
  hold(key: string, value: string, el?: Field): void;
  /** 이 칸의 저장된 값을 내가 바꿈(붙여넣기): 치던 글의 '고치기 전 값'을 다음에 그릴 때의 값으로 — 아니면 내 붙여넣기를 다른 분이 바꾼 것으로 알린다(틀130) */
  mine(key: string): void;
  /** 칸 열쇠가 바뀜(새 시험이 번호를 받음): 쓰던 글 · 보내는 중 표시를 새 열쇠로 옮긴다. 없으면 아무 일도 하지 않는다 */
  move(from: string, to: string): void;
}

/** 만든 보관마다: 커서가 있는 칸에 치던 글이 저장된 값과 다른가 */
const OPEN: (() => boolean)[] = [];
/** 지금 칸에 치던(아직 칸을 떠나지 않아 저장이 나가지 않은) 글이 저장된 값과 다른가 — 새로 고침 · 창 닫기 앞에서 묻는다(ui.ts). 들어가기만 한 칸 · 저장된 값과 같게 친 칸은 아님 */
export const typing = (): boolean => OPEN.some((f) => f());

export function drafts(): Drafts {
  const m = new Map<string, string>(), els = new Map<string, Field>(), pending = new Map<string, number>();
  const drawn = new Map<string, string>(), base = new Map<string, string>(); // 칸에 마지막으로 그린 저장값 · 쓰기 시작할 때 보이던 저장값
  const forget = (key: string) => { hideTip(els.get(key)); m.delete(key); els.delete(key); base.delete(key); };
  /** 내 저장이 끝났거나 버림: 보이던 값은 이제 옛것 → 다음에 그릴 때의 저장값으로 다시 잡는다 */
  const renew = (key: string) => { base.delete(key); drawn.delete(key); };
  OPEN.push(() => [...els].some(([k, el]) => el.isConnected && el === document.activeElement && m.has(k) && m.get(k)!.trim() !== (drawn.get(k) ?? "").trim()));
  const settle = (key: string) => { const n = (pending.get(key) ?? 0) - 1; if (n > 0) pending.set(key, n); else pending.delete(key); };
  return {
    value(key, saved) {
      const d = m.get(key);
      drawn.set(key, saved);
      if (d === undefined) return saved;
      if (!base.has(key)) base.set(key, saved);
      const el = els.get(key);
      const abandoned = !pending.has(key) && (!el || !el.isConnected || document.activeElement !== el);
      const moved = base.get(key) !== saved; // 쓰는 동안 다른 분이 바꿈(내 저장이 오가는 중이면 내 값일 수 있어 알리지 않음)
      if (abandoned || (d === saved && !moved && !pending.has(key))) { // 저장 중에 앞 값으로 되돌려 친 글은 그 저장이 끝날 때까지 지킨다(지우면 앞 저장의 답이 와 되돌린 글이 잠깐 바뀐다 — 틀129)
        forget(key); return saved; }
      if (moved && d !== saved && !pending.has(key)) showTip(el!, saved); else hideTip(el);
      return d;
    },
    from: (key) => (m.has(key) ? base.get(key) : undefined),
    input: (key) => (e) => {
      const el = e.target as Field, seen = drawn.get(key);
      if (!m.has(key) && seen !== undefined) base.set(key, seen);
      m.set(key, el.value); els.set(key, el);
    },
    blur: (key, saved) => () => {
      const d = m.get(key), el = els.get(key), now = drawn.get(key);
      if (d === undefined) return;
      if (d === saved && !pending.has(key)) { forget(key); return; }
      // 처음 글로 되돌리고 나감(change 없음)인데 그사이 다른 분이 바꿨으면 그 값을 보인다(줄을 다시 그리지 않는 표에서 옛 글이 남지 않게)
      if (d === base.get(key) && now !== undefined && !pending.has(key)) { forget(key); if (el) el.value = now; }
    },
    sending(key) { pending.set(key, (pending.get(key) ?? 0) + 1); },
    saved(key, sent) { settle(key); if (m.get(key) === sent) forget(key); renew(key); },
    drop(key, sent) { settle(key); if (sent === undefined || m.get(key)?.trim() === sent.trim()) { forget(key); renew(key); } },
    hold(key, value, el) { m.set(key, value); if (el) els.set(key, el); },
    mine: renew,
    move(from, to) { if (from !== to) for (const x of [m, els, base, drawn, pending] as Map<string, unknown>[]) if (x.has(from)) { x.set(to, x.get(from)); x.delete(from); } },
  };
}
