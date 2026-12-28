// 맡지 않은 반의 기록 넣기(원장님 결정 12-28, 항목 211): 막지 않고 넣기 전에 한 번 묻는다 — 복습 점수 · 회차 빼기 · 조치 기록 · 발송 기록.
//   맡은 반 = 그 학기 시간표(날짜별 회차 · 요일 틀)에 내 칸이 하나라도 있는 반(과목과 상관없음, state.ts myClasses). 관리 권한 · 시간표 이름이 없는 계정은 묻지 않는다.
//   [그래도 넣기]를 고르면 다른 반의 것을 넣기 전까지 같은 반에서는 다시 묻지 않는다.
import { ask } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { className, myClasses, S } from "./state";

let okd = "", asking: { key: string; p: Promise<boolean> } | null = null;

/** 넣어도 되는가. 물을 것이 없으면 곧바로 true(저장 차례가 달라지지 않게), 물으면 답을 기다리는 약속. area = 그 저장의 권한 영역 */
export function otherOk(app: App, area: "class" | "scores_weekly", classId: number | null | undefined): true | Promise<boolean> {
  if (!classId) return true; // 반을 정하지 않은 학생
  const key = `${app.me.user.email}|${S.termId}|${classId}`;
  if (okd === key) return true;
  if (myClasses(app, area)?.has(classId) ?? true) { okd = ""; return true; }
  if (asking?.key === key) return asking.p;
  const p = ask("맡지 않은 반입니다", `이 학기 시간표에서 ${className(classId)}은(는) 선생님이 맡은 반이 아닙니다. 그래도 넣을까요?`, "그래도 넣기")
    .then((y) => { if (y) okd = key; return y; }).finally(() => { asking = null; });
  asking = { key, p };
  return p;
}
