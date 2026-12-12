import { validateFile } from "./image-file.js";

export function imageLabel(index) {
  let label = "";
  for (let i = index + 1; i; i = Math.floor((i - 1) / 26)) {
    label = String.fromCharCode(65 + (i - 1) % 26) + label;
  }
  return label;
}

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("shoryo-asks", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts");
    request.onerror = request.onblocked = reject;
    request.onsuccess = () => resolve(request.result);
  });
}

function read(store, key) {
  return new Promise((resolve, reject) => {
    const request = store.get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = reject;
  });
}

function fresh() {
  return { text: "", follows: null, images: [], next: 0, edit: null, revision: null };
}

const revision = draft => draft ? draft.revision ?? "legacy" : null;
const newRevision = () => crypto.getRandomValues(new Uint32Array(4)).join("-");

function retainAttachedEdit(draft) {
  if (draft.edit && !draft.images.some(image => image.label === draft.edit.label)) draft.edit = null;
}

export class AskDrafts {
  records = new Map();
  busy = new Set();
  errors = new Map();
  unsaved = new Set();
  committed = new Map();
  pending = new Map();
  removals = new Map();
  mode = "near";

  constructor(topic, round, notify) {
    this.scope = JSON.stringify([topic.repository, topic.name, topic.created_at, round.number]);
    this.notify = notify;
    this.round = round.number;
    for (const q of round.questions) this.records.set(q.id, fresh());
  }

  async restore() {
    try {
      this.db = await database();
      this.mode = await read(this.db.transaction("drafts").objectStore("drafts"), "mode") ?? "near";
      await this.refresh();
      this.resumeEdits();
    } catch {
      this.unavailable = true;
    }
  }

  // IndexedDB may abort queued transactions when the document goes away. Keep only
  // pending edits in this tab; the files themselves stay in IndexedDB.
  rememberEdits() {
    const edits = [];
    for (const [id, versions] of this.pending) {
      const draft = this.records.get(id);
      if (!versions.has(draft.revision)) continue;
      const images = draft.images.map(({ label, next, annotations }) => ({ label, next, annotations }));
      edits.push({ id, versions: [this.committed.get(id) ?? null, ...versions],
        text: draft.text, follows: draft.follows, edit: draft.edit, images });
    }
    if (!edits.length) return;
    try {
      sessionStorage.setItem("shoryo-pending", JSON.stringify({ scope: this.scope, edits }));
    } catch {
      // Storage can be denied even when IndexedDB is available.
    }
  }

  resumeEdits() {
    let saved;
    try {
      saved = JSON.parse(sessionStorage.getItem("shoryo-pending"));
      sessionStorage.removeItem("shoryo-pending");
    } catch { return; }
    if (saved?.scope !== this.scope) return;
    for (const { id, versions, text, follows, edit, images } of saved.edits) {
      const draft = this.records.get(id);
      // Only our own pending writes can have advanced the shared draft since pagehide.
      if (!draft || draft.revision === versions.at(-1) || !versions.includes(draft.revision)) continue;
      if (images.length !== draft.images.length ||
          images.some((image, i) => image.label !== draft.images[i].label)) continue;
      this.save(id, { text: text ?? draft.text, follows: follows === undefined ? draft.follows : follows,
        edit, images: draft.images.map((image, i) => ({ ...image, ...images[i] })) });
    }
  }

  async refresh() {
    if (!this.db) return;
    try {
      const store = this.db.transaction("drafts").objectStore("drafts");
      await Promise.all([...this.records.keys()].map(async id => {
        const before = this.records.get(id).revision;
        const draft = await read(store, [this.scope, id]);
        if (this.unsaved.has(id) || this.busy.has(id) || before !== this.records.get(id).revision) return;
        if (before !== revision(draft)) this.replace(id, draft);
      }));
    } catch {
      this.unavailable = true;
    }
  }

  replace(id, draft) {
    this.committed.set(id, revision(draft));
    this.reset(id, draft);
  }

  reset(id, draft) {
    for (const image of this.records.get(id).images) URL.revokeObjectURL(image.url);
    if (draft) retainAttachedEdit(draft);
    for (const image of draft?.images ?? []) image.url = URL.createObjectURL(image.file);
    this.records.set(id, draft ? { ...draft, revision: revision(draft) } : fresh());
    this.errors.delete(id);
  }

  snapshot() {
    return new Map([...this.records].map(([id, draft]) => [id, draft.revision]));
  }

  save(id, changes) {
    const draft = this.records.get(id);
    Object.assign(draft, changes, { revision: newRevision() });
    retainAttachedEdit(draft);
    if (changes.images) return this.write([this.scope, id], draft);
    const latest = draft.revision;
    // A superseded paste can exhaust quota and delay the replacement past page unload.
    queueMicrotask(() => {
      if (this.records.get(id).revision === latest) this.write([this.scope, id], draft);
    });
  }

  write(key, value) {
    const id = key === "mode" ? null : key[1];
    // A missing key would let a stale tab mistake a sent draft for a first write.
    const written = value === null ? newRevision() : revision(value);
    const failed = () => {
      this.unsaved.add(id);
      if (this.unavailable) return;
      this.unavailable = true;
      this.notify();
    };
    try {
      const transaction = this.db.transaction("drafts", "readwrite");
      const store = transaction.objectStore("drafts");
      let superseded = false;
      if (id !== null) {
        const request = store.get(key);
        request.onsuccess = () => {
          // The previous write may still have been pending when this transaction was queued.
          if (revision(request.result) === (this.committed.get(id) ?? null)) {
            transaction.commit();
            return;
          }
          superseded = value === null;
          transaction.abort();
          if (superseded && this.records.get(id).revision === null) this.replace(id, request.result);
        };
      }
      // Queue input immediately: a reload can interrupt a read callback before it queues the write.
      store.put(value ?? { ...fresh(), revision: written }, key);
      if (id !== null && value !== null) {
        if (!this.pending.has(id)) this.pending.set(id, new Set());
        this.pending.get(id).add(written);
      }
      return new Promise(resolve => {
        const saved = () => {
          if (this.unsaved.delete(id) && !this.unsaved.size) {
            this.unavailable = false;
            this.notify();
          }
          resolve();
        };
        transaction.oncomplete = () => {
          this.pending.get(id)?.delete(written);
          if (id !== null) this.committed.set(id, written);
          if (value === null && this.records.get(id).revision === null) this.records.get(id).revision = written;
          saved();
        };
        transaction.onabort = () => {
          this.pending.get(id)?.delete(written);
          if (superseded) saved();
          else { failed(); resolve(); }
        };
      });
    } catch { failed(); }
  }

  async clear(id, expected) {
    if (expected === null || this.records.get(id).revision !== expected) return;
    this.reset(id);
    await this.write([this.scope, id], null);
  }

  unsent(id) {
    const draft = this.records.get(id);
    return !!(draft?.text.trim() || draft?.images.length || this.busy.has(id));
  }

  async attach(id, files, t) {
    if (this.removals.has(id)) await this.removals.get(id);
    if (this.submitting || this.busy.has(id)) return;
    const draft = this.records.get(id);
    this.errors.delete(id);
    this.busy.add(id);
    this.notify();
    try {
      if (draft.images.length + files.length > 4) throw Error(t("image.limit"));
      for (const file of files) {
        try {
          await validateFile(file, t);
        } catch (error) {
          throw Error(`${file.name}: ${error.message}`);
        }
      }
      if (draft !== this.records.get(id)) return;
      const images = files.map((file, i) => ({
        file, url: URL.createObjectURL(file), label: imageLabel(draft.next + i), annotations: [], next: 1,
      }));
      // An unrelated render must not expose files that a reload cannot yet recover.
      const attached = { ...draft, images: draft.images.concat(images),
        next: draft.next + images.length, revision: newRevision() };
      await this.write([this.scope, id], attached);
      this.records.set(id, attached);
    } catch (error) {
      this.errors.set(id, error.message);
    } finally {
      this.busy.delete(id);
      this.notify();
    }
  }

  async remove(id, label) {
    if (this.busy.has(id) || this.submitting) return;
    const draft = this.records.get(id);
    const removed = draft.images.find(i => i.label === label);
    this.busy.add(id);
    this.notify();
    this.errors.delete(id);
    const pending = this.save(id, { images: draft.images.filter(i => i !== removed) });
    this.removals.set(id, pending);
    await pending;
    this.removals.delete(id);
    URL.revokeObjectURL(removed.url);
    this.busy.delete(id);
    this.notify();
  }

  edit(id, edit, mode) {
    if (this.mode !== mode) {
      this.mode = mode;
      this.write("mode", mode);
    }
    this.save(id, { edit });
  }

  finish(id, done) {
    const { edit, images } = this.records.get(id);
    this.save(id, {
      edit: null,
      images: images.map(image => image.label !== edit.label ? image : {
        ...image, next: edit.next, annotations: done ? edit.annotations : image.annotations,
      }),
    });
  }
}

export async function upload({ file, label, annotations }) {
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error(`${label}: ${reader.error.message}`));
    reader.readAsDataURL(file);
  });
  return { label, data, annotations };
}
