// 새 줄을 넣을 때 묻고 알리는 글 둘(총괄 결정 01-01). 저장은 save.ts 가 한다.
//   · 오늘의 학년도보다 앞 학년도에 새 줄: 화면을 여는 동안 한 번 알림(막지 않음, 있는 줄 고치기에는 알리지 않음)
//   · 같은 학생이 그 시험에 다른 학년으로 이미 있음: 넣기 전에 [그 줄 고치기] · [따로 넣기] · [취소]
import { token } from "../../../shared/core/api";
import { josa } from "../../../shared/core/josa";
import { thisSchoolYear } from "../../../shared/core/naesin_calc";
import { toast } from "../../../shared/ui/ui";
import { N, nameOf, onInput, type Row, type Same } from "./state";

let told = false;
addEventListener("hashchange", () => { if (!onInput()) told = false; }); // 성적 입력을 떠나면 다음에 열 때 다시
token.onChange(() => { told = false; });
/** 새 줄에 처음 손댈 때 부른다(줄 추가 · 칸에 치기 · 이름 고르기) */
export function tellPast(): void {
  const now = thisSchoolYear();
  if (told || !N.year || N.year >= now) return;
  told = true;
  toast(`지금 고른 것은 ${N.year}학년도이고, 오늘의 학년도는 ${now}학년도입니다. 새 줄은 ${N.year}학년도 성적으로 들어갑니다. 올해 성적이면 위에서 학년도를 바꿔 주세요.`, "", { keep: true });
}

export type OtherAns = "fix" | "apart" | "";
type Choose = (title: string, msg: string, btns: [string, string, boolean?][]) => Promise<string>;
/** 그 시험에 이미 있는 줄(ex)과 지금 넣는 줄(want = '학교 학년')을 함께 보이고 묻는다. 단추 없이 닫으면 취소 */
export async function askOther(choose: Choose, ex: Row, want: string, score: string, same?: Same): Promise<OtherAns> {
  const a = await choose("이 시험에 다른 학년으로 이미 있는 학생입니다",
    `${nameOf(ex, same)} 학생은 이 시험에 ${ex.school_name} ${josa(ex.grade_at, "으로")} 이미 있습니다${ex.score != null ? `(점수 ${ex.score})` : "(점수 없음)"}.\n지금 넣는 줄은 ${want}${score ? `(점수 ${score})` : ""}입니다.\n학년을 잘못 고른 줄이면 [그 줄 고치기], 두 줄 다 맞으면 [따로 넣기]를 누르세요.`,
    [["", "취소"], ["apart", "따로 넣기"], ["fix", "그 줄 고치기", true]]);
  return a === "fix" || a === "apart" ? a : "";
}

/** 새 줄에 적은 값(f)을 이미 있는 줄(ex)로 옮긴다. mine = 사람이 고친 칸인가 */
export async function fillRow<K extends string>(ex: Row, who: string, f: Record<K, string>, mine: (k: K) => boolean,
  o: { ko: Record<K, string>; clean: (k: K, v: string) => string; shown: (r: Row, k: K) => string; save: (k: K, v: string) => Promise<unknown> }): Promise<void> {
  const score = "score" as K, status = "status" as K;
  if (f[score] !== "" && f[score] !== o.shown(ex, score)) await o.save(score, f[score]); // 합칠 때 내가 적은 점수가 다르면 점수만 다시 저장(원본)
  // 점수 말고 내가 적은 칸: 저장된 줄이 빈칸이면 채우고, 다른 글이 있으면 덮지 않고 알린다(적은 글이 말없이 사라지지 않게).
  // 담당 선생님 · 상태는 처음부터 채워진 값이라 사람이 고친 것만 — 고쳤으면 점수처럼 그 값으로 바꾸고, 바꾼 것을 알린다(전에는 보내기 전에 고친 것이 말없이 버려졌다)
  const left: string[] = [], put: string[] = [], auto = (k: K) => k === "teacher_name" || k === status;
  for (const k of (Object.keys(f) as K[]).filter((x) => x !== score && (!auto(x) || mine(x)))) {
    const v = o.clean(k, f[k]), now = o.shown(ex, k);
    if (!v || v === now) continue;
    if (now && !auto(k)) { left.push(`${o.ko[k]} "${v}"`); continue; }
    await o.save(k, v);
    const r = N.sheet?.rows.find((x) => x.id === ex.id);
    if (now && !(k === status && now === "정상") && r && o.shown(r, k) === v) put.push(`${o.ko[k]} ${now} → ${v}`);
  }
  if (put.length) toast(`${who}: 새 줄에 적은 대로 바꿨습니다 — ${put.join(" · ")}`, "ok");
  if (left.length) toast(`${who}: 이미 적힌 글이 있어 넣지 않은 칸이 있습니다 — ${left.join(" · ")}`, "", { keep: true });
}
