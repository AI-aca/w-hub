// 학생 한 명 화면(사이트에 하나 — 학생 영역 students/detail.ts 가 그림)의 [생기부] 탭 본문을 입시 영역이 만들어 자리(shell/stuslot.ts)에 건다(항목 117 차례 4-2).
//   #/<ws>/record/<학생>                 = 생기부 진단(작업공간 A: 올린 생기부·진단 이력·결과 요약 / B: 160점 채점·점수 근거 카드)
//   #/<ws>/record/<학생>/basis[/<번호>]  = 그 탭 안의 점수 근거(작업공간 A — 30개 항목 근거, 예전 [점수 근거] 탭)
// 두 보기는 본문 맨 위의 작은 고르기(생기부 진단 · 점수 근거)로 오간다. 학생 권한이 없는 입시 계정은 예전 입시 학생 화면(student.ts studentMain)을 그대로 쓴다.
import { html } from "lit-html";
import { go, href } from "../../shared/core/route";
import { stuSlot, type StuPart } from "../../shell/stuslot";
import type { App } from "../../shell/app";
import { basisBody } from "./basis";
import { recordPart } from "./student";
import { workCtl, workSave } from "./work";

/** 생기부 진단 ↔ 점수 근거(작업공간 A 만) */
function views(app: App, sid: string, on: "record" | "basis") {
  const a = (k: "record" | "basis", t: string, h: string) => html`<a class="btn sm ${on === k ? "pri" : ""}" href=${h} aria-current=${on === k ? "page" : "false"}>${t}</a>`;
  return html`<div class="stu-views" role="group" aria-label="생기부 보기">${a("record", "생기부 진단", href(app.ws, "record", sid))}${a("basis", "점수 근거", href(app.ws, "record", sid, "basis"))}</div>`;
}

stuSlot.record = (app: App, sid: string, sub: string[]): StuPart => {
  if (app.ws === "yonsei") return recordPart(app, sid);
  if (sub[0] === "basis") {
    const n = Number(sub[1] ?? 0);
    return { chips: workCtl(app, sid, "basis"), save: workSave(),
      body: html`${views(app, sid, "basis")}${basisBody(app, sid, Number.isInteger(n) && n > 0 ? n : 0, (v) => go(app.ws, "record", sid, "basis", v), false)}` };
  }
  const p = recordPart(app, sid);
  return { ...p, body: html`${views(app, sid, "record")}${p.body}` };
};
