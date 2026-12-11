import { pollUntil } from './grid-list-probes.mjs';

// React Aria's useDialog refocuses a dialog 500ms after focusing it on mount, when focus is then on the dialog or the
// body (so iOS VoiceOver announces it). A menu closing inside the dialog leaves focus on the body for one frame before
// returning it to its button, and a refocus landing in that frame keeps focus on the dialog instead. No person closes a
// menu that fast, so before a test does, it waits from the moment the dialog takes focus until that timer has run: a page
// timer started after it, with a longer delay, runs after it even on a loaded machine. A popover closing inside the
// dialog returns focus the same way.
export async function waitOutDialogRefocus(tab) {
  await pollUntil(tab, () => document.querySelector('[role="dialog"]')?.contains(document.activeElement) === true, undefined, { message: 'the dialog takes focus', report: () => document.activeElement?.outerHTML.slice(0, 120) });
  await tab.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 600); }));
}
