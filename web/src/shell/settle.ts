// 메뉴에 들어오면 화면이 모자란 주소(#/<작업공간>/class · mock · 주간 기록)를 자료를 받은 뒤 온전한 주소로 한 번 더 바꿔 적는다(실전특강 · 모의고사).
import { replaceHash } from "../shared/core/route";
import type { App } from "./app";

/** 들어오는 길의 바꿔 적기: 그사이 연 창(사용 안내 · 내 계정)을 닫지 않는다. 주소 바뀜을 알리면(replaceHash) 다른 화면으로 옮긴 것으로 쳐 창이 닫히기 때문(틀352).
 *  열린 창이 없으면 늘 하던 대로. 정말 다른 화면으로 옮기는 것(삭제한 학기 · 바뀐 권한)에는 쓰지 않는다 */
export function settle(app: App, h: string): void {
  if (!document.querySelector("dialog[open], .top .me .pop")) { replaceHash(h); return; }
  history.replaceState(history.state, "", h);
  app.redraw();
}
