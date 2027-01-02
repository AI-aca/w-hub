// 합격 사례(6-6)의 이름·분류·글자 정리는 서버와 한 파일을 같이 쓴다(supabase/functions/api/lib/admission_exwords.ts). 화면은 여기서 가져다 쓴다.
export * from "../../../../supabase/functions/api/lib/admission_exwords";

/** [문장 모으기]를 다시 할 때 서버가 견줄, 이 화면이 본 마지막으로 마친 작업(없으면 빈 글). 옛 서버가 준 목록이면 보내지 않는다 */
export const seenDone = (f: { done_job?: string | null }): string | undefined => (f.done_job === undefined ? undefined : f.done_job ?? "");
