import { h } from "../dom.js";
import { paint } from "./image-paint.js";

const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));
const unit = n => clamp(n, 0, 1);
export const at = ({ x, y }) => ({ left: `${100*x}%`, top: `${100*y}%` });

function shape(start, end, tool) {
  if (tool === "point") return { ...start, kind: "pin" };
  if (tool === "rect") return {
    kind: tool, x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
    endX: Math.max(start.x, end.x), endY: Math.max(start.y, end.y),
  };
  return { kind: tool, ...start, endX: end.x, endY: end.y };
}

export function imageStage(t, add) {
  const image = new Image();
  const canvas = h("canvas", { id: "screen", tabindex: 0, "aria-label": t("image.keys") });
  const cursor = h("span", { id: "cursor", hidden: true }, "+");
  const board = h("div", { id: "board" }, canvas, cursor);
  const bubble = h("div", { id: "bubble", hidden: true });
  const stage = h("div", { id: "stage" }, board, bubble);
  const zoom = h("small", { id: "zoom" });
  const error = h("span", { role: "alert" });
  let marks = [], selected, tool, start, drag, loaded = false;
  let factor = 1, dx = 0, dy = 0;
  let point = { x: .5, y: .5 };

  function layout() {
    zoom.textContent = `${Math.round(factor*100)}%`;
    if (!loaded) return;
    const w = stage.clientWidth, h = stage.clientHeight;
    const ratio = image.naturalWidth / image.naturalHeight;
    const fitWidth = Math.min(w - 40, (h - 40)*ratio, 1200);
    const width = Math.max(1, fitWidth) * factor;
    const height = Math.max(1, fitWidth / ratio) * factor;
    dx = clamp(dx, -(w+width)/2+32, (w+width)/2-32);
    dy = clamp(dy, -(h+height)/2+32, (h+height)/2-32);
    const left = (w-width)/2 + dx, top = (h-height)/2 + dy;
    stage.classList.toggle("fit", left >= 16 && top >= 16 && left+width <= w-16 && top+height <= h-16);
    Object.assign(board.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    if (!selected || bubble.hidden) return;
    const x = left + selected.x*width, y = top + selected.y*height;
    const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
    const right = x+24+bw < w && (selected.kind === "pin" || selected.endX <= selected.x);
    let bx = right ? x+24 : x-bw-24, by = y-24;
    if (bx < 4) {
      const below = selected.kind === "rect" ? top + selected.endY*height+12 : y+24;
      if (below+bh < h) { bx = x; by = below; }
      else if (y > bh+24) { bx = x; by = y-bh-24; }
      else bx = x+24;
    }
    bubble.style.left = `${clamp(bx,4,w-bw-4)}px`;
    bubble.style.top = `${clamp(by,0,h-bh-5)}px`;
  }

  function magnify(amount, x = 0, y = 0) {
    const next = clamp(factor*amount, .25, 8);
    dx = x + (dx-x)*next/factor;
    dy = y + (dy-y)*next/factor;
    factor = next;
    layout();
  }
  board.addEventListener("wheel", e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    magnify(e.deltaY < 0 ? 1.25 : .8, e.clientX-r.x-r.width/2, e.clientY-r.y-r.height/2);
  }, { passive: false });

  function repaint(end) {
    if (loaded) paint(canvas, image, start && end ? [...marks,shape(start,end,tool)] : marks);
  }
  image.onload = () => { loaded = true; repaint(); layout(); };
  image.onerror = () => { error.textContent = t("image.failed"); };
  function position(e) {
    const r = canvas.getBoundingClientRect();
    return { x: unit((e.clientX-r.x)/r.width), y: unit((e.clientY-r.y)/r.height) };
  }
  function finish(end) {
    const mark = shape(start, end, tool);
    start = null;
    cursor.hidden = true;
    if (mark.kind !== "pin" && mark.x === mark.endX && mark.y === mark.endY) return repaint();
    add(mark);
  }
  canvas.onpointerdown = e => {
    if (e.button || !e.isPrimary || !loaded) return;
    canvas.setPointerCapture(e.pointerId);
    cursor.hidden = true;
    if (tool === "move") drag = { x: e.clientX-dx, y: e.clientY-dy };
    else start = position(e);
  };
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    if (drag) { dx = e.clientX-drag.x; dy = e.clientY-drag.y; layout(); }
    else if (start) repaint(position(e));
  };
  canvas.onpointerup = e => {
    if (!e.isPrimary) return;
    drag = null;
    if (start) finish(position(e));
  };
  canvas.onpointercancel = () => { start = drag = null; repaint(); };
  canvas.onkeydown = e => {
    const direction = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }[e.key];
    if (direction) {
      e.preventDefault();
      const [x,y] = direction.map(n => n*(e.shiftKey ? 40 : 4));
      if (tool === "move") { dx += x; dy += y; layout(); return; }
      const r = canvas.getBoundingClientRect();
      point = { x: unit(point.x+x/r.width), y: unit(point.y+y/r.height) };
      Object.assign(cursor.style, at(point));
      cursor.hidden = false;
      repaint(point);
    } else if (e.key === "Enter" && tool !== "move" && loaded) {
      e.preventDefault();
      if (!start) start = point;
      else return finish(point);
      if (tool === "point") finish(point);
    }
  };
  const observer = new ResizeObserver(layout);
  observer.observe(stage);
  observer.observe(bubble);
  return {
    stage, board, bubble, canvas, error, dispose: () => observer.disconnect(),
    controls: [
      h("button", { id: "minus", onclick: () => magnify(.8) }, "−"), zoom,
      h("button", { id: "plus", onclick: () => magnify(1.25) }, "＋"),
      h("button", { id: "whole", onclick: () => { dx = dy = 0; factor = 1; layout(); } }, t("image.whole")),
    ],
    update(src, annotations, current, activeTool) {
      marks = annotations;
      selected = current;
      start = drag = null;
      tool = activeTool;
      board.style.cursor = tool === "move" ? "grab" : "crosshair";
      if (image.getAttribute("src") !== src) {
        loaded = false;
        error.textContent = "";
        canvas.width = 0;
        image.src = src;
      }
      repaint();
      layout();
    },
  };
}
