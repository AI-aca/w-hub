// 입시 — 작업공간 전체가 같이 쓰는 설정·자료(진단 기준·AI 지시문·자소서 문항·문자 안내·합격 사례·입학요강·공통과제·공통면접질문)를
//   바꿀 수 있는가. 센터 제한 없는 권한(원장님·모든 센터 관리)만 — 서버 lib/admission_scope.ts admWideOnly 와 같은 규칙(분석 ai_cfgview wideOf 와 같은 방식).
//   센터 제한 관리는 보기만: 편집 칸은 막고 저장·올리기·삭제 단추는 숨긴 뒤 아래 안내 한 줄을 보인다. 전체 권한 화면은 그대로.
import { html, type TemplateResult } from "lit-html";
import { accessOf, type App, can } from "../../shell/app";
import { josa } from "../../shared/core/josa";

/** 센터 제한 없는 입시 권한인가(권한이 없으면 false 가 아니라 화면마다 따로 막는다 — 여기서는 center_ids 만 본다) */
export const admWide = (app: App): boolean => !accessOf(app, "admission")?.center_ids;

/** 지원학교 고르기 목록에 학교를 더하는 길. 목록은 자소서 설정의 학교별 문항에서 온다(서버 areas/admission/students.ts schools) — 관리 › 센터·학교·선생님의 학교(학생이 다니는 학교)와 다르다.
 *  더할 수 있는 사람 = 전체 센터를 맡은 입시 관리(서버 admEssaySchoolSave). go = 자소서 설정으로 가는 링크나 글 */
export const targetAdd = (app: App, go: TemplateResult | string): TemplateResult => can(app, "admission", "admin") && admWide(app)
  ? html`${go}에서 추가합니다` : html`${go}에서 원장님이나 전체 센터를 맡은 입시 관리 권한이 있는 분이 추가합니다`;

/** 센터 제한 관리에게 보이는 '보기만' 안내 */
export const wideNote = (what: string): TemplateResult =>
  html`<div class="note" role="note" style="margin:8px 0">${josa(what, "은")} 전체 센터가 같이 씁니다. 바꾸려면 원장님이나 전체 센터를 맡은 관리 권한이 필요합니다(보기만).</div>`;
