// Opening the links of a text part (docs/spec/text-format.md, "リンクを開く"): every link opens in a
// new tab that cannot reach the screen; an http link asks first in the screen's own dialog,
// unless it points at this machine by an IP address. No test reaches the real network: every
// address other than the shoryo server answers from a stub.
import { test, expect } from "./fixtures.js";
import { question } from "./rounds.js";
import { action, card } from "./screen.js";

const links = {
  secure: "https://example.com/secure",
  plain: "http://example.com/plain?a=1&b=2#part",
  localhost: "http://localhost:8080/name",
  loopback: "http://127.0.0.1:9/ip",
  shortLoopback: "http://127.1:9/short",
  ipv6: "http://[::1]:9/v6",
  lookalike: "http://127.0.0.1.example.com/lookalike",
  userinfo: "http://127.0.0.1@example.com/userinfo",
};

const body = [
  `Read [the secure page](${links.secure}) and [the plain page](${links.plain}).`,
  ...Object.entries(links).filter(([name]) => !["secure", "plain"].includes(name)).map(([, url]) => `- ${url}`),
].join("\n");

/// Every request that leaves the shoryo server, answered by a stub page.
async function stubTheNetwork(context, shoryoUrl) {
  const own = new URL(shoryoUrl).origin;
  const outside = [];
  await context.route((url) => url.origin !== own, (route) => {
    outside.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "text/html", body: "<p>stub</p>" });
  });
  return outside;
}

async function prepare(shoryo, page) {
  const outside = await stubTheNetwork(page.context(), shoryo.url);
  const native = [];
  page.on("dialog", (dialog) => { native.push(dialog.type()); dialog.dismiss(); });
  const q = question("q1", "Which page?");
  q.background = [{ type: "text", body }];
  await shoryo.round({ subject: "Links", questions: [q] });
  await page.goto(shoryo.url);
  await action(card(page, "q1"), "open").click();
  return { outside, native, part: card(page, "q1").locator(".context [data-part=text]") };
}

const link = (part, url) => part.locator(`a[href="${url}"]`);
const dialog = (page) => page.getByRole("dialog");

/// Opens `url` the way `how` says and returns the tab it opened.
async function openedTab(page, trigger) {
  const [tab] = await Promise.all([page.context().waitForEvent("page"), trigger()]);
  await tab.waitForLoadState();
  return tab;
}

const ways = {
  click: (target) => target.click(),
  "middle click": (target) => target.click({ button: "middle" }),
  "Ctrl click": (target) => target.click({ modifiers: ["Control"] }),
  "Shift click": (target) => target.click({ modifiers: ["Shift"] }),
  Enter: async (target) => { await target.focus(); await target.press("Enter"); },
};

test("links are the size of the text around them, in the accent colour and underlined", async ({ shoryo, page }) => {
  const { part } = await prepare(shoryo, page);
  const look = await link(part, links.secure).evaluate((anchor) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--accent)";
    document.body.append(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();
    const style = getComputedStyle(anchor);
    return { size: style.fontSize, around: getComputedStyle(anchor.parentElement).fontSize, color: style.color, accent, line: style.textDecorationLine };
  });
  expect(look.size).toBe(look.around);
  expect(look.color).toBe(look.accent);
  expect(look.line).toContain("underline");
});

test("every link carries its destination and opens in a new tab with noopener and noreferrer", async ({ shoryo, page }) => {
  const { part, outside } = await prepare(shoryo, page);
  const anchors = await part.locator("a").evaluateAll((all) => all.map((anchor) => [anchor.getAttribute("href"), anchor.target, anchor.rel]));
  expect(anchors).toEqual(Object.values(links).map((url) => [url, "_blank", "noopener noreferrer"]));
  expect(outside).toEqual([]);
});

for (const [name, url] of [["https", links.secure], ["http to 127.0.0.1", links.loopback], ["http to 127.1", links.shortLoopback], ["http to [::1]", links.ipv6]]) {
  test(`a link to ${name} opens a new tab without asking, and the screen stays as it was`, async ({ shoryo, page }) => {
    const { part, native } = await prepare(shoryo, page);
    const before = page.url();
    const tab = await openedTab(page, () => link(part, url).click());
    expect(tab.url()).toBe(new URL(url).href);
    expect(await tab.evaluate(() => window.opener)).toBeNull();
    await expect(dialog(page)).toHaveCount(0);
    expect(page.url()).toBe(before);
    await expect(card(page, "q1").locator(".context")).toBeVisible();
    expect(native).toEqual([]);
  });
}

for (const [way, press] of Object.entries(ways)) {
  test(`an http link opened by ${way} asks in the screen's dialog with the whole URL, and opens only on Open`, async ({ shoryo, page }) => {
    const { part, native, outside } = await prepare(shoryo, page);
    await press(link(part, links.plain));
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText(links.plain);
    expect(page.context().pages()).toHaveLength(1);
    expect(outside).toEqual([]);
    const tab = await openedTab(page, () => dialog(page).getByRole("button", { name: "Open" }).click());
    expect(tab.url()).toBe(links.plain);
    expect(await tab.evaluate(() => window.opener)).toBeNull();
    await expect(dialog(page)).toHaveCount(0);
    expect(native).toEqual([]);
  });
}

test("an http link that asks cannot be dragged out to open, while links that open without asking can", async ({ shoryo, page }) => {
  const { part } = await prepare(shoryo, page);
  const dragStopped = (url) => link(part, url).evaluate((anchor) => {
    const event = new DragEvent("dragstart", { bubbles: true, cancelable: true });
    return !anchor.dispatchEvent(event) || !anchor.draggable;
  });
  expect(await dragStopped(links.plain)).toBe(true);
  expect(await dragStopped(links.localhost)).toBe(true);
  expect(await dragStopped(links.secure)).toBe(false);
  expect(await dragStopped(links.loopback)).toBe(false);
});

for (const name of ["localhost", "lookalike", "userinfo"]) {
  test(`an http link to ${links[name]} asks before opening`, async ({ shoryo, page }) => {
    const { part } = await prepare(shoryo, page);
    await link(part, links[name]).click();
    await expect(dialog(page)).toContainText(links[name]);
    expect(page.context().pages()).toHaveLength(1);
  });
}

for (const [way, close] of [
  ["Cancel", (page) => dialog(page).getByRole("button", { name: "Cancel" }).click()],
  ["the close button", (page) => dialog(page).getByRole("button", { name: "Close" }).click()],
  ["Escape", (page) => page.keyboard.press("Escape")],
]) {
  test(`closing the question with ${way} opens nothing and returns the focus to the link`, async ({ shoryo, page }) => {
    const { part, outside } = await prepare(shoryo, page);
    await link(part, links.plain).click({ button: "middle" });
    await expect(dialog(page)).toBeVisible();
    await close(page);
    await expect(dialog(page)).toHaveCount(0);
    await expect(link(part, links.plain)).toBeFocused();
    expect(page.context().pages()).toHaveLength(1);
    expect(outside).toEqual([]);
  });
}

test("cancelling after a reply redrew the card while the question was open returns the focus to the redrawn link", async ({ shoryo, page }) => {
  const { part } = await prepare(shoryo, page);
  await shoryo.op({ op: "ask", question: "q1", text: "Explain" });
  await link(part, links.plain).click();
  await expect(dialog(page)).toContainText(links.plain);
  await link(part, links.plain).evaluate((anchor) => { window.linkBeforeReply = anchor; });
  await shoryo.reply(1, { text: "The reply" });
  await expect(card(page, "q1")).toContainText("The reply");
  expect(await page.evaluate(() => window.linkBeforeReply.isConnected)).toBe(false);
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(link(part, links.plain)).toBeFocused();
});

test("opening links leaves no place to go back to", async ({ shoryo, page }) => {
  const { part } = await prepare(shoryo, page);
  await openedTab(page, () => link(part, links.secure).click());
  await link(part, links.plain).click();
  await openedTab(page, () => dialog(page).getByRole("button", { name: "Open" }).click());
  await expect(page.locator("[data-action=back]")).toHaveCount(0);
});

/// What each button of the question does, by its name: "open" when it opens a tab, "cancel"
/// when it closes the question and opens nothing.
async function questionActions(page, part) {
  await link(part, links.plain).click();
  const names = await dialog(page).getByRole("button").allTextContents();
  await page.keyboard.press("Escape");
  const actions = [];
  for (const name of names) {
    await link(part, links.plain).click();
    const tabs = page.context().pages().length;
    const opened = page.context().waitForEvent("page", { timeout: 1000 }).then(() => true, () => false);
    await dialog(page).getByRole("button", { name, exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);
    actions.push((await opened) ? "open" : page.context().pages().length === tabs ? "cancel" : "other");
    for (const tab of page.context().pages().slice(1)) await tab.close();
  }
  return actions;
}

test("the question shows the whole URL and an open and a cancel action, in English and in Japanese", async ({ shoryo, page }) => {
  const { part } = await prepare(shoryo, page);
  for (const language of ["en", "ja"]) {
    await page.locator(`[data-language="${language}"]`).click();
    await link(part, links.plain).click();
    await expect(dialog(page)).toContainText(links.plain);
    await page.keyboard.press("Escape");
    expect(await questionActions(page, part)).toEqual(expect.arrayContaining(["open", "cancel"]));
  }
});

test("the Japanese question says the connection is not encrypted", async ({ shoryo, page }) => {
  const { part } = await prepare(shoryo, page);
  await page.locator('[data-language="ja"]').click();
  await link(part, links.plain).click();
  await expect(dialog(page)).toContainText("暗号化されていない");
});

test("an http link asks first in an option's details and a reply, in past rounds too, and the click chooses nothing", async ({ shoryo, page }) => {
  await stubTheNetwork(page.context(), shoryo.url);
  const q = question("q1", "Which page?");
  // The second option is not the recommended one, so a click that chose it would show.
  q.options[1].description = [{ type: "text", body }];
  await shoryo.round({ subject: "Links", questions: [q] });
  await page.goto(shoryo.url);
  await action(card(page, "q1"), "open").click();
  await shoryo.op({ op: "ask", question: "q1", text: "Explain" });
  await shoryo.reply(1, { text: body });

  const asksAndCancels = async (scope) => {
    for (const press of [ways.click, ways["middle click"]]) {
      await press(link(scope, links.plain));
      await expect(dialog(page)).toContainText(links.plain);
      await dialog(page).getByRole("button", { name: "Cancel" }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(link(scope, links.plain)).toBeFocused();
      expect(page.context().pages()).toHaveLength(1);
    }
  };
  const current = card(page, "q1");
  const chosen = () => current.locator("input[type=radio]").evaluateAll((radios) => radios.map((radio) => radio.checked));
  const before = await chosen();
  await asksAndCancels(current.locator(".option-description").nth(1));
  expect(before.slice(0, 2)).toEqual([true, false]);
  expect(await chosen()).toEqual(before);
  await asksAndCancels(current.locator("[data-reply]"));

  await shoryo.op({ op: "choose", question: "q1", option: 0 });
  await shoryo.submit();
  await shoryo.round({ subject: "Next", questions: [question("q2", "Next?")] });
  await page.getByRole("tab", { name: "Past rounds" }).click();
  const past = page.locator("[data-past-question=q1]");
  await action(past, "open").click();
  await asksAndCancels(past.locator(".option-description").nth(1));
  await asksAndCancels(past.locator("[data-reply]"));
});
