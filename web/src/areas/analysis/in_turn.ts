// 저장을 누른 차례대로 하나씩 보낸다(내신 설정 · 틀122). 전에는 앞 저장이 도는 동안 들어온 저장을 말없이 버렸다:
//   선택 목록을 고치고 곧바로 과목 [사용]을 누르면 목록만 저장되고 [사용]은 요청도 알림도 없이 되돌아갔다.
import { token } from "../../shared/core/api";
import { guardLeave } from "../../shared/ui/dialog";
import { unbound } from "../../shared/ui/net";
import { toast } from "../../shared/ui/ui";

export interface Turn { readonly busy: boolean; add(what: string, fn: () => Promise<boolean | void>): Promise<void> }
/** what = 로그인이 바뀌어 보내지 못했을 때 알릴 이름. fn 은 던지지 않는다(저장하지 못했으면 false).
 *  차례를 기다리거나 보내는 중에 창을 닫거나 로그아웃하면 묻거나 답을 기다린다. 다른 화면으로 옮기는 것은 마저 보내므로 묻지 않는다 */
export function inTurn(): Turn {
  let line: Promise<void> = Promise.resolve(), n = 0, bad = 0, drop = false;
  const rest = async (): Promise<boolean> => { const was = bad; while (n) await line; return bad === was; };
  guardLeave({ dirty: () => false, saving: () => (n && !drop ? rest() : null), leaves: () => false, discard: () => { drop = true; }, msg: "" });
  return {
    get busy() { return n > 0; },
    add(what, fn) {
      const tok = token.get();
      n++; drop = false;
      line = line.then(async () => {
        if (tok === token.get()) { if (await unbound(fn) === false) bad++; } // 앞 사람이 누른 저장이 뒷사람 이름으로 가지 않게 · 누른 칸에 묶지 않음(묶으면 저장하는 동안 그 칸의 다음 누름이 먹지 않는다)
        else toast(`로그인이 바뀌어 저장하지 않았습니다: ${what}`, "bad");
      }).finally(() => { n--; });
      return line;
    },
  };
}
