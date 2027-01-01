// 관리 › 변경 기록의 '내용'을 누구나 읽는 말로 보인다(화면 고치기 1차 F5). 기록(DB core.audit_log.detail)은 그대로 두고 보여 주는 말만 바꾼다.
// - 칸 이름 → 한국어(KEY). 표에 없는 칸도 숨기지 않되 영어 이름은 내보내지 않고 '기타 항목'(마우스를 올리면 원래 이름)으로 보인다(미리 훑기 ⑨).
// - 예/아니요(true/false) · 없음(null) · 긴 내부 번호(UUID)는 '내부 번호'로 줄이고 마우스를 올리면 전체가 보인다.
// - 센터 번호는 센터 이름으로, 권한 줄(weiz/students:열람@소라)은 '작업공간 A 학생: 열람(소라)'로.
// 칸 이름 목록은 서버 log(…) 호출(supabase/functions/api/**)의 detail 최상위 키를 모두 훑어 채웠다(2026-12-11). 새 칸이 생기면 여기에 한 줄 더한다.
import { html, render, type TemplateResult } from "lit-html";
import { KIND_LABEL } from "../../shared/core/paper_calc";
import { areaKo } from "../../shared/core/menu";
import type { MeResp } from "../../shared/core/types";

const KEY: Record<string, string> = {
  email: "이메일", name: "이름", status: "상태", owner: "원장", memberships: "권한", active: "사용", level: "학교급",
  center_id: "센터", center: "센터", key: "시험", n: "문항 수", force: "다른 분 저장을 덮어씀", kind: "종류", subject: "과목", subject_id: "과목 번호",
  chars: "글자 수", items: "항목 수", term_id: "학기 번호", term: "학기 번호", category: "분류", no: "주차", label: "주차 이름", week_id: "진도 주차 번호",
  class_id: "반 번호", id: "번호", on_date: "날짜", course_id: "과정 번호", count: "개수", student_id: "학생", result: "결과", to: "바꾼 뒤",
  what: "한 일", course: "과정", paper_id: "기출 시험 번호", remove: "삭제", ids: "순서(번호)", slot_id: "시간표 칸 번호", session_id: "수업 회차 번호", week_label: "주차 이름", school_year: "학년도",
  copy_from: "복사해 온 시험 번호", link: "연결한 수업 회차 번호", title: "제목", linked_session: "연결돼 있던 수업 회차 번호", new_exam: "새 시험",
  file: "파일", subj: "과목", rows: "줄 수", keep: "보존용 기록", new_takers: "새 응시 줄", cells: "칸 수", added: "넣은 학생 수",
  attempt_id: "응시 번호", scores: "점수 칸 수", log_id: "되돌린 기록 번호", delete: "삭제", changes: "바뀐 내용", field: "항목",
  max_score: "만점", weights: "반영 비율", alert: "경보", k: "리포트 번호", reset: "총평 삭제", grp: "그룹", value: "값", sheets: "시트",
  exams: "시험 수", questions: "문항 수", short: "줄인 이름",
  track_id: "입시 등록 번호", school: "학교", created: "새로 만듦", cutoffs: "구간 수", diagnosis_id: "진단 번호", dropped: "빠진 문장 수",
  existing: "이미 있던 학생", failed: "실패", feedback: "첨삭 항목", file_id: "파일 번호", found: "찾은 문장 수", links_closed: "닫은 링크 수",
  mb: "크기(MB)", mode: "보기", no_name: "이름 없음", note_chars: "메모 글자 수", outcome: "결과", part: "고른 부분", plain_dropped: "일반 문장 빠짐",
  question: "문항", record_file_id: "생기부 파일 번호", same: "같은 학생", saved: "저장", school_found: "학교 찾음", size: "크기", skipped: "건너뜀",
  sms: "문자", stage: "반영 학기", target: "대상", version: "버전", memo: "메모",
  // 2026-12-26 서버 log(…) 호출을 다시 훑어 빠진 것(찾기 시험 넷째 A47)
  ws: "작업공간", shared: "함께 쓰는 사례", missing: "없는 것", total: "합계", basis: "기준", day_date: "날짜", day: "날짜", month: "달", slots: "칸 수", day_id: "모의면접 날짜 번호",
  essay_status: "자소서 상태", gifted_essay_status: "영재학교 자소서 상태", head_chars: "앞 글 글자 수", run_id: "분석 번호", school_id: "학교 번호", files: "파일 수", pages: "쪽 수",
  dup: "같은 시험이 이미 있음", pdf_direct: "PDF 그대로 보냄", sheet: "시트", mismatch: "다른 것", subjects: "과목", set: "정한 값", restore: "되돌림", blocked: "막힌 칸 수",
  bundles: "묶음 수", add: "더한 수", grade: "학년", fields: "바뀐 칸", records: "기록 수", trash: "휴지통", slot_ko: "자리", mime: "파일 종류", bytes: "크기(바이트)", w: "가로", h: "세로",
  from_term: "앞 학기 번호", made: "만든 수", moved: "옮긴 수", paused: "휴회 수", line: "줄", renamed: "이름 바꿈", existed: "이미 있던 수", filled: "채운 수", weeks: "주차 수",
  pre_id: "가등록 번호", batch: "묶음 번호", section: "영역", only: "고른 것만", dir: "방향", adm_work: "입시 구분", left_classes: "빠진 반", assessment: "시험 번호", assessment_id: "시험 번호",
  mock_id: "시험 번호", was: "바꾸기 전", review_on: "복습 날짜", review_was: "바꾸기 전 복습 날짜", cutlines: "커트라인", skips: "뺀 학생", skip: "뺌", reason: "까닭", student: "학생", via: "바꾼 곳",
  queue: "확인 번호", queues: "확인 번호", source: "자료", with_queue: "함께 확인한 번호", to2: "바꾼 뒤(둘째)", archived: "명단에서 뺌", kept: "그대로 둔 수", row_ids: "줄 번호", slot: "자리",
};
/** 'field' · 'fields'(고친 칸)의 값 = 칸의 영어 이름 → 화면의 칸 이름. 여기 없으면 위 KEY, 거기도 없으면 '기타 항목' */
const FIELD: Record<string, string> = {
  homeroom_staff_id: "반 담임", staff_id: "담당 선생님", sort: "차례", starts_on: "시작 날짜", ends_on: "끝 날짜", emoji: "이모지", cap: "정원", rank_grp: "같이 석차 낼 반", active: "목록에 보이기", category: "과목 구분",
  goal: "목표", content: "내용", diff: "정규 수업과 다른 점", summary: "학부모 안내장에 나갈 한 줄", sent_on: "보낸 날", academy: "학원에서 할 일", home: "가정에서 할 일",
  type: "구분", student_name: "학생", student_id: "명부 학생", school_name: "학교", class_name: "학급", amount: "금액", method: "구분", pre_closed: "오지 않음", regular: "정규", special: "특강", separate: "별도",
  diag_fee: "진단비 기본 금액", expense_methods: "비용 구분 목록", type_help: "유형 안내 글", proper_nouns: "고유 명사", sub_types: "세부 유형",
};
/** 같은 칸 이름이 영역마다 뜻이 다른 것 */
const KEY_BY_AREA: Record<string, Record<string, string>> = {
  scores_weekly: { round: "회차" }, scores_mock: { round: "차수", items: "문항 수" }, bank: { paper_id: "시험지 번호" }, scores_diag: { paper_id: "시험지 번호" },
};
const KEY_ANY: Record<string, string> = { round: "차수", changed: "바뀐 칸 수" };
/** 같은 칸 이름이 동작마다 뜻이 다른 것(동작 이름 = 기록의 '무엇을') */
const KEY_BY_ACTION: Record<string, Record<string, string>> = {
  "영역 닫기": { ready: "상태" }, "영역 열기": { ready: "상태" }, "학교 저장": { was: "바꾸기 전 이름", students: "함께 바꾼 학생 수" },
  "문항 분석 선택 목록 저장": { n: "항목 수" }, "AI 지시문 저장": { key: "지시문" }, "AI 지시문 되돌리기": { key: "지시문", from: "되돌리기 전 버전" }, "진도 주차 삭제": { no: "주차 번호" }, "모의고사 응시자 넣기": { added: "넣은 학생 수" },
  "공통면접질문 저장": { school_year: "학년도", school: "학교", count: "질문 수", exclude_common: "전체 공통 빼기", removed: "삭제한 질문" },
  "학생 리포트 만들기": { no: "리포트 번호", from: "시작", to: "끝", mocks: "넣은 시험 수", mocks_only: "모의고사만", target: "누구 것", students: "학생 수", merged: "합친 리포트 번호", hidden: "글 하나가 안 보이게 된 학생 수" }, "학생 리포트 범위 고치기": { no: "리포트 번호", from: "시작", to: "끝", mocks: "넣은 시험 수", mocks_only: "모의고사만", target: "누구 것", students: "학생 수", merged: "합친 리포트 번호" },
  "학생 리포트 되살림": { no: "리포트 번호" }, "학생 리포트 정말 삭제": { no: "리포트 번호", edited: "고친 글이 있던 학생 수", texts: "삭제한 총평 수", plans: "삭제한 실행 계획 수" },
  "학생 리포트 삭제": { no: "리포트 번호", edited: "고친 글이 있던 학생 수", texts: "삭제한 총평 수", plans: "삭제한 실행 계획 수" },
  "특이사항 고침": { uncheck: "확인을 풀었음" },
  "리포트에 넣는 모의고사 저장": { from: "바꾸기 전 리포트", periods: "새 리포트", no: "리포트 번호", n: "넣은 시험 수" },
};
/** 값 이름(영어 코드 → 한국어) */
const VAL: Record<string, string> = {
  math: "수학", sci: "과학", both: "두 과목", hidden: "숨김(쓰인 곳이 있어 삭제하지 않음)", deleted: "삭제",
  course: "과정", term: "학기", subject: "과목", class: "반", holiday: "휴강",
  att: "출결", book: "교재 미지참", beh: "태도 지적", nt: "노트 미흡", hw: "과제", act: "발표", test: "테스트", mock: "실전특강 평가 원점수",
  hope1: "1지망", hope2: "2지망", note: "비고",
  ...(KIND_LABEL as Record<string, string>),
};
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i; // 글자 안 어디에 있어도(예: 경보 열쇠 '<학생>_1_2')

/** 학생 · 선생님 번호 → 이름(서버 logList 의 names). 옛 서버면 비어 있어 전처럼 '내부 번호' */
export type LogNames = Record<string, string>;
type Ctx = { me: MeResp; area: string | null; action: string; names: LogNames };
/** 칸 이름. 표에 없으면 영어 이름 대신 '기타 항목'(원래 이름은 마우스를 올리면) */
const keyName = (k: string, c: Ctx): string | TemplateResult => KEY_BY_ACTION[c.action]?.[k] ?? KEY_BY_AREA[c.area ?? ""]?.[k] ?? KEY[k] ?? KEY_ANY[k]
  ?? (/[A-Za-z]/.test(k) ? html`<span title=${k} style="text-decoration:underline dotted">기타 항목</span>` : k);

/** 권한 한 줄 'weiz/students:열람@소라+다래' → '작업공간 A 학생: 열람(소라·다래)' */
function membership(s: string, c: Ctx): TemplateResult | string {
  const m = s.match(/^([^/]+)\/([^:]+):([^@]*)(?:@(.*))?$/);
  if (!m) return s;
  const ws = c.me.workspaces.find((w) => w.id === m[1])?.name ?? m[1];
  const area = areaKo(m[2], c.me.areas.find((a) => a.workspace_id === m[1] && a.area === m[2])?.name);
  // 영역 이름('성적·실전특강')은 표 칸에서 '·' 뒤로 꺾이지 않게 한 줄로(화면_기준 4-3). 글자는 그대로.
  return html`${ws} <span class="nw">${area}:</span> ${m[3]}${m[4] ? `(${m[4].split("+").join("·")})` : ""}`;
}

/** 값 하나를 읽는 말로. 긴 내부 번호는 줄이고 전체는 마우스를 올리면 보인다. */
function val(v: unknown, k: string, c: Ctx): TemplateResult | string {
  if (v === "" && k === "center") return "전체 센터"; // 모의 가져오기: 센터를 고르지 않음 = 전체
  if (v === null || v === undefined || v === "") return "없음";
  if (k === "ready" && typeof v === "boolean") return v ? "켜짐" : "꺼짐"; // 영역 열기 · 닫기
  if (v === true) return "예";
  if (v === false) return "아니요";
  if (typeof v === "string") {
    const id = v.match(UUID)?.[0].toLowerCase();
    if (id && c.names[id]) return html`<span title=${v}>${c.names[id]}</span>`;
    if (id) return html`<span title=${v} style="text-decoration:underline dotted">내부 번호</span>`;
    if (k === "memberships") return membership(v, c);
    if (k === "field" || k === "fields") return FIELD[v] ?? VAL[v] ?? (/^[a-z_]+$/.test(v) ? keyName(v, c) : v);
    if (v === "생기부 분석만") return "생기부 진단만"; // 학생 구분의 옛 이름(기록에는 이 값으로 남는다)
    return VAL[v] ?? v;
  }
  if (typeof v === "number") {
    if (k === "center_id") return c.me.centers.find((x) => x.id === v)?.name ?? String(v);
    return String(v);
  }
  if (Array.isArray(v)) {
    // 바뀐 내용 [이전, 이후]
    if (v.length === 2 && k === "") return html`${val(v[0], "", c)} → ${val(v[1], "", c)}`;
    return v.length ? html`${v.map((x, i) => html`${i ? ", " : ""}${val(x, k, c)}`)}` : "없음";
  }
  if (typeof v === "object") {
    const ent = Object.entries(v as Record<string, unknown>);
    if (!ent.length) return "없음";
    // changes = { 칸 이름: [이전, 이후] } (학생 변경·구분 변경)
    if (k === "changes") return html`${ent.map(([kk, x], i) => html`${i ? " · " : ""}${/[A-Za-z]/.test(kk) ? keyName(kk, c) : kk} ${Array.isArray(x) ? val(x, "", c) : val(x, kk, c)}`)}`;
    return html`${ent.map(([kk, x], i) => html`${i ? " · " : ""}${VAL[kk] ?? keyName(kk, c)} ${val(x, kk, c)}`)}`;
  }
  return String(v);
}

/** logDetail 안에서 따로 붙이는 이름(표 밖) → 기록 원문 */
const SPECIAL: [string, string][] = [
  ["과목 번호", `"subject":`], ["바뀐 과목", `"changed":`], ["바꾸기 전", `"from":`], ["등록한 곳", `"from":`], ["전체 센터", `"center": ""`],
  ["열림", `"ready": true`], ["닫힘", `"ready": false`],
];
/** 검색: 화면에 보이는 한국어(칸 이름·값·센터 이름)로 찾을 때 서버(기록 원문 검색)에 함께 물을 원래 이름들.
 *  예: '문항 수' → `"n":`·`"questions":`·`"items":`, '수학' → `"math"`, '소라' → `"center_id": 3`. 원문 그대로의 검색어는 늘 맨 앞. */
export function logSearchTerms(q: string, me: MeResp): string[] {
  const s = q.trim();
  if (!s) return [];
  const out = new Set<string>([s]);
  for (const [f, ko] of Object.entries(FIELD)) if (ko.includes(s)) out.add(`"${f}"`);
  const keyTables = [KEY, KEY_ANY, ...Object.values(KEY_BY_AREA), ...Object.values(KEY_BY_ACTION)];
  for (const t of keyTables) for (const [k, ko] of Object.entries(t)) if (ko.includes(s)) out.add(`"${k}":`);
  for (const [v, ko] of Object.entries(VAL)) if (ko.includes(s)) { out.add(`"${v}"`); out.add(`"${v}":`); }
  for (const [ko, raw] of SPECIAL) if (ko.includes(s)) out.add(raw);
  for (const c of me.centers) if (c.name.includes(s)) out.add(`"center_id": ${c.id}`);
  for (const w of me.workspaces) if (w.name.includes(s)) out.add(`${w.id}/`); // 권한 줄 'weiz/students:…'
  for (const a of me.areas) if (a.name.includes(s)) out.add(`${a.workspace_id}/${a.area}:`);
  return [...out].slice(0, 12); // 서버 logList terms 는 12개까지(너무 짧은 검색어 '수' 같은 것). 원래 검색어는 q 로, 나머지는 terms 로 한 번에 보낸다(SV3)
}

/** 변경 기록 한 줄의 '내용'을 글자로(검색 대조용) — 화면에 그리는 것과 같은 말 */
export function logDetailText(detail: Record<string, unknown>, area: string | null, action: string, me: MeResp, names: LogNames = {}): string {
  const el = document.createElement("div");
  render(logDetail(detail, area, action, me, names), el);
  return el.textContent ?? "";
}

/** 변경 기록 한 줄의 '내용' */
export function logDetail(detail: Record<string, unknown>, area: string | null, action: string, me: MeResp, names: LogNames = {}): TemplateResult {
  const c: Ctx = { me, area, action, names };
  // '반 이름 바꿈'의 from 은 바꾸기 전 이름, '학생 등록'의 from 은 등록한 곳
  const name = (k: string, v: unknown) => KEY_BY_ACTION[action]?.[k] ?? (k === "id" && typeof v === "string" && names[v] ? "대상" : k === "subject" && typeof v === "number" ? "과목 번호" : k === "changed" && Array.isArray(v) ? "바뀐 과목" : k === "from" ? (v && typeof v === "object" ? "바꾸기 전" : "등록한 곳") : keyName(k, c));
  return html`${Object.entries(detail ?? {}).map(([k, v], i) => html`${i ? html`<br>` : ""}<span>${name(k, v)}: ${val(v, k, c)}</span>`)}`;
}
