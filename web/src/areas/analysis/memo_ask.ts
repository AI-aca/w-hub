// 문항을 통째로 바꾸면(엑셀로 올리기 · 기록 가져오기 · AI 확정 · 여러 칸 붙여넣기) 적어 둔 메모가 없어질 때: 서버가 저장하지 않고 memo_lost 로 알린다(lib/paper_scope.ts askMemo) → 물어보고, 그대로 하겠다고 하면 다시 보낸다.
import { ApiError } from "../../shared/core/api";
import { ask } from "../../shared/ui/ui";

/** send(memo_ok) 를 부르고, 메모가 없어진다는 답이면 묻는다. 돌려줌 = 서버 답 · 그만두면 null */
export async function withMemoAsk<T>(send: (memo_ok: boolean) => Promise<T>, more = ""): Promise<T | null> {
  try { return await send(false); } catch (e) {
    if (!(e instanceof ApiError) || e.code !== "memo_lost") throw e;
    if (!await ask("적어 둔 메모가 없어집니다", `${e.message.split("\n")[0]} 그대로 저장하면 이 메모는 없어집니다.${more} 남기려면 그만두고 새 내용에 메모를 함께 넣어 주세요. 메모 없이 저장할까요?`, "메모 없이 저장")) return null;
    return await send(true);
  }
}
