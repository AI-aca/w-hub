// 온라인 진단: 문항이 없는 시험지를 선생님께 알리는 글(입장 코드 발급 · 시험지 비우기). 브라우저 없이 글과 나오는 때만 본다 — 화면은 diag_exam_empty.spec.ts.
import { expect, test } from "@playwright/test";
import { clearWait, emptyIssue } from "../../web/src/areas/diag/bank/empty_words";

test("발급: 문항이 0개일 때만 · 시작할 수 없음과 문항을 넣으면 된다는 것", () => {
  expect(emptyIssue(0)).toBe("이 시험지에는 아직 문항이 없어 학생이 시험을 시작할 수 없습니다. 코드 기한 안에 문항을 넣으면 같은 코드로 시작할 수 있습니다.");
  expect([emptyIssue(1), emptyIssue(40), emptyIssue(undefined)], "문항이 있거나 수를 모르면(옛 서버) 알리지 않음").toEqual(["", "", ""]);
});
test("비우기: 아직 시작하지 않은 학생이 있을 때만 그 수와 함께", () => {
  expect(clearWait(3)).toBe("입장 코드를 받고 아직 시작하지 않은 학생 3명은 시험을 시작할 수 없게 됩니다. 코드 기한 안에 문항을 다시 넣거나 되살리면 같은 코드로 시작할 수 있습니다.");
  expect([clearWait(0), clearWait(undefined)]).toEqual(["", ""]);
});
