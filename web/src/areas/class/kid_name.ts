// 실전특강 화면의 학생 이름 한 꼴: 이름은 그대로(링크면 파란 글), 같은 이름을 가르는 글('(학교)' · '(2)')만 작은 회색(총괄 12-28).
//   글꼴을 넣을 수 없는 곳(고르기 칸 · 창 제목 · 알림 · 읽어 주는 이름)은 state.ts dupName 의 글을 그대로 쓴다.
import { html, type TemplateResult } from "lit-html";
import { stuName } from "../../shared/ui/stuname";
import { dupTag } from "./state";

/** 이름 뒤 구별 글(없으면 이름만). body = 이름을 그린 것 */
export const withTag = (body: TemplateResult | string, tag: string): TemplateResult | string =>
  tag ? html`${body}<small class="note" data-name-tag style="font-weight:400"> ${tag}</small>` : body;

/** 학생 이름. name 은 이름만이든 dupName 으로 구별 글까지 붙은 것이든 된다. to = 학생 요약 주소(없으면 보통 글) */
export function kidView(x: { student_id: string; name: string; name_no?: number | null }, to?: string | null, tag = dupTag(x.student_id, x.name_no)): TemplateResult | string {
  const plain = tag && x.name.endsWith(` ${tag}`) ? x.name.slice(0, -tag.length - 1) : x.name;
  return withTag(stuName(plain, to, { sheet: x.student_id, label: tag ? `${plain} ${tag}` : undefined }), tag);
}
