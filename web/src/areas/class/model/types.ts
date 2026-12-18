// 실전특강 다시 짜기 — 서버 응답 모양(짜임 문서 부록 A1~A6). 서버 코드: areas/weekly/week.ts · areas/class/board.ts · areas/class/views.ts.
// 화면(그리기)과 떨어진 순수 모양 — model/ 아래 파일은 DOM·api 를 가져오지 않는다(tests/server/class_model_test.ts 가 deno 로 바로 부름).

export interface Student { id: string; name: string; name_no: number; center_id: number | null; school_name: string }
/** 학기 주차(수학 줄). from·to = 그 주차 수업(휴강 포함)의 첫날·끝날, 수업이 없으면 null */
export interface Week { id: number; no: number; label: string; from: string | null; to: string | null }
export type MoveKind = "입반" | "승급" | "하락" | "기타" | "휴회" | "복귀" | "새학기";
export interface Move { id: number; student_id: string; on_date: string; from_class: number | null; to_class: number | null; kind: MoveKind; note: string; by: string; at: string; ver: number }

export type Att = "출석" | "지각" | "결석";
export type Hw = "A" | "B" | "C" | "D";
export type Act = "A" | "B" | "C";
export type ReviewState = "응시" | "미응시" | "빼기";
/** 주간 기록 칸(recordSave field). book = true 면 교재 미지참, beh = 태도 지적 0/1, nt = 노트 미흡 */
export type RecField = "att" | "book" | "beh" | "nt" | "hw" | "act_g";
export type RecItem = "att" | "book" | "beh" | "hw" | "act_g";
export type RecValue = string | number | boolean | null;

// A1 주간 기록 — 이번 주
export interface SheetRow {
  student: Student; member: boolean; from_week: number | null; paused: boolean;
  att: Att | null; book: boolean | null; beh: number | null; nt: number | null; hw: Hw | null; act_g: Act | null; ver: number;
}
export interface ReviewCell { student_id: string; score: number | null; state: ReviewState; ver: number }
export interface SheetCell { session_id: number; class_id: number; subject_id: number | null; staff_id: string | null; on_date: string; start_t: string }
export interface WeekSheet {
  ok: true; week: Week; cell: SheetCell | null; others: number; rows: SheetRow[];
  review: { no: number; rows: ReviewCell[] }[]; fill: { done: number; total: number }; mine: boolean; can_edit: boolean;
}

// A2 주간 기록 — 항목별
export interface ItemRow { student: Student; member: boolean[]; paused: boolean[]; values: RecValue[]; vers: number[]; score: number | null }
export interface ItemGrid { ok: true; item: RecItem; cols: { week: Week; session_id: number | null }[]; rows: ItemRow[] }
export interface ReviewRow { student: Student; values: (number | null)[]; states: ReviewState[]; vers: number[]; score: number }
export interface ReviewGrid { ok: true; item: "review"; review_n: number; cols: { no: number }[]; rows: ReviewRow[] }

// A3 주간 기록 — 입력 현황
export interface StatusCell { week_id: number; class_id: number; subject_id: number; session_id: number; staff_id: string | null; done: number; total: number }
export interface WeekStatus { ok: true; weeks: Week[]; cols: { class_id: number; subject_id: number; staff_id: string | null }[]; cells: StatusCell[]; me_staff: string | null }

// 저장 응답
export interface RecordSaved { ok: true; ver: number; value: RecValue }
export interface ReviewSaved { ok: true; ver: number; score: number | null; state: ReviewState; conflict?: true }
export interface CurrSaved { ok: true; ver: number; value: string | boolean; conflict?: true }
export interface CellRef { subject_id: number | null; staff_id: string | null; note: string }
export interface SessionCellSaved { ok: true; ver: number; cell: (CellRef & Record<string, unknown>) | null; conflict?: true }

// A4 진도
export interface PlanCell { week_id: number; class_id: number; subject_id: number; text: string; important: boolean; ver: number; by: string; at: string }
export interface PlanGrid {
  ok: true; view: "compare" | "class"; weeks: (Week & { now: boolean })[];
  cols: { class_id?: number; subject_id?: number; label: string }[]; cells: PlanCell[]; can_edit: boolean;
}

// A5 시간표
export interface BriefRow { dow: number; start_t: string; end_t: string; cells: { class_id: number; subject: string | null; staff: string | null }[] }
export interface BriefPeriod { weeks: [number | null, number | null]; from: string; holidays: number; rows: BriefRow[] }
export interface TimetableBrief {
  ok: true; view: "brief"; classes: { id: number; name: string }[]; periods: BriefPeriod[];
  todo: { exams: { round_no: number; on_date: string }[]; holidays: { on_date: string; note: string }[]; no_staff: number };
}
export interface DetailRow {
  session_id: number; on_date: string; dow: number; week: Week | null; start_t: string; end_t: string; kind: "class" | "holiday"; note: string; ver: number;
  exam: { round_no: number } | null; cells: { class_id: number; subject_id: number | null; nth: number | null; staff_id: string | null }[];
}
export interface TimetableDetail {
  ok: true; view: "detail"; classes: { id: number; name: string }[]; subjects: { id: number; name: string; category: string }[];
  staff: { id: string; name: string }[]; rows: DetailRow[]; can_edit: boolean;
}

// A6 반편성
export type EnrStatus = "active" | "paused" | "left";
export interface BoardClass { id: number; name: string; cap: number | null; rank_grp: string; active: boolean; count: number }
export interface BoardRow {
  student: Student; class_id: number | null; status: EnrStatus; note: string; rank: number | null; final: number | null;
  entry: { alg: number | null; geo: number | null; com: number | null; total: number | null }; ver: number; moves: Move[];
}
export interface BoardNow { ok: true; on_date: string; classes: BoardClass[]; rows: BoardRow[] }
export interface NextRow { student: Student; now_class: number | null; rank: number | null; sub: Record<string, number | null>; sci100: number | null; final: number | null; paused: boolean; next_class: number | null }
export interface BoardNext {
  ok: true; on_date: string;
  target: { course_id: number; term_id: number | null; on_date: string; classes: { id: number; name: string; cap: number | null; count: number }[] };
  rows: NextRow[];
}
export interface MoveSaved { ok: true; ver: number; class_id: number | null; status: EnrStatus; move: Move }
export type NextSaved = { ok: true; made: number; moved: number } | { ok: true; conflict: true; from: string };
