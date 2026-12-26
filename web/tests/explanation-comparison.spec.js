import { test, expect } from "./fixtures.js";
import { question } from "./rounds.js";
import { card, action } from "./screen.js";

function graph(labels, links, trunk) {
  const id = i => `item${i}`;
  return {
    type:"flow", title:"経路の比較", role:"example", layout:"auto", main_path:trunk.map(id),
    nodes:labels.map((label,i)=>({id:id(i),kind:"process",label})),
    edges:links.map(([a,b,text])=>({from:id(a),to:id(b),...(text?{label:{text}}:{})})),
  };
}
const merge = graph(["申請一覧","提出された申請の詳細と添付資料を開く","申請に関する問い合わせの内容を確認","やり取りを開く","修正を依頼する画面"],
  [[0,1,"詳細"],[0,2,"新規の問い合わせ"],[0,3,"未読の返信がある場合"],[1,3,"以前のやり取りを見る"],[1,2,"新しく問い合わせを作る"],[2,3,"問い合わせを送信する"],[3,4,"修正が必要な時"]],[0,2,3,4]);
const order = graph(["注文を受ける","在庫を確保する","商品を発送する","欠品を連絡する","次の入荷を待つ"],
  [[0,1],[1,2],[0,3],[3,4]],[0,1,2]);

function fixed(source,positions,routes) {
  const {type,title,role}=source;
  const point=([x,y])=>({x,y});
  const nodes=source.nodes.map((n,i)=>({...n,width:240,height:80,position:point(positions[i])}));
  const edges=routes.map(([from_port,to_port,via,label],i)=>({
    ...source.edges[i], from_port,to_port,via:via.map(point),
    ...(label?{label:{...source.edges[i].label,position:point(label)}}:{}),
  }));
  return {type,title,role,nodes,edges};
}
const down = (x,y)=>["south","north",[],[x+86,y]];
const examples = [
  fixed(merge,[[1200,100],[1200,500],[1200,900],[1200,1300],[1200,1700]],[
    down(1200,300),["west","west",[[500,100],[500,900]],[730,75]],["east","east",[[1800,100],[1800,1300]],[1900,700]],
    ["west","west",[[800,500],[800,1300]],[900,750]],down(1200,700),down(1200,1100),down(1200,1500)]),
  fixed(merge,[[1000,100],[300,600],[1000,600],[1700,600],[1000,1400]],[
    ["west","north",[[300,100]],[580,75]],down(1000,350),["east","north",[[1700,100]],[1500,75]],
    ["south","south",[[300,1000],[1700,1000]],[1000,975]],["east","west",[],[640,575]],["east","west",[],[1350,575]],["east","east",[[2100,600],[2100,1400]],[2200,1000]]]),
  fixed(merge,[[1000,100],[300,600],[1000,600],[1000,1100],[1000,1600]],[
    ["west","north",[[300,100]],[580,75]],down(1000,350),["east","east",[[1500,100],[1500,1100]],[1600,600]],
    ["south","west",[[300,1100]],[600,1075]],["east","west",[],[640,575]],down(1000,850),down(1000,1350)]),
  merge,
  fixed(order,[[300,100],[300,500],[300,900],[900,500],[900,900]],[
    ["south","north",[]],["south","north",[]],["east","north",[[900,100]]],["south","north",[]]]),
  order,
];

test("fixed and generated routes at the same scale",async({page,shoryo},info)=>{
  const q=question("q1","経路を比較する");
  q.background=examples;
  await shoryo.round({subject:"Comparison",questions:[q]});
  await page.goto(shoryo.url);
  await action(card(page,"q1"),"open").click();
  const drawings=page.locator(".context svg.explanation-diagram:visible");
  await expect(drawings).toHaveCount(6);
  for(const [i,max] of [[3,4],[5,1]]){
    const paths=drawings.nth(i).locator("[data-edge]");
    await expect(paths).toHaveCount(examples[i].edges.length);
    const bends=await paths.evaluateAll(items=>{
      let count=0;
      for(const path of items){
        // Automatic routes are orthogonal with integer vertices, so each unit has one direction.
        let point=path.getPointAtLength(0), direction;
        const length=Math.round(path.getTotalLength());
        for(let step=1;step<=length;step++){
          const next=path.getPointAtLength(step);
          const angle=Math.atan2(Math.round(next.y)-Math.round(point.y),Math.round(next.x)-Math.round(point.x));
          if(direction!==undefined && angle!==direction) count++;
          direction=angle;
          point=next;
        }
      }
      return count;
    });
    expect(bends).toBeLessThanOrEqual(max);
  }
  await drawings.evaluateAll(svgs=>{
    const grid=document.createElement("div");
    grid.id="comparisons";
    grid.style.cssText="position:absolute;left:0;top:0;z-index:10000;background:var(--sheet);display:grid;grid-template-columns:repeat(2,max-content);gap:32px;padding:20px";
    ["A","B","C","自動配置（合流）","D","自動配置（分岐）"].forEach((title,i)=>{
      const figure=document.createElement("div");
      const svg=svgs[i].cloneNode(true);
      svg.removeAttribute("style");
      const box=svgs[i].getBBox();
      svg.setAttribute("viewBox",`${box.x-20} ${box.y-20} ${box.width+40} ${box.height+40}`);
      svg.setAttribute("width",box.width+40);
      svg.setAttribute("height",box.height+40);
      figure.append(title,svg);
      grid.append(figure);
    });
    document.body.append(grid);
  });
  await page.locator("#comparisons").screenshot({path:info.outputPath("flow-comparison.png")});
});
