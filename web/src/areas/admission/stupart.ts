// 학생 한 명 화면(사이트에 하나 — 학생 영역 students/detail.ts 가 그림)의 [생기부] 탭 본문을 입시 영역이 만들어 자리(shell/stuslot.ts)에 건다(항목 117 차례 4-2).
//   #/<ws>/record/<학생>                 = 생기부 진단(작업공간 A: 올린 생기부·진단 이력·결과 요약 / B: 160점 채점·점수 근거 카드)
//   #/<ws>/record/<학생>/basis[/<번호>]  = 그 탭 안의 점수 근거(작업공간 A — 30개 항목 근거, 예전 [점수 근거] 탭)
// 두 보기는 본문 맨 위의 작은 고르기(생기부 진단 · 점수 근거)로 오간다. 학생 권한이 없는 입시 계정은 예전 입시 학생 화면(student.ts studentMain)을 그대로 쓴다.
import { html } from "lit-html";
import { go } from "../../shared/core/route";
import { stuSlot, type StuItem, type StuPart } from "../../shell/stuslot";
import { accessOf, type App } from "../../shell/app";
import { basisBody } from "./basis";
import { recordPart } from "./student";
import { workCtl, workSave } from "./work";
import { L, loadList } from "./state";
import { stuBig } from "./stubig";

export { studentMain } from "./student"; // 학생 권한이 없는 입시 계정의 예전 입시 학생 화면(view.ts 가 부름)

/** 입시 목록 화면이 그릴 때 건다: 이 목록에서 학생을 열면 그 학생 화면의 왼쪽 명단 = 지금 이 목록(뼈대 확정 3절 — 처음 연 목록 그대로, 같은 학생은 한 줄).
 *  학생 권한의 센터 밖 학생은 학생 화면(studentGet 403)이 아니라 예전 입시 학생 화면으로 연다 — 목록 줄이 센터를 알고 있으니 여기서 적어 둔다(#193 검수 2) */
export function offerList(app: App, rows: () => (StuItem & { center: number | null })[]): void {
  const ids = accessOf(app, "students")?.center_ids;
  if (ids) for (const r of rows()) if (r.center == null || !ids.includes(r.center)) stuSlot.away.add(r.id);
  stuSlot.list = () => rows().filter((r, i, a) => a.findIndex((x) => x.id === r.id) === i).map(({ center: _c, ...x }) => x);
}

/** 생기부 진단 ↔ 점수 근거(작업공간 A 만) */
function views(app: App, sid: string, on: "record" | "basis") {
  // 공용 고르기(.seg — 켜진 칸만 색). 주 단추(btn pri)는 쓰지 않는다(화면 기준: 본문 주 단추 하나)
  const b = (k: "record" | "basis", t: string, to: () => void) => html`<button type="button" class=${on === k ? "on" : ""} aria-pressed=${on === k} @click=${on === k ? null : to}>${t}</button>`;
  return html`<div class="seg stu-views" role="group" aria-label="생기부 보기">${b("record", "생기부 진단", () => go(app.ws, "record", sid))}${b("basis", "점수 근거", () => go(app.ws, "record", sid, "basis"))}</div>`;
}

stuSlot.record = (app: App, sid: string, sub: string[]): StuPart => {
  if (app.ws === "yonsei") return recordPart(app, sid);
  const over = stuBig(app, sid); // 진단 이력의 결과표·점수 근거 = 화면 위 큰 겹침(?v=, 항목 117 뼈대 9절)
  if (sub[0] === "basis") {
    // 채점 요약의 '지원:' 학교는 입시 목록 줄에서 읽는다(입시 화면은 왼쪽 명단 때문에 늘 받아 둠 — 학생 화면에서는 여기서 받음)
    if (L.ws !== app.ws) Object.assign(L, { ws: app.ws, data: null, err: "", loading: false, seq: L.seq + 1 });
    if (!L.data && !L.loading && !L.err) void loadList(app);
    const n = Number(sub[1] ?? 0);
    return { chips: workCtl(app, sid, "basis"), save: workSave(), over,
      body: html`${views(app, sid, "basis")}${basisBody(app, sid, Number.isInteger(n) && n > 0 ? n : 0, (v) => go(app.ws, "record", sid, "basis", v), false)}` };
  }
  const p = recordPart(app, sid);
  return { ...p, over, body: html`${views(app, sid, "record")}${p.body}` };
};
