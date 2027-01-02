// 일일보고 › 주별 · 월별의 [엑셀로 내보내기] · [보기·인쇄] · [이미지로 저장]: 일별에서 방금 친 값이 말없이 빠지지 않게 한다.
//   보고의 숫자는 저장이 끝난 뒤 서버에서 새로 받아야 바뀐다. 친 직후에 옮겨 와 누르면 앞 숫자로 나갔다 →
//   가는 저장과 새로 받기가 끝난 뒤의 보고로 내보내고, 이 기간에 저장하지 못한 줄이 남아 있으면 몇 줄이 빠지는지 먼저 묻는다.
//   내가 고친 것이 없어도 누를 때마다 새로 받는다 — 화면을 열어 둔 사이 다른 분이 고친 것이 앞 숫자로 나가지 않게.
import { mySaves } from "../../shared/ui/cell_queue";
import { ask, toast, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { exportMonth, exportWeek, monthTitle } from "./export";
import { sheetSaid } from "./period";
import { loadRange, monthOf, type MonthResp, R, rangeReady, weekOf, type WeekResp } from "./range";
import { onceBusy, UI, unsavedIn } from "./save";
import { D } from "./state";

/** 나가는 길마다의 말: 알림 끝 · 묻는 글 · 단추 · 못 받았을 때 */
const SAY = {
  xlsx: ["내보냅니다", "내보내면", "그대로 내보내기", "내보내지"],
  paper: ["엽니다", "열면", "그대로 보기", "열지"],
  image: ["그림으로 저장합니다", "그림으로 저장하면", "그대로 저장", "그림으로 저장하지"],
} as const;
export type OutKind = keyof typeof SAY;
const pend = () => UI.pend + (onceBusy() ? 1 : 0); // onceBusy = 삭제 · 되살리기 · 마감이 표를 새로 받을 때까지
let going = false; // 기다리는 동안 또 눌러도 한 번만
/** 내 저장이 모두 든 보고로 out 을 부른다. 그사이 다른 날 · 다른 화면으로 옮겼거나, 새로 받지 못했거나(둘 다 알림), 묻는 창에서 [취소]면 부르지 않는다 */
export async function withRange(app: App, scr: "week" | "month", kind: OutKind, out: (r: WeekResp | MonthResp) => unknown): Promise<void> {
  if (going) return;
  going = true;
  try {
    const ws = app.ws, day = D.day, [now, if_, go, not] = SAY[kind];
    const here = () => app.ws === ws && app.route.menu === "daily" && app.route.parts[0] === scr && D.day === day;
    const rep = () => (here() ? (scr === "week" ? weekOf(ws, day) : monthOf(ws, day)) : null);
    const r0 = rep(), name = scr === "week" ? `주별 보고 ${r0 ? `${ymd(r0.from)} ~ ${ymd(r0.to)}` : ymd(day)}` : `월별 보고 ${monthTitle(day)}`;
    /** 누른 보고를 떠났으면 어느 보고를 하지 않았는지 알린다 — '저장한 뒤 … 합니다'라고 해 놓고 말없이 그만두던 것(할 일 174번) */
    const moved = (): boolean => {
      if (here()) return false;
      const same = app.ws === ws && app.route.menu === "daily" && app.route.parts[0] === scr;
      toast(`[${name}] ${same ? "다른 날을 고르셔서" : "화면을 옮기셔서"} ${not} 않았습니다.`, "warn", { away: true });
      return true;
    };
    if (pend() > 0) { toast(`방금 고친 것을 저장한 뒤 ${now}.`); await mySaves(pend); }
    if (moved()) return;
    await loadRange(app, scr, day);
    await rangeReady();
    if (moved()) return;
    const r = rep();
    if (!r || R.err) { toast(`보고를 새로 받지 못해 ${not} 않았습니다. 잠시 뒤 다시 눌러 주세요.`, "bad"); return; }
    const n = unsavedIn(r.from, r.to);
    if (n && !(await ask("저장하지 못한 줄", `이 ${scr === "week" ? "주" : "달"}에 저장하지 못한 줄이 ${n}개 있습니다. 그대로 ${if_} 그 줄에 쓴 것은 빠집니다. [일별 보고]에서 먼저 저장해 주세요. 그대로 할까요?`, go))) return;
    const last = rep(); // 묻는 사이 보관하던 줄이 저장되어 새로 받았으면 그것으로
    if (last) await out(last);
  } finally { going = false; }
}
export const exportRange = (app: App, scr: "week" | "month"): Promise<void> =>
  withRange(app, scr, "xlsx", (r) => {
    if (scr === "week") { exportWeek(r as WeekResp); return; }
    exportMonth(r as MonthResp);
    const said = sheetSaid(R.group);
    if (said) toast(said);
  });
/** dailyPaperBtns 에 넘기는 것: 종이 · 그림은 화면 카드를 옮겨 담으므로 새로 그린 뒤에 부른다 */
export const paperReady = (app: App, scr: "week" | "month") => (kind: "paper" | "image", out: () => unknown): void => void withRange(app, scr, kind, out);
