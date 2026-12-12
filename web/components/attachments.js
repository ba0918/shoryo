import { h } from "../dom.js";
import { paint } from "./image-paint.js";

export function attachments(images, t, emit, { id, ask, busy }) {
  if (!images?.length) return null;
  return h("div", { class: "attachments" }, images.map((image, index) => {
    const { label, annotations } = image;
    const open = number => emit(ask ? { type: "view-image", images, index }
      : { type: "edit-image", id, image, number });
    const key = `${ask ?? id}-${label}`;
    const name = t("image.name", { label });
    const thumb = h("canvas");
    const annotated = !ask && annotations.length;
    const img = h("img", { src: image.url, alt: "", hidden: !!annotated,
      onload: e => { if (annotated) paint(thumb, e.target, annotations, true); },
      onerror: e => { e.target.alt = `${name}: ${t("image.failed")}`; } });
    return h("section", { class: "attachment" },
      h("button", { "data-preview": label, "data-focus": `preview-${key}`, disabled: busy, onclick: () => open(null) },
        name, img, annotated ? thumb : null),
      h("div", {}, annotations.map(({ number, comment }) => h("button", {
        "data-mark-link": `${label}-${number}`, "data-focus": `mark-${key}-${number}`,
        disabled: busy, onclick: () => open(number),
      }, `${number <= 20 ? String.fromCodePoint(0x245f + number) : `(${number})`} ${comment || t("image.empty")}`))),
      ask ? null : h("button", { "data-delete-image": label, "data-focus": `delete-${key}`,
        "aria-label": t("image.delete", { label }), disabled: busy,
        onclick: () => emit({ type: "remove-image", id, label }) }, "×"));
  }));
}
