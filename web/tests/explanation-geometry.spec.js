import { test, expect } from "./fixtures.js";
import { question } from "./rounds.js";
import { action, card } from "./screen.js";

const message = (from, to, label = "Send", extra = {}) => ({ type: "message", from, to, label, kind: "call", ...extra });
const sequence = (extra = {}) => ({ type: "sequence", title: "Exchange", role: "example", participants: [{ id: "a", label: "First" }, { id: "b", label: "Second" }], events: [message("a", "b")], ...extra });
const flow = (extra = {}) => ({ type: "flow", title: "Path", role: "proposal", nodes: [{ id: "a", kind: "process", label: "First" }, { id: "b", kind: "process", label: "Second" }], edges: [{ from: "a", to: "b" }], ...extra });

async function show(shoryo, page, parts) {
  const q = question("q1", "Read this explanation?");
  q.background = parts;
  await shoryo.round({ subject: "Geometry", questions: [q] });
  await page.goto(shoryo.url);
  await page.addStyleTag({ content: ":root { font-size: 16px; }" });
  await action(card(page, "q1"), "open").click();
  return card(page, "q1").locator(".context");
}

const box = locator => locator.evaluate(element => {
  const b = element.getBBox();
  return { x: b.x, y: b.y, width: b.width, height: b.height };
});

test("hidden_tab_reply_redraw_recovers_visible_diagram", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow({ nodes: [{ id: "a", kind: "process", label: "A" }], edges: [] })]);
  await expect(scope.locator('svg[role="img"]')).toBeVisible();
  await page.getByRole("tab", { name: "Map", exact: true }).click();
  await shoryo.op({ op: "ask", question: "q1", text: "Update" });
  await shoryo.reply(1, { parts: [{ type: "text", body: "Arrived" }] });
  await expect(card(page, "q1").getByText("Arrived", { exact: true })).toHaveCount(1);
  await page.getByRole("tab", { name: "Current round", exact: true }).click();
  await expect(scope.locator('svg[role="img"]')).toBeVisible();
  await expect(scope.locator("[data-layout-failure]")).toHaveCount(0);
});

test("sequence_order_and_explicit_spacing_are_preserved", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [sequence({ participants: [{ id: "a", label: "First", x: 150 }, { id: "b", label: "Second", x: 450 }], events: [message("a", "b", "One", { gap_after: 100 }), message("b", "a", "Two")], layout: { event_gap: 80 } })]);
  const svg = scope.locator('svg[role="img"]');
  await expect(svg).toBeVisible();
  expect(await svg.locator("[data-header]").evaluateAll(nodes => nodes.map(n => Number(n.getAttribute("x"))))).toEqual([70, 370]);
  const paths = await svg.locator("[data-message]").evaluateAll(nodes => nodes.map(n => n.getAttribute("d")));
  expect(paths[0]).toBe("M 150 150 L 450 150");
  expect(paths[1]).toBe("M 450 280 L 150 280");
});

test("sequence_returns_self_calls_and_frames_are_distinct", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [sequence({ events: [message("a", "b"), message("b", "a", "Returned", { kind: "return" }), { type: "alt", branches: [{ condition: "A long condition repeated to wrap without losing its words or its trailing spaces   ".repeat(3), messages: [message("a", "a", "Self")] }, { condition: "Otherwise", messages: [message("a", "b", "Other")] }] }, { type: "loop", condition: "Again", messages: [message("b", "a", "Loop")] }] })]);
  const svg = scope.locator('svg[role="img"]');
  await expect(svg).toBeVisible();
  await expect(svg.locator('[data-message][stroke-dasharray="6 4"]')).toHaveCount(1);
  const self = await svg.locator("[data-message]").nth(2).getAttribute("d");
  expect(self).toMatch(/M 124 (\S+) L 172 \1 L 172 (\S+) L 124 \2/);
  await expect(svg.locator("[data-frame]")).toHaveCount(2);
  await expect(svg.locator("[data-frame-marker]")).toHaveText(["alt", "alt", "loop"]);
  const frame = await box(svg.locator('[data-frame="alt"]'));
  const condition = await box(svg.locator("[data-condition]").first());
  expect(Number(await svg.locator("[data-condition]").first().getAttribute("x"))).toBeCloseTo(frame.x + 16, 1);
  expect(condition.x + condition.width).toBeLessThanOrEqual(frame.x + frame.width - 16 + 0.5);
});

test("self_call_labels_get_the_room_of_a_message_and_stay_right_of_their_lifeline", async ({ shoryo, page }) => {
  const label = "指されたファイルを読んで行を切り出す";
  const scope = await show(shoryo, page, [sequence({ events: [message("a", "a", label), { type: "loop", condition: "Again", messages: [message("b", "b", label)] }] })]);
  const svg = scope.locator('svg[role="img"]');
  await expect(svg).toBeVisible();
  await expect(scope.locator("[data-layout-failure]")).toHaveCount(0);
  const lifelines = await svg.locator(".explanation-lifeline").evaluateAll(nodes => nodes.map(n => Number(n.getAttribute("x1"))).sort((a, b) => a - b));
  const canvasWidth = Number(await svg.getAttribute("width"));
  const frame = await box(svg.locator('[data-frame="loop"]'));
  for (const [i, lifeline] of lifelines.entries()) {
    const text = svg.locator("[data-message-label]").nth(i);
    expect(await text.locator("tspan").count()).toBeLessThanOrEqual(2);
    const drawn = await box(text);
    expect(drawn.width).toBeGreaterThan(drawn.height);
    expect(drawn.x).toBeGreaterThanOrEqual(lifeline);
    expect(drawn.x + drawn.width).toBeLessThanOrEqual(canvasWidth);
  }
  const inLoop = await box(svg.locator("[data-message-label]").nth(1));
  expect(inLoop.x + inLoop.width).toBeLessThanOrEqual(frame.x + frame.width);
});

for (const width of [48, 300]) {
  test(`self_call_labels_and_arrows_fit_before_the_next_explicit_lifeline_with_loop_width_${width}`, async ({ shoryo, page }) => {
    const label = "読み込んだファイルの内容を確認する".repeat(3);
    const scope = await show(shoryo, page, [sequence({
      participants: [{ id: "a", label: "First", x: 150 }, { id: "b", label: "Second", x: 330 }],
      layout: { self_loop_width: width },
      events: [message("a", "a", label), message("a", "b", label), message("b", "b", label)],
    })]);
    const labels = scope.locator("[data-message-label]");
    await expect(labels).toHaveCount(3);
    const first = await box(labels.first());
    expect(first.x + first.width).toBeLessThanOrEqual(330 - 16 + 0.5);
    const lines = text => text.locator("tspan").allTextContents();
    expect(await lines(labels.first())).toEqual(await lines(labels.nth(1)));
    const last = await box(labels.last());
    expect(last.width).toBeGreaterThan(width === 300 ? 250 : 165);
    expect(last.width).toBeLessThanOrEqual(width === 300 ? 280.5 : 196.5);
    const arrows = scope.locator("[data-message]");
    const loop = await box(arrows.first());
    expect(loop.x + loop.width).toBe(width === 300 ? 314 : 198);
    expect((await box(arrows.last())).width).toBe(width);
  });
}

test("sequence_defaults_are_stable_across_viewport_widths", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [sequence()]);
  await expect(scope.locator('svg[role="img"]')).toBeVisible();
  const before = await scope.locator("[data-message]").getAttribute("d");
  await page.setViewportSize({ width: 400, height: 700 });
  await expect(scope.locator("[data-message]")).toHaveAttribute("d", before);
  expect(await scope.locator("[data-header]").evaluateAll(nodes => nodes.map(n => Number(n.getAttribute("x"))))).toEqual([44, 264]);
});

test("sequence_labels_wrap_without_loss", async ({ shoryo, page }) => {
  const label = "日本語ABC".repeat(20) + "  \n\nLast  ";
  const scope = await show(shoryo, page, [sequence({ events: [message("a", "b", label)] })]);
  await expect(scope.locator('svg[role="img"]')).toBeVisible();
  const text = scope.locator("[data-message-label]");
  expect(await text.evaluate(n => [...n.children].map(c => c.textContent).join(""))).toBe(label.replaceAll("\n", ""));
  expect(await text.locator("tspan").count()).toBeGreaterThan(4);
  expect(await text.getAttribute("data-original")).toBe(label);
  expect(await text.textContent()).not.toContain("…");
});

test("flow_shapes_and_conditions_preserve_connections", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow({ nodes: [{ id: "a", kind: "start", label: "Same" }, { id: "b", kind: "decision", label: "Choose" }, { id: "c", kind: "process", label: "Work" }, { id: "d", kind: "end", label: "Same" }], edges: [{ from: "a", to: "b" }, { from: "b", to: "c", label: { text: "Yes" } }, { from: "c", to: "d" }] })]);
  await expect(scope.locator("[data-node]")).toHaveCount(4);
  expect(await scope.locator("[data-node]").evaluateAll(nodes => nodes.map(n => [n.tagName, n.dataset.kind]))).toEqual([["rect", "start"], ["polygon", "decision"], ["rect", "process"], ["rect", "end"]]);
  await expect(scope.locator("[data-terminal-marker]")).toHaveText(["Start", "End"]);
  await expect(scope.locator("[data-node-label]")).toHaveText(["Same", "Choose", "Work", "Same"]);
  expect(await scope.locator('[data-node="a"]').getAttribute("height")).toBe("68");
  await page.locator('[data-language="ja"]').click();
  await expect(scope.locator("[data-terminal-marker]")).toHaveText(["開始", "終了"]);
  await expect(scope.locator("[data-node-label]").first()).toHaveText("Same");
});

test("terminals_grow_until_lines_filling_their_width_clear_the_rounded_ends", async ({ shoryo, page }) => {
  const fourLines = flow({ nodes: [{ id: "a", kind: "start", label: "Begin", position: { x: 160, y: 100 } }, { id: "b", kind: "end", label: "終わりのラベル".repeat(6), position: { x: 160, y: 400 } }], edges: [{ from: "a", to: "b" }] });
  const threeLines = flow({ nodes: [{ id: "a", kind: "start", label: "あ".repeat(33) }], edges: [] });
  const scope = await show(shoryo, page, [fourLines, threeLines]);
  await expect(scope.locator('svg[role="img"]')).toHaveCount(2);
  await expect(scope.locator("[data-layout-failure]")).toHaveCount(0);
});

test("terminals_fit_fonts_whose_line_box_is_taller_than_the_line_step", async ({ shoryo, page }) => {
  await show(shoryo, page, [flow()]);
  await page.addStyleTag({ content: '@font-face { font-family: "Tall"; src: local("IPAGothic"), local("Liberation Sans"), local("DejaVu Sans"), local("FreeSans"); ascent-override: 115%; descent-override: 35%; } .explanation-diagram { font-family: "Tall"; }' });
  const lineBox = await page.evaluate(async () => {
    await document.fonts.load('14px "Tall"');
    const { svgElement } = await import("./explanation-svg.js");
    const text = svgElement("text", { "dominant-baseline": "text-before-edge" }, "n");
    const svg = svgElement("svg", { class: "explanation-diagram" }, text);
    document.body.append(svg);
    const height = text.getBBox().height;
    svg.remove();
    return height;
  });
  expect(lineBox).toBeGreaterThan(19);
  await page.evaluate(async part => {
    const { explanationDiagram } = await import("./components/explanation-diagram.js");
    const host = explanationDiagram(part, "en");
    host.id = "tall-font";
    document.body.append(host);
  }, flow({ nodes: [{ id: "a", kind: "start", label: "n".repeat(40) }], edges: [] }));
  await expect(page.locator('#tall-font svg[role="img"]')).toBeVisible();
  await expect(page.locator("#tall-font [data-layout-failure]")).toHaveCount(0);
});

test("flow_explicit_positions_ports_and_routes_are_preserved", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow({ nodes: [{ id: "a", kind: "process", label: "A", position: { x: 200, y: 150 }, width: 200, height: 100 }, { id: "b", kind: "decision", label: "B", position: { x: 600, y: 350 }, width: 240, height: 120 }], edges: [{ from: "a", to: "b", from_port: "east", to_port: "west", via: [{ x: 400, y: 150 }, { x: 400, y: 350 }], label: { text: "Route", position: { x: 360, y: 100 } } }] })]);
  await expect(scope.locator("[data-edge]")).toHaveAttribute("d", "M 300 150 L 400 150 L 400 350 L 480 350");
  const label = await box(scope.locator("[data-edge-label]"));
  expect(label.x + label.width / 2).toBeCloseTo(360, 0);
  const before = await scope.locator("[data-edge]").getAttribute("d");
  await page.setViewportSize({ width: 390, height: 700 });
  await expect(scope.locator("[data-edge]")).toHaveAttribute("d", before);
});

test("flow_defaults_and_label_ties_are_deterministic", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow({ edges: [{ from: "a", to: "b", label: { text: "First\nSecond" } }] }), flow({ nodes: [{ id: "a", kind: "decision", label: "Pick" }, { id: "b", kind: "process", label: "Do" }], edges: [{ from: "a", to: "b", label: { text: "Yes" } }] })]);
  const edges = scope.locator("[data-edge]");
  await expect(edges.nth(0)).toHaveAttribute("d", "M 160 132 L 160 180 L 160 228");
  await expect(edges.nth(1)).toHaveAttribute("d", "M 160 148 L 160 188 L 160 228");
  const label = scope.locator("[data-edge-label]").first();
  await expect(label).toHaveAttribute("x", "168");
  await expect(label).toHaveAttribute("y", "138");
  await expect(label.locator("tspan").nth(1)).toHaveAttribute("y", "156");
});

test("flow_return_and_merge_keep_supplied_routes", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow({ nodes: [{ id: "a", kind: "process", label: "A", position: { x: 200, y: 100 } }, { id: "b", kind: "process", label: "B", position: { x: 200, y: 400 } }, { id: "c", kind: "process", label: "C", position: { x: 600, y: 400 } }], edges: [{ from: "a", to: "b" }, { from: "c", to: "b", from_port: "west", to_port: "east", via: [] }, { from: "b", to: "a", from_port: "west", to_port: "west", via: [{ x: 40, y: 400 }, { x: 40, y: 100 }], label: { text: "Repeat", position: { x: 70, y: 250 } } }] })]);
  await expect(scope.locator("[data-edge]").nth(1)).toHaveAttribute("d", "M 510 400 L 290 400");
  await expect(scope.locator("[data-edge]").nth(2)).toHaveAttribute("d", "M 110 400 L 40 400 L 40 100 L 110 100");
});

test("independent_boxes_and_labels_fail_on_overlap", async ({ shoryo, page }) => {
  const crowded = flow({ nodes: [{ id: "a", kind: "process", label: "A", position: { x: 200, y: 100 } }, { id: "b", kind: "process", label: "B", position: { x: 240, y: 120 } }], edges: [] });
  const labels = flow({ edges: [{ from: "a", to: "b", label: { text: "One", position: { x: 400, y: 200 } } }, { from: "a", to: "b", label: { text: "Two", position: { x: 400, y: 200 } } }] });
  const scope = await show(shoryo, page, [crowded, labels, flow()]);
  await expect(scope.locator("[data-part=flow]").nth(0).locator("[data-layout-failure]")).toContainText(/a.*b|b.*a/);
  await expect(scope.locator("[data-part=flow]").nth(1).locator("[data-layout-failure]")).toContainText(/label/i);
  await expect(scope.locator("[data-part=flow]").nth(2).locator('svg[role="img"]')).toBeVisible();
});

test("owned_labels_ports_self_calls_and_frame_enclosure_are_legal", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [sequence({ events: [{ type: "loop", condition: "A readable condition that needs several lines but keeps its words ".repeat(3), messages: [message("a", "a", "Self")] }] }), flow({ nodes: [{ id: "a", kind: "start", label: "Same" }, { id: "b", kind: "end", label: "Same" }], edges: [{ from: "a", to: "b" }] }), flow({ edges: [{ from: "a", to: "b", label: { text: "First\nSecond" } }] })]);
  await expect(scope.locator('svg[role="img"]')).toHaveCount(3);
  await expect(scope.locator("[data-layout-failure]")).toHaveCount(0);
});

test("arrows_entering_unrelated_shapes_fail_but_crossings_are_legal", async ({ shoryo, page }) => {
  const nodes = [{ id: "a", kind: "process", label: "A", position: { x: 150, y: 200 } }, { id: "b", kind: "process", label: "B", position: { x: 650, y: 200 } }, { id: "c", kind: "process", label: "C", position: { x: 400, y: 200 } }];
  const through = flow({ nodes, edges: [{ from: "a", to: "b", from_port: "east", to_port: "west", via: [] }] });
  const clear = flow({ nodes, edges: [{ from: "a", to: "b", from_port: "south", to_port: "south", via: [{ x: 150, y: 350 }, { x: 650, y: 350 }] }, { from: "a", to: "b", from_port: "south", to_port: "south", via: [{ x: 200, y: 400 }, { x: 600, y: 250 }] }] });
  const scope = await show(shoryo, page, [through, clear]);
  await expect(scope.locator("[data-part=flow]").nth(0).locator("[data-layout-failure]")).toContainText(/arrow.*c/i);
  await expect(scope.locator("[data-part=flow]").nth(1).locator('svg[role="img"]')).toBeVisible();
});

test("diamond_and_capsule_containment_use_actual_shapes", async ({ shoryo, page }) => {
  const smallDiamond = flow({ nodes: [{ id: "a", kind: "decision", label: "Wide text", width: 120, height: 40 }], edges: [] });
  const smallTerminal = flow({ nodes: [{ id: "a", kind: "start", label: "MMMMMMMMMMMM", width: 80, height: 80 }], edges: [] });
  const scope = await show(shoryo, page, [smallDiamond, smallTerminal, flow({ nodes: [{ id: "a", kind: "decision", label: "Wide text", width: 220 }], edges: [] }), flow({ nodes: [{ id: "a", kind: "start", label: "MMMMMMMMMMMM", width: 80, height: 96 }], edges: [] })]);
  for (const i of [0, 1]) await expect(scope.locator("[data-part=flow]").nth(i).locator("[data-layout-failure]")).toContainText(/contain|outside/i);
  await expect(scope.locator("[data-part=flow]").nth(2).locator('svg[role="img"]')).toBeVisible();
  await expect(scope.locator("[data-part=flow]").nth(3).locator('svg[role="img"]')).toBeVisible();
  const insideBoundingBoxes = await page.evaluate(async parts => {
    const { svgElement, textMetrics, drawing } = await import("./explanation-svg.js");
    const { flowDrawing } = await import("./explanation-flow.js");
    const { translator } = await import("./strings.js");
    return parts.map(part => {
      const svg = svgElement("svg", { class: "explanation-diagram" });
      document.body.append(svg);
      const result = flowDrawing(part, drawing(svg, textMetrics(svg)), translator("en"));
      const shape = result.shapes[0];
      const inside = result.labels.every(label => {
        const b = label.element.getBBox();
        return b.x >= shape.x-shape.width/2 && b.y >= shape.y-shape.height/2 && b.x+b.width <= shape.x+shape.width/2 && b.y+b.height <= shape.y+shape.height/2;
      });
      svg.remove();
      return inside;
    });
  }, [smallDiamond, smallTerminal]);
  expect(insideBoundingBoxes).toEqual([true, true]);
});

test("canvas_and_text_clipping_fail_only_the_affected_part", async ({ shoryo, page }) => {
  const clipped = flow({ canvas: { width: 100, height: 100 } });
  const negative = flow({ nodes: [{ id: "a", kind: "process", label: '<script>window.executed=true</script>', position: { x: 20, y: 100 } }], edges: [] });
  const overflow = sequence({ participants: [{ id: "a", label: "A", x: 8192 }], events: [message("a", "a")] });
  const scope = await show(shoryo, page, [{ type: "text", body: "Still readable" }, clipped, negative, overflow, flow()]);
  await expect(scope.locator("[data-layout-failure]")).toHaveCount(3);
  await expect(scope.locator('svg[role="img"]')).toHaveCount(1);
  await expect(scope.getByText("Still readable")).toBeVisible();
  expect(JSON.parse(await scope.locator(".explanation-failure").nth(1).textContent())).toEqual(negative);
  expect(await page.evaluate(() => window.executed)).toBeUndefined();
});

test("sequence_frame_stroke_must_fit_fixed_canvas", async ({ shoryo, page }) => {
  const framed = sequence({ events: [{ type: "loop", condition: "Again", messages: [message("b", "b", "Self")] }], layout: { self_loop_width: 100 } });
  const scope = await show(shoryo, page, [{ ...framed, canvas: { width: 460, height: 1000 } }, { ...framed, canvas: { width: 461, height: 1000 } }]);
  await expect(scope.locator("[data-part=sequence]").nth(0).locator("[data-layout-failure]")).toContainText(/frame.*canvas/i);
  await expect(scope.locator("[data-part=sequence]").nth(0).locator('svg[role="img"]')).toHaveCount(0);
  await expect(scope.locator("[data-part=sequence]").nth(1).locator('svg[role="img"]')).toBeVisible();
  const frame = await box(scope.locator("[data-frame]"));
  expect(frame.x + frame.width).toBe(460);
});

test("font_and_theme_changes_revalidate_lossless_labels", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow({ nodes: [{ id: "a", kind: "process", label: "Fits at baseline", height: 40 }], edges: [] })]);
  await expect(scope.locator('svg[role="img"]')).toBeVisible();
  await page.addStyleTag({ content: ":root { font-size: 32px; }" });
  await expect(scope.locator("[data-layout-failure]")).toBeVisible();
  await page.addStyleTag({ content: ":root { font-size: 16px; }" });
  await expect(scope.locator('svg[role="img"]')).toBeVisible();
  await page.locator('[data-action="theme"]').click();
  await expect(scope.locator("[data-node-label]")).toHaveText("Fits at baseline");
});

test("diagram_font_changes_reject_overflow_and_recover", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow({ nodes: [{ id: "a", kind: "process", label: "Fits at baseline", height: 40 }], edges: [] })]);
  await expect(scope.locator('svg[role="img"]')).toBeVisible();
  await page.addStyleTag({ content: ".explanation-diagram { font-size: 2rem; }" });
  await expect(scope.locator("[data-layout-failure]")).toContainText(/contain|outside/i);
  await expect(scope.locator('svg[role="img"]')).toHaveCount(0);
  await page.addStyleTag({ content: ".explanation-diagram { font-size: 0.875rem; }" });
  await expect(scope.locator('svg[role="img"]')).toBeVisible();
  await expect(scope.locator("[data-node-label]")).toHaveText("Fits at baseline");
});

test("malformed_view_is_bounded_before_geometry_measurement", async ({ shoryo, page }) => {
  await show(shoryo, page, [flow()]);
  await page.evaluate(async () => {
    const { explanationDiagram } = await import("./components/explanation-diagram.js");
    const bad = { type: "flow", title: "Malformed", role: "example", nodes: Array.from({ length: 33 }, (_, i) => ({ id: `n${i}`, kind: "process", label: "Node" })), edges: [] };
    const host = explanationDiagram(bad, "en");
    host.id = "malformed-view";
    document.body.append(host);
  });
  await expect(page.locator("#malformed-view [data-layout-failure]")).toContainText(/nodes.*32/i);
  await expect(page.locator("#malformed-view svg")).toHaveCount(0);
});

test("boundary_contact_is_legal_but_connected_routes_cannot_enter_nodes", async ({ shoryo, page }) => {
  const nodes = [{ id: "a", kind: "process", label: "A", position: { x: 200, y: 100 } }, { id: "b", kind: "process", label: "B", position: { x: 380, y: 100 } }];
  const contact = flow({ nodes, edges: [] });
  const backwards = flow({ edges: [{ from: "a", to: "b", from_port: "north", to_port: "north", via: [] }] });
  const scope = await show(shoryo, page, [contact, backwards]);
  await expect(scope.locator("[data-part=flow]").nth(0).locator('svg[role="img"]')).toBeVisible();
  await expect(scope.locator("[data-part=flow]").nth(1).locator("[data-layout-failure]")).toContainText(/arrow.*a/i);
});

test("circular_terminal_capsules_do_not_overlap_at_a_distance", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow({ nodes: [{ id: "a", kind: "start", label: "A", position: { x: 150, y: 100 }, width: 80, height: 80 }, { id: "b", kind: "end", label: "B", position: { x: 150, y: 300 }, width: 80, height: 80 }], edges: [] })]);
  await expect(scope.locator('svg[role="img"]')).toBeVisible();
  await expect(scope.locator("[data-layout-failure]")).toHaveCount(0);
});

test("code_and_diagram_regions_obey_both_height_caps", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [{ type: "code", language: "text", role: "example", body: "short" }, { type: "code", language: "text", role: "example", body: "line\n".repeat(100) }, sequence({ events: Array.from({ length: 10 }, () => message("a", "b")) })]);
  const heights = await scope.locator("pre").evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().height));
  expect(heights[0]).toBeLessThan(60);
  expect(heights[1]).toBeLessThanOrEqual(320);
  const region = scope.getByRole('group', { name: 'Diagram viewport', exact: true });
  expect(await region.evaluate(n => n.clientHeight)).toBeLessThanOrEqual(360);
  await page.setViewportSize({ width: 600, height: 400 });
  expect(await region.evaluate(n => n.clientHeight)).toBeLessThanOrEqual(200);
  expect(await scope.locator("pre").nth(1).evaluate(n => n.clientHeight)).toBeLessThanOrEqual(200);
});

test("wide_diagrams_clip_and_code_scrolls_without_text_shrinking", async ({ shoryo, page }) => {
  await page.setViewportSize({ width: 400, height: 700 });
  const scope = await show(shoryo, page, [sequence({ participants: [{ id: "a", label: "First" }, { id: "b", label: "Second", x: 1000 }] }), { type: "code", language: "text", role: "example", body: "wide ".repeat(200) }]);
  const region = scope.getByRole('group', { name: 'Diagram viewport', exact: true });
  await expect(scope.locator('svg[role="img"]')).toBeVisible();
  expect(await region.evaluate(n => n.scrollWidth > n.clientWidth)).toBe(true);
  expect(await region.evaluate(n => getComputedStyle(n).overflow)).toBe('hidden');
  expect(await scope.locator("pre").evaluate(n => n.scrollWidth > n.clientWidth)).toBe(true);
  expect(await scope.locator("svg text").first().evaluate(n => getComputedStyle(n).fontSize)).toBe("14px");
});

test("viewer_keyboard_pan_zoom_whole_and_close_restore_opener", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow()]);
  const opener = scope.getByRole("button", { name: "Enlarge diagram" });
  await opener.click();
  const dialog = page.getByRole("dialog");
  const surface = dialog.locator("[data-explanation-viewer]");
  await expect(surface).toBeFocused();
  await expect(surface.locator("svg")).toBeVisible();
  const initial = await surface.locator("svg").evaluate(n => getComputedStyle(n).transform);
  await surface.press("ArrowRight");
  const beforeZoom = await surface.locator("svg").evaluate(n => { const m = new DOMMatrix(getComputedStyle(n).transform); return { x: m.e, y: m.f, k: m.a }; });
  await surface.press("+");
  expect(await surface.locator("svg").evaluate(n => new DOMMatrix(getComputedStyle(n).transform).a)).toBeCloseTo(beforeZoom.k * 1.2);
  await surface.press("0");
  await expect(surface.locator("svg")).toHaveCSS("transform", initial);
  const beforeMove = await surface.locator('svg').evaluate(n => new DOMMatrix(getComputedStyle(n).transform).f);
  await dialog.getByRole('button', { name: 'Move diagram', exact: true }).click();
  await dialog.getByRole("button", { name: "Move up", exact: true }).click();
  expect(await surface.locator('svg').evaluate(n => new DOMMatrix(getComputedStyle(n).transform).f)).toBeCloseTo(beforeMove - 40);
  const close = dialog.locator("[data-action=close]");
  await close.focus();
  await close.press("Shift+Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement.closest('[role="dialog"]')))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
});

test("viewer_focus_survives_live_redraw_with_equal_titles", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow(), flow()]);
  const openers = scope.getByRole("button", { name: "Enlarge diagram" });
  await openers.nth(1).click();
  const surface = page.locator("[data-explanation-viewer]");
  await expect(surface).toBeFocused();
  await surface.press("ArrowLeft");
  const moved = await surface.locator('svg').evaluate(n => getComputedStyle(n).transform);
  await shoryo.op({ op: "ask", question: "q1", text: "Update" });
  await shoryo.reply(1, { parts: [{ type: "text", body: "Arrived" }] });
  await expect(card(page, "q1").getByText("Arrived")).toBeVisible();
  await expect(surface).toBeFocused();
  await expect(surface.locator("svg")).toHaveCSS("transform", moved);
  await page.keyboard.press("Escape");
  await expect(openers.nth(1)).toBeFocused();
  await expect(openers.nth(0)).not.toBeFocused();
});

test("viewer_modifier_wheel_zooms_but_plain_wheel_does_not", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow()]);
  await scope.getByRole("button", { name: "Enlarge diagram" }).click();
  const surface = page.locator("[data-explanation-viewer]");
  await expect(surface.locator("svg")).toBeVisible();
  const before = await surface.locator('svg').evaluate(n => { const m = new DOMMatrix(getComputedStyle(n).transform); return { transform: getComputedStyle(n).transform, k: m.a }; });
  const wheel = modifier => surface.evaluate((n, modifier) => {
    const box = n.getBoundingClientRect();
    const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -100, clientX: box.x + 100, clientY: box.y + 100, ctrlKey: modifier });
    n.dispatchEvent(event);
    return event.defaultPrevented;
  }, modifier);
  expect(await wheel(false)).toBe(false);
  await expect(surface.locator("svg")).toHaveCSS("transform", before.transform);
  expect(await wheel(true)).toBe(true);
  expect(await surface.locator("svg").evaluate(n => new DOMMatrix(getComputedStyle(n).transform).a)).toBeCloseTo(before.k * Math.exp(0.15));
});

test("viewer_zoom_is_clamped_and_button_pan_preserves_scale", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow()]);
  await scope.getByRole("button", { name: "Enlarge diagram" }).click();
  const surface = page.locator("[data-explanation-viewer]");
  for (let i = 0; i < 10; i++) await surface.press("+");
  expect(await surface.locator("svg").evaluate(n => new DOMMatrix(getComputedStyle(n).transform).a)).toBe(3);
  for (let i = 0; i < 30; i++) await surface.press("-");
  expect(await surface.locator("svg").evaluate(n => new DOMMatrix(getComputedStyle(n).transform).a)).toBe(0.2);
  const before = await surface.locator("svg").evaluate(n => { const m = new DOMMatrix(getComputedStyle(n).transform); return { x: m.e, y: m.f }; });
  await page.getByRole('dialog').getByRole('button', { name: 'Move diagram', exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Move down", exact: true }).click();
  const after = await surface.locator("svg").evaluate(n => { const m = new DOMMatrix(getComputedStyle(n).transform); return { x: m.e, y: m.f, k: m.a }; });
  expect(after.x).toBeCloseTo(before.x);
  expect(after.y).toBeCloseTo(before.y + 40);
  expect(after.k).toBe(0.2);
});

test("option_enlargement_does_not_change_answers_and_remains_readable_in_history", async ({ shoryo, page }) => {
  const q = question("q1", "Choose a path?");
  q.options[0].description = [flow()];
  await shoryo.round({ subject: "Option diagram", questions: [q] });
  await page.goto(shoryo.url);
  const scope = card(page, "q1");
  await action(scope, "open").click();
  await shoryo.op({ op: "choose", question: "q1", option: 1 });
  await shoryo.op({ op: "stamp", question: "q1", stamped: true });
  await scope.getByRole("button", { name: "Enlarge diagram" }).click();
  await expect(page.locator("[data-explanation-viewer]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(scope.getByRole("radio").nth(1)).toBeChecked();
  await expect(scope.locator("[data-stamp=person]")).toHaveCount(1);
  await shoryo.submit();
  await expect(scope.getByRole("button", { name: "Enlarge diagram" })).toBeEnabled();
  await shoryo.round({ subject: "Next", questions: [question("q2", "Next?")] });
  await page.getByRole("tab", { name: "Past rounds" }).click();
  await action(page.locator("[data-past-question=q1]"), "open").click();
  await page.locator("[data-past-question=q1]").getByRole("button", { name: "Enlarge diagram" }).click();
  await expect(page.locator("[data-explanation-viewer]")).toBeFocused();
});

test("equal_title_reply_enlargement_keeps_original_ask_identity", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, []);
  await shoryo.op({ op: "ask", question: "q1", text: "First?" });
  await shoryo.op({ op: "ask", question: "q1", text: "Second?" });
  await shoryo.reply(1, { parts: [flow()] });
  await shoryo.reply(2, { parts: [flow()] });
  const replies = card(page, "q1");
  const opener = replies.locator('[data-ask="2"]').getByRole("button", { name: "Enlarge diagram" });
  await opener.click();
  await expect(page.locator("[data-explanation-viewer]")).toHaveAttribute("data-explanation-viewer", "1-q1-ask-2-0");
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
});

test("focused_enlargement_control_survives_async_remeasurement", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow()]);
  const opener = scope.getByRole("button", { name: "Enlarge diagram" });
  await expect(opener).toBeVisible();
  await opener.focus();
  await shoryo.op({ op: "ask", question: "q1", text: "A live update" });
  await expect(card(page, "q1").locator("[data-ask]")).toHaveCount(1);
  await expect(opener).toBeFocused();
});

test("viewer_mouse_movement_and_outside_wheel_keep_their_own_boundaries", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow()]);
  await scope.getByRole("button", { name: "Enlarge diagram" }).click();
  const surface = page.locator("[data-explanation-viewer]");
  await expect(surface.locator("svg")).toBeVisible();
  const bounds = await surface.boundingBox();
  const before = await surface.locator('svg').evaluate(n => { const m = new DOMMatrix(getComputedStyle(n).transform); return { x: m.e, y: m.f, k: m.a }; });
  await page.mouse.move(bounds.x + 80, bounds.y + 80);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 120, bounds.y + 100);
  await page.mouse.up();
  const moved = await surface.locator('svg').evaluate(n => { const m = new DOMMatrix(getComputedStyle(n).transform); return { x: m.e, y: m.f, k: m.a }; });
  expect(moved.x).toBeCloseTo(before.x + 40); expect(moved.y).toBeCloseTo(before.y + 20); expect(moved.k).toBe(before.k);
  const transform = await surface.locator('svg').evaluate(n => getComputedStyle(n).transform);
  const outside = page.getByRole("dialog").locator("h2");
  expect(await outside.evaluate(n => {
    const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -100 });
    n.dispatchEvent(event);
    return event.defaultPrevented;
  })).toBe(false);
  await expect(surface.locator("svg")).toHaveCSS("transform", transform);
});

test("sequence_header_overlap_fails_without_moving_centers", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [sequence({ layout: { participant_gap: 16 }, events: [message("a", "a")] }), sequence()]);
  await expect(scope.locator("[data-part=sequence]").nth(0).locator("[data-layout-failure]")).toContainText(/a.*b.*overlap/i);
  await expect(scope.locator("[data-part=sequence]").nth(1).locator('svg[role="img"]')).toBeVisible();
});

test("edge_label_cannot_occupy_an_unrelated_node", async ({ shoryo, page }) => {
  const nodes = [{ id: "a", kind: "process", label: "A", position: { x: 200, y: 100 } }, { id: "b", kind: "process", label: "B", position: { x: 200, y: 400 } }, { id: "c", kind: "process", label: "C", position: { x: 600, y: 250 } }];
  const part = position => flow({ nodes, edges: [{ from: "a", to: "b", label: { text: "Condition", position } }] });
  const scope = await show(shoryo, page, [part({ x: 600, y: 228 }), part({ x: 450, y: 228 })]);
  await expect(scope.locator("[data-part=flow]").nth(0).locator("[data-layout-failure]")).toContainText(/label.*unrelated shape c/i);
  await expect(scope.locator("[data-part=flow]").nth(1).locator('svg[role="img"]')).toBeVisible();
});

test("viewer_does_not_intercept_keys_outside_its_declared_shortcuts", async ({ shoryo, page }) => {
  const scope = await show(shoryo, page, [flow()]);
  await scope.getByRole("button", { name: "Enlarge diagram" }).click();
  const surface = page.locator("[data-explanation-viewer]");
  await expect(surface.locator("svg")).toBeVisible();
  const initial = await surface.locator('svg').evaluate(n => getComputedStyle(n).transform);
  await surface.press("=");
  await expect(surface.locator("svg")).toHaveCSS("transform", initial);
  expect(await surface.evaluate(n => {
    const event = new KeyboardEvent("keydown", { key: "+", ctrlKey: true, bubbles: true, cancelable: true });
    n.dispatchEvent(event);
    return event.defaultPrevented;
  })).toBe(false);
  await expect(surface.locator("svg")).toHaveCSS("transform", initial);
});
