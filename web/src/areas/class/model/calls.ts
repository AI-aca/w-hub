// 실전특강 다시 짜기 — 주간 기록·반편성·시간표·진도 화면이 부르는 서버 동작(부록 A1~A6 + 지금 저장 동작).
// 부르는 함수(call)를 받아 묶음을 돌려준다: 화면은 classCalls(api)로, 시험은 가짜 call 로 부른다(이 파일은 api.ts 를 가져오지 않는다).
// 보기를 고르는 값(view·item)은 여기서 붙인다 — 화면이 글자를 잘못 써 다른 응답 모양을 받는 일을 막는다.
import type {
  BoardNext, BoardNow, CurrSaved, ItemGrid, MoveSaved, NextSaved, PlanGrid, RecField, RecItem, RecordSaved, RecValue, ReviewGrid, ReviewSaved,
  ReviewState, SessionCellSaved, TimetableBrief, TimetableDetail, WeekSheet, WeekStatus,
} from "./types.ts";

/** weekSave 응답(학기 전체 classTerm 모양) 가운데 주차만 — 수학·과학 줄이 다 온다 */
export interface TermWeeks { weeks: { id: number; category: string; no: number; label: string }[] }

export type Call = <T>(action: string, body: Record<string, unknown>) => Promise<T>;

/** 값이 없는(undefined) 칸은 보내지 않는다 — 서버는 '없음'과 null 을 다르게 볼 때가 있다(reviewSave 의 score·state) */
const pack = (o: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export interface Sel { term_id: number; class_id: number; subject_id: number }
export interface MoveReq { course_id: number; student_id: string; to_class: number; on_date: string; kind: "승급" | "하락" | "기타"; note: string; from_ver: number }
export interface PauseReq { course_id: number; student_id: string; paused: boolean; on_date: string; note: string; from_ver: number }
export interface NextReq { course_id: number; next_course_id: number; next_term_id: number | null; rows: { student_id: string; class_id: number | null }[]; from: string }
export interface ReviewReq {
  term_id: number; subject_id: number; student_id: string; no: number; class_id?: number; session_id?: number | null;
  score?: number | null; state?: ReviewState; from: { score: number | null; state: ReviewState };
}

export function classCalls(call: Call) {
  const c = <T>(action: string, body: Record<string, unknown>) => call<T>(action, pack(body));
  return {
    // 주간 기록(A1~A3)
    weekSheet: (q: Sel & { week_id: number }) => c<WeekSheet>("weekSheet", { ...q }),
    weekItemGrid: (q: Sel & { item: RecItem }) => c<ItemGrid>("weekItemGrid", { ...q }),
    weekReviewGrid: (q: Sel) => c<ReviewGrid>("weekItemGrid", { ...q, item: "review" }),
    weekStatus: (q: { term_id: number; mine?: boolean }) => c<WeekStatus>("weekStatus", { ...q }),
    /** 칸 하나. 그사이 다른 분이 바꿨으면 409 cell_conflict 로 던진다(값은 오지 않음 — 표를 다시 받아야 함) */
    recordSave: (q: { session_id: number; class_id: number; student_id: string; field: RecField; value: RecValue; from: RecValue }) => c<RecordSaved>("recordSave", { ...q }),
    /** 복습 테스트 칸 하나. 그사이 바뀌면 200 { conflict, score, state } */
    reviewSave: (q: ReviewReq) => c<ReviewSaved>("reviewSave", { ...q }),

    // 반편성(A6)
    classBoard: (q: { course_id: number; on_date?: string }) => c<BoardNow>("classBoard", { ...q, view: "now" }),
    classBoardNext: (q: { course_id: number; next_course_id?: number; next_term_id?: number | null; on_date?: string }) => c<BoardNext>("classBoard", { ...q, view: "next" }),
    /** 그사이 학생 줄이 바뀌었으면 409 conflict, 정원이 차면 400 class_full */
    classMove: (q: MoveReq) => c<MoveSaved>("classMove", { ...q }),
    classPause: (q: PauseReq) => c<MoveSaved>("classPause", { ...q }),
    nextPlace: (q: NextReq) => c<NextSaved>("nextPlace", { ...q }),

    // 시간표(A5) — 저장은 지금 동작
    timetableBrief: (q: { term_id: number; week_id?: number }) => c<TimetableBrief>("timetableView", { ...q, view: "brief" }),
    timetableDetail: (q: { term_id: number; class_id?: number; month?: string }) => c<TimetableDetail>("timetableView", { ...q, view: "detail" }),
    sessionCellSave: (q: { term_id: number; session_id: number; class_id: number; field: "subject_id" | "staff_id" | "note"; value: number | string | null; from: number | string | null }) =>
      c<SessionCellSaved>("sessionCellSave", { ...q }),

    // 진도(A4) — 저장은 지금 동작(currSave 칸 방식 · weekSave)
    planCompare: (q: { term_id: number; subject_id: number }) => c<PlanGrid>("planGrid", { ...q, view: "compare" }),
    planClass: (q: { term_id: number; class_id: number }) => c<PlanGrid>("planGrid", { ...q, view: "class" }),
    currSave: (q: { week_id: number; class_id: number; subject_id: number; field: "content" | "important"; value: string | boolean; from: string | boolean }) =>
      c<CurrSaved>("currSave", { ...q }),
    /** 주차 더하기(label 비우면 'n주차'). 응답은 학기 전체(classTerm 모양) — 진도 표는 planGrid 를 다시 받는다 */
    weekAdd: (q: { term_id: number; label?: string }) => c<TermWeeks>("weekSave", { ...q, category: "수학" }),
    weekRename: (q: { term_id: number; id: number; label: string }) => c<TermWeeks>("weekSave", { ...q, category: "수학" }),
  };
}
export type ClassCalls = ReturnType<typeof classCalls>;
