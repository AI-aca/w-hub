// 학생 링크 화면 › 입학요강 · 기출문제 · 사용안내(6-11). 원본(과학고 사이트 eb11e38) 학생 모드의 PDF 목록과 '학생 시스템 이용 매뉴얼'.
//   입학요강·기출: 숨기지 않은 파일 목록(연도·학교 거르기) → [보기] = 비공개 저장소의 10분 보기 주소를 새 창으로(원본은 화면 안 뷰어). 학생은 올리기·내려받기·고치기가 없다.
//   사용안내: 원본 학생 매뉴얼 문구(1. 자소서 · 2. 면접 예상질문 · 3. 입학요강·기출) + [기기 권장 및 보안 경고]. W-HUB 에서 달라진 곳만 말을 맞췄다.
import { html, type TemplateResult } from "lit-html";
import { errMsg, toast, ymd } from "../../shared/ui/ui";
import { MAT_KIND_KO, MAT_SCHOOLS, type MatKind, matSchoolOf, matYearOf } from "./sciwords";
import { redraw, sapi } from "./studentpage";
import { retryable, stuFail } from "./stufail";

interface Mat { id: number; school_name: string; file_name: string; file_size: number; created_at: string }
const M = { kind: "" as MatKind | "", rows: null as Mat[] | null, err: "", again: false, year: "", school: "", fo: false };
/** 작업공간 B(외고·국제고)는 과학고 줄인 이름으로 찾지 않는다 — 올릴 때 고른 학교(없으면 '기타') */
const schoolOf = (m: Mat) => m.school_name || (M.fo ? "" : matSchoolOf(m.file_name)) || "기타";
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)}MB`;

async function load(kind: MatKind): Promise<void> {
  // 답이 오기 전에 다른 종류(입학요강 ↔ 기출문제)를 눌렀으면 늦게 온 답은 버린다 — 앞 종류의 목록이 지금 자리에 보이지 않게
  try { const { rows } = await sapi<{ rows: Mat[] }>("stuMatList", { kind }); if (M.kind !== kind) return; M.rows = rows; M.err = ""; } catch (e) { if (M.kind !== kind) return; M.err = errMsg(e); M.again = retryable(e); }
  redraw();
}
async function view(m: Mat): Promise<void> {
  const w = window.open("about:blank", "_blank");
  try { const u = (await sapi<{ url: string }>("stuMatUrl", { id: m.id })).url; if (w) w.location.href = u; else location.assign(u); } catch (e) { w?.close(); toast(errMsg(e), "bad"); }
}

export function matPage(kind: MatKind, fo = false): TemplateResult {
  if (M.kind !== kind) { Object.assign(M, { kind, rows: null, err: "", year: "", school: "" }); void load(kind); }
  M.fo = fo;
  const all = M.rows ?? [], years = [...new Set(all.map((m) => matYearOf(m.file_name)).filter(Boolean))].sort().reverse();
  const list = all.filter((m) => (!M.year || matYearOf(m.file_name) === M.year) && (!M.school || schoolOf(m) === M.school));
  return html`<h1 class="stu-h">${MAT_KIND_KO[kind]} 목록</h1>
    <div class="card" aria-label=${`${MAT_KIND_KO[kind]} 목록`}><div class="cb">
      <div class="ps-row">
        <select class="sel" aria-label="연도" .value=${M.year} @change=${(e: Event) => { M.year = (e.target as HTMLSelectElement).value; redraw(); }}>
          <option value="">전체 연도</option>${years.map((y) => html`<option value=${y}>${y}</option>`)}</select>
        <select class="sel" aria-label="학교" .value=${M.school} @change=${(e: Event) => { M.school = (e.target as HTMLSelectElement).value; redraw(); }}>
          <option value="">전체 학교</option>${(fo ? [...new Set([...all.map(schoolOf).filter((s) => s !== "기타"), "기타"])]
            : [...new Set([...MAT_SCHOOLS, ...all.map(schoolOf).filter((s) => s !== "기타"), "기타"])]).map((s) => html`<option value=${s}>${s}</option>`)}</select>
        <span class="note">파일 ${list.length}개</span></div>
      ${M.err ? stuFail(M.err, M.again && M.kind ? () => { const k = M.kind as MatKind; M.err = ""; redraw(); void load(k); } : null) : !M.rows ? html`<div class="loading">불러오는 중…</div>`
        : list.length ? html`<ul class="stu-files">${list.map((m) => html`<li><div class="stu-fn"><b>${m.file_name}</b>
            <span class="note">${schoolOf(m)} · ${mb(m.file_size)} · ${ymd(m.created_at)}</span></div>
            <button class="btn sm" aria-label=${`${m.file_name} 보기`} @click=${() => view(m)}>보기</button></li>`)}</ul>`
        : html`<div class="empty">${all.length ? "조건에 맞는 파일이 없습니다." : "파일이 없습니다."}</div>`}
      <p class="note">[보기]를 누르면 새 창에서 열립니다(10분 동안 열리는 주소).</p>
    </div></div>`;
}

const li = (b: string, t: TemplateResult | string) => html`<li><b>${b}</b> ${t}</li>`;
export function helpPage(fo = false): TemplateResult {
  if (fo) return foHelp();
  return html`<h1 class="stu-h">학생 시스템 이용 매뉴얼</h1>
    <div class="card stu-guide"><div class="cb">
      <h3>1. 자소서 작성 및 관리</h3><ul>
        ${li("맞춤형 문항 배정:", "본인이 지원하는 학교에 맞춰 문항과 글자 수가 자동으로 설정됩니다.")}
        ${li("빠진 것 점검:", "쓰는 창 오른쪽 [빠진 것 점검]를 확인하여 감점 요인(금지어 등)이나 핵심 요점 누락을 방지하세요.")}
        ${li("학생 메모 활용:", "쓰는 창 오른쪽 위 [학생 메모]에 브레인스토밍이나 참고할 내용을 자유롭게 메모할 수 있습니다([메모 저장]).")}
        ${li("글자 수 체크:", html`쓰는 칸 아래의 글자 수는 <b>지원학교 기준(띄어쓰기 포함/제외)</b>에 맞춰 실시간으로 자동 계산됩니다.`)}
        ${li("수시 저장:", html`작성 중에는 반드시 <b>[저장]</b> 단추를 눌러 내용을 안전하게 보관하세요.`)}
        ${li("선생님이 고친 글 확인:", html`선생님이 자소서를 직접 고쳐 저장하면 쓰는 칸에 선생님이 고친 글이 보이고, <b>이전 버전</b> 목록에 <b>· 선생님 저장</b>으로 표시됩니다. 내가 전에 쓴 글도 이전 버전 목록에 그대로 남아 있어 언제든 다시 불러올 수 있습니다.`)}
        ${li("첨삭 색 표시:", html`선생님이 문장에 색(빨강·초록·파랑)과 메모를 달면 오른쪽 <b>[첨삭 메모]</b>에서 색으로 칠한 글과 전체 목록을 볼 수 있습니다. 색은 표시일 뿐 글자와 글자 수는 바뀌지 않습니다.`)}
        ${li("최종 제출 주의:", html`<b>[모든 문항을 최종본으로 제출하기]</b>를 누르면 더 이상 고칠 수 없습니다. 고치려면 담당 선생님께 다시 고치게 해 달라고 해야 합니다.`)}
      </ul>
      <h3>2. 면접 예상질문 직접 답 쓰기 (중요)</h3>
      <p>선생님이 만들어주신 예상 질문에 본인만의 답을 직접 쓰며 면접을 대비하세요.</p><ol>
        <li>위쪽의 [예상질문 연습] 메뉴로 이동합니다.</li>
        <li>[연습하기] 단추를 누릅니다.</li>
        <li>각 질문을 옮겨 다니며 편하게 답을 쓰세요. 작성 중인 글은 창을 닫기 전까지 남아 있습니다.</li>
        <li>답을 모두 쓴 뒤 [답 저장] 단추를 한 번 눌러 전체를 저장합니다.</li></ol>
      <h3>3. 입학요강 및 기출문제 열람</h3>
      <p>위쪽 [입학요강] 및 [기출문제] 메뉴를 통해 지원하시는 학교의 모집요강과 최근 3개년 기출문제 PDF를 열람하고 면접에 대비할 수 있습니다.</p>
      <h3>쓰기 좋은 기기와 주의할 것</h3>
      <p>긴 글은 PC 의 크롬(Chrome) 브라우저에서 쓰는 것이 가장 편합니다(휴대폰에서도 쓸 수 있습니다).
        공용 PC 에서는 다 쓴 뒤 브라우저를 닫아 주세요. 이 화면의 주소(링크)는 나만 쓰는 열쇠입니다. 다른 사람에게 보내지 마세요.</p>
    </div></div>`;
}

/** 작업공간 B(외고·국제고) 학생 매뉴얼: 메뉴 4개(자소서 · 과제 및 예상질문 연습 · 입학요강 · 사용안내), 기출문제 없음 */
function foHelp(): TemplateResult {
  return html`<h1 class="stu-h">학생 시스템 이용 매뉴얼</h1>
    <div class="card stu-guide"><div class="cb">
      <h3>1. 자소서 작성 및 관리</h3><ul>
        ${li("맞춤형 문항 배정:", "본인이 지원하는 학교에 맞춰 문항과 글자 수가 자동으로 설정됩니다. 지원학교가 아직 정해지지 않았으면 '지원학교 미정' 기본 문항으로 쓸 수 있습니다.")}
        ${li("글자 수 체크:", html`쓰는 칸 아래의 글자 수는 <b>지원학교 기준(띄어쓰기 포함/제외)</b>에 맞춰 실시간으로 자동 계산됩니다.`)}
        ${li("빠진 것 점검:", "쓰는 창 오른쪽 [빠진 것 점검]에서 선생님이 받은 AI 확인 결과(배제 사항·항목별 상태)를 볼 수 있습니다.")}
        ${li("수시 저장:", html`작성 중에는 반드시 <b>[저장]</b> 단추를 눌러 내용을 안전하게 보관하세요.`)}
        ${li("최종 제출 주의:", html`<b>[모든 문항을 최종본으로 제출하기]</b>를 누르면 더 이상 고칠 수 없습니다. 지원학교가 정해지기 전에는 최종 제출을 할 수 없습니다.`)}
      </ul>
      <h3>2. 과제 및 예상질문 연습 (중요)</h3><ol>
        <li>위쪽의 [과제 및 예상질문 연습] 메뉴로 이동합니다.</li>
        <li>공통과제 줄의 [연습하기]를 눌러 학년도 공통과제에 답을 쓰고 [답 저장]을 누릅니다. [인쇄]나 [PDF로 저장]으로 과제와 내 답을 한 장으로 받을 수 있습니다.</li>
        <li>생기부·자소서로 만든 질문 줄의 [연습하기]를 눌러 질문마다 답을 쓰고 [답 저장]을 한 번 눌러 전체를 저장합니다.</li></ol>
      <h3>3. 입학요강 열람</h3>
      <p>위쪽 [입학요강] 메뉴에서 지원하는 학교의 모집요강 PDF를 볼 수 있습니다.</p>
      <h3>쓰기 좋은 기기와 주의할 것</h3>
      <p>긴 글은 PC 의 크롬(Chrome) 브라우저에서 쓰는 것이 가장 편합니다(휴대폰에서도 쓸 수 있습니다).
        공용 PC 에서는 다 쓴 뒤 브라우저를 닫아 주세요. 이 화면의 주소(링크)는 나만 쓰는 열쇠입니다. 다른 사람에게 보내지 마세요.</p>
    </div></div>`;
}
