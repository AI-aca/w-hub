// 입시 › 사용 안내 — 작업공간 B(외고·국제고). 7단계 PR 7-B. 화면 이름·단추 이름은 이 영역 화면과 같게(학생 현황 · 모의면접 일정 · 입학요강 · 입시 설정).
//   400점 진단·일괄 업로드·합격 사례·기출문제는 작업공간 B 에 없어 안내하지 않는다(54번 E-1·E-12).
import { html, nothing, type TemplateResult } from "lit-html";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";

type Item = TemplateResult | string;
const sec = (t: string, items: Item[]) => html`<div class="card" style="margin-bottom:12px"><div class="cb">
  <h2 style="font-size:14px;margin:0 0 8px">${t}</h2>
  <ul style="margin:0;padding-left:20px;line-height:1.85">${items.map((x) => html`<li style="margin:3px 0">${x}</li>`)}</ul></div></div>`;

export function foGuideMain(app: App): TemplateResult {
  const editor = can(app, "admission", "editor"), admin = can(app, "admission", "admin");
  return html`${head({ title: "사용 안내", chips: html`<span class="chip">외고·국제고 입시</span>` })}<div class="content">
    ${sec("1. 학생 현황", [
      html`<b>대상:</b> 학생 › 학생 한 명 › 구분에서 '외고·국제고' 입시 관리로 등록한 학생만 나옵니다. 지난 학년도 학생은 조건 줄의 '끝낸(지난 학년도) 학생도 보기'로 봅니다.`,
      html`<b>조건 줄:</b> 입시 학년도 · 지원학교(미정 포함) · 학생 검색 · 학급(A반·B반·C반·학급 미정)으로 좁힙니다. 목록 위 한 줄에 반별 인원이 나옵니다.`,
      html`<b>표 보기:</b> [생기부] 160점 점수와 동점자 순서 · [합격·링크] 서류 전형·최종 합격 결과와 학생 링크·문자 · [자소서] 상태와 글자 수 · [과제·면접] 공통과제 답과 면접 예상질문.`,
      html`<b>지원학교 미지정:</b> 빨간 '미지정' 학생은 자소서를 쓰고 저장할 수 있지만 최종 제출·AI 도움받기·AI 체크리스트·자소서 기반 예상질문은 지원학교를 정한 뒤에 됩니다.`])}
    ${sec("2. 생기부 점수(160점)", [
      html`3학년 1학기까지의 영어 4학기 성취도(A 40 · B 36 · C 32 · D 28 · E 24)에서 출결 감점(미인정 결석 1일 0.4점, 지각·조퇴·결과 3회 = 결석 1일, 최대 4점)을 뺍니다.`,
      html`괄호 안은 동점자 순서(3학년 2학기 국어·사회 → 3학년 1학기 → 2학년 2학기 → 2학년 1학기)이고, 기록이 없으면 '미정'입니다. 🚨는 영어 또는 국어·사회에 B 이하가 있다는 뜻입니다.`,
      html`학생 한 명 › [생기부 채점]에서 점수 근거 카드 4장을 봅니다. 관리 권한은 점수·배점과 채점 입력까지, 그 밖은 근거 문장만 봅니다.`])}
    ${sec("3. 자소서·예상질문·공통과제", [
      html`자소서 편집·첨삭·선생님 잠금·최종 제출 반려는 영재학교·과학고와 같습니다. 외고·국제고 학교 문항은 띄어쓰기를 빼고 셉니다(학교별 설정).`,
      html`학생 한 명 › 면접 탭 위 '공통과제 답'에서 학생이 쓴 공통과제 답을 읽습니다. 학생 답에 첨삭(색·메모)을 달 수 있습니다.`,
      ...(editor ? [html`머리의 [공통면접질문]에서 학교마다 학생이 받는 공통면접질문을 봅니다.`] : [])])}
    ${editor ? sec("4. 모의면접 일정", [
      html`[+ 날짜 추가]로 날짜·시작·끝·칸 길이(20분/30분)·휴식 칸·면접관을 정하고, 칸마다 학생을 고르면 바로 저장됩니다. 1차·2차는 자동입니다.`,
      html`같은 시각 두 번, 1차·2차가 두 번 이상, 2차가 1차보다 먼저, 실제 면접일 당일이거나 뒤인 경우는 '확인 필요'와 노란 테두리로 알려 줍니다.`]) : nothing}
    ${admin ? sec("5. 입시 설정(관리)", [
      html`[기본 설정]: AI 지시문 · 학교별 자소서 문항 및 글자수 · 문자 머리말과 추가 안내 · 엑셀로 내보내기(백업).`,
      html`[공통과제]: 학년도마다 공통과제를 정합니다. [공통면접질문]: 학년도 × 학교(전체 공통 포함) 질문을 정하고, 학교마다 '전체' 공통 질문을 뺄 수 있습니다.`]) : nothing}
  </div>`;
}
