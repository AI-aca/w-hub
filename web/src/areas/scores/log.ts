// 모의고사 [바뀐 내역] 옆 창(공용 openHistoryDrawer, 내신과 같은 자리·모양 — 총괄 결정 1): 성적 입력·모의고사 설정 머리 보조 단추, 옛 주소 …/log.
// 보기 = 입력 권한, 되돌리기 = 점수를 넣을 수 있는 칸(입력 권한 · 과목 선생님은 자기 과목). 서버 mockLog v2 가 종류·칸 이름(한국어)과 되돌릴 수 있는지(can_undo)를 준다 — 엑셀 가져오기 기록도 되돌릴 수 있다.
// 되돌리기 규칙은 그대로(그 칸이 그 뒤에 또 바뀌지 않았을 때만, 서버가 막음). 되돌린 것도 기록에 남아 다시 되돌릴 수 있다.
import { api, ApiError } from "../../shared/core/api";
import { stuHref } from "../../shared/core/sturoute";
import { type HistoryRow, openHistoryDrawer } from "../../shared/ui/history_drawer";
import { refused } from "../../shared/ui/save_state";
import { ask, errMsg, personName, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { M, saving, syncSheet } from "./state";
import { josa } from "../../shared/core/josa";

interface Row {
  id: number; at: string; email: string; by_name?: string; kind: string; group: string; group_ko: string; kind_ko: string; field_ko: string;
  who: string; attempt_id: number | null; item_id: number | null; before: unknown; after: unknown; can_undo: boolean;
}
const v = (x: unknown) => (x == null || x === "" ? "빈칸" : typeof x === "object" ? JSON.stringify(x) : String(x));
const SETUP_KO = "모의고사 설정";
const FILTERS = [{ key: "", label: "전체" }, { key: "score", label: "점수" }, { key: "taker", label: "응시자" }, { key: "setup", label: "모의고사 설정" }];

const recent = () => [...(M.list ?? [])].sort((a, b) => b.school_year - a.school_year || b.round - a.round);
type Page = { rows: Row[]; next_before_id: number | null };
/** 바뀐 것이 있는지 — '시험 만들기' 한 줄뿐인 시험은 바뀐 것이 없는 시험으로 친다(새 차수를 만들기만 하면 그 줄이 남아 0명인 새 차수가 먼저 열렸다) */
const changed = (r: Page): boolean => r.rows.some((x) => x.kind !== "exam_create");
/** 보던 시험(seen)에 바뀐 것이 없을 때 먼저 볼 시험(찾기 시험 다섯째 A22): 바뀐 것이 있는 가장 최근 시험(보던 학년도 먼저). 없으면 0 */
async function otherLog(seen: number): Promise<number> {
  const all = recent(), y = all.find((e) => e.id === seen)?.school_year;
  for (const id of new Set([...all.filter((e) => e.school_year === y), ...all].map((e) => e.id))) {
    if (id !== seen && changed(await api<Page>("mockLog", { id, v: 2, limit: 2 }))) return id;
  }
  return 0;
}
export function openMockLog(app: App, seen: number): void {
  if (!can(app, "scores_mock", "editor")) return;
  // 시험마다 따로 남는 기록이라 창 안에서 시험을 고른다(처음 = 보던 시험, 거기 바뀐 것이 없으면 otherLog) — 새 차수를 만들어 두면 그 빈 차수의 내역만 보이던 것(찾기 시험 A22)
  let id = seen;
  // 처음 한 번만 다른 시험을 찾는다 — 사람이 시험 칸에서 고른 시험은 그대로. 창은 바로 띄우고 그 안에서 찾는다(서버가 느려도 눌린 것이 보이게). run = 찾는 사이 다른 것을 고르면 앞 찾기는 버림
  let find = M.hand !== seen, run = 0;
  const exams = recent();
  let next: number | null = null;
  const sid = (aid: number | null) => (aid == null ? null : (M.sheet?.exam.id === id ? M.sheet : null)?.takers.find((t) => t.id === aid)?.student_id ?? null);
  // 배점을 줄이며 만점으로 맞춘 점수처럼, 이전 점수가 지금 배점보다 커서 [되돌리기]가 없는 줄에는 그 까닭을 적는다(그 칸의 가장 새 줄만 — 옛 줄은 '또 바뀜'이 까닭)
  const newest = new Set<string>();
  const overMax = (l: Row): string => {
    const s = M.sheet?.exam.id === id ? M.sheet : null, k = `${l.attempt_id}-${l.item_id}`;
    if (!s || l.attempt_id == null || l.item_id == null || newest.has(k)) return "";
    newest.add(k);
    const max = [...s.items.math, ...s.items.sci].find((i) => i.id === l.item_id)?.max;
    return !l.can_undo && l.before != null && max != null && Number(l.before) > Number(max) ? ` (지금 배점 ${Number(max)}점을 넘어 되돌릴 수 없음)` : "";
  };
  openHistoryDrawer({
    title: "바뀐 내역",
    pick: { label: "바뀐 내역을 볼 시험", value: String(id), options: exams.map((e): [string, string] => [String(e.id), `${e.school_year}학년도 ${e.round}차 · ${e.title} · ${e.takers}명`]), on: (v) => { id = Number(v); next = null; find = false; run++; } },
    filters: FILTERS,
    empty: "바뀐 내역이 없습니다. [성적 입력]·[모의고사 설정]에서 칸을 바꾸면 여기에 남습니다.",
    note: "새것부터 200건씩 봅니다. 점수 칸의 바뀐 내역(입력·붙여넣기·되돌리기·엑셀 가져오기)은 그 칸이 그 뒤에 또 바뀌지 않았을 때만 되돌릴 수 있습니다. 모의고사 설정 기록은 보기만 합니다.",
    get why() { return M.sheet?.exam.id === id && M.sheet.own ? "되돌리기는 맡은 과목의 점수만 할 수 있습니다. 다른 과목 점수는 그 과목 선생님이 되돌립니다." : undefined; },
    load: async ({ filter, more }) => {
      const me = ++run, look = find && !filter && !more;
      find = false;
      const get = (n: number) => api<Page>("mockLog", { id: n, v: 2, ...(filter ? { kind: filter } : {}), ...(more && next ? { before_id: next } : {}) });
      let r = await get(id);
      if (look && !changed(r)) {
        const to = await otherLog(id).catch(() => 0); // 못 찾으면 보던 시험 그대로
        if (to && me === run) { const got = await get(to); if (me === run) { id = to; r = got; } }
      }
      if (me === run) next = r.next_before_id;
      if (!more) newest.clear();
      const rows: HistoryRow[] = r.rows.map((l) => {
        const s = sid(l.attempt_id);
        return {
          id: l.id, at: l.at, who: personName(l.email, l.by_name, app.me.user), action: l.kind.startsWith("exam.") ? SETUP_KO : l.kind_ko, // 서버 값(kind_ko)은 옛 이름 그대로 — 화면에서만 화면 이름으로
          target: l.who, targetHref: s ? stuHref(app.ws, "mock", s) : undefined, field: l.field_ko,
          // 요약 줄(가져오기·만들기·삭제 등 — 칸이 아닌 기록)은 '빈칸 →' 없이 요약만
          diff: l.before == null && l.attempt_id == null && l.item_id == null && !l.kind.startsWith("exam.") ? v(l.after) : `${v(l.before)} → ${v(l.after)}${overMax(l)}`, undoable: l.can_undo,
        };
      });
      return { rows, more: next != null, pick: String(id) };
    },
    onUndo: async (row, send) => {
      if (!(await ask("칸 되돌리기", `${row.target} ${josa(row.field, "을")} ${josa(row.diff.split(" → ").reverse().join(" → "), "으로")} 되돌릴까요?`, "되돌리기"))) return false;
      try {
        await send(() => saving(app, () => api("mockRevert", { id, log_id: row.id }))); // 답이 늦어 5초 확인이 먼저 알아채도 내가 한 일을 다른 분 것으로 알리지 않게
        toast("되돌렸습니다.", "ok");
        if (M.id === id) await syncSheet(app, id);
        return true;
      } catch (err) {
        toast(err instanceof ApiError && err.code === "cell_conflict" ? "그 뒤에 이 칸이 또 바뀌어 되돌리지 않았습니다. 바뀐 내역을 다시 불러왔습니다." : errMsg(err), "bad");
        return refused(err); // 그사이 다른 분이 그 칸을 또 고쳤거나 그 학생이 빠짐: 내역을 새로 받아, 누를 때마다 막히는 옛 줄의 [되돌리기]가 남지 않게
      }
    },
  });
}
