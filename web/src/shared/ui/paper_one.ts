// 학생마다가 아닌 출력물 하나(반 성적표·일일보고 등)를 공용 보기 창(paper_viewer)으로 연다.
//   앞·뒤 학생이 없는 한 건짜리 보기 창 = 종이(공용 틀 paperSheet) · [인쇄] · [PDF로 저장](인쇄 창의 'PDF로 저장') · (있으면) 더 단추.
//   주소는 바꾸지 않는다(화면 주소 = 무엇을 보는지, 창은 그 화면 위에 잠깐 뜸). 다른 화면으로 가면 창이 닫힌다(paper_viewer).
import { html, type TemplateResult } from "lit-html";
import { printPapers } from "./paper";
import { openViewer } from "./paper_viewer";
import { toast } from "./ui";

export interface PaperOne {
  /** 창 제목(예: '실전특강 성적표') */ title: string;
  /** 창 머리 한 줄(무엇인지, 예: '3회 · 1반') */ label: string;
  /** 종이들(쪽마다 paperSheet) — 열 때·인쇄할 때 다시 그린다 */ pages: () => TemplateResult;
  /** A4 가로 종이면 true(창 폭 맞추기 기준 1123px) */ land?: boolean;
  /** 인쇄 · PDF 앞에 물을 것(false = 그만둠) */ before?: () => Promise<boolean>;
  /** 머리에 더 놓을 단추(예: 이미지로 저장) */ more?: () => TemplateResult;
}

export function openPaperOne(o: PaperOne): void {
  const print = async (pdf = false): Promise<void> => {
    if (o.before && !await o.before()) return;
    if (pdf) toast("인쇄 창이 열리면 대상(프린터)에서 ‘PDF로 저장’을 고르세요.");
    await printPapers(o.pages, undefined, `${o.title} ${o.label}`);
  };
  openViewer({
    title: o.title,
    list: () => [{ key: "1", label: o.label }],
    load: () => html`${o.pages()}`,
    print: () => print(),
    pdf: () => print(true),
    more: o.more ? () => o.more!() : undefined,
    moved: () => undefined,
    onClose: () => undefined,
    width: o.land ? 1123 : 794,
  }, "1");
}

/** 줄들을 쪽마다 n 줄씩 나눈다(빈 목록도 한 쪽) */
export function pagesOf<T>(rows: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += n) out.push(rows.slice(i, i + n));
  return out.length ? out : [[]];
}
