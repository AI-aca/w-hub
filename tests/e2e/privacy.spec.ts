// 개인정보처리방침(web/public/privacy.html): 옛 모의고사 사이트 privacy.html(AI-aca/wmock ca6513d, blob 997f710b)을 그대로 옮긴 화면.
// 원장님 결정(2026-12-07): 글은 원본 그대로, 사이트 이름·주소는 W-HUB 로, 첫 문단 사이트 설명은 원장님이 정한 문장으로. 대조표: docs/인수인계/51_4단계_모의고사_원본대조표.md 4-11 · Q-15.
// 옛 사이트에서도 화면 안 링크 없이 주소로 바로 여는 따로 된 쪽(구글 로그인 동의 화면용)이었으므로, 여기서도 로그인 없이 주소로 바로 열리는지 본다.
// 서버·DB 를 쓰지 않는다(정적 파일). 문의 줄은 글자 대신 원본 글자의 지문(sha256)으로 대조한다(시험 코드에 연락처를 다시 적지 않으려고).
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { audit } from "./uiux_audit";

const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/privacy`;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** 원본 글(문단별). 첫 문단만 다름: 사이트 이름·주소를 W-HUB 로, 사이트 설명을 원장님 결정(2026-12-07) 문장으로(대조표 '일부러 다름'). */
const INTRO = "「W-HUB」(https://ai-aca.github.io/w-hub/)는 학원 내부 직원이 학생 성적과 수업을 관리하기 위한 업무용 사이트입니다.";
const SECTIONS = [
  ["1. 수집하는 정보", "구글 계정으로 로그인할 때 구글이 제공하는 이메일 주소와 이름만 받습니다. 비밀번호나 그 밖의 구글 계정 정보는 받지 않습니다."],
  ["2. 이용 목적", "관리자가 승인한 사용자인지 확인하고, 누가 자료를 저장했는지 기록하는 데에만 사용합니다."],
  ["3. 보관과 삭제", "이메일·이름은 승인 명단에 보관되며, 관리자가 명단에서 삭제하면 즉시 지워집니다. 제3자에게 제공하지 않습니다."],
] as const;
/** 원본 '4. 문의' 문단 글자의 sha256 (원본 privacy.html 에서 계산) */
const CONTACT_SHA = "605a50599fc2d546db18f2daf62ab36ab592dd2556535196f2a466e682c84787";

test("개인정보처리방침: 로그인 없이 주소로 바로 열리고, 4항목 글이 원본과 같다", async ({ page, context }) => {
  mkdirSync(OUT, { recursive: true });
  await context.clearCookies();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  const res = await page.goto("privacy.html");
  expect(res?.status()).toBe(200);
  // 로그인 화면(W-HUB 앱)이 아니라 방침 쪽이 그대로 뜬다.
  await expect(page).toHaveTitle("개인정보처리방침 · W-HUB");
  await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("개인정보처리방침");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([...SECTIONS.map((s) => s[0]), "4. 문의"]);

  const paras = (await page.locator("p").allTextContents()).map((t) => t.trim());
  expect(paras).toHaveLength(5);
  expect(paras[0]).toBe(INTRO);
  SECTIONS.forEach(([, body], i) => expect(paras[i + 1]).toBe(body));
  expect(sha(paras[4])).toBe(CONTACT_SHA);
  // 원본처럼 '이메일 주소와 이름'만 굵게
  await expect(page.locator("p b")).toHaveText(["이메일 주소와 이름"]);

  for (const [v, w, h] of [["wide", 1360, 860], ["narrow", 768, 900], ["phone", 390, 844]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.screenshot({ path: `${OUT}/privacy_${v}.png`, fullPage: true });
    // 화면 점검(uiux_audit): 글자 대비·크기 등 위반이 없어야 한다. 가로 넘침도 없어야 한다.
    const { findings } = await audit(page);
    expect(findings, `${v}: ${JSON.stringify(findings)}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  expect(errs).toEqual([]);
});
