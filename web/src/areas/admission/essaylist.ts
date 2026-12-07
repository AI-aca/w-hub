// 입시 › 학생 목록 › [자소서] 표 보기(원본 과학고 사이트 대시보드의 자소서 칸: 자소서 상태·글자수 현황·선생님 수정·🔒·뷰어·편집). 6-9.
//   목록은 하나(6-8) — 같은 학생 줄에 자소서 칸만 바꿔 보인다. 자소서 칸 값은 admEssayList 를 따로 받아 등록 줄 번호로 붙인다.
//   글자수 현황 = 지원학교 문항 최신 글 글자 수 합 / 문항 제한 합(원본 psProgress, 6-2 계산 모듈을 서버가 씀). 제한이 없으면 '정보없음'.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { href } from "../../shared/core/route";
import { errMsg, ymdhm } from "../../shared/ui/ui";
import type { Col } from "../../shared/ui/table";
import type { App } from "../../shell/app";
import { centersOf } from "../../shell/app";
import { label, type Row } from "./state";
import { STATUS_CLS } from "./essayedit";

export interface ERowL { track_id: number; essay_status: string; locked: boolean; lock_note: string; target: string; progress: { written: number; limit: number; percent: number; width: number } | null; teacher_edits: number; last_at: string | null; has_conf: boolean }
export const EL = { ws: "", done: false, seen: -1, data: null as Map<number, ERowL> | null, loading: false, err: "" };

export async function loadEssayList(app: App, withDone: boolean): Promise<void> {
  if (EL.loading) return;
  EL.loading = true;
  try {
    const r = await api<{ rows: ERowL[] }>("admEssayList", { include_done: withDone });
    EL.data = new Map(r.rows.map((x) => [x.track_id, x])); EL.err = ""; EL.ws = app.ws; EL.done = withDone;
  } catch (e) { EL.err = errMsg(e); }
  EL.loading = false;
  app.redraw();
}
const of = (r: Row) => EL.data?.get(r.track_id);

export function essayCols(app: App): Col<Row>[] {
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "—";
  return [
    { key: "c", label: "센터", value: (r) => cn(r.center_id) },
    { key: "n", label: "학생 이름", value: (r) => label(r), cell: (r) => html`<b>${label(r)}</b>${of(r)?.locked ? html` <span class="chip warn" title=${of(r)!.lock_note || "선생님 잠금"}>🔒 잠금</span>` : nothing}${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}` },
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true },
    { key: "t", label: "지원학교", value: (r) => r.target_school || "", cell: (r) => r.target_school || html`<span class="note">미정</span>` },
    { key: "st", label: "자소서 상태", value: (r) => ({ 작성전: 0, 작성중: 1, 최종제출: 2 } as Record<string, number>)[of(r)?.essay_status ?? ""] ?? -1,
      cell: (r) => (of(r) ? html`<span class=${STATUS_CLS[of(r)!.essay_status] ?? "chip"}>${of(r)!.essay_status}</span>` : html`<span class="note">-</span>`) },
    { key: "pg", label: "글자수 현황", value: (r) => of(r)?.progress?.percent ?? -1, cell: (r) => progress(of(r)) },
    { key: "te", label: "선생님 수정", num: true, value: (r) => of(r)?.teacher_edits ?? 0, cell: (r) => (of(r)?.teacher_edits ? `${of(r)!.teacher_edits}회` : html`<span class="note">-</span>`) },
    { key: "la", label: "마지막 저장", value: (r) => of(r)?.last_at ?? "", cell: (r) => (of(r)?.last_at ? html`<span class="note" style="white-space:nowrap">${ymdhm(of(r)!.last_at)}</span>` : html`<span class="note">-</span>`) },
    { key: "go", label: "열기", value: () => "", cell: (r) => html`<span style="display:inline-flex;gap:4px;white-space:nowrap">
      <a class="btn sm" href=${href(app.ws, "admission", r.student_id, "essay", String(r.track_id), "view")} @click=${(e: Event) => e.stopPropagation()}>뷰어</a>
      <a class="btn sm pri" href=${href(app.ws, "admission", r.student_id, "essay", String(r.track_id))} @click=${(e: Event) => e.stopPropagation()}>편집</a></span>` },
  ];
}

function progress(x: ERowL | undefined): TemplateResult {
  if (!x) return html`<span class="note">-</span>`;
  if (!x.progress) return html`<span class="note" title=${x.target ? "지원학교 문항에 글자 수 제한이 없습니다" : "지원학교 미정"}>정보없음</span>`;
  const p = x.progress;
  return html`<span class="ps-bar" title=${`${p.written.toLocaleString()}자 / ${p.limit.toLocaleString()}자`}><i style=${`width:${p.width}%`} class=${p.percent >= 100 ? "full" : ""}></i></span>
    <span class="note" style="white-space:nowrap">${p.percent}% (${p.written.toLocaleString()}/${p.limit.toLocaleString()})</span>`;
}

/** 자소서 보기 숫자 칸: 전체·작성전·작성중·최종제출·잠금 */
export function essayKpis(all: Row[], kpi: (k: string, v: number) => TemplateResult): TemplateResult {
  const st = (s: string) => all.filter((r) => (of(r)?.essay_status ?? "작성전") === s).length;
  return html`<div class="kpis k5" aria-label="자소서 현황">${kpi("전체 학생", all.length)}${kpi("작성전", st("작성전"))}${kpi("작성중", st("작성중"))}
    ${kpi("최종제출", st("최종제출"))}${kpi("선생님 잠금", all.filter((r) => of(r)?.locked).length)}</div>`;
}
