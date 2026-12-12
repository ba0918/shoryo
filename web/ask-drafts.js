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

function read(db, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction("drafts").objectStore("drafts").get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = reject;
  });
}

function fresh() {
  return { text: "", follows: null, images: [], next: 0, edit: null };
}

export class AskDrafts {
  records = new Map();
  busy = new Set();
  errors = new Map();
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
      this.mode = await read(this.db, "mode") ?? "near";
      await Promise.all([...this.records.keys()].map(async id => {
        const draft = await read(this.db, [this.scope, id]);
        if (!draft) return;
        for (const image of draft.images) image.url = URL.createObjectURL(image.file);
        this.records.set(id, draft);
      }));
    } catch {
      this.unavailable = true;
    }
  }

  save(id, changes) {
    const draft = this.records.get(id);
    Object.assign(draft, changes);
    this.write([this.scope, id], draft);
  }

  write(key, value) {
    const failed = () => {
      if (this.unavailable) return;
      this.unavailable = true;
      this.notify();
    };
    try {
      const transaction = this.db.transaction("drafts", "readwrite");
      const store = transaction.objectStore("drafts");
      if (value === null) store.delete(key);
      else store.put(value, key);
      return new Promise(resolve => {
        transaction.oncomplete = resolve;
        transaction.onabort = () => { failed(); resolve(); };
      });
    } catch { failed(); }
  }

  clear(id) {
    for (const image of this.records.get(id).images) URL.revokeObjectURL(image.url);
    this.records.set(id, fresh());
    this.errors.delete(id);
    return this.write([this.scope, id], null);
  }

  unsent(id) {
    const draft = this.records.get(id);
    return !!(draft?.text.trim() || draft?.images.length || this.busy.has(id));
  }

  async attach(id, files, t) {
    if (this.busy.has(id)) return;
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
      this.save(id, { images: draft.images.concat(images), next: draft.next + images.length });
    } catch (error) {
      this.errors.set(id, error.message);
    } finally {
      this.busy.delete(id);
      this.notify();
    }
  }

  remove(id, label) {
    const draft = this.records.get(id);
    URL.revokeObjectURL(draft.images.find(i => i.label === label).url);
    this.errors.delete(id);
    this.save(id, { images: draft.images.filter(i => i.label !== label) });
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
