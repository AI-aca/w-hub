// 종이 · 파일 · 글은 누를 때 새로 받은 값으로 만든다. 그전에(학생 리포트 인쇄 · PDF, 평가 기록 대시보드 · 여러 반 석차 · 학기 기록 전체의 엑셀, 관리 대상의 요약 복사) 내가 친 값이 말없이 빠지지 않게 한다(목록 95번).
//   값을 친 직후, 저장은 됐는데 새 자료를 받는 중, 보내지 못해 보관 중에 누르면 앞 값으로 나갔다 → 가는 저장과 새로 받기가 끝난 뒤의 자료로 내보내고, 남은 칸이 있으면 몇 칸이 빠지는지 먼저 묻는다.
import { api } from "../../shared/core/api";
import { mySaves } from "../../shared/ui/cell_queue";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import { saving } from "./busy";
import { leftCells } from "./log";
import { type Meta, metaDirty, S, setMeta, type TermData } from "./state";
import { RQ } from "./week_state";

export type OutWhat = "인쇄" | "저장" | "보기" | "내보내기" | "복사";
/** 할 때 · 하면 · 하지 않음 */
const WORD: Record<OutWhat, [string, string, string]> = { 인쇄: ["인쇄합니다", "인쇄하면", "인쇄하지"], 저장: ["PDF로 저장합니다", "저장하면", "저장하지"], 보기: ["엽니다", "보면", "열지"], 내보내기: ["내보냅니다", "내보내면", "내보내지"], 복사: ["복사합니다", "복사하면", "복사하지"] };
/** 화면이 받아 둔 자료. seq = 마지막으로 보낸 번호, got = 답(오류도)을 받은 번호, wait = 그 받기, again = 같은 것을 다시 받기 */
export interface Kept { err: string; seq: number; got: number; wait: Promise<void>; again: () => Promise<void> }

const named = (m: Meta | null): string => JSON.stringify(m && [m.courses, m.terms, m.subjects, m.classes]);
/** 학교 · 같은 이름을 가르는 글(학기 자료에 실려 온다 — 그 둘만 갈아 끼우고 시간표는 건드리지 않음)과 반 · 과목 이름(과정 자료)을 새로 받는다.
 *  전에는 학생이나 반 이름을 고친 뒤에도 엑셀 · 복사한 글 · 리포트 종이 · PDF 파일 이름에 옛것이 나갔고, 새로 만든 반은 빈칸이었다(틀393 · 402) */
export async function freshNames(): Promise<void> {
  const term = S.termId, n = metaDirty.n, [d, m] = await Promise.all([api<TermData>("classTerm", { term_id: term }), api<Meta>("classMeta")]);
  if (S.termId !== term) return;
  if (metaDirty.n !== n) return freshNames(); // 받는 사이 이 창에서 바꾼 것이 답에 없을 수 있다
  Object.assign(S, { same: d.same ?? S.same, schools: d.schools ?? S.schools });
  if (named(m) !== named(S.meta)) setMeta(m); // 달라졌을 때만 — 갈아 끼우면 관리 대상 · 석차를 다시 받는다
}

let going = false;
/** 내보내도 되면 true. here = 누른 때의 화면을 아직 보고 있는가, kept · stale = 화면이 받아 둔 자료로 만드는 것이면 그 자료와 앞것인지(누를 때 새로 받는 것은 주지 않음), more = 함께 나가는 다른 자료를 기다림(대시보드 엑셀의 경보 건수). 기다리는 사이 또 누른 것은 버린다 */
export async function outReady(what: OutWhat, here: () => boolean, kept?: Kept, stale: () => boolean = () => false, more?: () => Promise<void>): Promise<boolean> {
  if (going) return false;
  going = true;
  const [go, if1, not] = WORD[what], no = (why: string): false => { toast(why, "bad", { away: true }); return false; }, moved = () => no(`기다리는 사이 다른 화면으로 옮겨 ${not} 않았습니다. 다시 눌러 주세요.`);
  try {
    if (saving()) { toast(`방금 고친 것을 저장한 뒤 ${go}.`); await mySaves(() => (saving() ? 1 : 0)); }
    if (!here()) return moved();
    const n = RQ.size + leftCells();
    if (n && !(await ask("저장하지 못한 칸", `저장하지 못한 칸 ${n}개가 있습니다(실전특강의 모든 반을 합친 수). 그대로 ${if1} 그 값은 빠집니다. 그 칸을 쓴 화면에서 먼저 저장해 주세요.`, `그대로 ${what}`))) return false;
    if (kept) { // 이름들 먼저 — 관리 대상은 아래에서 받는 줄에 그 글을 붙여 둔다
      try { await freshNames(); } catch (e) { return no(`새 값을 받지 못해 ${not} 않았습니다. 다시 눌러 주세요. ${errMsg(e)}`); }
      if (!here()) return moved();
    }
    let first = true; // 누를 때마다 한 번은 새로 받는다 — 화면을 열어 둔 사이 다른 선생님이 고친 값이 앞 값으로 나가지 않게
    while (kept && (first || stale() || kept.got !== kept.seq)) {
      const again = first || stale();
      first = false;
      await (again ? kept.again() : kept.wait);
      if (!here()) return moved();
    }
    if (kept?.err) return no(`새 값을 받지 못해 ${not} 않았습니다. 다시 눌러 주세요. ${kept.err}`);
    if (more) { await more(); if (!here()) return moved(); }
    return true;
  } finally { going = false; }
}
