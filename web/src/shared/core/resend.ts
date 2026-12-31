// 다시 보내기 열쇠(항목 128 — 옛 운영 사이트에서 있었던 사고와 같은 원리).
//   새로 '만드는' 저장의 응답을 못 받으면(회선 바뀜·시간 넘김) 서버에는 들어갔을 수 있다. 다시 보내거나 다시 눌러도 둘이 되지 않게
//   새로 만들 때마다 무작위 열쇠(client_key)를 같이 보낸다. 서버(supabase/functions/api/lib/resend.ts)는 같은 열쇠면 또 만들지 않고
//   앞서 만든 것을 알려 준다(again). 모든 영역이 이 파일 하나를 쓴다.

/** 새 열쇠 하나 */
export const clientKey = (): string => crypto.randomUUID();

export interface SendKeys {
  /** 이 내용의 열쇠(같은 내용이면 같은 열쇠 — 응답을 못 받아 다시 눌러도 같은 열쇠로 간다) */
  of(payload: unknown): string;
  /** 이 내용의 열쇠를 새것으로 바꾼다(lostKeys 가 쓴다) */
  fresh(payload: unknown): string;
  /** 저장이 확인됐을 때: 그 내용의 열쇠를 버린다(같은 내용을 일부러 또 만들 때는 새 열쇠) */
  done(payload: unknown): void;
}

/** 창 하나의 보내기: 답을 못 받은(들어갔는지 모르는) 앞 열쇠를 기억했다가, 값을 고쳐 다시 보낼 때 같이 보낸다 —
 *  서버가 앞서 들어간 줄을 찾아 그 줄을 고친다(둘이 되지 않게, 2027-01-01). 한 줄을 새로 만드는 저장에만 쓰고, 창을 열 때마다 하나씩 만든다
 *  (다른 창에서 일부러 하나 더 넣는 것까지 앞 줄 고치기로 보지 않게) */
export interface LostKeys {
  /** 보낼 열쇠: { client_key, was_keys? } 를 본문에 펼쳐 넣는다 */
  of(payload: unknown): { client_key: string; was_keys?: string[] };
  /** 실패했을 때: 서버가 답하고 막은 것(sure)이 아니면 들어갔는지 모르는 열쇠로 기억 */
  lost(payload: unknown, sure: boolean): void;
  /** 저장이 확인됐을 때 */
  done(payload: unknown): void;
}
export function lostKeys(keys: SendKeys): LostKeys {
  let olds: { key: string; p: unknown }[] = [];
  return {
    of: (p) => {
      let k = keys.of(p);
      // 처음 값으로 되돌려 보낼 때는 새 열쇠 — 서버는 이미 있는 열쇠를 '끝난 것'으로 보므로(늦게 온 앞 것이 고친 값을 덮지 않게) 같은 열쇠로는 되돌려지지 않는다
      if (olds.slice(0, -1).some((o) => o.key === k)) k = keys.fresh(p);
      const was = olds.map((o) => o.key).filter((x) => x !== k).slice(-20);
      return was.length ? { client_key: k, was_keys: was } : { client_key: k };
    },
    lost: (p, sure) => { const k = keys.of(p); if (!sure && !olds.some((o) => o.key === k)) olds.push({ key: k, p }); },
    done: (p) => { for (const o of olds) keys.done(o.p); olds = []; keys.done(p); },
  };
}

/** 보낼 내용마다 열쇠를 하나씩 기억한다. 내용을 고치면 새 열쇠, 고쳤다가 처음 내용으로 되돌리면 처음 열쇠.
 *  저장이 실패했어도(결과를 모름) 열쇠는 남겨 둔다 — 성공을 확인한 뒤에만 done 으로 버린다 */
export function sendKeys(): SendKeys {
  const m = new Map<string, string>();
  const sig = (p: unknown) => JSON.stringify(p);
  return {
    of: (p) => { const s = sig(p); let k = m.get(s); if (!k) { k = clientKey(); m.set(s, k); } return k; },
    fresh: (p) => { const k = clientKey(); m.set(sig(p), k); return k; },
    done: (p) => { m.delete(sig(p)); },
  };
}
