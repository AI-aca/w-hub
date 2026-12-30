// 온라인 진단 [평가·채점] 화면들이 같이 쓰는 것: 응시 기록 줄 꼴 · 상태 이름 · 빈·불러오는 중 카드 · 고른 시험지 안내.
//   서버: supabase/functions/api/areas/diag/*(영역 scores_diag). 고른 시험지(주소 조건 p=)는 bank/state.ts 의 S.pid.
import { html, nothing, type TemplateResult } from "lit-html";
import { href } from "../../shared/core/route";
import { fix1 } from "../../shared/core/round1";
import { paperLinks } from "./bank/picks";
import { S } from "./bank/state";

/** 응시 기록 한 줄(diagAttempts · diagGradeList 공통 칸) */
export interface AttemptRow {
  id: number; paper_id: number; paper_title: string; taker_name: string; grade_at: string | null; class_name: string; status: string; grade_status: string; source: string;
  test_date: string | null; started_at: string | null; submitted_at: string | null; is_overtime: boolean; total: number | null; max: number | null; deleted_at: string | null; ver: number;
  /** 함께 지운 묶음 번호(삭제한 기록 목록에서만, 하나만 지웠으면 null) */ batch?: number | null;
}

export const GRADE_KO: Record<string, string> = { ungraded: "채점 중", graded: "채점함", confirmed: "확정" };
export const SOURCE_KO: Record<string, string> = { "": "온라인", online: "온라인", manual: "수동 입력", legacy: "옮겨 온 기록", import: "가져옴" };
export const STATUS_KO: Record<string, string> = { in_progress: "응시 중", submitted: "제출함" };

/** 점수 글(0.5 단위) */
export const pt = (n: number | null | undefined): string => (n == null ? "-" : Number.isInteger(n) ? String(n) : fix1(n));
/** 총점 / 만점 */
export const score = (t: number | null, m: number | null): string => (t == null ? "-" : `${pt(t)}\u00a0/\u00a0${pt(m)}`); // 붙임 빈칸: 좁은 칸에서 "5 /" 와 "10" 으로 꺾이지 않게
/** 채점 상태 칩 */
export const gradeChip = (s: string): TemplateResult => html`<span class=${s === "confirmed" ? "chip ok" : s === "ungraded" ? "chip warn" : "chip"}>${GRADE_KO[s] ?? s}</span>`;

/** 불러오는 중 · 못 불러옴 */
export const waiting = (err: string, retry: () => void): TemplateResult => html`<div class="content">${err
  ? html`<div class="card"><div class="empty" role="alert">${err}<div class="diag-gap"><button class="btn" @click=${retry}>다시 불러오기</button></div></div></div>`
  : html`<div class="loading">불러오는 중…</div>`}</div>`;

/** 시험지를 먼저 골라야 하는 화면. 시험지가 하나도 없으면(처음 쓰는 때) 시험지 만들기로 가는 길을 보인다 — 문제은행 보기 권한이 있을 때만(없으면 안내 글만) */
export const pickFirst = (what: string, ws: string): TemplateResult => !S.papers && !S.err ? html`<div class="content"><div class="loading">불러오는 중…</div></div>` : html`<div class="content"><div class="card"><div class="empty" data-testid="diag-pick-first">${!S.papers ? S.err : !S.papers.length
  ? S.bankOk ? html`아직 시험지가 없습니다. 먼저 시험지를 만들고 문항을 넣으세요.<div class="diag-gap"><a class="btn pri" href=${href(ws, "diag", "papers")}>시험지 관리로 가기</a></div>`
    : html`아직 시험지가 없습니다. 시험지를 만들면 여기서 고릅니다(문제은행 권한).`
  : html`시험지를 고르면 여기에 ${what} 화면이 나옵니다.${paperLinks()}`}</div></div></div>`;

/** 고른 시험지 이름 칩 */
export const paperChip = (): TemplateResult | typeof nothing => {
  const p = S.papers?.find((x) => x.id === S.pid);
  return p ? html`<span class="chip">${p.name}</span>` : nothing;
};

/** 날짜 칸(입력) 값: 2026-12-17 */
export const ymdIn = (v: string | null | undefined): string => (v ? String(v).slice(0, 10) : "");
