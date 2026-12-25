// 학생 링크 화면의 인쇄(자소서 보기 · 예상질문 · 공통과제)를 공용 종이 틀(흐르는 종이)로 — 만든 날 · 쪽 번호 · 누구 것(이름 · 학교).
//   학생 화면 자료에는 작업공간 이름이 없다(서버는 손대지 않음 — 출력물 둘러보기 12-17 결정 (가)). 머리의 작업공간 자리에는 이미 있는
//   센터 이름 글자를 쓴다(없으면 비움). 로고 = 그 작업공간의 출력물 로고(공통 — 로그인 없이 받는 자리, 원장님 12-24). 올린 로고가 없으면 자리째 뺀다. 'W-HUB' 글자는 넣지 않는다(학생은 그 이름을 모름).
//   공용 틀(shared/ui/paper)만 부른다 — 선생님 화면 코드(shell/*)를 끌어오지 않는다.
import { html, type TemplateResult } from "lit-html";
import { type PaperJob, paperSheet, printJob } from "../../shared/ui/paper";
import { paperLogo } from "../../shared/core/brand";
import type { Home } from "./studentpage";

/** 누구 것: 이름 · 지금 학교(없으면 이름만) */
export const stuWho = (h: Home | null | undefined, name?: string): string => [name ?? h?.student.name ?? "", h?.student.school_name ?? ""].map((x) => x.trim()).filter(Boolean).join(" · ");

/** 종이 한 장(흐르는 종이). fname = 인쇄 창 'PDF로 저장' 파일 이름. [인쇄·PDF](stuPrint)와 브라우저 메뉴 인쇄(menuPrint)가 같이 쓴다 */
export function stuJob(h: Home | null | undefined, title: string, info: string, body: TemplateResult, fname: string): PaperJob {
  const ws = h?.ws ?? "", org = h?.student.center?.trim() ?? "", [who, ...rest] = info.split(" · "); // 머리 한 줄의 맨 앞 = 이름(굵게 — 선생님 화면 종이와 같게)
  return { t: () => paperSheet({ ws, org, wsLabel: org, title, info: html`<b>${who}</b>${rest.map((x) => ` · ${x}`)}`, noLogo: !paperLogo(ws) }, body, { page: 1, pages: 1, cls: "flow stu-sheet" }), name: fname };
}
/** 종이 한 장을 인쇄 창으로 */
export const stuPrint = (h: Home | null | undefined, title: string, info: string, body: TemplateResult, fname: string): Promise<void> => printJob(stuJob(h, title, info, body, fname));
