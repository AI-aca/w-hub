// 응시 화면: 문항 · 묶음 그림을 시험지를 받자마자 뒤에서 모두 받아 둔다.
//   서버가 준 그림 주소는 10분만 열리는데 그림은 그 문항으로 갔을 때에야 받으므로, 시작하고 10분 뒤에 처음 여는 문항은 그림이 나오지 않았다.
//   시험지를 다시 받으면 새 주소가 오지만 들은 횟수가 처음부터가 되므로(diagLoad) 그 길은 쓰지 않는다. 못 받은 그림은 주소가 열려 있는 동안 다시 받는다.
import { getFile } from "../../../shared/core/api";
import type { ExamPaper } from "./types";

/** 다시 받아 보는 사이(ms) · 그만두는 때(주소가 닫히기 바로 전) */
const AGAIN = 5_000, UNTIL = 9.5 * 60_000;

/** 그림을 받는 대로 시험지의 주소를 이 화면 안 주소로 바꾼다. live = 아직 이 시험지를 보고 있는지. 돌려주는 값 = 받아 둔 그림 버리기 */
export function keepPics(p: ExamPaper, live: () => boolean, got: () => void): () => void {
  const has = [...p.questions, ...p.bundles], kept: string[] = [], end = Date.now() + UNTIL;
  let on = true;
  const one = async (url: string): Promise<void> => {
    while (on && live() && Date.now() < end) {
      const b = await getFile(url).catch(() => null);
      if (!on || !live()) return;
      if (b) {
        const mine = URL.createObjectURL(b);
        kept.push(mine);
        for (const x of has) if (x.image === url) x.image = mine;
        got();
        return;
      }
      await new Promise((ok) => setTimeout(ok, AGAIN));
    }
  };
  for (const url of new Set(has.map((x) => x.image).filter(Boolean))) void one(url);
  return () => { on = false; for (const u of kept) URL.revokeObjectURL(u); kept.length = 0; };
}
