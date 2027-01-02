// 학생 리포트 › 만든 리포트 목록 › [삭제한 리포트](관리 권한, 원장님 12-30): 삭제한 리포트를 되살리거나 정말 삭제하는 창. 서버 = reportTrash · reportSetRestore · reportSetPurge(weekly/report_trash.ts).
import { html, nothing } from "lit-html";
import { api } from "../../shared/core/api";
import { failHere } from "../../shared/ui/net";
import { saidAs } from "../../shared/ui/net_lost";
import { ask, errMsg, nw, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { rangeText, setsAgain } from "./report_make";
import { dlabel, S } from "./state";

interface Trash { term_id: number; no: number; name: string; ver: number; mocks_only: boolean; label: string; n: number; deleted_on: string; deleted_name: string }
interface Lose { n: number; texts: number; plans: number }
interface Resp { trash?: Trash[]; conflict?: boolean; gone?: boolean; name?: string; dup?: { name: string; n: number }; ask?: Lose }
const parts = (x: Lose): string => [x.texts && `총평 ${x.texts}건`, x.plans && `실행 계획 ${x.plans}건`].filter(Boolean).join(" · ");

export function trashDialog(app: App): void {
  let L: Trash[] | null = null, err = "", busy = false;
  openDialog("삭제한 리포트", (close, redraw) => {
    const load = async (): Promise<void> => {
      err = ""; redraw();
      try { L = (await api<Resp>("reportTrash", { term_id: S.termId })).trash ?? []; } catch (e) { err = errMsg(e); }
      redraw();
    };
    /** 저장 하나. 답에 물을 것이 있으면 답을 돌려주고, 끝났으면 목록을 새로 그린다 */
    const send = async (act: "reportSetRestore" | "reportSetPurge", s: Trash, more: Record<string, unknown>, done: (x: Resp) => string): Promise<Resp | null> => {
      busy = true; redraw();
      try {
        const x = await api<Resp>(act, { term_id: s.term_id, no: s.no, ver: s.ver, ...more });
        if (x.dup || x.ask) return x;
        L = x.trash ?? L; setsAgain(); app.redraw();
        toast(x.conflict ? saidAs("그사이 다른 분이 이 리포트를 바꿨습니다. 다시 확인해 주세요.", { of: ["term_id", "no"] }) : x.gone ? "이미 되살렸거나 정말 삭제한 리포트입니다." : done(x), x.conflict || x.gone ? "bad" : "ok");
      } catch (e) {
        toast(saidAs(errMsg(e), { why: errMsg(e), of: ["term_id", "no"] }), "bad"); // 어느 리포트의 일인지 적는다: 이름을 바꿔 되살린 저장은 내용이 달라, 적지 않으면 되살린 뒤에도 이 알림이 남는다
      } finally { busy = false; redraw(); }
      return null;
    };
    const back = async (s: Trash): Promise<void> => {
      const done = (x: Resp) => `'${x.name}' 리포트를 되살렸습니다.`;
      let x = await send("reportSetRestore", s, {}, done);
      while (x?.dup) {
        const d = x.dup;
        if (!(await ask("이름을 바꿔 되살릴까요?", `이름과 범위가 같은 리포트를 그사이 새로 만들었고, 학생 ${d.n}명이 두 리포트에 겹칩니다. '${d.name}'(으)로 이름을 바꿔 따로 되살립니다. 새로 만든 리포트와 두 리포트의 글은 그대로입니다.`, "되살리기"))) return;
        x = await send("reportSetRestore", s, { name: d.name }, done);
      }
    };
    const purge = async (s: Trash): Promise<void> => {
      let x = await send("reportSetPurge", s, {}, () => "");
      while (x?.ask) {
        const a = x.ask, text = a.n ? `손으로 고친 학생 ${a.n}명의 글(${parts(a)})도 함께 없어지고, 글은 [바뀐 내역]에서만 다시 읽을 수 있습니다.` : "손으로 고친 총평 · 실행 계획은 없습니다.";
        if (!(await ask("정말 삭제할까요?", `${s.name}(${rangeText(s)} · 학생 ${s.n}명)을 정말 삭제하면 되살릴 수 없습니다. ${text} 점수와 수업 기록은 그대로입니다.`, "정말 삭제"))) return;
        x = await send("reportSetPurge", s, { seen: `${a.n}|${a.texts}|${a.plans}` }, () => "리포트를 정말 삭제했습니다.");
      }
    };
    if (!L && !err && !busy) { busy = true; void load().finally(() => { busy = false; redraw(); }); }
    return html`<div class="db"><p class="note">되살리면 총평 · 실행 계획 · 학생 명단이 삭제하기 전 그대로 돌아옵니다.</p>
      ${err ? failHere(err, () => void load()) : !L ? html`<div class="loading">불러오는 중…</div>` : !L.length ? html`<div class="empty" data-testid="rp-trash-none">삭제한 리포트가 없습니다.</div>`
      : html`<div class="tbox"><table class="t" aria-label="삭제한 리포트 목록"><thead><tr><th>리포트 이름</th><th>수업 기록 범위</th><th>학생</th><th>삭제한 날</th><th>삭제한 사람</th><th>되살리기</th><th>정말 삭제</th></tr></thead>
        <tbody>${L.map((s) => html`<tr><td>${s.name}</td><td>${rangeText(s)}</td><td>${s.n}명</td><td class="nw">${nw(dlabel(s.deleted_on))}</td><td>${s.deleted_name || "-"}</td>
          <td class="nw"><button class="btn sm" ?disabled=${busy} aria-label=${`${s.name} 되살리기`} @click=${() => void back(s)}>되살리기</button></td><td class="nw"><button class="btn sm bad" ?disabled=${busy} aria-label=${`${s.name} 정말 삭제`} @click=${() => void purge(s)}>정말 삭제</button></td></tr>`)}</tbody></table></div>`}
      ${busy && L ? html`<p class="note" role="status">저장하는 중…</p>` : nothing}</div>
      <div class="df"><button class="btn" ?disabled=${busy} @click=${close}>닫기</button></div>`;
  }, { size: "l", leave: savingLeave(() => busy), lock: () => busy });
}
