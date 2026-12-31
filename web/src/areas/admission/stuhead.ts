// 같은 학생의 입시 화면(자소서 편집 · 자소서 보기 · 예상질문) 머리 = 학생 한 명 화면 머리와 같은 꼴(항목 117 E9 — 같은 학생은 한 틀):
//   이름 + 사실 한 줄 "학년 | 학교 | 센터"(글자) · 칩은 상태에만 · [← ○○ 목록](처음 연 목록). 만드는 곳은 학생 영역 하나(students/stutabs.ts — 자리 stuSlot.head).
//   그 학생을 아직 받지 않았거나 학생 권한으로 못 여는 학생이면 사실 한 줄 = 이 화면 자료의 학교.
import { html, nothing, type TemplateResult } from "lit-html";
import { MENUS } from "../../shared/core/menu";
import type { App } from "../../shell/app";
import { stuSlot } from "../../shell/stuslot";
import { admList } from "./crumb";
import { sch } from "./state";

export function stuHead(app: App, sid: string, school: string): { facts: TemplateResult; back: TemplateResult } {
  const h = stuSlot.head?.(app, sid), facts = h?.facts ?? sch(school);
  const back = h?.back ?? { href: admList(app), label: `← ${MENUS.find((m) => m.key === app.route.menu)?.name ?? ""} 목록` };
  return {
    facts: html`${facts ? html`<span class="hfacts" data-testid="stu-facts">${facts}</span>` : nothing}${h?.archived ? html`<span class="chip warn">명단에서 뺌</span>` : nothing}`,
    back: html`<a class="btn" href=${back.href}>${back.label}</a>`,
  };
}
