// 보낸 때의 학생 리포트(원장님 12-31 "보낸 때의 값을 남긴다 (지금 값도 함께 보임)"). 리포트 화면은 늘 지금 값이고, 보낸 뒤 종이의 값이 달라진 학생에게만 표시와 [보낸 때 것 보기]가 붙는다.
//   담고 견주는 일은 서버가 한다(weekly/report_sent.ts — reportData 의 sent_changed · sent_gone, reportSentPaper). 여기서는 받은 것을 지금과 같은 종이 틀로 그린다(다시 세지 않음 · 고치는 길 없음).
//   주소: 리포트 주소에 ?o=<학생>&was=1 — 뒤로 가기 = 닫기, 새로 고침 · 공유 = 같은 창.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { markQ, withQ } from "../../shared/core/route";
import { printJob } from "../../shared/ui/paper";
import { savePapers } from "../../shared/ui/paper_pdf";
import { backToRow, type ViewerSpec } from "../../shared/ui/paper_viewer";
import { errMsg, nw, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { kidCol, schoolTd } from "./kid_name";
import { freshNames } from "./out_ready";
import { E } from "./report_extra";
import { dlabel, dupName, S } from "./state";
import type { Rep, Resp } from "./report_paper";

/** 그때의 과정 · 학기 이름(종이 머리) */
export interface Was { course: string; term: string; /** 담은 때의 꼴(서버 lib/report_copy.ts) */ v?: number }
interface Kept { paper: Was & { cls: string; d: Partial<Resp>; r: Rep }; sent_on: string; sent_by: string }
export const wasKey = (sid: string): string => `was:${sid}`;
/** 리포트 화면의 창 상태(report.ts V) 가운데 여기서 쓰는 것 */
interface View { open: string; was: boolean; wasPushed: boolean; after: string }
/** 받은 것(화면을 다시 그려 창의 설정이 새로 만들어져도 그대로) */
const GOT = { key: "", x: null as Kept | null, no: 0 };

/** 보낸 때 것 열기(방문 기록 하나) */
export const openWas = (V: View, app: App, sid: string) => () => { V.wasPushed = true; location.hash = withQ(location.hash.split("?")[0], { o: sid, was: "1" }); app.redraw(); };
/** 닫기: 되돌아간 곳이 지금 종이면 그 창이 다시 열린다 */
function closeWas(V: View, app: App, sid: string): void {
  const back = V.wasPushed;
  V.wasPushed = false; V.after = sid;
  if (back) history.back(); else { V.open = ""; V.was = false; markQ("classReport", {}); app.redraw(); }
  backToRow(`tr[data-stu="${CSS.escape(sid)}"]`);
}

/** 보낸 때의 종이 보기 창. draw = 리포트 종이 틀(report.ts) */
export function wasSpec(V: View, app: App, k: number, draw: (r: Rep, cname: string, d: Resp, was: Was) => TemplateResult): ViewerSpec {
  const term = S.termId, sid = V.open, key = `${term}:${k}:${sid}`, now = () => (GOT.key === key ? GOT.x : null);
  const paper = (x: Kept) => draw(x.paper.r, x.paper.cls, { wins: [], students: [], reports: [], groups: [], schools: [], mockCount: 0, k, win: null, ...x.paper.d } as Resp, x.paper);
  const job = (x: Kept) => ({ t: () => html`${paper(x)}`, name: `[학습 성취 분석 리포트] ${dupName(x.paper.r)}(${x.paper.cls}) ${x.sent_on} 보낸 때` });
  /** 파일 이름의 구별 글은 지금 것(종이는 보낸 때 그대로) */
  const tags = async (what: string): Promise<boolean> => { try { await freshNames(); return true; } catch (e) { toast(`새 값을 받지 못해 ${what}하지 않았습니다. 다시 눌러 주세요. ${errMsg(e)}`, "bad"); return false; } };
  return {
    title: "보낸 때의 학생 리포트", ver: "", list: () => [{ key: wasKey(sid), label: now() ? dupName(now()!.paper.r) : "" }],
    load: async () => {
      const my = ++GOT.no, got = await api<Kept>("reportSentPaper", { term_id: term, student_id: sid, k });
      if (my === GOT.no) { GOT.key = key; GOT.x = got; } // 잇달아 열면 앞 학생의 답이 늦게 와, 지금 창의 [인쇄] · [PDF로 저장]이 말없이 안 됐다
      return html`<p class="rp-was no-print" data-testid="rp-was"><b>${dlabel(got.sent_on)}에 보낸 때의 값입니다.</b>${got.sent_by ? ` 보낸 사람 ${got.sent_by}.` : ""} 지금 값과 다를 수 있고, 여기서는 고칠 수 없습니다.</p>${paper(got)}`;
    },
    print: async () => { const x = now(); if (x && await tags("인쇄")) await printJob(job(x)); },
    pdf: async () => { const x = now(); if (x && await tags("저장")) await savePapers(job(x)); },
    moved: () => undefined, onClose: (_k, byUser) => { if (byUser) closeWas(V, app, sid); },
  };
}

export const CHANGED = "보낸 뒤 값이 달라짐";
/** 지금 종이 위의 표시(인쇄 안 됨) */
export const wasBand = (open: () => void): TemplateResult => html`<p class="rp-was no-print" data-testid="rp-changed"><b>${CHANGED}</b> <span>아래는 지금 값입니다.</span> <button class="btn sm" @click=${open}>보낸 때 것 보기</button></p>`;
/** 목록의 단추 · 표시 글: 폭이 모자라면 두 줄까지만 — 첫 묶음과 끝 묶음 안에서는 꺾지 않는다 */
export const twoWords = (a: string, b: string): TemplateResult => html`<span>${nw(a)} ${nw(b)}</span>`;
/** 목록의 두 칸: 표시 · 단추(단추마다 칸 하나) */
const wasCells = (name: string, text: string, open: (() => void) | null): TemplateResult => open
  ? html`<td><span class="chip warn">${text === CHANGED ? twoWords("보낸 뒤", "값이 달라짐") : text}</span></td><td><button class="btn sm" aria-label=${`${name} 보낸 때 것 보기`} @click=${open}>${twoWords("보낸 때", "것 보기")}</button></td>` : html`<td>-</td><td>-</td>`;
/** 달라진 학생이 없으면 두 칸도 없다 */
const any = (d: Resp): boolean => !!d.sent_changed?.length || !!d.sent_gone?.length;
export const wasHead = (d: Resp) => any(d) ? html`<th>보낸 뒤</th><th>보낸 때 것</th>` : nothing;
export const changedCells = (V: View, app: App, d: Resp, s: { student_id: string; name: string }) =>
  any(d) ? wasCells(s.name, CHANGED, d.sent_changed?.includes(s.student_id) ? openWas(V, app, s.student_id) : null) : nothing;
/** 보낸 뒤 이 반 리포트에서 빠진 학생(반을 옮김 등) — 그때 것만 볼 수 있다. ed = [총평·계획 쓰기] 칸이 있는가 */
export const goneRows = (V: View, app: App, d: Resp, ed: boolean) => d.sent_gone?.map((s) => html`<tr data-stu=${s.student_id}><td class="c">-</td><td class="nw">${kidCol(s)}</td>${schoolTd(s.student_id)}<td>-</td><td>-</td><td>-</td><td>-</td>
  <td class="nw">${E.sends.find((x) => x.student_id === s.student_id)?.sent_on ?? "-"}</td>${wasCells(s.name, "지금은 이 반 리포트에 없음", openWas(V, app, s.student_id))}${ed ? html`<td>-</td>` : nothing}</tr>`);
