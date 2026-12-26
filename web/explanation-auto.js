import { h } from "./dom.js";
import { translator } from "./strings.js";
import { drawing, svgElement, textMetrics } from "./explanation-svg.js";
import { drawNodes, flowNodes } from "./explanation-flow.js";
import { validateDrawing } from "./explanation-layout-validation.js";

function transient(status) {
  return !status || status === 408 || status === 429 || status >= 500;
}

function retryLater(retry, delay, signal) {
  const timer = setTimeout(resume, delay);
  window.addEventListener("online", resume);
  signal?.addEventListener("abort", cancel);
  function cancel() {
    clearTimeout(timer);
    window.removeEventListener("online", resume);
    signal?.removeEventListener("abort", cancel);
  }
  function resume() {
    cancel();
    retry(Math.min(delay * 2, 30000));
  }
}

// Closing the card cancels measurements, but the topic still needs the confirmed failure.
const pendingReports = new Set();
function reportFailure(location, reason) {
  const key = JSON.stringify(location);
  if (pendingReports.has(key)) return;
  pendingReports.add(key);
  const body = JSON.stringify({...location, reason});
  async function send(delay) {
    const response = await fetch("./api/layout-failed", {method:"POST", body}).catch(()=>null);
    if (transient(response?.status)) retryLater(send, delay);
    else pendingReports.delete(key);
  }
  send(1000);
}

function measure(part, metrics, t) {
  const nodes = flowNodes(part, metrics, t);
  const labels = part.edges.map((edge,index) => {
    if (!edge.label) return null;
    try {
      const block = metrics.wrap(edge.label.text,192);
      const box = metrics.box(block);
      return { block, box, size:[Math.ceil(box.width)+2,Math.ceil(box.height)+2] };
    } catch (error) { throw new Error(`Edge ${index+1}: ${error.message}`); }
  });
  return { nodes, labels, dimensions:{
    nodes:nodes.map(n => [n.width,2*Math.ceil(n.height/2)]),
    edges:labels.map(label => label?.size ?? null),
  }};
}

function paint(svg, page, part, measured, metrics) {
  svg.replaceChildren();
  const draw = drawing(svg,metrics);
  drawNodes(page.nodes.map(({index,center:[x,y],size:[width,height]}) =>
    ({...measured.nodes[index],x,y,width,height})),draw);
  for (const {index,points,label} of page.routes) {
    const edge = part.edges[index];
    draw.arrow(points.map(([x,y]) => ({x,y})), {"data-edge":index},[edge.from,edge.to]);
    if (!label) continue;
    const [[x,y],[w,h]] = label;
    const {block,box} = measured.labels[index];
    const element = draw.text(block,x-box.x-box.width/2,y-box.y-box.height/2,{"data-edge-label":index});
    const actual = element.getBBox();
    if (actual.x < x-w/2 || actual.y < y-h/2 || actual.x+actual.width > x+w/2 || actual.y+actual.height > y+h/2) {
      measured.labels[index].box = {width:box.width,height:box.height,x:box.x+actual.x+actual.width/2-x,y:box.y+actual.y+actual.height/2-y};
      measured.dimensions.edges[index]=[Math.ceil(actual.width)+2,Math.ceil(actual.height)+2];
      throw new Error(`Edge ${index+1}: label outside measured bounds`);
    }
  }
  validateDrawing(draw.finish(page));
}

export class AutoFlow {
  constructor(part,lang,modal=false) {
    this.part=part;
    this.t=translator(lang);
    this.modal=modal;
    this.regions=[];
  }
  setReporting(enabled) {
    const resumed=enabled && this.reporting===false;
    this.reporting=enabled;
    if (resumed) this.refresh?.();
  }
  region(index,options) {
    const host=h("div",{class:"explanation-diagram-region"});
    this.regions.push({host,index,options});
    if (this.regions.length===1) requestAnimationFrame(()=>this.watch(host,options.signal));
    return host;
  }
  watch(host,signal) {
    if (signal.aborted || !host.isConnected) return;
    const probe=svgElement("svg",{class:"explanation-diagram",style:"position:absolute;visibility:hidden;width:0;height:0","aria-hidden":true},svgElement("text"));
    const signature=()=>{
      if (!host.isConnected || signal.aborted || document.hidden || !host.getClientRects().length || getComputedStyle(host).visibility!=="visible") return "";
      host.append(probe);
      const style=getComputedStyle(probe.firstChild);
      const key=[style.font,style.fontSize,style.letterSpacing,style.wordSpacing,window.devicePixelRatio,document.documentElement.dataset.theme].join("|");
      probe.remove();
      return key;
    };
    let previous, generation=0;
    const check=()=>{
      const key=signature();
      if (previous===key) return;
      previous=key;
      const current=++generation;
      if (!key) return;
      const valid=()=>current===generation && key===signature() && document.fonts.status==="loaded";
      const render=delay=>{
        if (valid()) this.render(valid,signal,()=>retryLater(render,delay,signal));
      };
      document.fonts.ready.then(()=>render(1000));
    };
    const refresh=()=>{previous=null;check();};
    this.refresh=refresh;
    const resize=new ResizeObserver(check);
    resize.observe(host);
    const observer=new MutationObserver(check);
    observer.observe(document.head,{childList:true,attributes:true,subtree:true,characterData:true});
    observer.observe(document.documentElement,{attributes:true});
    for(let p=host;p;p=p.parentElement) observer.observe(p,{attributes:true,attributeFilter:["class","hidden","style"]});
    document.addEventListener("visibilitychange",check,{signal});
    document.fonts.addEventListener("loadingdone",refresh,{signal});
    signal.addEventListener("abort",()=>{observer.disconnect();resize.disconnect();},{once:true});
    check();
  }
  async render(valid,signal,retry) {
    const {part,regions}=this;
    const {location}=part;
    const staging=regions.map(({host})=>{
      const svg=svgElement("svg",{class:"explanation-diagram",role:"img","aria-label":part.title,style:"position:absolute;visibility:hidden"});
      host.append(svg);
      return svg;
    });
    let network=false, status;
    try {
      const metrics=textMetrics(staging[0]);
      const measured=measure(part,metrics,this.t);
      metrics.dispose();
      if (!valid()) return;
      const request=async fold_group=>{
        network=true;
        const response=await fetch("./api/layout",{method:"POST",body:JSON.stringify({location,dimensions:measured.dimensions,fold_group}),signal});
        if (!response.ok) {
          status=response.status;
          throw new Error(`HTTP ${status}`);
        }
        if (!valid()) return;
        const {pages,reason}=await response.json();
        if (!valid()) return;
        network=false;
        if (reason) throw new Error(reason);
        return pages;
      };
      const pages=await request();
      if (!pages) return;
      for(const [i,{index}] of regions.entries()){
        let failure;
        let candidates=pages[index];
        while(candidates) {
          for(const candidate of candidates){
            try { paint(staging[i],candidate,part,measured,metrics); failure=null; break; }
            catch(error){ failure=error; }
          }
          if(!failure || candidates[0].folded_search) break;
          const folded=await request(index);
          if(!folded) return;
          candidates=folded[0];
        }
        if (failure) throw new Error(`Group ${index+1}: ${failure.message}`);
      }
      if (!valid()) return;
      regions.forEach(({host,options},i)=>{
        const svg=staging[i];
        svg.removeAttribute("style");
        host.replaceChildren(svg);
        options.onReady(svg);
      });
      staging.length=0;
    } catch(error) {
      if (!valid()) return;
      const message=network
        ? this.t("part.layout-unavailable") + (status ? ` (HTTP ${status})` : "")
        : error.message;
      regions.forEach(({host,options},i)=>{
        host.replaceChildren();
        if (!i) host.append(h("p",{role:"status","data-layout-failure":!network},message),
          h("pre",{class:"explanation-failure"},JSON.stringify(part.original,null,2)));
        options.onFailure();
      });
      if (network) {
        if (transient(status)) retry();
      } else if (!this.modal && this.reporting && valid()) {
        reportFailure(location,[...message].slice(0,512).join(""));
      }
    } finally {
      staging.forEach(svg=>svg.remove());
    }
  }
}
