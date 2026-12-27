import { Component, h } from '../dom.js';
import { PanZoom, wheelHintKey } from '../pan-zoom.js';
import { translator } from '../strings.js';
import { explanationDiagram } from './explanation-diagram.js';
import { AutoFlow } from '../explanation-auto.js';
import { operationIcon } from './operation-icon.js';
import { operationButton, zoomControls } from './diagram-controls.js';

export function explanationFit(box, size) {
  const { width: w, height: h } = box;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const k = Math.min(1, (w - 2 * Math.min(12, w / 4)) / size.width, (h - 2 * Math.min(12, h / 4)) / size.height);
  return { k, x: (w - size.width * k) / 2, y: (h - size.height * k) / 2 };
}

export class DiagramParts {
  constructor(emit) { this.emit = emit; this.items = new Map(); this.shown = new Set(); }
  begin() { this.shown.clear(); }
  render(part, lang, identity, chat = false) {
    this.shown.add(identity);
    let component = this.items.get(identity);
    const drawing = part.location ? { ...part, report: undefined } : part;
    if (!component || JSON.stringify(component.data.part) !== JSON.stringify(drawing)) {
      component?.dispose();
      component = part.location ? new FlowPages(this.emit, chat) : new ExplanationViewport(this.emit, { chat });
      this.items.set(identity, component);
    }
    component.update({ part: drawing, lang, identity });
    if (part.location) component.group.setReporting(part.report);
    return component.el;
  }
  end() {
    for (const [identity, component] of this.items) if (!this.shown.has(identity)) {
      component.dispose(); this.items.delete(identity);
    }
  }
}

class FlowPages extends Component {
  constructor(emit, chat) { super(emit); this.chat = chat; }
  dispose() { this.pages?.forEach(page => page.dispose()); }
  draw({part,lang,identity}) {
    this.dispose();
    const group = new AutoFlow(part,lang);
    this.group = group;
    this.pages = Array.from({length:part.groups?.length ?? 1}, () => new ExplanationViewport(this.emit,{chat:this.chat,group}));
    return h('div', {class:'flow-pages'}, this.pages.map((viewer,page) => viewer.update({
      part:{...part,page}, identity:`${identity}-page-${page}`, lang
    }).el));
  }
}

export class ExplanationViewport extends Component {
  constructor(emit, { modal = false, chat = false, group } = {}) {
    super(emit);
    this.group = group;
    this.modal = modal;
    this.chat = chat;
    this.menuOpen = false;
    this.view = { x: 0, y: 0, k: 1 };
  }
  dispose() { this.cleanup?.(); }
  draw({ part, lang, identity }) {
    this.dispose();
    this.fitted ??= this.modal || this.chat || part.type === 'flow';
    const t = translator(lang), lifetime = new AbortController();
    let svg, size, fitting = false, controls;
    const transform = () => { if (svg) svg.style.transform = `translate(${this.view.x}px, ${this.view.y}px) scale(${this.view.k})`; };
    const fit = () => {
      if (!svg || !size) return;
      const view = explanationFit(surface.getBoundingClientRect(), size);
      if (!view) return;
      fitting = true; zoom.set(view, 'now'); fitting = false;
    };
    const whole = () => { this.fitted = true; fit(); };
    const enlarge = h('button', { type: 'button', class: 'operation-button', hidden: true, 'aria-label': t('part.enlarge'), title: t('part.enlarge'), 'data-focus': `enlarge-${identity}`, onclick: () => this.emit({ type: 'show-explanation', part, identity }) }, operationIcon('enlarge'));
    const options = {
      signal: lifetime.signal,
      onReady: result => {
        svg = result;
        size = { width: Number(result.getAttribute('width')), height: Number(result.getAttribute('height')) };
        if (this.chat) {
          surface.style.aspectRatio = `${size.width} / ${size.height}`;
          surface.style.maxHeight = `min(${size.height + 24}px, var(--chat-diagram-height))`;
        } else if (!this.modal) surface.style.height = `min(${size.height}px, 22.5rem, 50vh)`;
        surface.classList.remove('failed');
        transform();
        if (this.fitted) fit();
        enlarge.hidden = false;
        this.emit?.({ type: 'explanation-ready', identity });
      },
      onFailure: () => {
        svg = null;
        enlarge.hidden = true;
        surface.style.height = '';
        if (this.chat && part.location) {
          surface.style.aspectRatio = '';
          surface.style.maxHeight = '';
        }
        surface.classList.add('failed');
        zoom.cancelGesture();
      },
    };
    const host = part.location
      ? (this.group ?? new AutoFlow(part,lang,true)).region(part.page,options)
      : explanationDiagram(part, lang, options);
    const surface = h('div', { class: this.modal ? 'explanation-viewer-surface' : 'explanation-inline-surface', role: 'group', 'aria-label': t(this.modal ? 'part.viewer' : 'part.inline-viewport'), tabindex: '0', 'data-focus': `${this.modal ? 'viewer' : 'inline'}-${identity}`, 'data-explanation-viewer': this.modal ? identity : null }, host);
    const zoom = new PanZoom(surface, this.view, view => {
      if (!fitting) this.fitted = false;
      this.view = view;
      transform();
      controls?.setScale(view.k);
    }, {
      mode: this.modal ? 'canvas' : 'inline', hint: t(wheelHintKey()),
      scrollTarget: this.chat ? () => surface.closest('.exchanges') : undefined,
    });
    if (this.chat) surface.addEventListener("click", () => {
      if (svg && !zoom.dragged) enlarge.click();
    });
    const actions = {
      ArrowLeft: [-40, 0], ArrowRight: [40, 0], ArrowUp: [0, -40], ArrowDown: [0, 40],
    };
    surface.addEventListener('keydown', event => {
      if (event.target !== surface || event.ctrlKey || event.metaKey || event.altKey || !svg) return;
      if (actions[event.key]) {
        event.preventDefault(); const [dx, dy] = actions[event.key];
        zoom.set({ ...zoom.view, x: zoom.view.x + dx, y: zoom.view.y + dy }, 'now');
      } else if (event.key === '+' || event.key === '-') {
        event.preventDefault(); zoom.zoomBy(event.key === '+' ? 1.2 : 1 / 1.2);
      } else if (event.key === '0') {
        event.preventDefault(); whole();
      }
    });
    controls = zoomControls({ lang, scale: this.view.k, out: () => zoom.zoomBy(1 / 1.2), whole, into: () => zoom.zoomBy(1.2), prefix: `explanation-${identity}` });
    const move = (dx, dy) => zoom.set({ ...zoom.view, x: zoom.view.x + dx, y: zoom.view.y + dy }, 'now');
    const popupId = `move-${this.modal ? 'dialog' : 'inline'}-${identity}`;
    const popup = h('div', { id: popupId, class: 'diagram-move-popover', role: 'group', 'aria-label': t('part.move'), hidden: !this.menuOpen },
      Object.entries(actions).map(([key, [dx, dy]]) => h('button', { type: 'button', 'data-focus': `${popupId}-${key}`, onclick: () => move(dx, dy) }, t(`part.${key.slice(5).toLowerCase()}`))));
    const closeMenu = (restore = false) => { this.menuOpen = false; popup.hidden = true; trigger.setAttribute('aria-expanded', 'false'); if (restore) trigger.focus(); };
    const trigger = operationButton('move', t('part.move'), { 'data-focus': `${popupId}-trigger`, 'aria-expanded': String(this.menuOpen), 'aria-controls': popupId, onclick: () => { this.menuOpen = !this.menuOpen; popup.hidden = !this.menuOpen; trigger.setAttribute('aria-expanded', String(this.menuOpen)); } });
    const moveGroup = h('div', { class: 'diagram-move-controls', onkeydown: event => { if (event.key === 'Escape' && this.menuOpen) { event.preventDefault(); event.stopPropagation(); closeMenu(true); } } }, trigger, popup);
    const dismissOutside = event => { if (!moveGroup.contains(event.target)) closeMenu(); };
    document.addEventListener('pointerdown', dismissOutside, { passive: true, signal: lifetime.signal });
    document.addEventListener('click', dismissOutside, { capture: true, passive: true, signal: lifetime.signal });
    surface.addEventListener('focus', () => closeMenu());
    const hint = h('p', { class: 'explanation-hint', hidden: this.chat }, t('part.inline-hint'));
    const help = this.chat ? h('button', { type: 'button', class: 'operation-button',
      'aria-label': t('focus.help'), title: t('focus.help'), 'aria-expanded': 'false',
      onclick: event => {
        hint.hidden = !hint.hidden;
        event.currentTarget.setAttribute('aria-expanded', String(!hint.hidden));
      },
    }, '?') : null;
    const strip = h('div', { class: 'explanation-viewer-controls' }, this.modal || this.chat ? controls.el : operationButton('whole', t('part.whole'), { 'data-focus': `whole-${identity}`, onclick: whole }), moveGroup, help);
    const resize = new ResizeObserver(() => { if (!surface.getClientRects().length) zoom.cancelGesture(); if (this.fitted) fit(); });
    const removal = new MutationObserver(() => {
      if (!surface.isConnected) cleanup();
      else if (!surface.getClientRects().length) zoom.cancelGesture();
    });
    requestAnimationFrame(() => { if (!lifetime.signal.aborted) { resize.observe(surface); removal.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style'] }); } });
    const cleanup = () => { lifetime.abort(); zoom.destroy(); resize.disconnect(); removal.disconnect(); };
    this.cleanup = cleanup;
    const title = part.groups?.length > 1 ? `${part.title} (${part.page + 1}/${part.groups.length})` : part.title;
    const heading = h('header', { class: 'explanation-block-header' }, h('div', { class: 'part-metadata' }, h(this.modal ? 'h2' : 'strong', { class: this.modal ? 'dialog-title' : null }, title), h('span', { class: 'badge' }, t(`part.role.${part.role}`))), this.modal ? null : enlarge);
    return h(this.modal ? 'div' : 'section', { class: this.modal ? 'explanation-viewer' : 'explanation-block', 'data-part': this.modal ? null : part.type, onpointerdown: dismissOutside },
      heading, this.chat ? [surface, strip] : [strip, surface], this.modal ? null : hint);
  }
}
