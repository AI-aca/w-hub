// 예상질문 글 풀기(6-10) — DB·AI 없이 쓰는 부분만. admission_interview.ts 가 그대로 다시 내보낸다(서버 동작은 같음).
//   옮기기 프로그램(tools/migrate/jobs/sci_derive.ts, 6-12)이 서버 연결(db.ts)을 불러오지 않고 같은 함수를 쓰도록 따로 둔다.
import { fail } from "./util.ts";

export interface IqQuestion { qNum: string; mainCategory: string; subCategory: string; subTitle: string; mainQuestion: string; intention: string; tailQuestions: string[] }

/** 답의 열쇠(원본 parseQuestionSets 의 titleText): 비어 있으면 원본처럼 '?'·'대분류 없음'·'중분류 없음'·'소제목 없음' */
export function questionTitle(q: Partial<IqQuestion>): string {
  return `📝 Q${q.qNum || "?"}. [${q.mainCategory || "대분류 없음"} - ${q.subCategory || "중분류 없음"}] ${q.subTitle || "소제목 없음"}`.slice(0, 1000);
}

/** AI 응답 → 질문 목록. 원본처럼 ```json 껍데기를 벗기고 JSON 배열로 읽는다. 배열이 아니거나 비면 실패(저장하지 않음 — 원본은 빈 화면이 됐음) */
export function parseQuestions(text: string): IqQuestion[] {
  let v: unknown;
  try { v = JSON.parse(String(text).trim().replace(/^```(json)?\n?/i, "").replace(/```$/i, "").trim()); } catch { v = null; }
  if (!Array.isArray(v) || !v.length) fail("AI 응답을 질문 목록으로 읽지 못했습니다. 지시문의 출력 서식(JSON 배열)을 확인한 뒤 다시 해 주세요.", 502, "ai_failed");
  const s = (x: unknown, n: number) => (x === null || x === undefined ? "" : String(x)).slice(0, n);
  return (v as unknown[]).slice(0, 200).map((o0) => {
    const o = (o0 && typeof o0 === "object" ? o0 : {}) as Record<string, unknown>;
    return { qNum: s(o.qNum, 20), mainCategory: s(o.mainCategory, 200), subCategory: s(o.subCategory, 200), subTitle: s(o.subTitle, 400),
      mainQuestion: s(o.mainQuestion, 4000), intention: s(o.intention, 4000), tailQuestions: (Array.isArray(o.tailQuestions) ? o.tailQuestions : []).slice(0, 20).map((t) => s(t, 2000)) };
  });
}
