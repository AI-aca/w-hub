// 리포트 발송 기록의 자동 안내 문구 틀(0050 class.guide_texts — 원장님 12-28). 과정마다 한 벌, 학기마다 따로 정할 수 있다: 학기 틀 → 과정 틀 → 처음 문구(GUIDE_DEF).
//   틀을 학생에 맞춰 채우는 것은 화면이 한다(web areas/class/send_extra.ts fillGuide). 손으로 고친 글(class.sends.guide)이 있는 줄은 틀이 바뀌어도 그대로다.
//   학부모께 보내는 글이라 점수 · 석차가 들어갈 자리는 두지 않는다(총괄 결정 12-28).
import { josa } from "./josa.ts";
import type { Tx } from "./db.ts";
import { fail } from "./util.ts";

/** 틀에 넣을 수 있는 자리(화면 fillGuide 와 같게) */
export const GUIDE_SLOTS = ["이름", "반", "리포트", "범위"];
export const GUIDE_MAX = 800;
export const GUIDE_DEF = `안녕하세요, {이름} 학생 학부모님.
{반} {리포트} 학습 리포트를 보내 드립니다.
이번 리포트에는 {범위} 결과와 그동안의 수업 · 과제 기록, 앞으로의 학습 계획을 담았습니다.
살펴보시고 궁금하신 점이 있으면 언제든지 연락 주십시오. 감사합니다.`;

/** 지금 틀: course = 과정 틀(없으면 처음 문구), term = 이 학기만 따로 정한 틀(없으면 빈 글) */
export async function guideTexts(tx: Tx, courseId: number, termId: number): Promise<{ course: string; term: string }> {
  const rows = await tx`select term_id::int as term_id, body from class.guide_texts where course_id = ${courseId} and (term_id is null or term_id = ${termId})`;
  const of = (id: number | null) => rows.find((r) => r.term_id === id)?.body as string | undefined;
  return { course: of(null) ?? GUIDE_DEF, term: of(termId) ?? "" };
}

/** 모르는 자리({학교} 같은 것)가 있으면 그대로 학부모께 나가므로 저장하지 않는다 */
export function guideSlots(body: string): void {
  const bad = [...body.matchAll(/\{([^{}\n]*)\}/g)].map((m) => m[1]).filter((x) => !GUIDE_SLOTS.includes(x));
  if (bad.length) fail(`넣을 수 있는 자리는 ${GUIDE_SLOTS.map((x) => `{${x}}`).join(" · ")} 입니다. ${josa(`{${bad[0]}}`, "을")} 고쳐 주세요.`);
}
