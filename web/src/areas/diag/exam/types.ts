// 온라인 진단 고정 PC 응시 화면(?diag=1, 설계 Dg8 3-3·4-3) — 서버와 주고받는 모양과 주입 인터페이스(DiagExamClient).
//   화면(entry·paper·done·exam)은 서버를 직접 부르지 않고 이 인터페이스만 부른다. 실제 구현 = client.ts(응시 동작 6개 diagEnter·diagStart·diagLoad·
//   diagSave·diagAudioPlay·diagSubmit), 시험용 = 가짜 클라이언트(fakeDiagClient).
//   응답에는 정답·모범답안·점수가 없다(서버가 주지 않음 — 화면도 그런 칸을 두지 않는다). 남은 시간·듣기 횟수는 서버 값이 기준.

/** 문항 꼴: 객관식(보기 고르기) · 주관식(짧은 답) · 서술형(긴 글) */
export type QKind = "choice" | "short" | "essay";
export interface ExamQuestion {
  id: string; no: string; kind: QKind; section: string; title: string; passage: string;
  /** 문항 그림 주소(없으면 빈 값) */ image: string;
  /** 객관식 보기(주관식·서술형은 빈 배열) */ choices: string[];
  /** 보기 번호 모양: number = ①②③ · alpha = A B C */ label: "number" | "alpha";
  /** 객관식에서 여러 개를 고르는 문항(답 글자 = "1,3") */ multi: boolean;
  /** 고를 보기 수(복수정답이면 정답 수, 아니면 1 — 원본 '(정답 N개)') */ pick: number;
  /** 묶음(지문·듣기를 함께 보는 문항들) — 없으면 빈 값 */ bundle_id: string;
}
export interface ExamBundle {
  id: string; title: string; body: string; image: string;
  /** 듣기 소리가 있는지 · 들을 수 있는 횟수(서버 기준) · 이미 들은 횟수 */ audio: boolean; max_play: number; played: number;
}
export interface ExamPaper {
  title: string; time_limit_min: number;
  /** 남은 초(서버가 시작 시각으로 셈 — 다시 열어도 이어짐). null = 시간 제한 없음 */ remaining_sec: number | null;
  /** 응시자 이름(이어 열 때 끝 화면 인사용) */ name: string;
  questions: ExamQuestion[]; bundles: ExamBundle[];
  /** 지금까지 저장된 답(문항 id → 답 글). 객관식은 고른 보기 번호(1부터) 글자 */ answers: Record<string, string>;
  /** 듣기 미리 받기 주소(묶음 id → 주소, 남은 횟수가 있는 것만). 횟수는 [듣기] 때 서버가 센다 */ audio_urls: Record<string, string>;
}
/** 입장 코드가 맞을 때 보여 주는 응시자 확인 정보 */
/** has_audio = 이 시험지에 듣기 소리가 있음(있으면 시작 전에 소리 확인) */
/** resumed = 이어하기 코드로 들어옴(앞서 쓴 답이 있고 시간은 처음 시작한 때부터 흐름) */
export interface Examinee { name: string; grade: string; paper_title: string; time_limit_min: number; has_audio: boolean; resumed?: boolean }
/** 입장이 안 될 때: 틀림(wrong)은 남은 횟수(left), 막힘(locked)은 5번 틀려 막힘(코드 폐기 또는 이 자리 잠시 막힘) 또는 선생님이 못 쓰게 한 코드, used 는 이미 시작·제출, expired 는 기한 지남 */
export type EnterFail = { ok: false; reason: "wrong" | "locked" | "used" | "expired" };
/** 입장 결과(코드 + 이름 확인) */
export type EnterResult = { ok: true; examinee: Examinee } | EnterFail;
/** 시작 결과: 세션 열쇠는 이때 한 번만 받는다 */
export type StartResult = { ok: true; session: string; examinee: Examinee } | EnterFail;

/** 응시 화면이 부르는 서버 동작(주입). 실패는 Error(쉬운 말 메시지)로 던진다 */
export interface DiagExamClient {
  /** key = 이 탭의 열쇠. [시험 시작]의 답을 잃고 다시 보내면 서버가 앞서 시작한 그 응시로 이어 준다(다른 기기는 열쇠가 달라 막힘) */
  enter(code: string, name: string, key: string): Promise<EnterResult>;
  start(code: string, name: string, key: string): Promise<StartResult>;
  load(session: string): Promise<ExamPaper>;
  save(session: string, answers: Record<string, string>, quit?: boolean): Promise<void>;
  /** heard = 이 화면이 소리를 받은 횟수(답을 잃은 누름은 서버가 횟수를 더 쓰지 않고 다시 준다) */
  playAudio(session: string, bundleId: string, heard: number): Promise<{ url: string; left: number }>;
  /** late = 시간이 끝난 뒤에 닿아 서버가 받지 않은 답의 문항 id(보통은 빈 목록) · again = 앞서 이미 제출된 시험이라 이번 답은 쓰지 않음(옛 서버는 알리지 않음 → false) */
  submit(session: string, answers: Record<string, string>): Promise<{ late: string[]; again: boolean }>;
}

/** 코드 대입 막기: 이 횟수만큼 틀리면 서버가 막는다(코드는 맞고 이름이 틀리면 그 코드 폐기 · 없는 코드면 이 자리 15분 막힘, 설계 4-3) */
export const MAX_TRIES = 5;
/** 새로 고침·잠깐 꺼짐 뒤 이어 보기용 세션 열쇠(sessionStorage — 탭을 닫거나 [다음 응시자]면 사라짐). 입장 코드는 저장하지 않는다 */
export const SESSION_KEY = "whub_diag_session";
/** 이 탭의 열쇠(아무 글자나 — 이름 · 코드와 상관없음). [시험 시작]의 답을 잃고 새로 고쳐도 같은 코드로 이어 들어가게 [다음 응시자] · [그만두기]까지 둔다 */
export const START_KEY = "whub_diag_tab";
/** 아직 서버에 못 보낸 답(인터넷이 끊긴 동안 쓴 답 — 새로 고침해도 남게). { session, answers }. 저장되면·제출·[다음 응시자]면 지운다 */
export const ANSWERS_KEY = "whub_diag_answers";

/** 시간이 끝난 뒤에 닿아 서버가 받지 않은 답(이 탭에만, 응시자마다 한 줄 [{ name, title, answers: { 문항 번호: 답 } }]). 제출 · [다음 응시자] 때 지우지 않는다 — 탭을 닫으면 사라짐 */
export const LATE_KEY = "whub_diag_late";

/** 시험용 가짜 클라이언트: 코드 'ABCD2345' + 이름 '가상학생' 만 맞음, 5번 틀리면 막힘. 가상 시험지(묶음 하나·듣기 2회, 객관식 둘·주관식·서술형) */
export function fakeDiagClient(o: { code?: string; remaining_sec?: number } = {}): DiagExamClient & { calls: string[]; saved: Record<string, string>; submitted: boolean } {
  const code = o.code ?? "ABCD2345", who = "가상학생";
  let left = MAX_TRIES, played = 0, submitted = false;
  const saved: Record<string, string> = {}, calls: string[] = [];
  const paper = (): ExamPaper => ({
    title: "가상 영어 진단 A", time_limit_min: 50, remaining_sec: o.remaining_sec ?? 50 * 60, name: who,
    bundles: [{ id: "b1", title: "듣기 1", body: "가상 대화를 듣고 물음에 답하세요.", image: "", audio: true, max_play: 2, played }],
    questions: [
      { id: "q1", no: "1", kind: "choice", section: "Listening", title: "가상 대화의 장소로 알맞은 것은?", passage: "", image: "", choices: ["도서관", "가게", "학교", "공원"], label: "number", multi: false, pick: 1, bundle_id: "b1" },
      { id: "q2", no: "2", kind: "choice", section: "Reading", title: "Choose all words that fit.", passage: "The cat sat on the ___.", image: "", choices: ["mat", "rug", "sky"], label: "alpha", multi: true, pick: 2, bundle_id: "" },
      { id: "q3", no: "3", kind: "short", section: "Vocabulary", title: "'사과'를 영어로 쓰세요.", passage: "", image: "", choices: [], label: "number", multi: false, pick: 1, bundle_id: "" },
      { id: "q4", no: "4", kind: "essay", section: "Writing", title: "주말에 한 일을 세 문장으로 쓰세요.", passage: "", image: "", choices: [], label: "number", multi: false, pick: 1, bundle_id: "" },
    ],
    answers: { ...saved }, audio_urls: {},
  });
  const examinee = { name: who, grade: "중2", paper_title: "가상 영어 진단 A", time_limit_min: 50, has_audio: true };
  const check = (c: string, n: string): EnterResult => {
    if (left <= 0) return { ok: false, reason: "locked" };
    if (c.trim().toUpperCase() !== code || n.replace(/\s+/g, "") !== who) { left--; return { ok: false, reason: left <= 0 ? "locked" : "wrong" }; }
    if (submitted) return { ok: false, reason: "used" };
    return { ok: true, examinee };
  };
  return {
    calls, saved, get submitted() { return submitted; },
    enter: (c, n) => { calls.push("enter"); return Promise.resolve(check(c, n)); },
    start: (c, n) => {
      calls.push("start");
      const r = check(c, n);
      return Promise.resolve(r.ok ? { ok: true as const, session: "fake-session", examinee: r.examinee } : r);
    },
    load: () => { calls.push("load"); return Promise.resolve(paper()); },
    save: (_s, a) => { calls.push("save"); Object.assign(saved, a); return Promise.resolve(); },
    playAudio: () => {
      calls.push("audio");
      if (played >= 2) return Promise.reject(new Error("듣기 횟수를 다 썼습니다."));
      played++;
      return Promise.resolve({ url: "", left: 2 - played });
    },
    submit: (_s, a) => { calls.push("submit"); Object.assign(saved, a); submitted = true; return Promise.resolve({ late: [], again: false }); },
  };
}
