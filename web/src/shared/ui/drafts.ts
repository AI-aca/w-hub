// 고치는 중인 칸의 글 보관. 칸은 보통 live(저장된 값) 으로 그리는데, 쓰는 도중에 다른 일(다른 줄 저장 응답,
// 왼쪽 경보 숫자 등)로 화면을 다시 그리면 쓰던 글이 저장된 값으로 돌아가고 change 가 일어나지 않아 저장이 빠진다.
// 그래서 입력한 글을 그 값의 저장이 끝날 때까지 따로 들고 있다가 그린다.
//   .value=${live(d.value(k, 저장값))} @input=${d.input(k)} @blur=${d.blur(k, 저장값)}
//   @change: d.sending(k) → 저장 → 성공 d.saved(k, 보낸 글) / 실패 d.drop(k) → 다시 그리기
// 보관을 지우는 때:
//   - 저장 성공: 보낸 글과 같으면 바로(서버가 앞뒤 공백을 자르거나 '85.50'→85.5 로 바꿔 돌려줘도 남지 않게. 저장 중에 더 쓴 글은 남김)
//   - 저장 실패: 바로(칸이 저장된 값으로 돌아가 보임)
//   - 원래 글로 되돌리고 나감(change 없음), 저장된 값과 같아짐
//   - 칸이 화면에서 사라졌거나 커서가 떠났는데 저장 중도 아님(커서를 둔 채 다른 화면으로 가 change 가 안 난 경우): 저장 안 된 글을 '저장됨'처럼 보이지 않게

type Field = HTMLInputElement | HTMLTextAreaElement;

export interface Drafts {
  /** 그릴 값: 고치는 중인 글이 있으면 그것, 없으면 저장된 값 */
  value(key: string, saved: string): string;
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
}

export function drafts(): Drafts {
  const m = new Map<string, string>(), els = new Map<string, Field>(), pending = new Map<string, number>();
  const forget = (key: string) => { m.delete(key); els.delete(key); };
  const settle = (key: string) => { const n = (pending.get(key) ?? 0) - 1; if (n > 0) pending.set(key, n); else pending.delete(key); };
  return {
    value(key, saved) {
      const d = m.get(key);
      if (d === undefined) return saved;
      const el = els.get(key);
      const abandoned = !pending.has(key) && (!el || !el.isConnected || document.activeElement !== el);
      if (d === saved || abandoned) { forget(key); return saved; }
      return d;
    },
    input: (key) => (e) => { const el = e.target as Field; m.set(key, el.value); els.set(key, el); },
    blur: (key, saved) => () => { if (m.get(key) === saved) forget(key); },
    sending(key) { pending.set(key, (pending.get(key) ?? 0) + 1); },
    saved(key, sent) { settle(key); if (m.get(key) === sent) forget(key); },
    drop(key, sent) { settle(key); if (sent === undefined || m.get(key)?.trim() === sent.trim()) forget(key); },
    hold(key, value, el) { m.set(key, value); if (el) els.set(key, el); },
  };
}
