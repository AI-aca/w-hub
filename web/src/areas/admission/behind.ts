// 다른 화면에 갔다가 돌아왔을 때, 보이던 것을 둔 채 뒤에서 새로 받기(할 일 목록 116 · 118 · 123번과 같은 꼴 — 그사이 다른 분이 바꾼 값이 새로 고칠 때까지 안 보였다).
//   돌아왔는지는 shell/fresh.ts cameBack 이 안다. 여기는 받은 답을 언제 갈아 끼울지만 정한다:
//   · 창이 열려 있거나 저장이 도는 동안에는 기다린다(고르던 것 · 쓰던 글 밑에서 값이 바뀌지 않게)
//   · 받는 사이 이 창에서 저장이 끝났으면 그 답은 저장 전의 것일 수 있다 — 버리고 다시 받는다(방금 저장한 값을 앞 값으로 덮지 않게)
import { saveCount } from "../../shared/core/api";
import { savesLive } from "../../shared/ui/net";
import { every } from "../../shared/ui/ui";

const held = (): boolean => savesLive() || !!document.querySelector("dialog[open]");

/** ok = 이 답을 아직 써도 되는지(작업공간 · 학년도를 옮겼거나, 더 나중에 받기 시작했거나, 그사이 글을 치기 시작했으면 false).
 *  쓸 수 없거나 받지 못하면 null — 보이던 것을 그대로 둔다(받지 못한 까닭은 위 실패 띠가 알린다) */
export async function behind<T>(get: () => Promise<T>, ok: () => boolean): Promise<T | null> {
  for (let n = 0; n < 5; n++) {
    const at = saveCount();
    let d: T;
    try { d = await get(); } catch { return null; }
    if (held()) await new Promise<void>((done) => every(200, () => { if (ok() && held()) return true; done(); return false; }));
    if (!ok()) return null;
    if (saveCount() === at) return d;
  }
  return null; // 저장이 쉬지 않고 이어짐(여러 명 올리기 등) — 보이던 것을 두고, 다음에 돌아올 때 받는다
}
