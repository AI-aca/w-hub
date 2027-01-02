// 권한을 바꾼 직후 그 선생님 화면이 따라오게(총괄 결정 12-23 — 관리 걷기 2: 서버는 요청마다 권한을 읽어 바로 따르는데 화면은 새로 고칠 때까지 예전 메뉴·목록).
//   창으로 돌아올 때(focus · visibilitychange) · 메뉴나 학생을 옮길 때 · 서버가 403 을 줄 때 내 권한(me)을 다시 읽고, 바뀌었으면 main.ts 가 받아 둔 자료를 비우고 메뉴·화면을 맞춘다.
//   새 서버 동작 없음(me 그대로). 자주 부르지 않게: 창 돌아오기는 15초에 한 번, 옮길 때와 403 은 3초에 한 번. 실패해도 알리지 않는다(다음 차례에 다시).
import { api, ApiError, askUser, setForbiddenHandler, setSameUser, token } from "../shared/core/api";
import { ask, askLeave } from "../shared/ui/dialog";
import { wouldLose } from "../shared/ui/leave_wait";
import { quietly } from "../shared/ui/net";
import { after, every, inBackground } from "../shared/ui/ui";
import { RECHECK_MS } from "./pendwatch";
import type { MeResp } from "../shared/core/types";

const FOCUS_GAP = 15_000, FORBID_GAP = 3_000;

/** 화면이 따라야 할 권한의 지문: 원장 여부 · 작업공간 · 영역 권한(단계·센터) · 열린 영역 */
export const accessSig = (me: MeResp): string => JSON.stringify([
  me.user.is_owner, me.workspaces.map((w) => w.id).sort(),
  Object.keys(me.access).sort().map((ws) => [ws, Object.keys(me.access[ws]).sort().map((a) => [a, me.access[ws][a].role, me.access[ws][a].center_ids ?? null])]),
  me.areas.filter((a) => a.ready).map((a) => a.workspace_id + "/" + a.area).sort(),
]);

/** 로그아웃해도 되는가: 열린 창 · 떠날 때 묻기(askLeave)에 이어, 창 닫기 경고만 거는 화면(자소서 첨삭 · 내신 새 줄 · 저장하는 중 …)에 남은 것이 있으면 한 번 더 묻는다 */
export const askLogout = async (): Promise<boolean> => await askLeave() && (!wouldLose() ||
  await ask("로그아웃할까요?", "저장하지 않은 내용이 있거나 저장하는 중입니다. 지금 로그아웃하면 그 내용이 없어질 수 있습니다.", "버리고 로그아웃", "머무르기"));

/** 권한이 바뀌면 부를 곳(영역 화면이 받아 둔 목록을 버리게 — 고치는 중인 글은 그 화면이 지킨다) */
const listeners = new Set<(old: MeResp, now: MeResp) => void>();
export const onAccessChange = (f: (old: MeResp, now: MeResp) => void): void => { listeners.add(f); };
export const tellAccessChange = (old: MeResp, now: MeResp): void => { for (const f of listeners) f(old, now); };

/** get = 지금 화면의 me(로그인 전·로그인 화면이면 null) · changed = 지문이 달라진 새 me · gone = 계정을 더 쓸 수 없음(401: 차단·승인 취소·만료 — 차단은 서버가 blocked 로 가려 주어 main.ts 가 차단 화면을 연다).
 *  same = 이 화면을 연 분과 같은 분인가(다른 탭에서 다른 계정으로 로그인했으면 main.ts 가 알리고 새로 연다 — 권한이 똑같은 두 분이면 지문으로는 모른다, 틀377)
 *  moved = 메뉴를 옮기다 알게 됨: 같은 때 나간 화면의 요청도 401 을 받으므로 어느 쪽이 먼저 와도 같은 만료 안내가 나오게 */
export function watchAccess(get: () => MeResp | null, changed: (me: MeResp) => void, gone: (moved: boolean) => void, same: (me: MeResp) => boolean): void {
  let busy = false, last = Date.now(); // 막 시작한 화면은 방금 me 를 받았다(처음 창 focus 에 또 부르지 않게)
  let later = false; // 403 다시 읽기를 뒤로 미뤄 둠(아래)
  const check = async (gap: number, keep = false, how: typeof quietly = quietly): Promise<void> => {
    const cur = get();
    if (!cur) return;
    // 403 은 버리지 않는다: 앞 읽기가 도는 중이거나 3초가 안 지났으면 그 뒤에 한 번 더 읽는다(CI 관리 걷기 2 — 창 돌아오기 읽기 직후 3초 안에 받은 403 이
    //   버려져 권한을 뺀 화면이 그대로 남던 것. 앞 읽기는 권한을 바꾸기 전에 떠났을 수 있다)
    const wait = gap - (Date.now() - last);
    if (busy || wait > 0) {
      if (keep && !later) { later = true; after(Math.max(wait, 500), () => { later = false; void check(gap, true, how); }); }
      return;
    }
    busy = true; last = Date.now();
    try {
      const me = await how(() => api<MeResp>("me"));
      const now = get();
      if (now && same(me) && accessSig(me) !== accessSig(now)) changed(me);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401 && get()) gone(how === inBackground);
    } finally { busy = false; }
  };
  addEventListener("focus", () => void check(FOCUS_GAP));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void check(FOCUS_GAP); });
  // 옮길 때: quietly 가 아니라 배경 확인으로 — quietly 는 '방금 누름'을 지워, 옮긴 화면이 이어 부르는 읽기가 불러오는 띠 · 실패 띠를 잃는다(net.ts)
  let path = location.hash.split("?")[0];
  addEventListener("hashchange", () => { const p = location.hash.split("?")[0]; if (p !== path) { path = p; void check(FORBID_GAP, true, inBackground); } });
  setForbiddenHandler(() => void check(FORBID_GAP, true));
  // 다른 탭에서 로그인이 바뀐 그때 곧바로 누구인지 묻는다. 못 물었으면 이 화면의 다음 부름이 보내기 전에 다시 묻는다(api.ts sureUser)
  setSameUser(same);
  addEventListener("storage", () => { if (!get() || !token.moved()) return; if (token.out()) gone(true); else askUser().catch(() => undefined); });
}

let stopNoarea: (() => void) | null = null;
/** '아직 맡은 업무가 없습니다' 화면의 다시 확인을 멈춘다(그 화면을 떠날 때) */
export function stopNoareaWatch(): void { stopNoarea?.(); stopNoarea = null; }
/** '아직 맡은 업무가 없습니다' 화면이 스스로 다시 확인한다(총괄 결정 12-23 — 승인 대기처럼): 탭이 보이는 동안 30초마다 · 탭이 다시 보이면 곧바로.
 *  me 를 조용히 다시 읽어 작업공간이 생겼으면 got(me). 로그인이 끝났으면(401) 멈춘다(끝난 로그인으로 계속 부르지 않게). 그 밖의 실패는 다음 차례에 다시 */
export function watchNoarea(got: (me: MeResp) => void): void {
  stopNoareaWatch();
  let busy = false, on = true;
  const check = (): Promise<void> | undefined => {
    if (!on || busy) return undefined;
    busy = true;
    return quietly(() => api<MeResp>("me")).then((me) => { if (on && me.workspaces.length) { stopNoareaWatch(); got(me); } },
      (e: unknown) => { if (e instanceof ApiError && e.status === 401) stopNoareaWatch(); }).finally(() => { busy = false; });
  };
  const onVis = (): void => { if (!document.hidden) void check(); };
  document.addEventListener("visibilitychange", onVis);
  const loop = every(RECHECK_MS, () => (document.hidden ? undefined : check()));
  stopNoarea = () => { on = false; loop(); document.removeEventListener("visibilitychange", onVis); };
}
