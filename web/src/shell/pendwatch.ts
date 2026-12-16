// 승인 대기 화면이 스스로 승인을 다시 확인한다(총괄 결정 D1, 12-17). 새 서버 동작 없이 처음 로그인 때 쓴 그 'login' 조회를 같은 구글 토큰으로 다시 부른다.
// 탭이 보이는 동안 30초마다 · 탭이 다시 보이면 곧바로 · [다시 확인]을 누르면 곧바로. 실패해도 알리지 않고 다음 차례에 다시.
// 구글 토큰이 끝나면(발급 뒤 약 1시간) 멈춘다: 끝난 토큰으로 계속 부르면 서버가 로그인 실패로 세고, 10분에 20번을 넘으면 그 자리(IP)의 로그인을 막는다.
import { api } from "../shared/core/api";
import { quietly } from "../shared/ui/net";
import { every } from "../shared/ui/ui";

export const RECHECK_MS = 30_000;
export type LoginResp = { ok: boolean; token?: string; state?: "pending" | "blocked"; email?: string };

/** 구글 ID 토큰(JWT)이 끝나는 때(ms). 서명은 서버가 본다 — 여기서는 '언제까지 다시 부를 수 있나'만. 읽지 못하면 0(끝 모름) */
function credEnd(cred: string): number {
  try {
    const p = JSON.parse(atob((cred.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: unknown };
    return typeof p.exp === "number" ? p.exp * 1000 : 0;
  } catch { return 0; }
}

let stopFn: (() => void) | null = null;

/** 다시 확인을 멈춘다(대기 화면을 떠날 때 — 로그인 화면으로 · 승인 · 차단) */
export function stopPendingWatch(): void { stopFn?.(); stopFn = null; }

/** 대기 화면에서 다시 확인을 켠다. onResult: 서버 답(승인되면 token, 아니면 state). onExpired: 토큰이 끝나 더 확인할 수 없을 때.
 *  돌려받는 함수는 [다시 확인] 단추가 곧바로 부른다. */
export function watchPending(cred: string, onResult: (r: LoginResp) => void, onExpired: () => void): () => void {
  stopPendingWatch();
  const end = credEnd(cred);
  let busy = false, on = true;
  const check = (): Promise<void> | undefined => {
    if (!on || busy) return undefined;
    if (end && Date.now() > end - 60_000) { stopPendingWatch(); onExpired(); return undefined; } // 1분 여유(시계 차이)
    busy = true;
    return quietly(() => api<LoginResp>("login", { credential: cred })).then((r) => { if (on) onResult(r); }, () => { /* 다음 차례에 다시 */ })
      .finally(() => { busy = false; });
  };
  const onVis = (): void => { if (!document.hidden) void check(); };
  document.addEventListener("visibilitychange", onVis);
  const loop = every(RECHECK_MS, () => (document.hidden ? undefined : check()));
  stopFn = () => { on = false; loop(); document.removeEventListener("visibilitychange", onVis); };
  return () => { void check(); };
}
