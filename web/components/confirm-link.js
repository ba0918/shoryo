// The question an http link asks before it opens (docs/spec/text-format.md, "リンクを開く"): the
// connection is not encrypted, and the whole address shows even when the link text hides it.
import { h } from "../dom.js";
import { translator } from "../strings.js";

export function confirmLink(data, emit) {
  const t = translator(data.lang);
  return {
    label: t("link.title"),
    attrs: { "data-confirm-link": true },
    body: [
      h("h2", { class: "dialog-title" }, t("link.title")),
      h("p", {}, t("link.unencrypted")),
      h("p", { class: "link-target" }, data.url),
      h(
        "div",
        { class: "dialog-actions" },
        h("button", { type: "button", class: "btn", "data-action": "cancel-link", onclick: () => emit({ type: "close-dialog" }) }, t("link.cancel")),
        h(
          "button",
          { type: "button", class: "btn primary", "data-action": "open-link", onclick: () => emit({ type: "open-link", url: data.url }) },
          t("link.open"),
        ),
      ),
    ],
  };
}
