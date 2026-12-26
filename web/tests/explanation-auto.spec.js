import { test, expect } from "./fixtures.js";
import { question } from "./rounds.js";
import { card, action } from "./screen.js";

function flow() {
  return { type:"flow",layout:"auto",role:"example",title:"注文処理",main_path:["a","b"],
    nodes:[{id:"a",kind:"decision",label:"注文内容を確認する"},{id:"b",kind:"process",label:"発送先を確認する"},
      {id:"c",kind:"start",label:"受付"},{id:"d",kind:"end",label:"対象外"}],
    edges:[{from:"a",to:"b",label:{text:"通常配送"}},{from:"a",to:"b",label:{text:"当日配送"}},
      {from:"c",to:"a"},{from:"b",to:"c",label:{text:"入力を再確認する"}}],edge_groups:[[2,1],[3,4]] };
}
async function open(page,shoryo) {
  await page.goto(shoryo.url);
  await action(card(page,"q1"),"open").click();
}
test("the measured drawing keeps text clear of lines and heads at both font sizes and themes", async ({page,shoryo})=>{
  const q=question("q1","Which route?");
  const part=flow();
  part.nodes[0].label="注文内容と発送先の確認が終わっていますか";
  part.edges[3].label.text="発送先に不足がある場合は入力内容を確認する";
  const manual={type:"flow",title:"Fixed",role:"example",nodes:[{id:"old",label:"旧図",kind:"process",position:{x:320,y:90}}],edges:[]};
  q.background=[part,manual];
  await shoryo.round({subject:"Orders",questions:[q]});
  await shoryo.restart();
  await open(page,shoryo);
  await expect(page.locator("[data-node=old]")).toHaveAttribute("x","230");
  for(const theme of ["light","dark"]) {
    await page.emulateMedia({colorScheme:theme});
    for(const size of [14,28]){
      const response=page.waitForResponse(r=>r.url().endsWith("/api/layout"));
      await page.addStyleTag({content:`.flow-pages .explanation-diagram text {font-size:${size}px;letter-spacing:${theme==="light"?0.01:0.02}px}`});
      await response;
      const diagrams=page.locator(".flow-pages svg[role=img]:visible");
      await expect(diagrams).toHaveCount(2);
      await expect(diagrams.locator("[data-node-label=a]")).toHaveText([part.nodes[0].label,part.nodes[0].label]);
      await expect(diagrams.locator("[data-edge-label='3']")).toHaveText(part.edges[3].label.text);
      const violations=await diagrams.evaluateAll((diagrams,size)=>{
        const errors=[];
        for(const svg of diagrams){
          const texts=[...svg.querySelectorAll("text")];
          const paths=[...svg.querySelectorAll("path")];
          for(const el of texts){
            const b=el.getBBox();
            if(parseFloat(getComputedStyle(el).fontSize)!==size||b.width<=0||b.height<=0)errors.push("text size");
            const gap=p=>Math.hypot(Math.max(0,b.x-p.x,p.x-b.x-b.width),Math.max(0,b.y-p.y,p.y-b.y-b.height));
            for(const path of paths){
              for(let i=0;i<=path.getTotalLength();i+=1)if(gap(path.getPointAtLength(i))<4.75)errors.push(el.textContent);
              for(const p of path.nextElementSibling.points)if(gap(p)<4)errors.push("arrowhead");
            }
            if(el.dataset.nodeLabel==="a"){
              const d=svg.querySelector("[data-node=a]").getBBox();
              for(const x of [b.x,b.x+b.width])for(const y of [b.y,b.y+b.height]){
                if(Math.abs((x-d.x)/d.width-.5)+Math.abs((y-d.y)/d.height-.5)>.501)errors.push("diamond");
              }
            }
          }
        }
        return errors;
      },size);
      expect(violations).toEqual([]);
    }
  }
  expect(await shoryo.waitAfter([],0)).toEqual([]);
});

test("a temporary layout outage shows the source and recovers without a failure event",async({page,shoryo})=>{
  await page.setViewportSize({width:320,height:800});
  const q=question("q1","Which route?");q.options[0].description=[flow()];
  await shoryo.round({subject:"Orders",questions:[q]});
  await page.clock.install();
  let unavailable=true;
  await page.route("**/api/layout",route=>unavailable ? route.fulfill({status:503}) : route.continue());
  await open(page,shoryo);
  const reason=page.locator(".option-description [role=status]");
  await expect(reason).toBeVisible();
  await expect(reason).toHaveText(/\S/);
  await expect(page.locator(".explanation-failure")).toContainText("通常配送");
  const fitsCard=()=>card(page,"q1").evaluate(el=>el.scrollWidth<=el.clientWidth);
  expect(await fitsCard()).toBe(true);
  unavailable=false;
  await page.clock.fastForward(30000);
  await expect(page.locator(".option-description [data-node=a]")).toHaveCount(2);
  await expect(page.locator(".explanation-failure")).toHaveCount(0);
  expect(await fitsCard()).toBe(true);
  expect(await shoryo.waitAfter([],0)).toEqual([]);
});

test("closing a card during a temporary report outage still blocks end until acknowledgement",async({page,shoryo})=>{
  const q=question("q1","Which route?");q.background=[flow()];
  await shoryo.round({subject:"Orders",questions:[q]});
  await page.clock.install();
  await open(page,shoryo);
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route("**/api/layout-failed",async route=>{
    await gate;
    await route.fulfill({status:500});
  },{times:1});
  const pending=page.waitForRequest("**/api/layout-failed");
  await page.addStyleTag({content:".explanation-diagram text{font-size:420px}"});
  const request=await pending;
  try { await action(card(page,"q1"),"open").click(); }
  finally { release(); }
  await request.response();
  await page.clock.fastForward(30000);
  const events=await shoryo.wait();
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({kind:"layout_failed",revision:0,part:"background[0]"});
  await shoryo.submit();
  await expect(shoryo.end()).rejects.toThrow();
  await shoryo.waitAfter([events[0].id],0);
  await shoryo.end();
});

test("a hidden card waits for visible measurements before reporting",async({page,shoryo})=>{
  const q=question("q1","Which route?");q.background=[flow()];
  await shoryo.round({subject:"Orders",questions:[q]});
  await open(page,shoryo);
  await expect(page.locator(".context [data-node=a]").first()).toBeVisible();
  await page.getByRole("tab",{name:"Map",exact:true}).click();
  await page.addStyleTag({content:".explanation-diagram text{font-size:420px}"});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(await shoryo.waitAfter([],0)).toEqual([]);
  await page.getByRole("tab",{name:"Current round",exact:true}).click();
  await expect(page.locator("[data-layout-failure]")).toBeVisible();
  expect((await shoryo.wait())[0].part).toBe("background[0]");
});
test("failure is deferred while the browser is still loading fonts",async({page,shoryo})=>{
  const q=question("q1","Which route?");q.background=[flow()];
  await shoryo.round({subject:"Orders",questions:[q]});
  await open(page,shoryo);
  await expect(page.locator(".context [data-node=a]").first()).toBeVisible();
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route("**/pending.woff",async route=>{await gate;await route.continue();});
  const pending=page.waitForRequest("**/pending.woff");
  const style=await page.addStyleTag({content:`@font-face{font-family:Pending;src:url(./pending.woff)} body{font-family:Pending} .explanation-diagram text{font-size:420px}`});
  await pending;
  try{
    expect(await page.evaluate(()=>document.fonts.status)).toBe("loading");
    expect(await shoryo.waitAfter([],0)).toEqual([]);
    await style.evaluate(el=>el.remove());
  } finally {release();}
  await page.evaluate(()=>document.fonts.ready);
  await expect(page.locator(".context [data-node=a]").first()).toBeVisible();
  expect(await shoryo.waitAfter([],0)).toEqual([]);
});
test("split flows retain parallel conditions, isolated nodes and individual zoom in history",async({page,shoryo})=>{
  const q=question("q1","Which route?");
  q.background=[flow()]; q.options[0].description=[flow()];
  await shoryo.round({subject:"Orders",questions:[q]});
  await open(page,shoryo);
  await shoryo.op({op:"ask",question:"q1",text:"More?"});
  await shoryo.reply(1,{parts:[flow()]});
  for(const past of [false,true]){
    if(past){
      await shoryo.submit();
      await shoryo.round({subject:"Next",questions:[question("q2","Next?")]});
      await page.getByRole("tab",{name:"Past rounds"}).click();
      await action(page.locator("[data-past-question=q1]"),"open").click();
    }
    const scope=past?page.locator("[data-past-question=q1]"):card(page,"q1");
    for(const location of [".context",".option-description","[data-reply]"]){
      const block=scope.locator(location).first();
      await expect(block.locator("svg.explanation-diagram")).toHaveCount(2);
      await expect(block.locator("[data-edge-label]")).toHaveText(["通常配送","当日配送","入力を再確認する"]);
      await expect(block.locator("[data-node=d]")).toHaveCount(1);
      await expect(block.locator("strong").last()).toContainText("2/2");
      const button=block.locator("[data-focus^=enlarge-]").last();
      await button.click();
      await expect(page.locator("[data-explanation-dialog] [data-node=c]")).toHaveCount(1);
      await page.keyboard.press("Escape");await expect(button).toBeFocused();
    }
  }
});

test("only a visible failure is reported and a repair reaches both browsers and survives restart",async({page,browser,shoryo})=>{
  const q=question("q1","Which route?");
  const part=flow();delete part.edge_groups;
  q.background=[{type:"text",body:"Before"},part,{type:"text",body:"After"}];
  await shoryo.round({subject:"Orders",questions:[q]});
  await shoryo.op({op:"note",question:"q1",text:"draft"});
  await shoryo.op({op:"stamp",question:"q1",stamped:true});
  const other=await browser.newPage();
  await open(page,shoryo);await open(other,shoryo);
  const graphs=p=>p.locator(".context svg.explanation-diagram:visible");
  await expect(graphs(page).locator("[data-edge]")).toHaveCount(4);
  await page.locator(".context .explanation-inline-surface").press("ArrowRight");
  const position=()=>graphs(page).evaluate(svg=>svg.style.transform);
  const moved=await position();
  const large=await other.addStyleTag({content:".explanation-diagram text {font-size:28px}"});
  await expect(graphs(other).locator("[data-node=a]")).toBeVisible();
  await expect.poll(()=>graphs(other).locator("text").first().evaluate(el=>getComputedStyle(el).fontSize)).toBe("28px");
  expect(await shoryo.waitAfter([],0)).toEqual([]);
  await page.locator(".context [data-focus^=enlarge-]").click();
  const extreme=await other.addStyleTag({content:".explanation-diagram text {font-size:420px}"});
  await expect(other.locator("[data-layout-failure]")).toBeVisible();
  await expect(other.locator(".explanation-failure")).toContainText("通常配送");
  const events=await shoryo.wait();expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({kind:"layout_failed",revision:0,part:"background[1]"});
  await shoryo.op({op:"stamp",question:"q1",stamped:false});
  await expect(page.locator("[data-stamp=person]")).toHaveCount(0);
  expect(await position()).toBe(moved);
  await shoryo.op({op:"stamp",question:"q1",stamped:true});
  await extreme.evaluate(el=>el.remove());await large.evaluate(el=>el.remove());
  await shoryo.relayout(events[0].id,flow().edge_groups);
  for(const p of [page,other])await expect(graphs(p)).toHaveCount(2);
  await expect(page.locator("[data-explanation-dialog] strong, [data-explanation-dialog] h2").first()).toContainText("1/2");
  await page.keyboard.press("Escape");
  await other.close();
  await shoryo.restart();
  await open(page,shoryo);
  await expect(graphs(page)).toHaveCount(2);
  await expect(page.locator("[data-stamp=person]").first()).toBeVisible();
  await page.addStyleTag({content:".explanation-diagram text {font-size:420px}"});
  await expect(page.locator("[data-layout-failure]")).toHaveCount(1);
  await expect.poll(async()=> (await shoryo.waitAfter([],0)).map(e=>e.revision)).toEqual([0,1]);
  const view=await (await page.request.get(`${shoryo.url}api/view`)).json();
  expect(view.topic.rounds[0].questions[0].answer.note).toBe("draft");
});
