import { go, onlyHere } from "./route";
declare const api: (a: string) => Promise<void>, ask: (a: string) => Promise<boolean>, after: (ms: number, f: () => void) => void, run: (f: () => Promise<void>) => Promise<void>;
// 걸려야 하는 꼴
export async function plain() { await api("x"); go("#/a"); } // 걸림
export async function direct() { await api("x"); location.hash = "#/a"; } // 걸림
export const cond = async () => { if (await api("x") === undefined) history.back(); }; // 걸림
export const then = () => { void api("x").then(() => go("#/a")); }; // 걸림
export const later = () => after(10, () => { go("#/a"); }); // 걸림
export const inner = () => run(async () => { await api("x"); go("#/a"); }); // 걸림
const leave = () => { go("#/b"); };
export async function through() { await api("x"); leave(); } // 걸림
export async function askThenSave() { if (!await ask("?")) return; await api("x"); go("#/a"); } // 걸림
export async function callback(fn: (f: () => void) => void) { await api("x"); fn(() => go("#/a")); } // 걸림
// 걸리면 안 되는 꼴
export async function ok1() { const here = onlyHere(); await api("x"); here(() => go("#/a")); }
export async function ok2() { const here = onlyHere(); await api("x"); if (here()) return; here(leave); }
const close = (here: ReturnType<typeof onlyHere>) => { here(() => go("#/a")); };
export async function ok3() { const here = onlyHere(); await api("x"); close(here); }
export async function ok4() { if (await ask("?")) go("#/a"); }
export async function ok5() { go("#/a"); await api("x"); }
export const ok6 = async () => { await api("x"); return { run: () => 1 }; };
