// 온라인 진단 고정 PC 응시 화면(?diag=1, 설계 Dg8 3-3·4-3) — 입장 코드 → 본인 확인 → 시험 → 제출 → 잠금 화면 [다음 응시자].
//   이 파일이 상태·차례를 쥐고 entry·paper·done 이 그린다. 서버는 주입받은 DiagExamClient 로만 부른다(가짜 클라이언트로 화면 확인 가능).
//   부팅 연결 = boot.ts(main.ts boot 첫머리 diagModeInUrl → diagBoot), 실제 클라이언트 = client.ts.
//   선생님 로그인·위 띠·주소 이동을 쓰지 않는다. 입장 코드·이름은 주소·저장소에 남기지 않고(시작할 때까지 화면 메모리에만), 세션 열쇠만 sessionStorage 에(새로 고침 뒤 이어 보기).
//   시간: 서버가 준 남은 초로 끝 시각을 잡고 1초마다 다시 그림(공용 every). 0 이 되면 쓴 답으로 바로 제출(서버도 시간을 따로 지킴).
//   답 저장: 객관식은 고르자마자, 글 칸은 1초마다 모아서(바뀐 것이 있을 때만). 저장 실패는 위 띠에 알리고 다음 차례에 다시.
import { html, render, type TemplateResult } from "lit-html";
import { errMsg, every } from "../../../shared/ui/ui";
import { type DiagExamClient, type ExamPaper, SESSION_KEY } from "./types";
import { entryInit, type EntryState, entryView } from "./entry";
import { type PaperState, paperView } from "./paper";
import { type DoneState, doneView } from "./done";
import { playScale } from "./sound";
import "./exam.css";

export interface DiagExamOpt {
  /** 세션 열쇠 저장소(기본 sessionStorage) */ storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  /** 머리 글(로고가 없을 때). 기본 'W-HUB 온라인 진단' */ head?: string;
  /** 머리 로고 주소(있으면 글 대신 그림) */ logo?: () => string;
}
export interface DiagExamHandle { reset: () => void; stop: () => void; redraw: () => void }
type Phase = { at: "entry"; s: EntryState } | { at: "loading" } | { at: "paper"; s: PaperState } | { at: "done"; s: DoneState };

export function mountDiagExam(root: HTMLElement, client: DiagExamClient, opt: DiagExamOpt = {}): DiagExamHandle {
  const store = opt.storage ?? sessionStorage;
  let ph: Phase = { at: "entry", s: entryInit() };
  let session = "", who = "", deadline = 0, stopTimer: (() => void) | null = null;
  let dirty = false, saving = false;

  const draw = () => render(frame(), root);
  const head = () => { const u = opt.logo?.() ?? ""; return u ? html`<img class="dx-logo" src=${u} alt=${opt.head ?? "W-HUB 온라인 진단"}>` : html`<b>${opt.head ?? "W-HUB 온라인 진단"}</b>`; };
  const frame = (): TemplateResult => html`<div class="dx-wrap"><header class="dx-top">${head()}</header>
    <main class="dx-main">${ph.at === "entry" ? entryView(ph.s, entryOn) : ph.at === "paper" ? paperView(ph.s, paperOn)
      : ph.at === "done" ? doneView(ph.s, { next: reset }) : html`<p class="dx-card note" role="status">불러오는 중…</p>`}</main></div>`;
  const paperS = (): PaperState | null => (ph.at === "paper" ? ph.s : null);

  function toEntry(err = ""): void {
    stopTimer?.(); stopTimer = null; session = ""; who = ""; dirty = false;
    store.removeItem(SESSION_KEY);
    ph = { at: "entry", s: { ...entryInit(), err } };
    draw();
  }
  /** [다음 응시자]: 이 PC 의 세션을 비우고 입장 코드 화면으로 */
  function reset(): void { toEntry(); }

  const entryOn = {
    input: (v: string) => { if (ph.at === "entry") { ph.s.code = v.toUpperCase(); draw(); } },
    name: (v: string) => { if (ph.at === "entry") { ph.s.name = v; draw(); } },
    back: () => toEntry(),
    sound: () => {
      if (ph.at !== "entry" || ph.s.sound === "playing") return;
      const s = ph.s;
      s.sound = "playing"; s.soundErr = ""; draw();
      playScale((err) => { s.sound = err ? "" : "played"; s.soundErr = err ?? ""; draw(); });
    },
    heard: (v: boolean) => { if (ph.at === "entry") { ph.s.heard = v; draw(); } },
    enter: async () => {
      if (ph.at !== "entry") return;
      const s = ph.s;
      s.busy = true; s.err = ""; draw();
      try {
        const r = await client.enter(s.code.trim(), s.name.trim());
        s.last = r;
        if (r.ok) { s.examinee = r.examinee; s.step = "confirm"; s.last = null; }
      } catch (e) { s.err = errMsg(e); } finally { s.busy = false; draw(); }
    },
    start: async () => {
      if (ph.at !== "entry" || !ph.s.examinee) return;
      const s = ph.s;
      s.busy = true; s.err = ""; draw();
      try {
        const r = await client.start(s.code.trim(), s.name.trim());
        if (!r.ok) { Object.assign(s, { step: "code", last: r, examinee: null, busy: false }); draw(); return; }
        session = r.session; who = r.examinee.name; s.code = ""; s.name = "";
        store.setItem(SESSION_KEY, session);
        await open();
      } catch (e) { s.err = errMsg(e); s.busy = false; draw(); }
    },
  };

  /** 시험지 불러오기 → 시험 화면 + 시간 세기 */
  async function open(): Promise<void> {
    const p: ExamPaper = await client.load(session);
    const limited = p.remaining_sec != null;
    deadline = Date.now() + Math.max(0, p.remaining_sec ?? 0) * 1000;
    if (!who) who = p.name;
    ph = { at: "paper", s: { paper: p, idx: 0, answers: { ...p.answers }, remaining: p.remaining_sec ?? 0, limited, audio: null, audioBusy: false, confirm: false, submitting: false, saveNote: "", err: "" } };
    stopTimer?.();
    stopTimer = every(1000, tick);
    draw();
  }
  function tick(): boolean {
    const s = paperS();
    if (!s) return false;
    if (s.limited) s.remaining = Math.max(0, Math.round((deadline - Date.now()) / 1000));
    if (s.limited && s.remaining <= 0 && !s.submitting) { void submit(true); return false; }
    if (dirty && !saving) void flush();
    draw();
    return true;
  }
  async function flush(): Promise<void> {
    const s = paperS();
    if (!s || saving || !dirty) return;
    saving = true; dirty = false;
    try { await client.save(session, { ...s.answers }); s.saveNote = ""; } catch (e) {
      dirty = true; s.saveNote = `답을 저장하지 못했습니다(${errMsg(e)}). 연결을 확인해 주세요 — 답은 이 화면에 남아 있고 다시 저장합니다.`;
    } finally { saving = false; draw(); }
  }
  async function submit(auto: boolean): Promise<void> {
    const s = paperS();
    if (!s || s.submitting) return;
    s.submitting = true; s.err = ""; draw();
    try {
      await client.submit(session, { ...s.answers });
      stopTimer?.(); stopTimer = null; dirty = false;
      store.removeItem(SESSION_KEY);
      ph = { at: "done", s: { name: who, title: s.paper.title, auto } };
      draw();
    } catch (e) { s.err = `제출하지 못했습니다: ${errMsg(e)}`; s.submitting = false; s.confirm = true; draw(); }
  }

  const paperOn = {
    go: (i: number) => { const s = paperS(); if (s && i >= 0 && i < s.paper.questions.length) { s.idx = i; s.audio = null; draw(); } },
    answer: (qid: string, v: string) => {
      const s = paperS();
      if (!s || s.submitting) return;
      s.answers[qid] = v; dirty = true;
      if (s.paper.questions.find((q) => q.id === qid)?.kind === "choice") void flush();
      draw();
    },
    play: async (bid: string) => {
      const s = paperS(), b = s?.paper.bundles.find((x) => x.id === bid);
      if (!s || !b || s.audioBusy || b.played >= b.max_play) return;
      s.audioBusy = true; s.err = ""; draw();
      try {
        const r = await client.playAudio(session, bid);
        b.played = Math.max(0, b.max_play - r.left);
        s.audio = { bundle: bid, url: r.url };
      } catch (e) { s.err = errMsg(e); } finally { s.audioBusy = false; draw(); }
    },
    askSubmit: () => { const s = paperS(); if (s) { s.confirm = true; s.err = ""; draw(); } },
    cancelSubmit: () => { const s = paperS(); if (s && !s.submitting) { s.confirm = false; s.err = ""; draw(); } },
    submit: () => void submit(false),
  };

  // 처음: 이 탭에 세션이 남아 있으면(새로 고침 등) 그 시험을 이어 연다. 못 열면(제출 끝·기한 지남) 입장 화면으로
  const kept = store.getItem(SESSION_KEY);
  if (kept) {
    session = kept; ph = { at: "loading" }; draw();
    open().catch((e) => toEntry(`이어서 열지 못했습니다: ${errMsg(e)}`));
  } else draw();
  return { reset, stop: () => { stopTimer?.(); stopTimer = null; }, redraw: () => draw() };
}
