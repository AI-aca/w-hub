// 칸 저장 보관(연결 끊김·서버 오류 때 쓴 값을 버리지 않고 다시 보냄) — 모의고사·내신 입력표가 같이 쓴다(4-B 검수 F·확인 검수 1).
//   보관 칸에는 누가(로그인 토큰)·어느 작업공간·어느 시험인지를 묶는다: 로그인이 바뀌면(로그아웃·다른 분 로그인·만료) 또는 작업공간을 바꾸면
//   보내지 않고 비우고 몇 칸을 버렸는지 알린다(앞 사람 값이 뒷사람 이름으로 저장되지 않게). 다른 시험으로 옮겨도 보관한 시험 번호로 마저 보낸다.
//   연결 끊김은 연결될 때까지 5초마다, 서버 오류(5xx)는 3번까지만 다시 보내고 멈춰 알린다. 보관 중이거나 보내는 중이면 창 닫기 경고.
import { ApiError, token } from "../core/api";
import { currentWs } from "../core/ws";
import { errMsg, every, leavingPage, loopAlive, toast } from "./ui";

export interface Held { key: string; label: string; raw: string; tok: string; ws: string; exam: number; fails: number }
export type Sent = "ok" | "offline" | "fail";
export const netDown = (e: unknown) => e instanceof ApiError && (e.code === "network" || e.code === "timeout" || e.status === 0);
export const serverErr = (e: unknown) => e instanceof ApiError && e.status >= 500;
const MAX_5XX = 3;

export interface CellQueue<Q extends Held> {
  readonly size: number;
  has(key: string): boolean;
  get(key: string): Q | undefined;
  /** 지금 로그인·작업공간(보관 칸에 묶을 값) */
  stamp(): { tok: string; ws: string };
  /** 한 칸 보내기: 성공 ok · 보관(다시 보냄) offline · 버림 fail */
  send(q: Q): Promise<Sent>;
  /** 보관한 칸을 차례로 다시 보냄(연결이 아직 안 되면 거기서 멈춤) */
  retryNow(): Promise<void>;
  /** 5초마다 다시 보내기를 켬(이미 켜져 있으면 그대로) */
  arm(after: () => void): void;
  /** 보관을 모두 비움(로그인·작업공간이 바뀔 때). 남은 칸이 있었으면 알림 */
  clear(why: string): void;
}

/** what = 알림에 쓸 이름(예: '모의고사', '내신 성적'). put = 실제 저장(실패하면 던짐). dropped = 보관을 버릴 때(쓰던 글 지우기 등).
 *  failed = 다시 보내지 않고 버린 칸의 오류(충돌이면 새로 받기 등). busy = 보관 말고도 창 닫기 경고가 필요한지(보내는 중). cleared = 보관을 비운 뒤. */
export function cellQueue<Q extends Held>(o: {
  what: string; put: (q: Q) => Promise<void>; dropped: (q: Q) => void; failed?: (q: Q, e: unknown) => Promise<void> | void; busy?: () => boolean;
  /** 보관을 비운 뒤(남은 칸이 있었을 때) — 저장 상태 글자 지우기 등 */
  cleared?: () => void;
}): CellQueue<Q> {
  const m = new Map<string, Q>();
  let stop: null | (() => void) = null;
  addEventListener("beforeunload", (e) => { if (!leavingPage() && (m.size || o.busy?.())) { e.preventDefault(); e.returnValue = ""; } });
  const clear = (why: string) => {
    stop?.(); stop = null;
    if (!m.size) return;
    const n = m.size;
    for (const q of m.values()) o.dropped(q);
    m.clear();
    o.cleared?.();
    toast(`${why} 보내지 못한 ${o.what} 칸 ${n}개를 버렸습니다(저장되지 않음).`, "bad");
  };
  token.onChange(() => clear("로그인이 바뀌어"));
  const send = async (q: Q): Promise<Sent> => {
    if (q.tok !== token.get() || q.ws !== currentWs()) { clear("로그인·작업공간이 바뀌어"); return "fail"; }
    try {
      await o.put(q);
      m.delete(q.key);
      return "ok";
    } catch (e) {
      if (netDown(e) || (serverErr(e) && ++q.fails < MAX_5XX)) { m.set(q.key, q); return "offline"; }
      m.delete(q.key); o.dropped(q);
      toast(serverErr(e) ? `서버 오류로 ${MAX_5XX}번 실패해 저장하지 못했습니다: ${q.label} ${q.raw || "빈칸"} — ${errMsg(e)}` : errMsg(e), "bad");
      await o.failed?.(q, e);
      return "fail";
    }
  };
  const retryNow = async () => { for (const q of [...m.values()]) { if ((await send(q)) === "offline") break; } };
  return {
    get size() { return m.size; },
    has: (k) => m.has(k),
    get: (k) => m.get(k),
    stamp: () => ({ tok: token.get(), ws: currentWs() }),
    send, retryNow, clear,
    arm(after) {
      if (loopAlive(stop)) return; // stopLoops 로 멈춘 손잡이면 다시 켬
      stop = every(5000, async () => { await retryNow(); after(); if (m.size) return true; stop = null; return false; });
    },
  };
}

/** 늦게 온 응답 막기(4-B 검수 E): 받기 요청 번호, 내 저장 번호(저장 시작·끝마다 +1), 저장 중인 수, 저장이 끝나면 다시 받기.
 *  받는 사이에 내 저장이 있었거나 저장 중이면 그 응답은 옛 값일 수 있어 버리고, 저장이 끝난 뒤 한 번 더 받는다. */
export interface SyncGuard {
  readonly inflight: number;
  /** 받기 시작: 표를 돌려받아 끝날 때 fresh() 로 확인 */
  begin(): { fresh(keep: boolean): "use" | "stale" | "later" };
  /** 내 저장을 감싼다. 끝난 뒤 미뤄 둔 다시 받기가 있으면 reload 를 부른다 */
  saving<T>(fn: () => Promise<T>, reload: () => void): Promise<T>;
}
export function syncGuard(): SyncGuard {
  let loadSeq = 0, editSeq = 0, inflight = 0, again = false;
  return {
    get inflight() { return inflight; },
    begin() {
      const seq = ++loadSeq, e0 = editSeq, busy0 = inflight > 0;
      return {
        fresh(keep) {
          if (seq !== loadSeq) return "stale";
          if (keep && (busy0 || inflight > 0 || editSeq !== e0)) { if (inflight > 0) { again = true; return "stale"; } return "later"; }
          return "use";
        },
      };
    },
    async saving(fn, reload) {
      inflight++; editSeq++;
      try { return await fn(); } finally {
        inflight--; editSeq++;
        if (!inflight && again) { again = false; reload(); }
      }
    },
  };
}
