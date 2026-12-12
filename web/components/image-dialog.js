import { h } from "../dom.js";
import { translator } from "../strings.js";
import { imageStage, at } from "./image-stage.js";

export function imageDialog(data, emit) {
  const t = translator(data.lang);
  const title = t(data.edit ? "image.edit" : "image.view");
  const tag = h("small", { class: "tag" });
  const header = h("header", {}, h("strong", {}, title), tag);
  const nav = h("nav");
  const area = imageStage(t, mark => add(mark));
  const { stage, bubble, board, canvas } = area;
  const space = h("div", { id: "space" }, stage);
  const body = h("section", { id: "editor" }, header, nav, area.error, space);
  const dialog = { label: title, attrs: { "data-images": true }, body, dispose: area.dispose };
  const button = (id, label, onclick, cls) => h("button", { id, onclick, class: cls }, label);
  const close = () => emit({ type: "close-dialog" });
  if (!data.edit) {
    let index = data.index, show = true;
    const prev = button("prev-image", t("image.prev"), () => { index--; display(); });
    const next = button("next-image", t("image.next"), () => { index++; display(); });
    const toggle = button("toggle-marks", t("image.toggle"), () => { show = !show; display(); });
    nav.append(prev, next, ...area.controls, toggle);
    header.append(button("cancel", [h("span", { "aria-hidden": "true" }, "× "), t("dialog.close")], close, "push"));
    function display() {
      const image = data.images[index];
      tag.textContent = t("image.name", image);
      prev.disabled = !index;
      next.disabled = index === data.images.length-1;
      toggle.setAttribute("aria-pressed", String(show));
      toggle.classList.toggle("on", show);
      area.update(show ? image.url : image.original, [], null, "move");
    }
    display();
    return dialog;
  }

  const { id, images: [image] } = data;
  let { mode } = data;
  let edit = structuredClone(data.edit);
  const name = kind => t(`image.${kind === "pin" ? "point" : kind}`);
  tag.textContent = t("image.name", image);
  const near = button("near", t("image.near"), () => switchMode("near"));
  const side = button("side", t("image.side"), () => switchMode("side"));
  header.append(h("div", { class: "row push" }, near, side));
  const tools = ["point","rect","arrow"].map((kind,i) => button(kind,
    ["❶　","□　","↗　"][i]+name(kind), () => change({ tool: kind, selected: null })));
  const undo = button("undo", t("image.undo"), () => {
    const history = edit.history.slice(0,-1);
    const last = edit.history.at(-1);
    const annotations = last.removed
      ? [...edit.annotations,last.removed].sort((a,b) => a.number-b.number)
      : edit.annotations.filter(a => a.number !== last.added);
    change({ annotations, history, selected: null });
  });
  const move = button("move", t("image.move"), () => change({ tool: "move", selected: null }));
  const hint = h("small", { id: "hint", class: "push" });
  nav.append(...tools, undo, move, ...area.controls, hint);
  const list = h("div", { id: "list" });
  const fixed = h("div");
  const rail = h("aside", { id: "rail" }, h("strong", {}, t("image.list")), list, fixed);
  space.append(rail);
  const summary = h("small");
  const footer = h("footer");
  body.append(footer);
  footer.append(summary, button("cancel", t("thread.cancel"), close, "push"),
    button("done", t("image.done"), () => emit({ type: "finish-image", id }), "primary"));
  const warning = h("small", { role: "status", hidden: true }, t("image.unavailable"));
  header.append(warning);
  dialog.updateStorage = unavailable => { warning.hidden = !unavailable; };
  const num = h("span", { id: "num" });
  const note = h("textarea", { rows: 2, id: "note", placeholder: t("image.placeholder"), "aria-label": t("image.comment") });
  const remove = button("remove", "", () => {
    change({ annotations: edit.annotations.filter(a => a.number !== edit.selected),
      history: [...edit.history,{ removed: current() }], selected: null });
    canvas.focus();
  }, "danger");
  const save = button("save", t("dialog.close"), () => {
    change({ selected: null });
    canvas.focus();
  }, "push primary");
  const form = h("div", {}, h("div", { class: "row" }, num, h("strong", {}, t("image.comment")),
    h("small", {}, t("image.optional"))), note, h("div", { class: "row" }, remove, save));
  const current = () => edit.annotations.find(a => a.number === edit.selected);
  const persist = () => emit({ type: "editing", id, edit, mode });
  const entry = a => `${a.number}　${a.comment || t("image.empty")}`;
  function updateSummary() {
    summary.textContent = t("image.summary", { marks: edit.annotations.length,
      comments: edit.annotations.filter(a => a.comment.trim()).length });
  }
  note.oninput = () => {
    edit = { ...edit, annotations: edit.annotations.map(a => a.number === edit.selected ? { ...a, comment: note.value } : a) };
    list.children[edit.annotations.indexOf(current())].firstChild.textContent = entry(current());
    updateSummary();
    persist();
  };
  note.onkeydown = event => {
    if (event.isComposing || !(event.key === "Escape" || (event.key === "Enter" && !event.shiftKey))) return;
    event.preventDefault();
    save.click();
  };
  function add(mark) {
    const number = edit.next;
    change({ selected: number, next: number + 1,
      annotations: [...edit.annotations, { ...mark, number, comment: "" }],
      history: [...edit.history, { added: number }] });
  }
  function switchMode(next) {
    mode = next;
    change({});
  }
  function change(changes) {
    edit = { ...edit, ...changes };
    persist();
    render();
    if (current()) {
      note.focus();
      note.scrollIntoView({ block: "nearest" });
    }
  }
  function render() {
    const active = current();
    for (const b of [near,side,...tools,move]) {
      const on = b.id === mode || b.id === edit.tool;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
    undo.disabled = !edit.history.length;
    rail.hidden = mode !== "side";
    bubble.hidden = !active || mode !== "near";
    form.hidden = !active;
    (rail.hidden ? bubble : fixed).append(form);
    hint.textContent = edit.tool === "move" ? t("image.keys") :
      (edit.tool === "point" ? t("image.pinHint") : t("image.drawHint", { kind: name(edit.tool) })) + t("image.reopen");
    board.querySelectorAll("button").forEach(b => b.remove());
    list.replaceChildren();
    for (const a of edit.annotations) {
      const select = () => change({ selected: a.number });
      const pin = button(null, a.number, select, a === active ? "pin active" : "pin");
      pin.title = a.comment || t("image.empty");
      Object.assign(pin.style, at(a));
      board.append(pin);
      list.append(h("div", { class: "entry" }, button(null, entry(a), select, a === active ? "on" : "")));
    }
    if (active) {
      num.textContent = active.number;
      note.value = active.comment;
      remove.textContent = t("image.remove", { kind: name(active.kind) });
    }
    updateSummary();
    area.update(image.url, edit.annotations, active, edit.tool);
  }
  render();
  return dialog;
}
