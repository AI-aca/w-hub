// 입시 › 자소서 뷰어·PDF(원본 과학고 사이트 openPsViewerModal + PDF 다운로드). 6-9.
//   지원학교 문항마다 [라벨] · 문항 내용 · 저장된 최신 글(세부 문항이면 칸마다 제목). 저장하지 않은 글은 나오지 않는다.
//   [PDF로 저장]은 인쇄와 같은 종이를 바로 파일로(shared/ui/paper_pdf.ts). 파일 이름 = [자소서] 이름(학교). 구글 연결 없음(원본은 화면 글을 그림으로 떠 PDF 파일을 바로 내려받았음 — 52번 4-9).
//   인쇄는 공용 종이 틀(로고 · 작업공간 · 만든 날 · 쪽마다 짧은 머리와 쪽 번호 · 누구 것인지, 둘러보기 12-17 결정 3)로.
import { html, nothing, type TemplateResult } from "lit-html";
import { admHref } from "../../shared/core/route";
import { type PaperJob, paperSheet, printJob } from "../../shared/ui/paper";
import { savePdf } from "../../shared/ui/paper_pdf";
import { dt, toast, ymd } from "../../shared/ui/ui";
import { type App, wsName } from "../../shell/app";
import { head } from "../../shell/layout";
import { qSetupGo } from "./sciset";
import { L, label } from "./state";
import { curSchool, dirty, E, items, load, openIs, openLoad, pickSchool, retry, saved, schools, SPLIT, splitParts } from "./essaystate";
import { failView, loadingView } from "./loading";
import { schoolTabs } from "./essayschools";
import { essayFileName } from "./print";
import { essayTabs, otherDirty } from "./essayedit";
import "./essay.css";
import { admCrumb } from "./crumb";
import { stuHead } from "./stuhead";
import { refOff, refOffPage } from "./work";
import { REF_MSG } from "../../shared/ui/ref_student";
import { kstDay } from "../../shared/core/kst";

export function essayViewMain(app: App, sid: string, tid: number): TemplateResult {
  const off = refOffPage(app, sid, tid);
  if (off) return off;
  // 앞 학생 요청을 기다리지 않는다(불러오는 열쇠 = 등록 번호, 검수 Es150)
  if (E.tid && E.tid !== tid && dirty()) return otherDirty(app, tid);
  openLoad(app, tid, "view");
  const d = E.data;
  if (E.err && E.tid === tid) return failView(app, "자소서를 열 수 없습니다", E.err, () => retry(app, tid));
  if (!d || d.track_id !== tid) return loadingView(app, sid, "자소서 보기", tid);
  if (d.student.id !== sid) return html`${head({ crumb: admCrumb(app), title: "자소서를 열 수 없습니다" })}<div class="content"><div class="card"><div class="empty">주소의 학생과 입시 등록이 서로 맞지 않습니다. 학생 목록에서 다시 열어 주세요.</div></div></div>`;
  // 영재학교·과학고 둘 다 지원한 학생: 위 학교 고르기에서 고른 학교의 자소서(편집창과 같은 고름, 항목 116)
  const name = label(d.student);
  const sh = stuHead(app, sid, d.student.school_name);
  // 머리(화면_기준 3장 3번): 경로 = 자소서 · 제목 = 학생 이름 · 탭(자소서 = 첨삭으로) · 주 단추 하나 [인쇄] · 바로 뒤에 [PDF로 저장](단추 이름 · 차례는 사이트 어디서나 같게 — 총괄 12-30 · 12-31). 인쇄 때 머리는 숨는다(essay.css)
  return html`${head({
    crumb: admCrumb(app), title: name,
    chips: html`${sh.facts}<span class="chip info">${d.school_year}학년도 입시</span><span class="chip">보기</span>`, // 머리 = 학생 한 명 화면 꼴(항목 117 E9)
    tabs: essayTabs(app, sid, tid), tab: "essay",
    primary: html`<span class="pbtns"><button class="btn pri" @click=${() => void outEssay(app, printJob)}>인쇄</button><button class="btn" @click=${() => void outEssay(app, savePdf)}>PDF로 저장</button></span>`,
    actions: html`${sh.back}<a class="btn" href=${admHref(app.ws, sid, "essay", String(tid))}>첨삭하기</a>`,
  })}<div class="content adm-ev">
    ${dirty() ? html`<div class="callout al-in noprint" role="status">저장하지 않은 고친 글은 보기에 나오지 않습니다. 첨삭 화면으로 돌아가 저장하세요.</div>` : nothing}
    ${paper(app)}
  </div>`;
}

/** 자소서 보기 큰 창(목록 위, bigview.ts) 한 벌: 제목·단추·종이. 학교 고르기(두 학교 학생)는 종이 위에 */
export function essayDialog(app: App, sid: string, tid: number, editHref: string, who = ""): { title: string | TemplateResult; actions?: TemplateResult; body: TemplateResult } {
  // 편집창에 저장하지 않은 다른 학생 글이 있으면 그 글을 버리지 않는다(편집창과 같은 규칙) — 창 대신 안내
  if (L.data?.rows.some((r) => r.track_id === tid && refOff(r))) return { title: "자소서 보기", body: html`<div class="card"><div class="empty" role="status">${REF_MSG}.</div></div>` };
  if (E.tid && E.tid !== tid && dirty()) return { title: "자소서 보기", body: otherDirty(app, tid) };
  openLoad(app, tid, "big");
  const d = E.data;
  if (E.err && E.tid === tid) return { title: "자소서를 열 수 없습니다", body: html`<div class="card"><div class="empty" role="alert">${E.err}
    <div style="margin-top:12px"><button class="btn" @click=${() => retry(app, tid)}>다시 시도</button></div></div></div>` };
  // 누른 직후 누구의 것인지 보인다(목록 줄의 이름 — #155 와 같은 규칙)
  if (!d || d.track_id !== tid) return { title: who ? `${who} 자소서` : "자소서 보기", body: html`<div class="loading" role="status" aria-live="polite">${who ? `${who} · ` : ""}자소서 불러오는 중…</div>` };
  if (d.student.id !== sid) return { title: "자소서를 열 수 없습니다", body: html`<div class="card"><div class="empty">주소의 학생과 입시 등록이 서로 맞지 않습니다. 목록에서 다시 열어 주세요.</div></div>` };
  const name = label(d.student);
  return {
    title: html`${name} 자소서 <span class="chip">${d.school_year}학년도 입시</span>`,
    actions: html`<button class="btn sm pri" @click=${() => void outEssay(app, printJob)}>인쇄</button><button class="btn sm" @click=${() => void outEssay(app, savePdf)}>PDF로 저장</button>
      <a class="btn sm" href=${editHref}>첨삭하기</a>`,
    body: html`<div class="adm-ev">${paper(app)}</div>`,
  };
}

/** [인쇄] · [PDF로 저장]: 공용 종이 틀 한 장(이어지는 종이 — 쪽마다 짧은 머리·쪽 번호). 머리 = 로고(학생 센터 → 공통) · 작업공간 · '자기소개서' · 누구 것인지 한 줄 */
async function outEssay(app: App, out: (j: PaperJob & { name: string }) => Promise<void>): Promise<void> {
  // 내보내기 직전에도 새로 읽는다(화면을 열어 둔 사이 바뀐 학교 · 글). 못 읽었으면 옛 글을 찍지 않는다 — 화면에 까닭과 [다시 시도]
  const tid = E.tid, who = E.data ? label(E.data.student) : "", what = out === savePdf ? "저장" : "인쇄";
  if (!await load(app, tid)) {
    if (!openIs(tid)) toast(`다른 학생으로 옮겨 ${who} 학생 자소서는 ${what}하지 않았습니다.`, "warn"); // 새로 받는 사이 다른 학생을 엶(할 일 150번)
    else if (!E.err) toast(`자소서를 새로 받는 중이라 ${what}하지 않았습니다. 다시 눌러 주세요.`, "warn");
    return;
  }
  const d = E.data!;
  const sc = curSchool(), target = sc?.name ?? d.target;
  // 누구 것인지 한 줄 + 날짜 기준(본문 첫머리 제목·정보 두 줄은 종이에서 빠지므로 — 같은 정보를 두 번 적지 않게, 항목 170 A10)
  const info = html`<b>${label(d.student)}</b> · ${sc?.kind === "gifted" ? "영재학교" : "지원학교"} ${target || "미정"} · ${d.school_year}학년도 입시 · ${ymd(new Date())} 기준`;
  // 글을 여기서 다 정해 둔다: 로고 · PDF 도구를 기다리는 사이 다른 학생을 열어도 그 학생의 글이 이 이름의 종이에 들어가지 않게(틀437 — 예상질문 iqJob 과 같은 길)
  const body = html`<div class="adm-ev ev-sheet">${evPage(app)}</div>`;
  return out({ t: () => paperSheet({ ws: app.ws, org: wsName(app), title: "자기소개서", info, center: d.student.center_id }, body, { page: 1, pages: 1, cls: "flow" }), name: essayFileName(label(d.student), target) });
}

/** 자소서 종이(학교 고르기 + 문항마다 글) — 뷰어 화면과 큰 창이 같이 쓴다 */
function paper(app: App): TemplateResult {
  const d = E.data!;
  const sc = curSchool(), target = sc?.name ?? d.target;
  return html`<div class="noprint">${schoolTabs(schools(), target, (n) => { pickSchool(n); app.redraw(); })}</div>${evPage(app)}`;
}
/** 문항마다 저장된 글(화면 종이·인쇄 종이 같이) */
function evPage(app: App): TemplateResult {
  const d = E.data!;
  const sc = curSchool(), target = sc?.name ?? d.target, name = label(d.student), qs = (sc ? sc.conf : d.conf)?.questions ?? [];
  // 설정에서 없어지거나 이름이 바뀐 문항에 쓴 글도 그 이름으로 보인다(빈 자소서로 보이지 않게)
  const gone = items().filter((i) => i.old && (!target || i.school === target) && saved(i.key).trim());
  return html`<div class="ev-page">
      <h2 class="ev-title noprint">${name} 학생의 자소서</h2>
      <div class="ev-meta noprint">${sc?.kind === "gifted" ? "영재학교" : "지원학교"} <b>${target || "미정"}</b> · ${d.school_year}학년도 입시 · ${dt(ymd(kstDay()))} 기준</div>
      ${qs.map((q) => {
        const t = saved(`${target}|${q.label}`);
        const parts = q.details.length && t.includes(SPLIT) ? splitParts(t, q.details.length) : null;
        return html`<section class="ev-q"><h2>[${q.label}]</h2>${q.content ? html`<div class="ev-prompt">${q.content}</div>` : nothing}
          <div class="ev-ans">${!t.trim() ? html`<span class="note">내용 없음</span>` : parts ? parts.map((p, i) => html`<div class="ev-part"><b>[${q.details[i]?.title || `세부항목 ${i + 1}`}]</b><div class="ev-txt">${p.trim() || html`<span class="note">내용 없음</span>`}</div></div>`)
            : html`<div class="ev-txt">${t}</div>`}</div></section>`;
      })}
      ${gone.map((i) => html`<section class="ev-q" data-testid="ev-gone"><h2>[${i.label}]</h2><div class="ev-prompt noprint">지금 설정에 없는 문항에 쓴 글입니다.</div>
          <div class="ev-ans"><div class="ev-txt">${saved(i.key).split(SPLIT).map((p) => p.trim()).join("\n\n")}</div></div></section>`)}
      ${qs.length || gone.length ? nothing : html`<div class="empty">작성된 자소서 내용이 없습니다.<span class="noprint"> 지원학교 문항이 아직 없습니다 — ${qSetupGo(app)}</span></div>`}
    </div>`;
}
