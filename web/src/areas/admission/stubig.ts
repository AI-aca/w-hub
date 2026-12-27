// 학생 화면 쪽 진단 결과표·점수 근거 미리 보기(항목 117 뼈대 9절 6번): 화면을 옮기지 않고 입시 목록과 같은 큰 겹침(bigview.ts) 하나로 연다.
//   주소 = 지금 학생 화면 주소 + ?v=r.<학생>.<진단>.<종류>(진단 결과표) · ?v=b.<학생>.<진단>(점수 근거) — 뒤로 가기는 창을 닫고, 새로 고쳐도·주소를 주어도 같은 창.
//   앞·뒤 학생은 없다(한 학생 화면). [고치러 가기] = 예전 결과표·점수 근거 화면(report·basis 주소는 그대로 산다).
//   볼 권한이 없는 종류(관리자용)는 결과표 창이 예전 화면과 같은 말로 막는다(report.ts ensure).
import { html, nothing, type TemplateResult } from "lit-html";
import { admHref, href, replaceHash, withQ } from "../../shared/core/route";
import { can, type App } from "../../shell/app";
import { basisBody, type BasisState } from "./basis";
import { newSeen } from "../../shell/fresh";
import { bigView, closeTo, markOpen } from "./bigview";
import { reportDialog } from "./report";
import { D, L, label, loadList } from "./state";

/** 지금 화면 주소에 ?v= 만 바꿔 단 주소(v 가 비면 뗀다) */
function here(app: App, v: string): string {
  const { v: _old, ...q } = app.route.q;
  return withQ(href(app.ws, app.route.menu, ...app.route.parts), v ? { ...q, v } : q);
}
/** 겹침 주소: r = 진단 결과표(종류), b = 점수 근거 */
export const bigHref = (app: App, k: "r" | "b", sid: string, did: number | string, mode = ""): string => here(app, [k, sid, String(did), ...(mode ? [mode] : [])].join("."));
/** 겹침을 여는 링크를 누를 때: 목록 쪽과 같이 '눌러서 열었음'을 적어 닫기 = 뒤로 가기 */
export const openBig = (e: Event): void => { e.stopPropagation(); markOpen(); };

/** 겹침의 점수 근거 상태 — 본문(학생 화면 생기부 탭의 점수 근거)과 따로(#204 검수 3: 같은 상태를 두 열쇠로 번갈아 읽으면 admSciBasis 를 끝없이 부름) */
const BIG: BasisState = { key: "", data: null, err: "", seen: newSeen() };

/** 진단 요약의 '지원:' 학교는 입시 목록 줄에서 읽는다(입시 화면은 왼쪽 명단 때문에 늘 받아 둠 — 학생 화면에서는 점수 근거를 그릴 때 받음) */
export function needList(app: App): void {
  if (L.ws !== app.ws) Object.assign(L, { ws: app.ws, data: null, err: "", loading: false, seq: L.seq + 1 });
  if (!L.data && !L.loading && !L.err) void loadList(app);
}

/** 지금 주소의 ?v= 가 이 학생의 겹침이면 그린다(본문 밖 — main 바로 아래에 두어야 인쇄 때 창 안 종이만 찍힘, bigview.css) */
export function stuBig(app: App, sid: string): TemplateResult | typeof nothing {
  const [k, s = "", a = "", m = ""] = String(app.route.q.v ?? "").split(".");
  if ((k !== "r" && k !== "b") || s !== sid || !/^[1-9]\d*$/.test(a)) return nothing;
  const close = () => closeTo(here(app, ""));
  if (k === "b") {
    needList(app);
    const st = D.data?.student.id === sid ? D.data.student : null;
    // 결과표 탭은 새 진단(engine record)일 때만 — 옛 과학고 채점(sci)은 서버가 결과표를 주지 않는다(admReport 409 '옛 과학고 채점 결과는 아직 진단 결과표로 볼 수 없습니다', #204 검수 A).
    //   받기 전(종류를 모름)에도 감춘다
    const rec = BIG.key === `${sid}|${a}` && BIG.data?.basis?.engine === "record";
    const kinds = rec ? (["parent", "teacher", ...(can(app, "admission", "admin") ? ["admin"] : [])] as const) : [];
    const tabs = html`<div class="dg-tabs" role="tablist" aria-label="진단 결과표 종류">${kinds.map((x) =>
      html`<a role="tab" aria-selected="false" href=${bigHref(app, "r", sid, a, x)} @click=${(e: Event) => { e.preventDefault(); replaceHash(bigHref(app, "r", sid, a, x)); }}>${({ parent: "학부모용", teacher: "선생님용", admin: "관리자용" })[x]}</a>`)}
      <a role="tab" aria-selected="true" class="on">점수 근거</a></div>`;
    return bigView({ label: "점수 근거", title: html`${st ? label(st) : ""} 점수 근거`, close, tabs,
      actions: html`<a class="btn sm" href=${admHref(app.ws, sid, "basis", a)}>고치러 가기</a>`,
      body: basisBody(app, sid, Number(a), (v) => replaceHash(bigHref(app, "b", sid, v)), true, BIG, true) });
  }
  const mode = m === "teacher" || m === "admin" ? m : "parent";
  const p = reportDialog(app, a, mode, { modeHref: (x) => bigHref(app, "r", sid, a, x), basisHref: bigHref(app, "b", sid, a), editHref: admHref(app.ws, sid, "report", a, mode) });
  return bigView({ label: "진단 결과표", close, ...p });
}
