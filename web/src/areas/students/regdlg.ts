// [학생 등록] 창(항목 117 — 뼈대 9절, 설계 8-2): 어디서 열든 같은 창 하나. 탭 둘(한 명 / 여러 명), 여러 명 탭이면 큰 창. 같은 서버 길(studentBulkSave)과 같은 칸(bulkadd.ts)을 쓴다.
//   학생 목록의 [+ 학생 등록] · 입시 네 메뉴 왼쪽 위 칸 · 옛 주소 students/new(한 명)·students/new/many(여러 명)가 모두 이 창을 연다(옛 여러 명 등록 화면은 없앰).
//   다른 영역은 이 파일을 직접 가져오지 않고 shell/studentreg.ts 의 자리로 부른다(영역끼리 가져다 쓰지 않음).
//   구분·입시 학년도는 부른 곳이 미리 고른다(입시 [생기부] = 생기부 진단만, 나머지 = 입시 관리 — 항목 116 과 같은 규칙). 입시 등록은 할 수 있을 때만 켜짐(admRegOk).
//   두 탭은 칸을 따로 가진다(탭을 오가도 쓴 줄이 남음). [한 명] 탭은 Enter = [등록]([여러 명]은 줄을 쓰다 실수로 나가지 않게 Enter 로 등록하지 않음).
//   입시 메뉴에서 연 창(sci)에는 셋째 탭 '이미 있는 학생'(학생 명단의 학생을 골라 입시 명단에 넣기 — regpick.ts, 찾기 시험 B22).
//   다 등록하면 창을 닫는다. 저장되지 않은 줄이 남으면 창은 열린 채 줄 아래 사유가 보인다. 쓴 줄이 있는 채 닫으면 먼저 묻는다(공용 창 규칙).
import { html, nothing, type TemplateResult } from "lit-html";
import { openDialog } from "../../shared/ui/ui";
import { type App, can } from "../../shell/app";
import { newRegOk, studentReg, type StudentRegOpt } from "../../shell/studentreg";
import { bulkDirty, bulkForm, bulkNew } from "./bulkadd";
import { pickDirty, pickForm, pickNew } from "./regpick";

function openRegDialog(app: App, r: StudentRegOpt): void {
  let tab: "one" | "many" | "pick" = r.tab ?? "one";
  const opt = { via: r.via, sci: r.sci, work: r.work, year: r.year, schools: r.schools };
  const st = { one: bulkNew(app, { ...opt, one: true }), many: bulkNew(app, opt) };
  // 입시 메뉴에서 연 창만: 셋째 탭 '이미 있는 학생'(입시 명단에 넣기 — regpick.ts)
  const pk = r.sci && (can(app, "students", "editor") || newRegOk(app)) ? pickNew() : null; // 입시 입력 권한만 있어도 맡은 센터 학생을 넣음(원장님 결정 12-28)
  // 창 안의 칸은 창만 다시 그린다(칸이 부르는 app.redraw 를 창 다시 그리기로 바꾼 사본)
  const sub = Object.create(app) as App;
  // 여러 명 탭은 줄이 많아 큰 창(창 크기는 열 때 정해지므로 탭을 바꾸면 class 만 바꿈)
  const size = () => document.querySelector("dialog.stu-reg")?.classList.replace(tab === "many" ? "size-m" : "size-l", tab === "many" ? "size-l" : "size-m");
  const dlg = openDialog("학생 등록", (_close, redraw): TemplateResult => {
    sub.redraw = redraw;
    const pick = (t: "one" | "many" | "pick") => () => { if (tab === t) return; tab = t; size(); redraw(); };
    const F = st[tab === "pick" ? "one" : tab];
    const f = tab === "pick" && pk ? { ...pickForm(sub, pk, r, redraw, () => dlg.close(), () => dlg.cancel()), submit: () => undefined }
      : bulkForm(sub, F, (n, sci, finished, made) => { r.done?.(n, sci, made); if (finished && F.alive) dlg.close(); else redraw(); }, () => dlg.cancel());
    // [한 명] 탭: 칸에서 Enter = [등록](글 입력 중 조합·여러 줄 메모·고르기 칸은 빼고)
    const enter = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (tab !== "one" || e.key !== "Enter" || e.isComposing || e.shiftKey || !(t instanceof HTMLInputElement) || t.type === "checkbox" || t.type === "radio") return;
      if (t.getAttribute("list")) return; // 목록이 달린 칸(지원학교)의 Enter 는 목록에서 고르기만(#207 검수 A)
      e.preventDefault(); f.submit();
    };
    return html`<div class="db" @keydown=${enter}>
      <div class="seg" role="tablist" aria-label="등록 방법" style=${`max-width:${pk ? 360 : 240}px;margin-bottom:12px`}>
        <button role="tab" aria-selected=${tab === "one" ? "true" : "false"} class=${tab === "one" ? "on" : ""} @click=${pick("one")}>한 명</button>
        <button role="tab" aria-selected=${tab === "many" ? "true" : "false"} class=${tab === "many" ? "on" : ""} @click=${pick("many")}>여러 명</button>
        ${pk ? html`<button role="tab" aria-selected=${tab === "pick" ? "true" : "false"} class=${tab === "pick" ? "on" : ""} @click=${pick("pick")}>입시 명단에 넣기</button>` : nothing}</div>
      ${f.body}</div>
      <div class="df">${f.foot}</div>`;
  }, {
    size: tab === "many" ? "l" : "m", className: "stu-reg",
    // 두 탭 어느 쪽이든 쓴 것이 있으면 닫을 때 묻는다(안 보이는 탭의 칸은 창이 스스로 볼 수 없음)
    dirty: () => bulkDirty(st.one) || bulkDirty(st.many) || (!!pk && pickDirty(pk)),
    // 등록 응답을 기다리는 중: '저장되지 않았습니다'가 아니라 '등록은 끝까지 됩니다'(검수 6)
    leave: (how) => (st.one.busy || st.many.busy || pk?.busy ? { msg: `등록하는 중입니다. ${how === "close" ? "닫아도" : "옮겨도"} 등록은 끝까지 되고, 결과는 알림으로 알려 드립니다.`, go: how === "close" ? "닫기" : "옮기기", stay: "기다리기" } : null),
    lock: () => st.one.busy || st.many.busy || !!pk?.busy, // 등록하는 동안 이어 쓴 글이 창과 함께 사라지지 않게(다른 짧은 창과 같음)
    onClose: () => { st.one.alive = false; st.many.alive = false; if (pk) pk.alive = false; r.closed?.(); },
  });
}
studentReg.open = openRegDialog;
