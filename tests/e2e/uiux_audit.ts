// 화면 한 장의 접근성·화면 기준 자동 검사(새 도구 없이 브라우저 안에서 직접 잰다). uiux.spec.ts 가 쓴다. 기준: docs/화면_기준.md 6절.
// 위반(findings)은 '규칙 + 요소 모양(sig)'으로 적는다. sig 에는 학생 이름 같은 자료 글자를 넣지 않는다(자료가 바뀌어도 같은 위반은 같은 sig).
// 글자 모음(texts)은 보고서용(단추·탭·표 머리·빈 화면 안내·영어 낱말)이고 시험을 빨강으로 만들지 않는다.
import type { Page } from "@playwright/test";

export type Finding = { rule: string; sig: string; n: number; sample: string };

export async function audit(page: Page): Promise<{ findings: Finding[]; texts: Record<string, string[]> }> {
  return await page.evaluate(() => {
    const out = new Map<string, { rule: string; sig: string; n: number; sample: string }>();
    const vis = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== "hidden" && cs.display !== "none" && !el.closest("[hidden],#toasts");
    };
    const zone = (el: Element) => el.closest("dialog") ? "창" : el.closest(".top") ? "위" : el.closest(".side") ? "왼쪽" : el.closest(".head") ? "머리" : el.closest(".gatebox") ? "로그인" : "본문";
    const shape = (el: Element) => {
      const cls = [...el.classList].filter((c) => !/^(on|off|sel3?|saving|over|past|pick|hol)$/.test(c)).sort().slice(0, 3);
      const t = el.getAttribute("type");
      return `${zone(el)}:${el.tagName.toLowerCase()}${t ? `[${t}]` : ""}${cls.map((c) => "." + c).join("")}`;
    };
    const add = (rule: string, el: Element, extra = "", sample = "") => {
      const sig = shape(el) + (extra ? ` ${extra}` : "");
      const k = rule + "|" + sig;
      const o = out.get(k);
      if (o) o.n++; else out.set(k, { rule, sig, n: 1, sample: sample.slice(0, 60) });
    };
    const text = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
    const nameOf = (el: Element): string => {
      const a = el.getAttribute("aria-label") || el.getAttribute("title") || "";
      if (a.trim()) return a.trim();
      const lb = el.getAttribute("aria-labelledby");
      if (lb) return lb.split(/\s+/).map((i) => text(document.getElementById(i) ?? document.createElement("i"))).join(" ").trim();
      if ((el as HTMLInputElement).labels?.length) return [...(el as HTMLInputElement).labels!].map(text).join(" ").trim();
      if (/^(BUTTON|A|SUMMARY)$/.test(el.tagName) || el.getAttribute("role")) return (text(el) || [...el.querySelectorAll("img[alt]")].map((i) => i.getAttribute("alt")).join(" ")).trim();
      return "";
    };
    // 1. 입력 칸 이름: 화면 읽기 프로그램·자동 시험이 칸을 찾을 수 있게(label · aria-label · title). 안내 글(placeholder)만 있으면 따로 센다.
    for (const el of document.querySelectorAll("input:not([type=hidden]),select,textarea")) {
      if (!vis(el)) continue;
      if (!nameOf(el)) add(el.getAttribute("placeholder") ? "입력칸_안내글만" : "입력칸_이름없음", el);
    }
    // 2. 단추·링크 이름
    for (const el of document.querySelectorAll("button,a[href],[role=button],[role=tab]")) if (vis(el) && !nameOf(el)) add("단추_이름없음", el);
    // 3. 그림 설명
    for (const el of document.querySelectorAll("img")) if (vis(el) && !el.hasAttribute("alt")) add("그림_설명없음", el);
    // 4. 같은 id 두 번
    const ids = new Map<string, number>();
    for (const el of document.querySelectorAll("[id]")) ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
    for (const [id, n] of ids) if (n > 1) add("id_중복", document.getElementById(id)!, "#" + id.replace(/\d+/g, "N"));
    // 5. 제목(h1) 하나
    const h1 = [...document.querySelectorAll("h1")].filter(vis);
    if (h1.length !== 1) add(h1.length ? "제목_여럿" : "제목_없음", document.body, `${h1.length}`);
    // 6. 글자 대비(WCAG AA: 보통 글자 4.5, 큰 글자 3). 배경 그림·그라데이션 위 글자와 사용할 수 없는 칸(disabled)은 뺀다.
    const rgba = (s: string) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
    const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const hex = (c: number[]) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
    const bgOf = (el: Element | null): number[] | null => {
      const stack: number[][] = [];
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage !== "none") return null;
        const c = rgba(cs.backgroundColor);
        if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break; }
      }
      let base = [255, 255, 255];
      for (const c of stack.reverse()) base = base.map((v, i) => v * (1 - c[3]) + c[i] * c[3]);
      return base;
    };
    const textEls = new Set<Element>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent?.trim() && n.parentElement) textEls.add(n.parentElement);
    for (const el of textEls) {
      if (!vis(el) || el.closest("[disabled],.off,svg,option") || (el as HTMLElement).closest("button:disabled")) continue;
      const cs = getComputedStyle(el);
      if (Number(cs.opacity) < 1) continue;
      const fg = rgba(cs.color), bg = bgOf(el);
      if (!fg || !bg) continue;
      const f = fg[3] < 1 ? fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3])) : fg;
      const [a, b] = [lum(f), lum(bg)].sort((x, y) => y - x);
      const ratio = (a + 0.05) / (b + 0.05);
      const px = parseFloat(cs.fontSize), big = px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700);
      if (ratio < (big ? 3 : 4.5)) add("글자_대비부족", el, `${hex(f)}/${hex(bg)} ${ratio.toFixed(1)}`, text(el));
      if (px < 11) add("글자_11px미만", el, `${px}px`, text(el));
    }
    // 7. 누르는 곳 크기(WCAG 2.2 AA 24×24px). 글 속 링크는 뺀다.
    for (const el of document.querySelectorAll("button,[role=button],[role=tab],a.btn,a.item,select,input[type=checkbox],input[type=radio]")) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) add("누르는곳_24px미만", el, "", nameOf(el));
    }
    // 8. 가로 넘침: 페이지 전체가 옆으로 밀리거나, 위쪽 띠(메뉴)가 화면 밖으로 나감
    if (document.documentElement.scrollWidth > innerWidth + 1) add("가로_넘침", document.body, "페이지");
    for (const el of document.querySelectorAll(".top *")) if (vis(el) && el.getBoundingClientRect().right > innerWidth + 1) { add("가로_넘침", el, "위쪽 띠"); break; }
    const main = document.querySelector(".main");
    if (main && main.getBoundingClientRect().width < 420) add("본문_좁음", main, "420px 미만");
    // 9. 표 머리 없는 표
    for (const el of document.querySelectorAll("table")) if (vis(el) && !el.querySelector("th")) add("표_머리없음", el);

    // 보고서용 글자 모음
    const uniq = (a: string[]) => [...new Set(a.filter(Boolean))];
    const pick = (sel: string, max = 60) => uniq([...document.querySelectorAll(sel)].filter(vis).map((e) => text(e).slice(0, max)));
    const body = (document.body.innerText || "");
    const ALLOW = /^(W|W-HUB|Google|PDF|PNG|ZIP|CSV|KSA|A|B|C|D|S|T|OK|PC)$/;
    const texts: Record<string, string[]> = {
      title: pick("h1"), tabs: pick(".tabs a"), side: pick(".side .grp, .side .lab, .side .item .tx"), buttons: pick("button, a.btn"),
      th: pick("th", 30), empty: pick(".empty, td.empty"), notes: pick(".note", 120), chips: pick(".chip"),
      placeholders: uniq([...document.querySelectorAll("[placeholder]")].filter(vis).map((e) => e.getAttribute("placeholder") ?? "")),
      english: uniq((body.match(/[A-Za-z][A-Za-z0-9_.-]*[A-Za-z0-9]|[A-Za-z]/g) ?? []).filter((w) => !ALLOW.test(w))),
    };
    return { findings: [...out.values()], texts };
  });
}
