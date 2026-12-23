// HWPX 시험지 자료 모양. 글 속 수식은 $...$ (LaTeX), 밑줄은 <u>…</u> 로 적는다.

export interface HwpxBlock {
  type: "text" | "box" | "figure" | "table" | "choices" | string;
  /** text */
  text?: string;
  /** box: "<보기>" 같은 제목과 줄들 */
  title?: string;
  lines?: string[];
  /** figure: PNG 바이트(또는 base64·data URL 글자), 픽셀 크기와 dpi */
  png?: Uint8Array | string;
  w?: number;
  h?: number;
  dpi?: number;
  name?: string;
  /** table: 줄마다 칸 글 */
  rows?: unknown[];
  /** choices: 선택지 글(앞의 ①·1) 같은 표시는 떼고 다시 붙인다) */
  items?: unknown[];
  /** choices: 인쇄된 선지 기호(항목 수와 같고 모두 있으면 ①… 대신 이것을 한 번만 씀 — ㄱ·A 같은 기호) */
  labels?: unknown[];
  /** figure: 그림 선지의 기호(있으면 그림 앞 줄에) */
  label?: string;
}

export interface HwpxQuestion {
  number?: string | number;
  /** "3점" · "4.5" 처럼 숫자가 들어 있으면 오른쪽에 점수 */
  points?: string | number;
  /** 단원 · 난이도 표시(예: "다항식 · 난이도 중") — show_tags 가 false 면 숨김 */
  tag?: string;
  /** 공통 지문: 이 문항 앞에 안내 글(head)과 제목 없는 상자(lines 또는 text) */
  passage?: { head?: string; lines?: string[]; text?: string };
  /** 공통 자료 중 글이 아닌 것(그림·표·보기) — 공통 지문 뒤, 문항 번호 앞 */
  pre?: HwpxBlock[];
  blocks?: HwpxBlock[];
  /** 화면 문항 표의 형태 칸(객관식 · 서답형 · 주관식 · 서술형 …). 있으면 시험 정보 줄의 객관식 · 서답형 수를 이 값으로 센다(없으면 본문 선지 묶음으로) */
  form?: string;
}

export interface HwpxDoc {
  title?: string;
  /** 머리에 크게 쓰는 종류(기본 "시험지") */
  kind?: string;
  /** 1 또는 2 (기본 2) */
  columns?: number;
  /** "flow"(이어 쓰기, 기본) 또는 "exam1"~"exam4"(한 단에 문항 칸 N 개) */
  layout?: string;
  /** 문항 뒤 풀이 여백 줄 수 */
  gap_lines?: number;
  /** 글 속 $…$ 를 한글 수식으로 (기본 켬 — 영어 시험지처럼 $ 가 돈 표시면 끔) */
  math?: boolean;
  /** 표 왼쪽 위 머리칸이 두 줄이면 대각선으로 나눔(원본 작성기 동작 — 기본 끔: 두 줄 머리칸에 없는 대각선이 그어지지 않게) */
  table_diag?: boolean;
  /** 단원 · 난이도 표시 (기본 켬) */
  show_tags?: boolean;
  /** 반 · 이름 · 날짜 · 점수 칸 (기본 켬) */
  name_box?: boolean;
  /** 문항마다 풀이 칸 (기본 끔) */
  work?: boolean;
  date?: string;
  /** 기관 이름(서버 DB 에서 받은 값. 코드에 적지 않는다)과 그 앞의 작은 영문 표시 */
  brand?: string;
  brand_mark?: string;
  questions?: HwpxQuestion[];
  /** 있으면 맨 끝에 정답표 */
  answers?: { number?: string | number; answer?: string }[];
}

export interface HwpxCheck {
  ok: boolean;
  errors: string[];
  /** 파일 안 문항 번호 수(파란 번호 글자 수) */
  questions: number;
  /** BinData 그림 수 */
  bins: number;
  names: string[];
}
