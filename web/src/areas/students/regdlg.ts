// [+ 학생 등록] 창(항목 117 — 입시 네 메뉴 왼쪽 위 칸에서 연다, 뼈대 확정 2절 · 설계 8-2): 탭 둘(한 명 / 여러 명). 같은 서버 길(studentBulkSave)과 같은 칸(bulkadd.ts)을 쓴다.
//   다른 영역은 이 파일을 직접 가져오지 않고 shell/studentreg.ts 의 자리로 부른다(영역끼리 가져다 쓰지 않음).
//   구분·입시 학년도는 부른 곳이 미리 고른다(입시 [생기부] = 생기부 분석만, 나머지 = 입시 관리 — 항목 116 과 같은 규칙). 입시 등록은 학생 관리 권한일 때만 켜짐(등록 화면과 같은 규칙).
//   다 등록하면 창을 닫는다. 저장되지 않은 줄이 남으면 창은 열린 채 줄 아래 사유가 보인다.
import { html, type TemplateResult } from "lit-html";
import { openDialog } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { studentReg, type StudentRegOpt } from "../../shell/studentreg";
import { bulkForm, bulkReset, type BulkOpt } from "./bulkadd";

function openRegDialog(app: App, r: StudentRegOpt): void {
  let tab: "one" | "many" = "one";
  const o = (): BulkOpt => ({ one: tab === "one", sci: r.sci, work: r.work, year: r.year, cancel: () => dlg.close() });
  // 창 안의 칸은 창만 다시 그린다(칸이 부르는 app.redraw 를 창 다시 그리기로 바꾼 사본)
  const sub = Object.create(app) as App;
  const dlg = openDialog("학생 등록", (_close, redraw): TemplateResult => {
    sub.redraw = redraw;
    const pick = (t: "one" | "many") => () => { if (tab === t) return; tab = t; bulkReset(sub, o()); redraw(); };
    return html`<div class="db" style="min-width:min(720px,86vw)">
      <div class="seg" role="tablist" aria-label="등록 방법" style="max-width:240px;margin-bottom:12px">
        <button role="tab" aria-selected=${tab === "one" ? "true" : "false"} class=${tab === "one" ? "on" : ""} @click=${pick("one")}>한 명</button>
        <button role="tab" aria-selected=${tab === "many" ? "true" : "false"} class=${tab === "many" ? "on" : ""} @click=${pick("many")}>여러 명</button></div>
      ${bulkForm(sub, (_n, _sci, finished) => { r.done?.(); if (finished) dlg.close(); else redraw(); }, o())}</div>`;
  });
  bulkReset(sub, o());
  dlg.redraw();
}
studentReg.open = openRegDialog;
