// 입시 › 생기부 진단 목록 위 큰 창: 진단 결과표(r) · 점수 근거(b). 목록의 [결과표 보기]도 여기서 정한다.
// 옮겨 온 채점(engine 'sci')은 결과표가 없어(서버 admReport 409) 점수 근거로 연다 — 학생 화면(stubig.ts · student.ts reportLink)과 같음.
//   점수 · 배점은 서버가 권한에 맞춰 뺀다(입시 관리 권한만).
import { html, type TemplateResult } from "lit-html";
import { admHref, replaceHash } from "../../shared/core/route";
import type { App } from "../../shell/app";
import { newSeen } from "../../shell/fresh";
import { basisBody, type BasisState } from "./basis";
import { type BigNav, bigView } from "./bigview";
import { reportDialog } from "./report";
import { canBasis, label, type Row } from "./state";

/** 창 주소를 만드는 함수(종류 · 학생 · 진단 · 보기) */
type To = (...v: (string | number)[]) => string;
const isSci = (r?: Row): boolean => r?.last?.engine === "sci";
/** 이 학생의 가장 최근 결과를 여는 주소. basis = 점수 근거를 보던 중(권한이 있으면 그대로 점수 근거로) */
const lastHref = (to: To, r: Row, mode = "parent", basis = false): string =>
  isSci(r) || basis ? to("b", r.student_id, r.last!.id) : to("r", r.student_id, r.last!.id, mode);

/** 목록의 '진단 결과표' 칸 */
export const lastLink = (r: Row, to: To, open: (e: Event) => void): TemplateResult =>
  html`<a class="lnk" href=${lastHref(to, r)} @click=${open}>${isSci(r) ? "점수 근거 보기" : "결과표 보기"}</a>`;

const LB: BasisState = { key: "", data: null, err: "", seen: newSeen() };

/** 목록 위 큰 창(주소 ?v=r.학생.진단.보기 · ?v=b.학생.진단). near = 표의 지금 차례에서 앞 · 뒤 학생 */
export function reportBig(app: App, o: { k: "r" | "b"; sid: string; a: string; mode: string; row?: Row; to: To; near: (ok: (r: Row) => boolean, to: (r: Row) => string) => BigNav | undefined; close: () => void }): TemplateResult {
  const { sid, row, to, close } = o, a = o.a || String(row?.last?.id ?? ""), mode = o.mode || "parent";
  // 전에 복사해 둔 결과표 주소라도 옮겨 온 채점이면 점수 근거로
  const basis = o.k === "b" || (isSci(row) && String(row!.last!.id) === a);
  const nav = o.near((r) => !!r.last, (r) => lastHref(to, r, mode, o.k === "b" && canBasis(app)));
  if (!basis) return bigView({ label: "진단 결과표", close, nav, ...reportDialog(app, a, mode, { modeHref: (m) => to("r", sid, a, m), basisHref: to("b", sid, a), editHref: admHref(app.ws, sid) }) });
  // 결과표 탭은 결과표가 있는 진단에만. 받기 전에는 목록이 아는 종류로
  const engine = LB.key === `${sid}|${a}` && LB.data?.basis ? LB.data.basis.engine : String(row?.last?.id) === a ? row?.last?.engine : "";
  const kinds = engine === "record" ? (["parent", "teacher"] as const) : [];
  const tabs = html`<div class="dg-tabs" role="tablist" aria-label="진단 결과표 종류">${kinds.map((m) =>
    html`<a role="tab" aria-selected="false" href=${to("r", sid, a, m)} @click=${(e: Event) => { e.preventDefault(); replaceHash(to("r", sid, a, m)); }}>${({ parent: "학부모용", teacher: "선생님용" })[m]}</a>`)}
    <a role="tab" aria-selected="true" class="on">점수 근거</a></div>`;
  return bigView({ label: "점수 근거", title: html`${row ? label(row) : ""} 점수 근거`, close, nav, tabs,
    actions: html`<a class="btn sm" href=${admHref(app.ws, sid, "basis", a)}>고치러 가기</a>`,
    body: basisBody(app, sid, Number(a) || 0, (v) => replaceHash(to("b", sid, v)), true, LB, true) });
}
