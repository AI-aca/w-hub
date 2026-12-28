// 내신 › 문항 입력의 칸: 칸 이름 · 시험 칸(작성자 · 총평 · 비고)인지 · 새 시험 만들기를 하나로(editor.ts 가 쓴다).
import { api } from "../../shared/core/api";
import { FIELD_LABEL, type QField } from "../../shared/core/paper_calc";
import type { PaperAt } from "./state";

export type PaperField = "author" | "comment" | "memo";
export type AnyField = QField | PaperField;
export const PFS: PaperField[] = ["author", "comment", "memo"];
const PAPER_KO: Record<PaperField, string> = { author: "총평 작성자", comment: "문항 분석 총평", memo: "비고" };
export const fieldLabel = (f: AnyField) => (f in PAPER_KO ? PAPER_KO[f as PaperField] : FIELD_LABEL[f as QField]);
export const isPaperField = (f: AnyField): f is PaperField => f === "author" || f === "comment" || f === "memo";
/** 긴 글 칸인가(서버가 거절해도 쓴 글을 남긴다) */
export const isText = (f: AnyField) => isPaperField(f) || f === "content" || f === "note" || f === "no";

interface Made { id: number; ver: number; created?: boolean }
const ENSURING = new Map<string, Promise<Made>>();
/** 새 시험 만들기는 시험마다 하나로: 답이 오기 전에 잇달아 고친 글도 같은 답을 기다려 친 차례대로 나간다(틀129) */
export function ensureOnce(at: PaperAt): Promise<Made> {
  const k = `${at.ws}|${at.key}`;
  const p = ENSURING.get(k) ?? api<Made>("anaEnsure", { ws: at.ws, ...at.args }).finally(() => ENSURING.delete(k));
  ENSURING.set(k, p);
  return p;
}
