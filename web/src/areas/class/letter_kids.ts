// 학부모 안내장의 받는 분 · 발송 기록 줄 고르기(순수 셈, 총괄 결정 2027-01-02).
//   고른 학기에서 빠진 학생(1차에는 있고 2차 반 예정이 없는 학생)은 받는 분 · 인쇄 · '보낸 학생 n / N명'에서 뺀다. 판정은 담임 보기(homeroom.ts)와 같은 drop_here(서버가 고른 학기로 줌).
//   이미 보낸 날이 적힌 학생만 발송 기록 표에 '이 학기에서 빠짐' 표시와 함께 남긴다.
import type { Enr } from "./state";

type Kid = Pick<Enr, "student_id" | "class_id" | "status" | "drop_here">;

/** 고른 학기에 안내장을 받는 학생. cls = 고른 반(0 = 모든 반) */
export const letterOn = (r: Kid, cls: number): boolean => r.status !== "left" && !r.drop_here && (!cls || r.class_id === cls);

const H = { term: 0, ids: new Set<string>() };
/** 발송 기록 표의 줄: 받는 학생 + 빠졌지만 보낸 날이 적힌 학생. 그 학생의 보낸 날을 지워도 같은 학기를 보는 동안은 줄을 남긴다(날짜를 고쳐 적는 사이 줄이 사라지지 않게) */
export function sendKids<T extends Kid>(list: T[], cls: number, sends: { student_id: string; sent_on: string | null }[], term: number): T[] {
  if (H.term !== term) { H.term = term; H.ids.clear(); }
  for (const s of sends) if (s.sent_on) H.ids.add(s.student_id);
  return list.filter((r) => letterOn(r, cls) || (!!r.drop_here && H.ids.has(r.student_id) && letterOn({ ...r, drop_here: false }, cls)));
}
