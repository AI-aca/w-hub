// 모의고사 설정 칸의 이름과 값 모양(setup_save.ts 가 씀): 알림에 쓰는 칸 이름 · 친 글 → 서버로 보낼 값 · 값 → 화면 글.
import type { Kind } from "./setup_save";
import { numIn } from "./state";

/** 글로 쓰는 칸(서버가 받지 않으면 쓴 글을 남겨 둔다) */
export const isText = (field: string) => field === "title" || field === "memo" || field === "name" || field.startsWith("areas.");
/** 화면에 그리는 글(칸 하나) — 영역 목록은 쉼표로 잇는다 */
export const txt = (v: unknown): string => (v == null ? "" : Array.isArray(v) ? v.join(", ") : String(v));
const areaList = (t: string) => t.split(",").map((x) => x.trim()).filter(Boolean);

/** 칸 이름(알림·충돌 창) */
export const EXAM_KO: Record<string, string> = { title: "시험 이름", date: "시행일", school_year: "학년도", round: "차수", memo: "메모", in_mock_total: "모의 종합 반영",
  "conv.math": "수학 환산 비율", "conv.sci": "과학 환산 비율", "areas.math": "수학 영역", "areas.sci": "과학 영역" };
export const FIELD_KO: Record<string, string> = { no: "번호", area: "영역", max: "배점", name: "이름", math: "수학 환산", sci: "과학 환산" };

/** 서버로 보낼 값: 글 → 칸마다 맞는 모양 */
export function toValue(kind: Kind, field: string, raw: string): unknown {
  if (kind === "exam") {
    if (field === "school_year" || field === "round") return numIn(raw);
    if (field === "in_mock_total") return raw === "1";
    if (field.startsWith("areas.")) return areaList(raw);
    return field === "memo" ? raw : raw.trim();
  }
  if (field === "max" || field === "math" || field === "sci") return numIn(raw);
  return raw.trim();
}

export const labelOfCell = (kind: Kind, field: string, rowLabel = ""): string => kind === "exam" ? EXAM_KO[field] ?? field : `${rowLabel} ${FIELD_KO[field] ?? field}`.trim();
