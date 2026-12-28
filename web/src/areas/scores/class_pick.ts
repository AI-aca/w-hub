// 모의고사 › 종합성적의 반(원장님 12-24): 조건 줄의 반 고르기 · 표와 엑셀의 반 칸.
//   반 = **지금** 수강 중인 실전특강 반(성적 추이 › 반과 같은 자료 mockTrend 의 classes). 시험 날의 반이 아니다 — 화면에 '지금 반 기준'이라고 적는다.
//   고른 반의 줄만 보이고, 평균 · 응시 수도 그 반의 것이다(총괄 결정 12-28 — 지금 실전특강 사이트와 같게). 석차 · 백분위는 늘 시험 전체 기준.
//   종합성적에 들어올 때와 응시자가 바뀔 때 받는다. 다른 화면에 다녀오면 다시 받는다(그사이 반을 옮겼을 수 있음).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, token } from "../../shared/core/api";
import { parseRoute } from "../../shared/core/route";
import { errMsg } from "../../shared/ui/ui";
import { cf } from "../../shell/layout";
import type { App } from "../../shell/app";
import { setQ } from "./cond";
import { M, type Sheet, shown, type Taker } from "./state";

const K = { key: "", ready: false, err: "", by: new Map<string, string[]>() };
const clear = () => { K.key = ""; K.ready = false; K.err = ""; K.by = new Map(); };
token.onChange(clear);
addEventListener("hashchange", () => { const r = parseRoute(); if (!(r.menu === "mock" && r.parts[1] === "total")) clear(); });

/** 이 시험 응시자의 지금 반을 받아 둔다(그릴 때마다 불러도 됨 — 시험이나 응시자가 바뀔 때만 다시 받음) */
export function ensureClasses(app: App, s: Sheet): void {
  const key = `${app.ws}:${s.exam.id}:${s.takers.map((t) => t.student_id ?? "").join(",")}`;
  if (K.key === key) return;
  clear(); K.key = key;
  api<{ students: { id: string; classes: string[] }[] }>("mockTrend", { school_year: s.exam.school_year })
    .then((r) => { if (K.key === key) { K.by = new Map(r.students.map((p) => [p.id, p.classes])); K.ready = true; } })
    .catch((e) => { if (K.key === key) K.err = errMsg(e); })
    .finally(() => { if (K.key === key) app.redraw(); });
}
/** 반을 받는 중(엑셀에 빈 반이 나가지 않게 기다림. 받지 못했으면 기다리지 않고 칸에 '받지 못함') */
export const classWait = (): boolean => !K.ready && !K.err;
/** 반을 받았나(받지 못했으면 고른 반으로 평균을 내지 않는다) */
export const classReady = (): boolean => K.ready;
const classesOf = (t: Taker): string[] => (t.student_id ? K.by.get(t.student_id) : undefined) ?? [];
/** 표 · 엑셀의 반 칸: 두 과정에 다니면 둘 다. 받기 전 '…', 받지 못하면 '받지 못함', 반이 없으면 '-' */
export const classText = (t: Taker): string => (K.ready ? classesOf(t).join(", ") || "-" : K.err ? "받지 못함" : "…");
/** 고른 반의 학생인가(반을 받기 전에는 줄을 숨기지 않고 '…'로 둔다) */
export const inClass = (t: Taker): boolean => !M.cls || !K.ready || classesOf(t).includes(M.cls);

/** 조건 줄 끝: 반 고르기(지금 반 기준). 보이는 학생(고른 센터 · 학년) 가운데 실전특강 반이 있는 학생이 없으면 그리지 않는다 */
export function classPick(app: App, s: Sheet): TemplateResult | undefined {
  const names = [...new Set([...s.takers.filter(shown).flatMap(classesOf), ...(M.cls ? [M.cls] : [])])].sort((a, b) => a.localeCompare(b, "ko"));
  if (K.ready && !names.length) return undefined;
  return html`${cf(html`<select class="sel fit" aria-label="반(지금 반 기준)" ?disabled=${!K.ready} @change=${(e: Event) => setQ(app, () => { M.cls = (e.target as HTMLSelectElement).value; })}>
      <option value="" .selected=${live(!M.cls)}>${K.err ? "반을 받지 못함" : "전체 반(지금 반)"}</option>${names.map((c) => html`<option value=${c} .selected=${live(c === M.cls)}>${c}</option>`)}</select>`)}
    ${K.err ? cf(html`<button class="btn sm" title=${K.err} @click=${() => { clear(); app.redraw(); }}>반 다시 받기</button>`) : nothing}`;
}
