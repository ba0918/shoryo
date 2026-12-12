// Locators for the screen's parts, by their data-* hooks, and the steps tests repeat.
import { expect } from "@playwright/test";

export const card = (scope, id) => scope.locator(`[data-card="${id}"]`);
export const row = (scope, id) => scope.locator(`[data-provisional-row="${id}"]`);
export const action = (scope, name) => scope.locator(`[data-action="${name}"]`);
export const mark = (scope, name) => scope.locator(`[data-mark="${name}"]`);
export const tab = (page, id) => page.locator(`[data-tab="${id}"]`);
export const pastRound = (page, number) => page.locator(`[data-past-round="${number}"]`);
export const decisionsPanel = (page) => page.locator("[data-panel=decisions]");
/// A point of the map, by its key.
export const node = (page, key) => page.locator(`[data-map] [data-map-node="${key}"]`);

/// Stamps every question still without a stamp, presses "Send all" and confirms.
export async function sendAll(page) {
  // The load event can precede the first live view and local draft restoration.
  await page.locator('[data-panel=current] :is([data-unstamped-count], [data-action=send])').waitFor();
  const initial = await page.evaluate(() => document.querySelector("[data-panel=current] [data-card]:not([hidden])")?.dataset.card);
  const unstamped = page.locator('[data-panel=current] [data-action=stamp][aria-pressed="false"]');
  let switched = false;
  while ((await unstamped.count()) > 0) {
    const before = await unstamped.count();
    if (!await unstamped.first().isVisible()) {
      await page.locator("[data-unstamped-count]").click();
      switched = true;
    }
    await unstamped.first().click();
    await expect(unstamped).toHaveCount(before - 1);
  }
  if (initial && switched && !await card(page, initial).isVisible()) await page.locator(`[data-select-question="${initial}"]`).click();
  await page.locator("[data-panel=current] [data-action=send]").click();
  await page.locator("[data-confirm-send] [data-action=confirm-send]").click();
  // The page sends after the click returns; wait until the server holds the round as sent, so
  // a command the test runs next meets the sent round.
  await expect.poll(() => page.evaluate(async () => (await (await fetch("./api/view")).json()).topic.rounds.at(-1).submitted)).toBe(true);
}

/// A stored UTC time as the browser shows it in `timeZone`: its `M/D`, and a pattern for the
/// tooltip — the four-digit year, then the hour and the two-digit minute, in that order.
export function shownIn(iso, timeZone) {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const part = Object.fromEntries(format.formatToParts(new Date(iso)).map(({ type, value }) => [type, value]));
  return {
    date: `${part.month}/${part.day}`,
    time: new RegExp(`${part.year}[\\s\\S]*\\b0?${Number(part.hour)}\\D+${part.minute}\\b`),
  };
}

/// What the server hands the page now: the stored topic and the view built from it.
export async function storedView(shoryo) {
  return (await fetch(`${shoryo.url}api/view`)).json();
}

/// The topic as the server stores it now.
export async function storedTopic(shoryo) {
  return (await storedView(shoryo)).topic;
}

export const stampDate = (stamp) => stamp.locator("[data-stamp-date]");
export const stampTime = (stamp) => stamp.locator("xpath=..").locator("[data-stamp-time]");

export const reviewConfirmation = (page) => page.locator("[data-review-confirmation]");

/// Presses 見直す in `scope` and confirms it in the dialog that opens.
export async function reviewAndConfirm(page, scope) {
  await action(scope, "review").click();
  await action(reviewConfirmation(page), "confirm-review").click();
}

/// Whether box `inner` lies within box `outer`, allowing half a pixel for rounding.
export function inside(inner, outer) {
  return (
    inner.x >= outer.x - 0.5 &&
    inner.y >= outer.y - 0.5 &&
    inner.x + inner.width <= outer.x + outer.width + 0.5 &&
    inner.y + inner.height <= outer.y + outer.height + 0.5
  );
}

/// Whether boxes `p` and `q` overlap.
export function intersects(p, q) {
  return p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
}
