// 맡지 않은 반의 기록 넣기(원장님 결정 12-28, 항목 211): 막지 않고 넣기 전에 한 번 묻는다 — 복습 점수 · 회차 빼기 · 조치 기록 · 발송 기록.
//   맡은 반 = 그 학기 시간표(날짜별 수업 · 요일별 시간표)에 내 칸이 하나라도 있는 반(과목과 상관없음, state.ts myClasses). 관리 권한 · 시간표 이름이 없는 계정은 묻지 않는다.
//   [그래도 넣기]를 고르면 다른 반의 것을 넣기 전까지 같은 반에서는 다시 묻지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { ask } from "../../shared/ui/ui";
import { josa } from "../../shared/core/josa";
import type { App } from "../../shell/app";
import { type Cell, className, myClasses, myStaff, noneHere, ownCells, S, staffName } from "./state";

/** 다른 학기에만 맡은 칸이 있는 선생님에게 왜 잠겼는지 한 줄(그 밖에는 아무것도 없음). what = '시간표를' 꼴 */
export const noneWhy = (app: App, area: "class" | "scores_weekly", what: string): TemplateResult | typeof nothing => noneHere(app, area)
  ? html`<p class="note" data-testid="none-here" style="margin:0 0 8px">이 학기 시간표에 맡은 칸이 없어 ${what} 고칠 수 없습니다. 실전특강 관리 선생님께 요청하세요.</p>` : nothing;

let okd = "", asking: { key: string; p: Promise<boolean> } | null = null;

/** 넣어도 되는가. 물을 것이 없으면 곧바로 true(저장 차례가 달라지지 않게), 물으면 답을 기다리는 약속. area = 그 저장의 권한 영역 */
export function otherOk(app: App, area: "class" | "scores_weekly", classId: number | null | undefined): true | Promise<boolean> {
  if (!classId) return true; // 반을 정하지 않은 학생
  const key = `${app.me.user.email}|${S.termId}|${classId}`;
  if (okd === key) return true;
  if (myClasses(app, area)?.has(classId) ?? true) { okd = ""; return true; }
  if (asking?.key === key) return asking.p;
  const p = ask("맡지 않은 반입니다", `이 학기 시간표에서 ${josa(className(classId), "은")} 선생님이 맡은 반이 아닙니다. 그래도 넣을까요?`, "그래도 넣기")
    .then((y) => { if (y) okd = key; return y; }).finally(() => { asking = null; });
  asking = { key, p };
  return p;
}

/** 그 줄에 든 다른 분 칸: '다른 분 칸 3개(가상강사둘 2개 · 가상강사셋 1개)가 들어 있습니다.' 없으면 빈 글. 선생님으로 이어진 계정에만(관리 계정은 전처럼 묻지 않음) */
function othersIn(app: App, cells: Cell[]): string {
  const mine = myStaff(app), n = new Map<string, number>();
  if (mine.size) for (const c of cells) if (c.staff_id && !mine.has(c.staff_id)) n.set(c.staff_id, (n.get(c.staff_id) ?? 0) + 1);
  if (!n.size) return "";
  return `다른 분 칸 ${[...n.values()].reduce((a, b) => a + b, 0)}개(${[...n].map(([id, k]) => `${staffName(id) || "이름 없음"} ${k}개`).join(" · ")})가 들어 있습니다.`;
}
/** 줄 삭제 물음에 적는 '줄과 반 칸 n개를 삭제할까요?' — 다른 분 칸이 들어 있으면 몇 개 · 누구 칸인지 따로 적는다 */
export function delWhat(app: App, cells: Cell[]): string {
  const o = othersIn(app, cells);
  return `${cells.length ? `줄과 반 칸 ${cells.length}개를` : "줄을"} 삭제할까요?${o ? ` ${o}` : ""}${cells.length > 1 ? " 화면에서 고른 반과 상관없이 이 줄의 모든 반 칸이 삭제됩니다." : ""}`;
}
/** 여러 반의 칸이 든 줄의 요일(날짜) · 시간을 바꾸기 전에 한 번 묻는다(막지 않고 알림): 다른 분 칸이 들어 있을 때(원장님 결정 12-28), 반 하나만 보는 채라 함께 옮겨질 다른 반이 안 보일 때(틀314).
 *  was = 지금 저장된 줄, 글은 '토요일 10:00~12:00' 꼴. cls = 화면에서 고른 반(0 = 모든 반이 보임) */
export function moveOk(app: App, was: string, now: string, cells: Cell[], cls = 0): true | Promise<boolean> {
  if (was === now) return true;
  const o = othersIn(app, cells), hid = cls ? [...new Set(cells.filter((c) => c.class_id !== cls).map((c) => className(c.class_id)))] : [];
  if (hid.length) return ask("다른 반 수업도 함께 옮겨집니다", `${was} 회차에는 지금 안 보이는 ${hid.join(" · ")} 수업도 있습니다.${o ? ` ${o}` : ""} 함께 ${josa(now, "으로")} 옮겨집니다. 바꿀까요?`, "그래도 바꾸기");
  return o ? ask("다른 분 칸이 든 줄입니다", `${was} 줄에 ${o} 그 칸도 같이 ${now} 줄로 옮겨집니다. 바꿀까요?`, "그래도 바꾸기") : true;
}
/** 담당 선생님이 자기 칸을 비우기 전에 한 번 묻는다: 비운 칸에는 자기 이름을 다시 넣지 못한다(서버 403 not_mine).
 *  마지막 남은 칸이면 묻지 않는다 — 이 과정의 어느 학기에도 맡은 칸이 없는 계정은 서버가 가리지 않아 다시 넣을 수 있다(다른 학기에 맡은 칸이 있으면 못 넣으므로 묻는다) */
export function clearOk(app: App, cur: Cell | undefined): true | Promise<boolean> {
  if (!cur?.staff_id || !myStaff(app).has(cur.staff_id) || ((ownCells(app, "class")?.length ?? 0) < 2 && !S.term?.own_else)) return true;
  return ask("내 칸 비우기", "비우면 다시 넣을 때 관리 선생님께 요청해야 합니다. 비울까요?", "비우기");
}
