// 사용 안내 그림이 낡았는지 알아보는 지문 셋(guide.spec.ts 가 그림을 찍을 때 남기고, 늘(CI) 같은 걸음 끝에서 다시 떠 견준다).
//   ① 뼈대(clips/prints.json): 보이는 단추·칸·제목·표 머리의 이름. 다르면 실패
//   ② 글(clips/looks.json text): 화면에 보이는 글 줄 전부에서 숫자·날짜·가상 이름을 가린 것. 다르면 실패.
//      글 그대로가 아니라 줄마다 짧은 지문만 남긴다(서버 자료 글이 공개 저장소에 쌓이지 않게)
//   ③ 자리(clips/looks.json at): 큰 덩어리(위 띠·왼쪽·머리·카드·표·창)의 자리·크기·바탕색. 24px 넘게 다르거나 색이 다르면 '다시 찍을 걸음' 목록에만 적는다 —
//      PC 마다 조금 다를 수 있어 실패로 치지 않는다(흔들리지 않는 것을 본 뒤 올린다)
// 셋을 한 번에 뜬다: '다 떴는가'와 '무엇이 보이는가'를 따로 재면 그 사이에 화면이 바뀐다 — 주소 바뀜 알림이 늦게 온 날
//   앞 화면을 '다 떴다'로 본 뒤, 화면 코드를 받는 동안의 '불러오는 중' 화면을 두 번 같게 읽어 뼈대가 어긋났다(g-menu-1, PR 611 검사에서 흔들림).
import { createHash } from "node:crypto";
import { expect, type Page } from "@playwright/test";

/** 서버를 기다리는 한도 — 찍을 때는 20분 가까이 이어 돌아, 이 PC 의 시험 서버가 1~2분 멎어도(2026-12-25 여러 번) 버리지 않게 길게 */
export const LOAD = { timeout: process.env.GUIDE_CLIPS === "1" ? 120_000 : 15_000 };
export interface Look { sk: string[]; text: string[]; at: string[] }
/** 저장하는 꼴: 글 줄 지문은 빈칸으로 이은 한 줄(파일이 짧게) */
export interface Saved { text: string; at: string[] }
/** 자리가 이만큼까지 다른 것은 같은 것으로 본다(px) */
export const NEAR = 24;

/** 지금 화면을 한 번에 뜬다. busy = 아직 안 뜬 까닭(비면 다 뜸) */
function read(page: Page, data: string[]): Promise<Look & { busy: string }> {
  return page.evaluate(async (data) => {
    // 누름이 바꾼 주소의 알림(hashchange)과 그 그리기는 누름 뒤에 따로 온다 — 두 장면을 넘겨 그것까지 끝난 화면을 잰다
    await new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())));
    const roots = [...document.querySelectorAll<HTMLElement>("header.top, aside.side, main.main, dialog[open]")];
    const seen = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].some((e) => e.checkVisibility());
    const waiting = roots.filter((r) => r.matches("main.main, dialog[open]")).some((r) => /(불러오는|계산) 중…/.test(r.innerText));
    const busy = !document.querySelector("main, .gatepage:not([aria-busy=true])") ? "화면이 비어 있음"
      : seen("main.main .loading, dialog[open] .loading, #app > .loading") ? "불러오는 중"
      : document.querySelector("main.main[aria-busy=true]") ? "본문이 서버를 기다리는 중" : waiting ? "'… 중…' 글이 보임" : "";
    const mask = (t: string) => { let x = t.replace(/\s+/g, " ").trim(); for (const d of data) x = x.split(d).join("＊"); return x; };

    // ① 뼈대
    const sk: string[] = [];
    // 학생 화면 탭 아래 한 줄의 마지막 저장 날(입시 자소서 탭 '저장 3.2' · 생기부 탭 '진단 3.2')도 값 — 선생님이 저장하거나 점수를 넣으면 찍는 날이 들어간다
    const clean = (t: string) => mask(t).replace(/센터 \d+/g, "＊").replace(/\d{4}-\d{2}-\d{2} \(.\) \d{2}:\d{2}/g, "＊").replace(/\b\d{1,2}-\d{1,2} \d{2}:\d{2}/g, "＊")
      .replace(/(\d+회차) \S+ 커트라인/g, "$1 ＊ 커트라인") // 커트라인 그룹 이름은 서버 자료(값) — 지역 이름이 화면 뼈대 파일(공개)에 남지 않게
      .replace(/\d+일 (지남|남음)/g, "＊일 $1") // 날수는 하루마다 달라진다(홈 할 일 줄 '502일 지남') — 날수만 가리고 줄의 나머지 글은 견준다
      .replace(/(저장|진단) \d{1,2}\.\d{1,2}$/, "$1 ＊"); // 날짜·시각은 값(브라우저 시간대에 따라 글자가 다름 — CI 는 UTC)
    const add = (k: string) => { if (!sk.includes(k)) sk.push(k); };
    for (const root of roots) {
      for (const el of root.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [role=tab], h1, h2, h3, th")) {
        if (!el.checkVisibility()) continue;
        const tag = el.tagName.toLowerCase();
        if (/^(h[123]|th)$/.test(tag)) { const t = clean(el.textContent ?? ""); add(`${tag}:${/^\d+\.\d+$/.test(t) ? "＃" : t}`); continue; } // 소수 제목(평균 등)은 값이라 ＃
        const lb = (el as HTMLInputElement).labels?.[0];
        const lab = lb ? [...lb.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join("") : "";
        const field = tag === "input" || tag === "select" || tag === "textarea";
        const name = clean(el.getAttribute("aria-label") || lab.trim() || (field ? el.getAttribute("placeholder") ?? "" : el.textContent ?? ""));
        add(`${tag}${el.getAttribute("type") ? `[${el.getAttribute("type")}]` : ""}:${name}`);
      }
    }

    // ② 글: 보이는 줄마다(innerText 가 화면의 줄·칸대로 나눔). 저절로 사라지는 알림과 기다림 띠는 뺀다. 값(숫자·요일·오전오후·주소·온라인 진단 입장 코드)은 가리고, 겹친 줄은 하나로, 차례는 보지 않는다
    const lines = new Set<string>();
    const skip = new Set(["#toasts", "#net"].flatMap((s) => (document.querySelector<HTMLElement>(s)?.innerText ?? "").split(/[\n\t]+/).map((x) => x.trim())));
    for (const r of roots) for (const raw of r.innerText.split(/[\n\t]+/)) {
      if (skip.has(raw.trim())) continue;
      const t = mask(raw).replace(/\b[A-Z2-9]{4} [A-Z2-9]{4}\b/g, "＊").replace(/https?:\/\/\S+/g, "＊").replace(/\([일월화수목금토]\)|[일월화수목금토]요일|오전|오후/g, "＊").replace(/\d+/g, "＃");
      if (/[가-힣A-Za-z]/.test(t) && !/^저장(됨| 중…)$/.test(t)) lines.add(t); // 숫자·기호뿐인 줄은 값, 저장 표시는 그 순간의 상태
    }

    // ③ 자리: 굴러가는 상자 밖으로 넘친 것은 빼고 보이는 부분만 잰다 — 넓은 표의 전체 너비는 글자 폭을 따라 PC 마다 달라(이 PC 1887 · CI 2023) 헛알림이 났다
    const shown = (el: HTMLElement) => {
      const r = el.getBoundingClientRect(), b = { l: r.left, t: r.top, r: r.right, b: r.bottom };
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (getComputedStyle(p).overflow === "visible") continue;
        const q = p.getBoundingClientRect();
        b.l = Math.max(b.l, q.left); b.t = Math.max(b.t, q.top); b.r = Math.max(b.l, Math.min(b.r, q.right)); b.b = Math.max(b.t, Math.min(b.b, q.bottom));
      }
      return b;
    };
    const hex = (c: string) => { const m = c.match(/[\d.]+/g)?.map(Number) ?? []; return m.length < 3 || m[3] === 0 ? "-" : `#${m.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`; };
    const at: string[] = [];
    for (const [name, sel] of [["위 띠", "header.top"], ["왼쪽 목록", "aside.side"], ["머리", "main.main > .head"], ["카드", "main.main .card"], ["표", "main.main table, dialog[open] table"], ["창", "dialog[open]"]] as const) {
      for (const el of [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => e.checkVisibility()).slice(0, 12)) {
        const b = shown(el);
        at.push(`${name} ${[b.l, b.t, b.r - b.l, b.b - b.t].map(Math.round).join(" ")} ${hex(getComputedStyle(el).backgroundColor)}`);
      }
    }
    return { busy, sk, text: [...lines].sort(), at };
  }, data);
}

/** 쪽을 새로 여는 중이면 재던 것이 끊긴다 — 그때는 '아직' 으로 본다 */
const tryRead = (page: Page, data: string[]) => read(page, data).catch((e: unknown) => {
  if (/context was destroyed|navigat/i.test(String(e))) return { busy: "쪽을 여는 중", sk: [], text: [], at: [] };
  throw e;
});

/** 자료가 다 뜰 때까지 */
export async function settled(page: Page): Promise<void> {
  await expect.poll(async () => (await tryRead(page, [])).busy, { ...LOAD, message: "화면이 다 뜨지 않음", intervals: [50, 100, 250] }).toBe("");
}

/** 다 뜬 화면의 지문: 다 뜬 채로 두 번 이어서(0.25초 사이) 같을 때의 것 */
export async function look(page: Page, data: string[]): Promise<Look> {
  let prev = "", last: Look | null = null;
  await expect.poll(async () => {
    const { busy, ...now } = await tryRead(page, data);
    const k = busy ? "" : JSON.stringify(now), same = !!k && k === prev;
    prev = k; last = now;
    return busy || (same ? "" : "화면이 아직 바뀌는 중");
  }, { ...LOAD, message: "화면이 다 뜨지 않음", intervals: [250] }).toBe("");
  return last!;
}

const print = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 7);
export const pack = (l: Look): Saved => ({ text: l.text.map(print).join(" "), at: l.at });

/** 찍을 때 없던 글 줄(지금 글 그대로 — 부르는 쪽이 공개 금지 낱말을 가려 적는다) · 없어진 줄 수 */
export function textDiff(now: Look, old: Saved): { fresh: string[]; gone: number } {
  const was = new Set(old.text.split(" ")), is = new Set(now.text.map(print));
  return { fresh: now.text.filter((t) => !was.has(print(t))), gone: [...was].filter((h) => h && !is.has(h)).length };
}
/** 자리·크기·바탕색이 달라진 덩어리(사람이 읽을 글) */
export function atDiff(now: Look, old: Saved): string[] {
  const part = (s: string) => { const m = s.match(/^(.+?) (-?\d+) (-?\d+) (\d+) (\d+) (\S+)$/)!; return { name: m[1], n: m.slice(2, 6).map(Number), bg: m[6] }; };
  const a = old.at.map(part), b = now.at.map(part);
  if (a.map((x) => x.name).join() !== b.map((x) => x.name).join()) return [`덩어리 수 ${a.length} → ${b.length}`];
  return a.flatMap((x, i) => {
    const far = x.n.some((v, k) => Math.abs(v - b[i].n[k]) > NEAR);
    return far || x.bg !== b[i].bg ? [`${x.name} ${x.n.join(" ")} ${x.bg} → ${b[i].n.join(" ")} ${b[i].bg}`] : [];
  });
}
