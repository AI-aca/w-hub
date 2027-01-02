// 실전특강 화면에 다시 들어올 때(다른 메뉴에 다녀옴 · 실전특강 안에서 다른 화면으로 옮김) 받아 둔 공용 자료를 뒤에서 새로 받는다(걷기 01-02):
//   과정 · 학기 · 반(classMeta) · 학기 자료(classTerm — 시간표 · 진도 · 일정) · 학생 명단(rosterList).
//   전에는 학기를 바꾸거나 새로 고칠 때까지 그사이 다른 분이 바꾼 것이 보이지 않았다.
// 받는 동안 보이던 것은 그대로 두고, 정말 달라졌을 때만 갈아 끼운다 — 갈아 끼우면 딸린 자료(관리 대상 수 · 주간 기록 목록)도 다시 받기 때문. 못 받으면 보이던 것을 두고 위 띠가 알린다.
// 치던 글 · 고른 칸은 그 화면의 보관 글(drafts)과 '쓰기 시작할 때 본 값'이 지킨다.
import { api } from "../../shared/core/api";
import { behind } from "../../shared/ui/behind";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { loadRoster, type Meta, metaDirty, metaOf, planEdit, S, setMeta, setTerm, type TermData, termDirty, termOf } from "./state";
import { weeklyDirty } from "./week_state";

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
  const my = ++no;
  tags = tagKey();
  void freshMeta(app, my);
  if (S.term && S.termLoading !== S.termId) void freshTerm(app, my); // 아직 없으면 그 화면이 처음 받는 중
  // 명단은 늘 갈아 끼운다(딸린 자료가 없음). 저장과 겹치는 것은 loadRoster 가 가린다. 못 받으면 보이던 명단을 둔다
  if (S.roster && S.rosterCourse === S.courseId && ROSTER.has(screen)) void loadRoster(app, S.courseId).then(() => { if (S.roster) S.rosterErr = ""; tagsMoved(app); });
}
/** 이름에 구별 글을 붙여 둔 자료(반별 성적 · 관리 대상 · 학생 리포트)는 그 글이 바뀌면 다시 받게 한다 — 그대로 두면 '이름 (옛 센터) (새 센터)'처럼 옛것이 함께 보인다. 바뀐 때가 드물어 무거운 셈도 그때만 */
let tags = "";
const tagKey = (): string => JSON.stringify(Object.entries(S.same).sort(([a], [b]) => (a < b ? -1 : 1)));
function tagsMoved(app: App): void {
  const t = tagKey();
  if (t === tags) return;
  tags = t; weeklyDirty.n++; app.redraw();
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

// 받는 사이 이 창에서 바꾼 것(metaDirty · termDirty · planEdit)이 있으면 그 답에는 없을 수 있다 — 쓰지 않고 다시 받는다
async function freshMeta(app: App, my: number): Promise<void> {
  const ws = S.ws, n = metaDirty.n, at = () => my === no && S.ws === ws && !!S.meta;
  const d = await behind(() => api<Meta>("classMeta"), at);
  if (!d || !at()) return;
  if (metaDirty.n !== n) return freshMeta(app, my);
  if (!same(metaOf(d), S.meta)) { setMeta(d); app.redraw(); }
}
async function freshTerm(app: App, my: number): Promise<void> {
  const t = S.termId, n = termDirty.n, p = planEdit.n, at = () => my === no && S.termId === t && !!S.term;
  const d = await behind(() => api<TermData>("classTerm", { term_id: t }), at);
  if (!d || !at()) return;
  if (termDirty.n !== n || planEdit.n !== p) return freshTerm(app, my);
  const all = (x: TermData) => ({ ...termOf(x), next_wait: x.next_wait, own_else: x.own_else });
  if (!same(all(d), all(S.term!))) { setTerm(d); Object.assign(S.term!, { next_wait: d.next_wait, own_else: d.own_else }); }
  else { S.same = d.same ?? S.same; S.schools = d.schools ?? S.schools; } // 학교 · 구별 글만 바뀐 것은 그것만(딸린 자료는 다시 받지 않음). 전에는 버려서 학교 칸이 옛것이었다
  tagsMoved(app);
  app.redraw();
}
