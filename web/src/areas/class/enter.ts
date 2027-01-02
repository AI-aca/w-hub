// 실전특강 화면에 다시 들어올 때(다른 메뉴에 다녀옴 · 실전특강 안에서 다른 화면으로 옮김) 받아 둔 공용 자료를 뒤에서 새로 받는다(걷기 01-02):
//   과정 · 학기 · 반(classMeta) · 학기 자료(classTerm — 시간표 · 진도 · 일정) · 학생 명단(rosterList).
//   전에는 학기를 바꾸거나 새로 고칠 때까지 그사이 다른 분이 바꾼 것이 보이지 않았다.
// 받는 동안 보이던 것은 그대로 두고, 정말 달라졌을 때만 갈아 끼운다 — 갈아 끼우면 딸린 자료(관리 대상 수 · 주간 기록 목록)도 다시 받기 때문. 못 받으면 보이던 것을 두고 한 번 알린다.
// 치던 글 · 고른 칸은 그 화면의 보관 글(drafts)과 '쓰기 시작할 때 본 값'이 지킨다.
import { api } from "../../shared/core/api";
import { errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { loadRoster, type Meta, metaDirty, metaOf, planEdit, S, setMeta, setTerm, type TermData, termDirty, termOf } from "./state";

const SEEN = newSeen();
let due = false, no = 0;
/** 명단을 쓰는 화면. 그 밖의 화면은 받지 않는다 */
const ROSTER = new Set(["roster", "overview", "syllabus", "letter", "incidents", "requests", "reportsend"]);

/** 그릴 때마다 맨 먼저 부른다. 처음(아직 받은 것이 없음)은 그 화면의 받기가 한다 */
export function seenClass(parts: string[]): void {
  const was = SEEN.kind, kind = parts[1] === "roster" ? `roster/${parts[2] ?? ""}` : parts[1] ?? "";
  // 화면이 모자란 주소(#/…/class)로 들어와 온전한 주소로 바꿔 적은 것은 옮긴 것이 아니다
  if (cameBack(SEEN, kind) && (was || !kind)) due = true;
  if (!S.meta) due = false;
}
/** 볼 학기를 정한 뒤 부른다: 다시 들어왔으면 한 번만 새로 받는다 */
export function refreshClass(app: App, screen: string): void {
  if (!due) return;
  due = false;
  const my = ++no, had = !!S.roster && S.rosterCourse === S.courseId;
  const jobs = [freshMeta(app, my), freshTerm(app, my), had && ROSTER.has(screen) ? freshRoster(app) : Promise.resolve("")];
  void Promise.all(jobs).then((L) => { const why = L.find(Boolean); if (why && my === no) toast(why, "bad"); });
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** 셋 다 못 받은 까닭을 돌려준다(받았으면 빈 글). 받는 사이 이 창에서 저장한 것이 있으면 그 답에는 없을 수 있어 다시 받는다 */
async function freshMeta(app: App, my: number): Promise<string> {
  const ws = S.ws, n = metaDirty.n;
  try {
    const m = metaOf(await api<Meta>("classMeta"));
    if (my !== no || S.ws !== ws || !S.meta) return "";
    if (metaDirty.n !== n) return await freshMeta(app, my);
    if (!same(m, S.meta)) { setMeta(m); app.redraw(); }
    return "";
  } catch (e) { return errMsg(e); }
}
async function freshTerm(app: App, my: number): Promise<string> {
  const t = S.termId, n = termDirty.n, p = planEdit.n;
  if (!S.term || S.termLoading === t) return ""; // 지금 처음 받는 중
  try {
    const d = await api<TermData>("classTerm", { term_id: t });
    if (my !== no || S.termId !== t || !S.term) return "";
    if (termDirty.n !== n || planEdit.n !== p) return await freshTerm(app, my);
    const x = { ...termOf(d), next_wait: d.next_wait, own_else: d.own_else };
    if (!same(x, { ...termOf(S.term), next_wait: S.term.next_wait, own_else: S.term.own_else })) { setTerm(d); Object.assign(S.term, { next_wait: d.next_wait, own_else: d.own_else }); app.redraw(); }
    return "";
  } catch (e) { return errMsg(e); }
}
/** 명단은 늘 갈아 끼운다(딸린 자료가 없음). 저장과 겹치는 것은 loadRoster 가 가린다 */
async function freshRoster(app: App): Promise<string> {
  await loadRoster(app, S.courseId);
  const why = S.roster ? S.rosterErr : "";
  if (why) S.rosterErr = ""; // 보이던 명단을 두고 알리기만 한다
  return why;
}
