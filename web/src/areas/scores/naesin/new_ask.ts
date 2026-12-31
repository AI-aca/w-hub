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
