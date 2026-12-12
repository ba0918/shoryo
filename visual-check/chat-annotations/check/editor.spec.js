import { readFile, mkdir, writeFile } from "node:fs/promises";
import { test } from "../../../web/tests/fixtures.js";
import { roundOne } from "../../../web/tests/rounds.js";

const sample = new URL("../sample/", import.meta.url);
const evidence = new URL("../evidence/", import.meta.url);
test.use({ configText: 'language = "ja"\ntheme = "light"' });

async function compare(page, expected, actual, name) {
  const result = await page.evaluate(async urls => {
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 820;
    const ctx = canvas.getContext("2d");
    const [before, after] = await Promise.all(urls.map(async url => {
      const img = new Image();
      img.src = url;
      await img.decode();
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, 1280, 820);
    }));
    const diff = ctx.createImageData(1280, 820);
    let count = 0;
    for (let i = 0; i < diff.data.length; i += 4) {
      if (before.data.slice(i, i + 4).some((v, j) => v !== after.data[i+j])) {
        count++;
        diff.data.set([255, 0, 0, 255], i);
      }
    }
    ctx.putImageData(diff, 0, 0);
    return { count, png: canvas.toDataURL().split(",")[1] };
  }, [expected, actual].map(b => `data:image/png;base64,${b.toString("base64")}`));
  console.log(name, result.count);
  if (name.startsWith("diff")) await writeFile(new URL(`${name}.png`, evidence), Buffer.from(result.png, "base64"));
  return result.count;
}

test("編集画面の差分と質問欄の配置", async ({ page, shoryo }) => {
  await mkdir(evidence, { recursive: true });
  await page.route("http://sample.test/**", route => route.fulfill({ path: new URL("index.html", sample).pathname }));
  const baselines = {};
  for (const mode of ["near", "side"]) {
    await page.goto(`http://sample.test/?sample=${mode}`);
    const saved = await readFile(new URL(`zoom-${mode}.png`, sample));
    const rendered = await page.screenshot();
    const changed = await compare(page, saved, rendered, `sample-${mode}`);
    if (changed) await writeFile(new URL(`baseline-${mode}.png`, evidence), rendered);
    baselines[mode] = changed ? rendered : saved;
  }
  const { data, marks } = await page.evaluate(() => ({
    data: sample.toDataURL(), marks: examples(),
  }));
  await shoryo.round(roundOne);
  await page.goto(shoryo.url);
  const image = { name: "dashboard.png", mimeType: "image/png", buffer: Buffer.from(data.split(",")[1], "base64") };
  await page.locator(".ask-box input[type=file]").setInputFiles([image, image]);
  for (const label of ["A", "B"]) {
    await page.locator(`[data-preview=${label}]`).click();
    for (const mark of marks) {
      await page.locator(`#${mark.kind}`).click();
      const r = await page.locator("#screen").boundingBox();
      await page.mouse.move(r.x + r.width * mark.x, r.y + r.height * mark.y);
      await page.mouse.down();
      if (mark.endX) await page.mouse.move(r.x + r.width * mark.endX, r.y + r.height * mark.endY);
      await page.mouse.up();
      await page.locator("#note").fill(mark.text);
      if (mark.kind !== "arrow") await page.locator("#save").click();
    }
    if (label === "A") {
      for (const mode of ["near", "side"]) {
        await page.locator(`#${mode}`).click();
        await page.mouse.move(0, 0);
        await page.locator("#note").evaluate(el => el.blur());
        const product = await page.screenshot();
        await writeFile(new URL(`zoom-${mode}.png`, evidence), product);
        await compare(page, baselines[mode], product, `diff-${mode}`);
      }
    } else {
      await page.locator("#note").fill("期間の表示を大きく");
      await page.locator("#list button").nth(1).click();
    }
    await page.locator("#remove").click();
    await page.locator("#done").click();
  }
  await page.setViewportSize({ width: 1280, height: 577 });
  await page.locator("[data-field=ask]").fill("画像Bの③を優先して直したい。");
  await writeFile(new URL("layout.png", evidence), await page.screenshot());
});
