// 다시 보내기 열쇠(항목 128 — 옛 운영 사이트에서 있었던 사고와 같은 원리).
//   새로 '만드는' 저장의 응답을 못 받으면(회선 바뀜·시간 넘김) 서버에는 들어갔을 수 있다. 다시 보내거나 다시 눌러도 둘이 되지 않게
//   새로 만들 때마다 무작위 열쇠(client_key)를 같이 보낸다. 서버(supabase/functions/api/lib/resend.ts)는 같은 열쇠면 또 만들지 않고
//   앞서 만든 것을 알려 준다(again). 모든 영역이 이 파일 하나를 쓴다.

/** 새 열쇠 하나 */
export const clientKey = (): string => crypto.randomUUID();

export interface SendKeys {
  /** 이 내용의 열쇠(같은 내용이면 같은 열쇠 — 응답을 못 받아 다시 눌러도 같은 열쇠로 간다) */
  of(payload: unknown): string;
  /** 저장이 확인됐을 때: 그 내용의 열쇠를 버린다(같은 내용을 일부러 또 만들 때는 새 열쇠) */
  done(payload: unknown): void;
}

/** 보낼 내용마다 열쇠를 하나씩 기억한다. 내용을 고치면 새 열쇠, 고쳤다가 처음 내용으로 되돌리면 처음 열쇠.
 *  저장이 실패했어도(결과를 모름) 열쇠는 남겨 둔다 — 성공을 확인한 뒤에만 done 으로 버린다 */
export function sendKeys(): SendKeys {
  const m = new Map<string, string>();
  const sig = (p: unknown) => JSON.stringify(p);
  return {
    of: (p) => { const s = sig(p); let k = m.get(s); if (!k) { k = clientKey(); m.set(s, k); } return k; },
    done: (p) => { m.delete(sig(p)); },
  };
}
