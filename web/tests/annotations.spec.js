import { test, expect } from "./fixtures.js";
import { question, twoRounds } from "./rounds.js";
import { action, card, storedTopic, tab } from "./screen.js";

async function file(page, format = "png", width = 600, height = 360) {
  const mimeType = `image/${format}`;
  const data = await page.evaluate(({ width, height, mimeType }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas.toDataURL(mimeType).split(",")[1];
  }, { width, height, mimeType });
  return { name: `screen.${format}`, mimeType, buffer: Buffer.from(data, "base64") };
}

const field = page => page.locator("[data-field=ask]:visible");
const preview = (page, label) => page.locator(`.ask-box:visible [data-preview="${label}"]`);
async function attach(page, ...files) {
  await page.locator(".ask-box:visible input[type=file]").setInputFiles(files.length ? files : [await file(page)]);
}
async function draw(page, kind, x, y, endX = x, endY = y) {
  await page.locator(`#${kind}`).click();
  const r = await page.locator("#screen").boundingBox();
  await page.mouse.move(r.x + r.width*x, r.y + r.height*y);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width*endX, r.y + r.height*endY);
  await page.mouse.up();
  await expect(page.locator("#note")).toBeFocused();
}

test.beforeEach(async ({ page, shoryo }) => {
  await twoRounds(shoryo);
  await page.goto(shoryo.url);
});

test("paste, drop and select share four slots and allow an image-only follow-up", async ({ page, shoryo }) => {
  let posts = 0;
  page.on("request", req => { if (req.method() === "POST") posts++; });
  await field(page).press("Enter");
  for (const type of ["paste","drop"]) {
    await field(page).evaluate(async (el, type) => {
      const transfer = new DataTransfer();
      const blob = await new Promise(resolve => document.createElement("canvas").toBlob(resolve));
      transfer.items.add(new File([blob],"screen.png",{type:blob.type}));
      el.dispatchEvent(type === "paste" ? new ClipboardEvent(type,{clipboardData:transfer,bubbles:true})
        : new DragEvent(type,{dataTransfer:transfer,bubbles:true}));
    },type);
    await expect(preview(page,type === "paste" ? "A":"B")).toBeVisible();
  }
  await attach(page,await file(page,"jpeg"),await file(page,"webp"));
  await expect(preview(page,"D")).toBeVisible();
  await attach(page);
  await expect(page.locator(".ask-box:visible [role=alert]")).toContainText("4");
  await expect(preview(page,"E")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toBe(0);
  expect((await storedTopic(shoryo)).rounds.at(-1).asks).toEqual([]);
  expect(await page.locator(".ask-box:visible .attachments").evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await field(page).press("Enter");
  await expect(page.locator(".exchange [data-preview=D]")).toBeVisible();
  const first = (await shoryo.wait()).find(e => e.kind === "ask");
  expect(first.images.map(i => i.label)).toEqual(["A","B","C","D"]);
  await shoryo.reply(first.ask,{text:"More?"});
  await action(page,"follow-up").click();
  await attach(page);
  await expect(preview(page,"A")).toBeVisible();
  await action(card(page,"q2"),"ask").click();
  await expect(page.locator(".exchange [data-preview=A]")).toHaveCount(2);
  expect((await shoryo.wait()).at(-1)).toMatchObject({text:"", follows:first.ask,images:[{label:"A"}]});
});

test("the browser rejects oversized, disguised and damaged files without losing earlier previews",async ({page})=>{
  await attach(page,await file(page,"png",8192,1));
  await expect(preview(page,"A")).toBeVisible();
  const png = await file(page);
  for (const [input,reason] of [
    [await file(page,"png",8193,1),"8192"],
    [{...png,mimeType:"image/jpeg"},"PNG"],
    [{...png,buffer:png.buffer.subarray(0,45)},"image"],
    [{...png,buffer:Buffer.alloc(10*1024*1024+1)},"10 MiB"],
  ]) {
    await attach(page,input);
    await expect(page.locator(".ask-box:visible [role=alert]")).toContainText(reason);
    await expect(preview(page,"A")).toBeVisible();
    await expect(preview(page,"B")).toHaveCount(0);
  }
});

test("numbers, selection and cancellation survive draft recovery", async ({ page, shoryo }) => {
  await field(page).fill("画像Bの③");
  await attach(page,await file(page),await file(page));
  await preview(page,"B").click();
  await draw(page,"point",.5,.5);
  await page.locator("#note").fill("pin");
  await page.locator("#side").click();
  await expect(page.locator("#rail textarea")).toHaveValue("pin");
  await draw(page,"rect",.8,.7,.2,.1);
  expect(await page.locator(".pin.active").evaluate(el => parseFloat(el.style.left))).toBeCloseTo(20,0);
  await draw(page,"arrow",.7,.3,.4,.6);
  await page.locator("#note").fill("arrow");
  await page.locator("#list button").nth(1).click();
  await page.locator("#remove").click();
  await page.locator("#undo").click();
  await expect(page.locator(".pin")).toHaveCount(3);
  await page.locator("#list button").nth(1).click();
  await page.locator("#remove").click();
  await page.locator("#done").click();
  await page.locator("[data-delete-image=A]").click();
  await attach(page);
  await expect(preview(page,"C")).toBeVisible();
  await page.locator("[data-mark-link=B-3]").click();
  await expect(page.locator("#rail textarea")).toHaveValue("arrow");
  await page.locator("#note").fill("editing");
  await page.reload();
  await expect(page.locator("#note")).toHaveValue("editing");
  await page.locator("#cancel").click();
  await expect(field(page)).toHaveValue("画像Bの③");
  await expect(page.locator("[data-mark-link=B-3]")).toContainText("arrow");
  await preview(page,"B").click();
  await draw(page,"point",.8,.85);
  await expect(page.locator("#num")).toHaveText("4");
  await page.locator("#done").click();
  await field(page).press("Enter");
  await expect(page.locator(".exchange [data-preview=C]")).toBeVisible();
  const ask = (await shoryo.wait()).at(-1);
  expect(ask.images[0].annotations).toEqual([{kind:"pin",number:1,comment:"pin"},{kind:"arrow",number:3,comment:"arrow"},{kind:"pin",number:4,comment:""}]);
  expect(ask.text).toBe("画像Bの③");
});

async function pasteLargeImage(page) {
  await field(page).evaluate(async input => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1000;
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(canvas.width,canvas.height);
    for (let i = 0; i < pixels.data.length; i++) pixels.data[i] = (i * (i >> 9) ^ (i >> 3)) & 255;
    ctx.putImageData(pixels,0,0);
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob],"screen.png",{type:blob.type}));
    input.dispatchEvent(new ClipboardEvent("paste",{clipboardData:transfer,bubbles:true}));
  });
}

test("an attachment exceeding browser storage stays editable in memory", async ({page}) => {
  await limitStorage(page);
  await pasteLargeImage(page);
  await expect(page.locator(".ask-box:visible").getByRole("status")).toBeVisible();
  await preview(page,"A").click();
  await draw(page,"point",.5,.5);
  await page.locator("#note").fill("kept");
  await page.locator("#done").click();
  await expect(page.locator("[data-mark-link=A-1]")).toContainText("kept");
});

test("editing B as soon as C appears preserves both attachments and the comment on reload", async ({page}) => {
  await attach(page,await file(page),await file(page));
  await preview(page,"B").click();
  await draw(page,"point",.5,.5);
  await page.locator("#note").fill("original");
  await page.locator("#done").click();
  await page.locator("[data-delete-image=A]").click();
  await expect(preview(page,"A")).toHaveCount(0);
  const loaded = page.waitForEvent("load");
  await page.evaluate(() => {
    const ready = new MutationObserver(() => {
      if (!document.querySelector('[data-preview=C]:enabled')) return;
      ready.disconnect();
      document.querySelector("[data-mark-link=B-1]").click();
      const note = document.querySelector("#note");
      note.focus();
      note.select();
      document.execCommand("insertText",false,"new comment");
      location.reload();
    });
    ready.observe(document.body,{childList:true,subtree:true,attributes:true});
  });
  await pasteLargeImage(page);
  await loaded;
  await expect(page.locator("#note")).toHaveValue("new comment");
  await page.locator("#cancel").click();
  await expect(page.locator("[data-mark-link=B-1]")).toContainText("original");
  await expect(preview(page,"C")).toBeVisible();
});

test("reloading immediately after rapid comment input restores the last edit and its cancel point", async ({page}) => {
  await attach(page);
  await preview(page,"A").click();
  await draw(page,"point",.5,.5);
  await page.locator("#note").fill("original");
  await page.locator("#done").click();
  await page.locator("[data-mark-link=A-1]").click();
  const text = "A longer replacement comment typed before reload";
  const loaded = page.waitForEvent("load");
  await page.locator("#note").evaluate((note,text) => {
    note.select();
    for (const letter of text) document.execCommand("insertText", false, letter);
    location.reload();
  }, text);
  await loaded;
  await expect(page.locator("#note")).toHaveValue(text);
  await page.locator("#cancel").click();
  await expect(page.locator("[data-mark-link=A-1]")).toContainText("original");
});

test("an immediate reload cannot replay a stale comment over another tab's saved edit", async ({page,context,shoryo}) => {
  await attach(page);
  await preview(page,"A").click();
  await draw(page,"point",.5,.5);
  await page.locator("#note").fill("shared");
  const writer = await context.newPage();
  await writer.goto(shoryo.url);
  await expect(writer.locator("#note")).toHaveValue("shared");
  await writer.locator("#note").fill("newer edit");
  const loaded = page.waitForEvent("load");
  await page.locator("#note").evaluate(note => {
    note.select();
    document.execCommand("insertText", false, "stale edit");
    location.reload();
  });
  await loaded;
  await expect(page.locator("#note")).toHaveValue("newer edit");
});

for (const [width,height] of [[1,8192],[8192,1]]) {
  test(`the full ${width} by ${height} image fits inside the editor`, async ({page}) => {
    await attach(page,await file(page,"png",width,height));
    await preview(page,"A").click();
    const canvas = page.locator("#screen");
    await expect(canvas).toHaveJSProperty("width",width);
    const image = await canvas.boundingBox();
    const stage = await page.locator("#stage").boundingBox();
    expect(image.width).toBeGreaterThan(0);
    expect(image.height).toBeGreaterThan(0);
    expect(image.x).toBeGreaterThanOrEqual(stage.x);
    expect(image.y).toBeGreaterThanOrEqual(stage.y);
    expect(image.x + image.width).toBeLessThanOrEqual(stage.x + stage.width);
    expect(image.y + image.height).toBeLessThanOrEqual(stage.y + stage.height);
  });
}

test("zoom anchors the pointer and sends a mark at the same source pixel after panning", async ({ page }) => {
  const source = await file(page);
  await attach(page,source);
  const original = `data:${source.mimeType};base64,${source.buffer.toString("base64")}`;
  await preview(page,"A").click();
  const canvas = page.locator("#screen");
  const r = await canvas.boundingBox();
  const x = r.x+r.width*.4, y = r.y+r.height*.35;
  await canvas.dispatchEvent("wheel",{clientX:x,clientY:y,ctrlKey:true,deltaY:-100});
  const enlarged = await canvas.boundingBox();
  expect(enlarged.width).toBeGreaterThan(r.width);
  expect((x-enlarged.x)/enlarged.width).toBeCloseTo(.4);
  await canvas.dispatchEvent("wheel",{deltaY:100});
  expect(await canvas.boundingBox()).toEqual(enlarged);
  await canvas.dispatchEvent("wheel",{clientX:x,clientY:y,metaKey:true,deltaY:100});
  await expect(page.locator("#zoom")).toHaveText("100%");
  await page.locator("#minus").click();
  await expect(page.locator("#zoom")).toHaveText("80%");
  await page.locator("#plus").click();
  await canvas.dispatchEvent("wheel",{clientX:x,clientY:y,ctrlKey:true,deltaY:-100});
  await page.locator("#move").click();
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+30,y+25);
  await page.mouse.up();
  await page.locator("#point").click();
  await page.mouse.click(x+30,y+25);
  const note = page.locator("#note");
  await note.fill("line\n".repeat(30));
  await note.evaluate(el => { el.scrollTop = 0; });
  await note.hover();
  await page.mouse.wheel(0,100);
  await expect.poll(() => note.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(page.locator("#zoom")).toHaveText("125%");
  await page.locator("#whole").click();
  await expect(page.locator("#zoom")).toHaveText("100%");
  await page.locator("#done").click();
  await field(page).press("Enter");
  const img = page.locator(".exchange img");
  await expect(img).toBeVisible();
  expect(await img.evaluate(async (img, original) => {
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 600; c.height = 360;
    const ctx = c.getContext("2d");
    const source = new Image();
    source.src = original;
    await source.decode();
    ctx.drawImage(source,0,0);
    const before = ctx.getImageData(240,126,1,1).data;
    ctx.drawImage(img,0,0);
    return ctx.getImageData(240,126,1,1).data.some((v,i) => v !== before[i]);
  }, original)).toBe(true);
});

test("keyboard drawing, undo and moving; read-only history stays within the ask", async ({ page,shoryo }) => {
  await attach(page,await file(page),await file(page));
  await preview(page,"A").press("Enter");
  await page.locator("#plus").press("Enter");
  await page.locator("#move").press("Enter");
  const canvas = page.locator("#screen");
  const before = await canvas.boundingBox();
  await canvas.press("ArrowRight");
  expect((await canvas.boundingBox()).x).not.toBe(before.x);
  for (const tool of ["point","rect","arrow"]) {
    await page.locator(`#${tool}`).press("Enter");
    await canvas.press("ArrowRight");
    await canvas.press("Enter");
    if(tool!=="point"){
      await canvas.press("Shift+ArrowRight");
      await canvas.press("Shift+ArrowDown");
      await canvas.press("Enter");
    }
    await expect(page.locator("#note")).toBeFocused();
    await page.locator("#note").press("Escape");
  }
  await page.locator("#undo").press("Enter");
  await expect(page.locator(".pin")).toHaveCount(2);
  await page.locator("#done").press("Enter");
  await field(page).press("Enter");
  await expect(page.locator(".exchange [data-preview=A]")).toBeVisible();
  await attach(page);
  await expect(preview(page, "A")).toBeVisible();
  await field(page).press("Enter");
  await expect(page.locator(".exchange [data-preview=A]")).toHaveCount(2);
  for(const past of [false,true]){
    if(past){
      await shoryo.submit();
      await shoryo.round({subject:"Next",questions:[]});
      await shoryo.restart();
      await page.goto(shoryo.url);
      await tab(page,"past").click();
      await action(page.locator('[data-round-choice="2"]'),"choose-round").click();
    }
    const opener=page.locator(".exchange:visible [data-preview=A]").first();
    await opener.click();
    await expect(page.locator("#done")).toHaveCount(0);
    await page.locator("#plus").click();
    const zoom=await page.locator("#zoom").textContent();
    const marked = await page.locator("#screen").evaluate(el => el.toDataURL());
    await page.locator("#toggle-marks").click();
    await expect(page.locator("#toggle-marks")).toHaveAttribute("aria-pressed","false");
    await expect.poll(() => page.locator("#screen").evaluate(el => el.width > 0 && el.toDataURL())).not.toBe(marked);
    await expect(page.locator("#screen")).toHaveAttribute("width", "600");
    expect(await page.locator("#screen").evaluate(el => el.getContext("2d").getImageData(302,180,1,1).data[3])).toBe(0);
    await page.locator("#next-image").click();
    await expect(page.locator("#next-image")).toBeDisabled();
    await expect(page.locator("#zoom")).toHaveText(zoom);
    await page.locator("#prev-image").click();
    await expect(page.locator("#prev-image")).toBeDisabled();
    const close = page.locator("#cancel");
    const bounds = await close.boundingBox();
    const viewer = await page.locator("#editor").boundingBox();
    expect(bounds.y + bounds.height).toBeLessThan((await page.locator("#editor nav").boundingBox()).y);
    expect(bounds.x).toBeGreaterThan(viewer.x + viewer.width / 2);
    await close.click();
    await expect(opener).toBeFocused();
    await opener.click();
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  }
});

test("a failed attachment or send preserves the draft only on its question",async ({page,context,shoryo})=>{
  await field(page).fill("keep");
  await attach(page);
  await expect(preview(page,"A")).toBeVisible();
  await attach(page,{name:"bad.png",mimeType:"image/png",buffer:Buffer.from("bad")});
  await expect(page.locator(".ask-box:visible [role=alert]")).toContainText("bad.png");
  await page.locator("[data-select-question=q4]").click();
  await expect(preview(page,"A")).toHaveCount(0);
  await expect(field(page)).toHaveValue("");
  await page.locator("[data-select-question=q2]").click();
  await context.setOffline(true);
  await field(page).press("Enter");
  await expect(page.locator(".ask-box:visible [role=alert]")).toContainText("A");
  await context.setOffline(false);
  await page.reload();
  await expect(field(page)).toHaveValue("keep");
  await expect(preview(page,"A")).toBeVisible();
  await field(page).press("Enter");
  await expect(page.locator(".exchange [data-preview=A]")).toBeVisible();
  await page.reload();
  await expect(field(page)).toHaveValue("");
  await expect(preview(page,"A")).toHaveCount(0);
  expect((await shoryo.wait()).filter(e=>e.kind==="ask")).toHaveLength(1);
});

async function stampAll(shoryo) {
  for (const question of (await storedTopic(shoryo)).rounds.at(-1).questions)
    await shoryo.op({op:"stamp",question:question.id,stamped:true});
}

test("a pending answer submission blocks new drafts and a failed send restores editing", async ({page,shoryo}) => {
  await stampAll(shoryo);
  await field(page).fill("confirmed");
  await action(page,"send").click();
  const held = new Promise(resolve => page.route("**/api/op", route => resolve(route)));
  await action(page,"confirm-send").click();
  const request = await held;
  try {
    expect(await field(page).isEditable()).toBe(false);
  } finally {
    await request.abort();
  }
  await expect(field(page)).toBeEditable();
  await expect(field(page)).toHaveValue("confirmed");
});

test("answer confirmation reads another tab's draft and requires reconfirmation after changes", async ({page,context,shoryo}) => {
  await stampAll(shoryo);
  const writer = await context.newPage();
  await writer.goto(shoryo.url);
  await attach(writer);
  await expect(preview(writer,"A")).toBeVisible();
  await action(page,"send").click();
  const back = page.locator("[data-return-draft=q2]");
  await expect(back).toBeVisible();
  await field(writer).fill("newer text");
  await action(page,"confirm-send").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await back.click();
  await expect(field(page)).toHaveValue("newer text");
  await expect(preview(page,"A")).toBeVisible();
  expect((await storedTopic(shoryo)).rounds.at(-1).submitted).toBe(false);
});

async function typeAndReload(page, follow = false) {
  const loaded = page.waitForEvent("load");
  await field(page).evaluate(async (input, follow) => {
    for (const letter of "latest question before reload") {
      input.value += letter;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    }
    if (follow) document.querySelector('[data-action="follow-up"]').click();
    location.reload();
  }, follow);
  await loaded;
}

test("the first text-only draft survives reload during input", async ({page}) => {
  await typeAndReload(page);
  await expect(field(page)).toHaveValue("latest question before reload");
});

test("reload keeps the latest question and follow-up with its attachment", async ({page,shoryo}) => {
  await field(page).fill("first");
  await field(page).press("Enter");
  const first = (await shoryo.wait()).find(e => e.kind === "ask");
  await shoryo.reply(first.ask,{text:"More?"});
  await expect(action(page,"follow-up")).toBeVisible();
  await attach(page);
  await expect(preview(page,"A")).toBeVisible();
  await typeAndReload(page,true);
  await expect(field(page)).toHaveValue("latest question before reload");
  await expect(action(page,"cancel-follow-up")).toBeVisible();
  await expect(preview(page,"A")).toBeVisible();
});

test("a stale first write cannot revive a draft sent in another tab", async ({page,context,shoryo}) => {
  await field(page).waitFor();
  const writer = await context.newPage();
  await writer.goto(shoryo.url);
  await field(writer).fill("sent elsewhere");
  await field(writer).press("Enter");
  await expect(field(writer)).toHaveValue("");
  await typeAndReload(page);
  await expect(field(page)).toHaveValue("");
});

test("a stale tab cannot overwrite a newer attachment with a text-only draft", async ({page,context,shoryo}) => {
  const writer = await context.newPage();
  await writer.goto(shoryo.url);
  await field(writer).waitFor();
  await attach(page);
  await expect(preview(page,"A")).toBeVisible();
  await field(writer).fill("concurrent edit");
  await expect(writer.locator(".ask-box:visible").getByRole("status")).toBeVisible();
  await expect(field(writer)).toHaveValue("concurrent edit");
  await page.reload();
  await expect(preview(page,"A")).toBeVisible();
});

test("a successful ask cannot delete another tab's newer draft", async ({page,context,shoryo}) => {
  await field(page).fill("first");
  const writer = await context.newPage();
  await writer.goto(shoryo.url);
  await expect(field(writer)).toHaveValue("first");
  const held = new Promise(resolve => page.route("**/api/op", route => resolve(route)));
  await field(page).press("Enter");
  const request = await held;
  await field(writer).fill("second");
  await request.continue();
  await expect(page.locator(".exchange")).toContainText("first");
  await page.reload();
  await expect(field(page)).toHaveValue("second");
});

for (const next of ["send","open another image"]) {
  test(`after cancelling confirmation, ${next} resumes the unfinished annotation first`, async ({page,context,shoryo}) => {
    await stampAll(shoryo);
    const writer = await context.newPage();
    await writer.goto(shoryo.url);
    await attach(writer,await file(writer),await file(writer));
    await preview(writer,"A").click();
    await draw(writer,"point",.5,.5);
    await writer.locator("#note").fill("unfinished");
    await action(page,"send").click();
    await action(page,"cancel-send").click();
    if (next === "send") await field(page).press("Enter");
    else await preview(page,"B").click();
    await expect(page.locator("#note")).toHaveValue("unfinished");
    expect((await storedTopic(shoryo)).rounds.at(-1).asks).toEqual([]);
    await page.locator("#done").click();
    await expect(page.locator("[data-mark-link=A-1]")).toContainText("unfinished");
    await field(page).press("Enter");
    await expect(page.locator(".exchange")).toContainText("unfinished");
  });
}

test("deleting an image being edited in another tab leaves the remaining draft usable", async ({page,context,shoryo}) => {
  await stampAll(shoryo);
  const writer = await context.newPage();
  await writer.goto(shoryo.url);
  await field(writer).fill("keep this");
  await attach(writer,await file(writer),await file(writer));
  await preview(writer,"A").click();
  await draw(writer,"point",.5,.5);
  await action(page,"send").click();
  await action(page,"cancel-send").click();
  await page.locator("[data-delete-image=A]").click();
  await expect(preview(page,"A")).toHaveCount(0);
  await page.reload();
  await expect(field(page)).toHaveValue("keep this");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(preview(page,"A")).toHaveCount(0);
  await preview(page,"B").click();
  await expect(page.locator("#screen")).toBeVisible();
});

test("submission in another tab retires the editor before the next round", async ({page,context,shoryo}) => {
  await stampAll(shoryo);
  const sender = await context.newPage();
  await sender.goto(shoryo.url);
  await field(sender).waitFor();
  await attach(page);
  await preview(page,"A").click();
  await draw(page,"point",.5,.5);
  await action(sender,"send").click();
  await action(sender,"confirm-send").click();
  await expect(field(sender)).toHaveCount(0);
  await shoryo.round({subject:"Next",questions:[question("next","New question?")]});
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await field(page).fill("next draft");
  await page.reload();
  await expect(field(page)).toHaveValue("next draft");
  await expect(preview(page,"A")).toHaveCount(0);
});

test("sending answers discards unsent asks only after success",async ({page,context,shoryo})=>{
  await field(page).fill("private draft");
  await attach(page);
  await expect(preview(page,"A")).toBeVisible();
  await stampAll(shoryo);
  await page.locator("[data-select-question=q4]").click();
  await action(page,"send").click();
  await page.locator("[data-return-draft=q2]").click();
  await expect(field(page)).toBeFocused();
  await action(page,"send").click();
  await context.setOffline(true);
  const failed = page.waitForEvent("requestfailed", req => req.url().endsWith("/api/op"));
  await action(page,"confirm-send").click();
  await failed;
  await expect(page.locator("[data-return-draft]")).toHaveCount(0);
  await context.setOffline(false);
  await page.reload();
  await expect(preview(page,"A")).toBeVisible();
  await action(page,"send").click();
  await action(page,"confirm-send").click();
  await expect(field(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator("[data-wait-footer]")).toBeVisible();
  await expect(action(page,"send")).toHaveCount(0);
  const events=await shoryo.wait();
  expect(events.at(-1).kind).toBe("submitted");
  expect(JSON.stringify(events)).not.toContain("private draft");
  expect(events.some(e=>e.kind==="ask")).toBe(false);
});

async function limitStorage(page) {
  const browser = await page.context().newCDPSession(page);
  const origin = new URL(page.url()).origin;
  await browser.send("Storage.overrideQuotaForOrigin", { origin, quotaSize: 128 * 1024 });
  return () => browser.send("Storage.overrideQuotaForOrigin", { origin });
}

test("a successful ask after quota failure clears the previous saved text", async ({page}) => {
  await limitStorage(page);
  await field(page).fill("previous");
  await page.reload();
  await expect(field(page)).toHaveValue("previous");
  await field(page).fill("large question ".repeat(20000));
  await expect(page.locator(".ask-box:visible").getByRole("status")).toBeVisible();
  await field(page).press("Enter");
  await expect(page.locator(".exchange")).toBeVisible();
  await expect(field(page)).toHaveValue("");
  await page.reload();
  await expect(field(page)).toHaveValue("");
});

test("an edit queued immediately behind an oversized paste is saved", async ({page,context,shoryo}) => {
  await limitStorage(page);
  await field(page).fill("previous");
  await field(page).evaluate(async input => {
    for (const text of ["large paste ".repeat(30000), "shorter"]) {
      input.value = text;
      input.dispatchEvent(new Event("input",{bubbles:true}));
      await Promise.resolve();
    }
  });
  const reader = await context.newPage();
  await reader.goto(shoryo.url);
  await expect(field(reader)).toHaveValue("shorter");
  await field(page).evaluate(input => {
    for (const text of ["large paste ".repeat(30000), "final"]) {
      input.value = text;
      input.dispatchEvent(new Event("input",{bubbles:true}));
    }
  });
  await page.reload();
  await expect(field(page)).toHaveValue("final");
});

test("sending after quota failure preserves a concurrent replacement", async ({page,context,shoryo}) => {
  const restore = await limitStorage(page);
  await field(page).fill("previous");
  const writer = await context.newPage();
  await writer.goto(shoryo.url);
  await expect(field(writer)).toHaveValue("previous");
  await field(page).fill("large question ".repeat(20000));
  await expect(page.locator(".ask-box:visible").getByRole("status")).toBeVisible();
  await restore();
  await field(writer).fill("replacement");
  await field(page).press("Enter");
  await expect(page.locator(".exchange")).toBeVisible();
  await expect(field(page)).toHaveValue("replacement");
  await page.reload();
  await expect(field(page)).toHaveValue("replacement");
});

test("saving resumes after quota is restored", async ({page}) => {
  const restore = await limitStorage(page);
  await field(page).fill("previous");
  await field(page).fill("large question ".repeat(20000));
  const warning = page.locator(".ask-box:visible").getByRole("status");
  await expect(warning).toBeVisible();
  await restore();
  await field(page).fill("recovered");
  await expect(warning).not.toBeVisible();
  await page.reload();
  await expect(field(page)).toHaveValue("recovered");
});

test("running out of storage while editing warns without losing the selected comment", async ({page}) => {
  await limitStorage(page);
  await field(page).fill("in memory");
  await attach(page);
  await preview(page,"A").click();
  await draw(page,"point",.5,.5);
  const warning = page.getByRole("dialog").getByRole("status");
  await expect(warning).not.toBeVisible();
  const comment = "still editing ".repeat(30000);
  await page.locator("#note").fill(comment);
  await expect(warning).toBeVisible();
  await expect(page.locator("#note")).toBeFocused();
  await expect(page.locator("#note")).toHaveValue(comment);
  await page.keyboard.type("more");
  await expect(page.locator("#note")).toHaveValue(comment + "more");
  await page.locator("#cancel").click();
  await expect(page.locator(".ask-box:visible").getByRole("status")).not.toBeVisible();
  await expect(field(page)).toHaveValue("in memory");
  await expect(preview(page,"A")).toBeVisible();
});

test("drafts are scoped by repository, topic and round; labels continue beyond Z", async ({page}) => {
  await field(page).waitFor();
  expect(await page.evaluate(async () => {
    const { AskDrafts, imageLabel } = await import("./ask-drafts.js");
    const owner = async (repository, name, number) => {
      const drafts = new AskDrafts({ repository, name }, { number, questions:[{id:"q"}] }, () => {});
      await drafts.restore();
      return drafts;
    };
    (await owner("r","a",1)).save("q",{text:"private"});
    const others = await Promise.all([owner("r","b",1),owner("s","a",1),owner("r","a",2)]);
    return [others.map(o => o.unsent("q")), [25,26,27].map(imageLabel)];
  })).toEqual([[false,false,false],["Z","AA","AB"]]);
});
