// 주간 기록 › 엑셀에서 붙여넣기의 글 읽기만(화면 없이). 자료는 모두 가상.
import { expect, test } from "@playwright/test";
import { readPaste } from "../../web/src/areas/class/week_paste";

test("주간 기록 엑셀 붙여넣기: 번호 · 학교가 붙은 이름은 화면의 이름 글과 똑같은 학생에게만 · 번호 없이 친 같은 이름은 막음", () => {
  const one = [{ id: "b", name: "가상쌍둥", shown: "가상쌍둥 (2)" }, { id: "c", name: "가상하나" }]; // 반에는 (2)인 학생만 있음
  const all = [{ id: "a", name: "가상쌍둥", shown: "가상쌍둥 (1)" }, one[0], { id: "d", name: "가상이름", shown: "가상이름 (가상갑중)" }, { id: "e", name: "가상이름", shown: "가상이름 (가상을중 · 1)" }, { id: "f", name: "가상이름", shown: "가상이름 (가상을중 · 2)" }];
  for (const f of ["test", "hw"] as const) for (const sep of [" ", "\t", ", "]) {
    const v = f === "test" ? "85" : "A";
    for (const who of ["가상쌍둥 (1)", "가상쌍둥(1)", "가상쌍둥 (가상갑중)", "가상쌍둥 (가상갑중 · 1)"]) {
      const p = readPaste(`${who}${sep}${v}\n가상하나${sep}${v}`, one, f);
      expect([p.lines.map((l) => l.stu?.id ?? null), p.unknown], `${f} '${who}${sep}${v}'`).toEqual([[null, "c"], [who]]);
    }
    // 화면의 이름을 복사해 붙여넣기: 다섯 모두 제 학생에게 · 차례를 뒤집어도
    for (const L of [all, [...all].reverse()]) expect(readPaste(L.map((s) => `${s.shown}${sep}${v}`).join("\n"), all, f).lines.map((l) => [l.stu?.id, l.value, l.bad]), "화면 이름 그대로").toEqual(L.map((s) => [s.id, v, ""]));
    // 번호 없이 친 같은 이름: 반에 둘 이상이면 막는다
    for (const who of ["가상쌍둥", "가상이름", "가상이름 (가상을중)"]) expect(readPaste(`${who}${sep}${v}`, all, f).unknown, who).toEqual([who]);
    expect(readPaste(`가상쌍둥${sep}${v}`, one, f).lines.map((l) => [l.stu?.id, l.value]), "이름만이면 그대로").toEqual([["b", v]]);
  }
  // 이름이 같은 다른 학생이 휴회 중이면 이름만으로는 넣지 않고, 화면 이름이면 제 학생에게
  const rest = [{ id: "a", name: "가상쌍둥", shown: "가상쌍둥 (1)" }];
  expect(["가상쌍둥\t85", "가상쌍둥 (1)\t85", "가상쌍둥 (2)\t85"].map((t) => readPaste(t, one, "test", rest).lines[0].stu?.id ?? null), "휴회 학생").toEqual([null, null, "b"]);
  // 표에서 이름 · 학교 · 값을 함께 복사: 이름이 같으면 옆 칸 학교로 가름 · 학교로도 못 가르면 막음 · 휴회 학생이면 막음
  const two = [{ id: "g", name: "가상둘", shown: "가상둘 (가상갑중)" }, { id: "h", name: "가상둘", shown: "가상둘 (가상을중)" }, { id: "c", name: "가상하나" }];
  expect(readPaste("가상둘\t가상을중\t70\n가상하나\t가상갑중\t80\n가상둘\t가상갑중\t90", two, "test").lines.map((l) => [l.stu?.id, l.value, l.bad]), "학교 칸").toEqual([["h", "70", ""], ["c", "80", ""], ["g", "90", ""]]);
  expect(["가상둘\t가상병중\t70", "가상둘\t70", "가상둘 70 80"].map((t) => readPaste(t, two, "test").lines[0].stu?.id ?? null), "가르지 못하면 막음").toEqual([null, null, null]);
  expect(readPaste("가상둘\t가상을중\t70", [two[0], two[2]], "test", [two[1]]).lines[0].stu, "휴회 학생").toBe(null);
  expect(readPaste("85\n90", one, "test").lines.map((l) => [l.stu?.id, l.value]), "값만이면 차례대로").toEqual([["b", "85"], ["c", "90"]]);
});
