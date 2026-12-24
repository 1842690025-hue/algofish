import test from 'node:test';
import assert from 'node:assert/strict';
import { createVisitorOpinions } from '../src/visitor-opinions.js';
import { AVATAR_FILES } from '../src/avatar-manifest.js';

const settle = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
let round = 0;
const player = () => ({ topicId: 'test-topic', lane: 0,
  opinionRound: { id: (++round).toString(16).padStart(32, '0'), secret: 'test-only' } });

function harness(t, callbacks = {}) {
  const requests = [], images = [], loads = [], decodes = [];
  const mode = { holdLoad: false, holdDecode: false, failThumbnails: false };
  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.children = []; this.listeners = new Map();
      this.attributes = new Map(); this.dataset = {}; this.value = ''; this.hidden = false;
      this.disabled = false; this.open = false; this.textContent = '';
    }
    append(...nodes) {
      for (const node of nodes) {
        if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1);
        node.parent = this; this.children.push(node);
      }
    }
    replaceChildren(...nodes) {
      this.children.forEach(node => { node.parent = null; }); this.children = []; this.append(...nodes);
    }
    setAttribute(name, value) { this.attributes.set(name, value); }
    removeAttribute(name) { this.attributes.delete(name); if (name === 'src') this._src = ''; }
    setCustomValidity(message) { this.validationMessage = message; }
    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(listener);
    }
    emit(type) {
      const event = { preventDefault() {}, stopPropagation() {} };
      return Promise.all((this.listeners.get(type) ?? []).map(listener => listener(event)));
    }
    click() { return this.disabled ? Promise.resolve() : this.emit('click'); }
    showModal() { this.open = true; }
    close() { if (!this.open) return; this.open = false; void this.emit('close'); }
    set src(value) {
      this._src = value;
      if (this.tagName !== 'IMG') return;
      if (mode.failThumbnails && value.includes('/avatars/thumbs/')) {
        queueMicrotask(() => this.onerror?.({ type: 'error' })); return;
      }
      const loaded = () => this.onload?.();
      if (mode.holdLoad) loads.push(loaded); else queueMicrotask(loaded);
    }
    get src() { return this._src ?? ''; }
    decode() {
      this.decodeCount = (this.decodeCount ?? 0) + 1;
      if (!mode.holdDecode) return Promise.resolve();
      const pending = deferred(); decodes.push(pending); return pending.promise;
    }
  }
  const body = new Element('body');
  t.mock.method(globalThis, 'fetch', (url, options) => {
    const pending = deferred(); requests.push({ url, options, ...pending }); return pending.promise;
  });
  const oldDocument = globalThis.document;
  globalThis.document = { body, createElement(tag) {
    const node = new Element(tag); if (tag === 'img') images.push(node); return node;
  } };
  t.after(() => { body.children.forEach(node => node.close()); globalThis.document = oldDocument; });
  const editor = createVisitorOpinions(callbacks);
  const all = node => [node, ...node.children.flatMap(all)];
  const find = predicate => all(body).find(predicate);
  const byClass = name => find(node => node.className?.split(' ').includes(name));
  const controls = {
    dialog: byClass('opinion-compose'), form: byClass('opinion-form'),
    choices: byClass('opinion-avatar-options'), preview: byClass('opinion-avatar-preview'),
    status: byClass('opinion-avatar-status'), refresh: find(node => node.textContent === '换一批'),
    submit: find(node => node.type === 'submit'), nickname: find(node => node.name === 'nickname'),
    text: find(node => node.name === 'text'), feedback: find(node => node.className === 'opinion-feedback'),
  };
  const radios = () => controls.choices.children.map(option => option.children[0]);
  const choose = async radio => {
    assert.equal(radio.disabled, false); radio.checked = true; await radio.emit('change');
  };
  const respond = async (request, data, status = 200) => {
    request.resolve({ ok: status >= 200 && status < 300, status, json: async () => data });
    await settle();
  };
  const ready = async () => {
    editor.open(player()); await respond(requests.at(-1), { usedAvatars: [] });
    assert.equal(radios().length, 8);
  };
  return { editor, body, requests, images, mode, loads, decodes, radios, choose, respond, ready, ...controls };
}

test('candidates become selectable only after thumbnails load and decode; selecting performs no request', async t => {
  const changes = [];
  const h = harness(t, { onOpenChange: open => changes.push(open) });
  assert.deepEqual(changes, []);
  h.mode.holdLoad = h.mode.holdDecode = true;
  h.editor.open(player());
  assert.equal(h.editor.isOpen, true);
  assert.deepEqual(changes, [true]);
  assert.equal(h.submit.disabled, true);
  await h.respond(h.requests[0], { usedAvatars: [] });
  assert.equal(h.radios().length, 0);
  assert.equal(h.loads.length, 8);
  h.loads.splice(0).forEach(load => load()); await settle();
  assert.equal(h.radios().length, 0);
  assert.equal(h.decodes.length, 8);
  h.decodes.splice(0).forEach(pending => pending.resolve()); await settle();
  assert.equal(h.radios().length, 8);
  const imageCount = h.images.length;
  const decodeCount = h.images.reduce((sum, image) => sum + (image.decodeCount ?? 0), 0);
  await h.choose(h.radios()[2]);
  assert.equal(h.preview.decoding, 'async');
  assert.ok(h.preview.src.endsWith(`/avatars/thumbs/${h.radios()[2].value.replace(/\.[^.]+$/, '.jpg')}`));
  assert.equal(h.preview.hidden, false);
  assert.equal(h.images.length, imageCount);
  assert.equal(h.images.reduce((sum, image) => sum + (image.decodeCount ?? 0), 0), decodeCount);
  assert.equal(h.requests.length, 1);
  h.dialog.close();
  assert.equal(h.editor.isOpen, false);
  assert.deepEqual(changes, [true, false]);
});

test('refresh retains working controls and preserves a selection made while new images decode', async t => {
  const h = harness(t); await h.ready();
  const oldOptions = [...h.choices.children];
  await h.choose(h.radios()[0]);
  await h.refresh.click();
  assert.deepEqual(h.choices.children, oldOptions);
  assert.equal(h.submit.disabled, false);
  assert.equal(h.radios().every(radio => !radio.disabled), true);
  h.mode.holdDecode = true;
  await h.respond(h.requests[1], { usedAvatars: [] });
  const selection = h.radios()[5];
  await h.choose(selection);
  h.decodes.splice(0).forEach(pending => pending.resolve()); await settle();
  assert.equal(h.radios().length, 8);
  assert.equal(h.radios().find(radio => radio.checked)?.value, selection.value);
  assert.ok(h.preview.src.endsWith(`/avatars/thumbs/${selection.value.replace(/\.[^.]+$/, '.jpg')}`));
  assert.equal(h.submit.disabled, false);
});

test('timeout keeps text, selection and old options and permits a fresh retry', async t => {
  const h = harness(t); await h.ready();
  await h.choose(h.radios()[1]);
  const selection = h.radios()[1].value, options = [...h.choices.children];
  h.nickname.value = '保留昵称'; h.text.value = '保留观点';
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await h.refresh.click();
  t.mock.timers.tick(10001); await settle();
  assert.equal(h.requests[1].options.signal.aborted, true);
  assert.match(h.status.textContent, /超时/);
  assert.equal(h.refresh.disabled, false);
  assert.equal(h.submit.disabled, false);
  assert.deepEqual(h.choices.children, options);
  assert.equal(h.radios().find(radio => radio.checked).value, selection);
  assert.equal(h.nickname.value, '保留昵称'); assert.equal(h.text.value, '保留观点');
  await h.refresh.click(); await h.respond(h.requests[2], { usedAvatars: [] });
  assert.equal(h.status.textContent, '');
});

test('closed and reopened editors ignore an old response even when fetch ignores cancellation', async t => {
  const changes = [], h = harness(t, { onOpenChange: open => changes.push(open) });
  h.editor.open(player()); const oldRequest = h.requests[0]; h.dialog.close();
  assert.equal(oldRequest.options.signal.aborted, true);
  h.editor.open(player());
  await h.respond(h.requests[1], { usedAvatars: [] });
  const options = h.radios().map(radio => radio.value);
  await h.respond(oldRequest, { usedAvatars: options });
  assert.deepEqual(h.radios().map(radio => radio.value), options);
  assert.equal(h.status.textContent, '');
  assert.deepEqual(changes, [true, false, true]);
});

test('submitting cancels refresh; failed publication retains fields, choice and original payload', async t => {
  const h = harness(t); const current = player();
  h.editor.open(current); await h.respond(h.requests[0], { usedAvatars: [] });
  h.nickname.value = '  昵称  '; h.text.value = '  评论内容  ';
  await h.choose(h.radios()[0]); const avatar = h.radios()[0].value;
  const options = [...h.choices.children];
  await h.refresh.click();
  const pendingSubmit = h.form.emit('submit');
  assert.equal(h.requests[1].options.signal.aborted, true);
  assert.equal(h.requests[2].options.method, 'PUT');
  assert.deepEqual(JSON.parse(h.requests[2].options.body), {
    roundId: current.opinionRound.id, roundSecret: 'test-only', topicId: 'test-topic', lane: 0,
    nickname: '昵称', text: '评论内容', avatar,
  });
  await h.respond(h.requests[2], { error: 'temporarily_unavailable' }, 503); await pendingSubmit;
  assert.equal(h.nickname.value, '  昵称  '); assert.equal(h.text.value, '  评论内容  ');
  assert.equal(h.radios().find(radio => radio.checked).value, avatar);
  assert.deepEqual(h.choices.children, options);
  assert.equal(h.submit.disabled, false);
  assert.equal(h.nickname.readOnly, false);
  await h.respond(h.requests[1], { usedAvatars: [avatar] });
  assert.equal(h.radios().find(radio => radio.checked).value, avatar);
});

test('409 invalidates only the taken avatar and retries availability without losing text', async t => {
  const h = harness(t); await h.ready();
  h.nickname.value = '昵称'; h.text.value = '观点';
  await h.choose(h.radios()[0]); const avatar = h.radios()[0].value;
  const pendingSubmit = h.form.emit('submit');
  await h.respond(h.requests[1], { error: 'avatar_taken' }, 409); await pendingSubmit;
  assert.equal(h.requests.length, 3);
  assert.equal(h.radios().find(radio => radio.value === avatar).disabled, true);
  assert.equal(h.radios().some(radio => radio.checked), false);
  assert.equal(h.preview.hidden, true);
  assert.equal(h.nickname.value, '昵称'); assert.equal(h.text.value, '观点');
  await h.respond(h.requests[2], { usedAvatars: [] });
  assert.equal(h.radios().some(radio => radio.value === avatar), false);
  assert.equal(h.radios().length, 8);
  assert.equal(h.submit.disabled, true);
});

test('a decoding failure leaves the previous validated batch usable', async t => {
  const h = harness(t); await h.ready();
  await h.choose(h.radios()[0]); const options = [...h.choices.children];
  h.mode.holdDecode = true;
  await h.refresh.click(); await h.respond(h.requests[1], { usedAvatars: [] });
  h.decodes.splice(0).forEach(pending => pending.reject(new Error('Decode failed'))); await settle();
  assert.deepEqual(h.choices.children, options);
  assert.equal(h.submit.disabled, false);
  assert.equal(h.refresh.disabled, false);
  assert.match(h.status.textContent, /重试/);
});

test('a saved-avatar preview finishing after close cannot overwrite a newly opened round', async t => {
  const h = harness(t), current = player();
  h.editor.open(current); await h.respond(h.requests[0], { usedAvatars: [] });
  h.nickname.value = '昵称'; h.text.value = '观点';
  await h.choose(h.radios()[0]); const avatar = h.radios()[0].value;
  const pendingSubmit = h.form.emit('submit');
  await h.respond(h.requests[1], { opinion: { id: 'test-opinion', avatar, nickname: '昵称', text: '观点' } });
  await pendingSubmit;
  h.mode.holdLoad = h.mode.holdDecode = true;
  const another = createVisitorOpinions();
  const dialog = h.body.children.at(-1);
  const all = node => [node, ...node.children.flatMap(all)];
  const preview = all(dialog).find(node => node.className === 'opinion-avatar-preview');
  another.open(current);
  assert.equal(h.loads.length, 1);
  dialog.close(); another.open(player());
  h.loads.splice(0).forEach(load => load()); await settle();
  h.decodes.splice(0).forEach(pending => pending.resolve()); await settle();
  assert.equal(preview.hidden, true);
  assert.equal(preview.src, '');
  const choices = all(dialog).find(node => node.className === 'opinion-avatar-options');
  assert.equal(choices.children.length, 0);
  dialog.close();
});

test('a saved opinion can retain its own avatar when availability fails after reopening', async t => {
  for (const outcome of ['failure', 'timeout']) await t.test(outcome, async t => {
    const h = harness(t), current = player();
    h.editor.open(current); await h.respond(h.requests[0], { usedAvatars: [] });
    h.nickname.value = '保留昵称'; h.text.value = '原观点';
    await h.choose(h.radios()[0]); const avatar = h.radios()[0].value;
    const firstSubmit = h.form.emit('submit');
    const opinion = { id: 'saved-opinion', avatar, nickname: '保留昵称', text: '原观点' };
    await h.respond(h.requests[1], { opinion }); await firstSubmit;
    assert.equal(h.editor.isOpen, false);
    if (outcome === 'timeout') t.mock.timers.enable({ apis: ['setTimeout'] });
    h.editor.open(current);
    if (outcome === 'failure') await h.respond(h.requests[2], { error: 'unavailable' }, 503);
    else { t.mock.timers.tick(10001); await settle(); }
    assert.equal(h.radios().length, 1);
    assert.equal(h.radios()[0].value, avatar);
    assert.equal(h.radios()[0].checked, true);
    assert.equal(h.radios()[0].disabled, false);
    assert.equal(h.submit.disabled, false);
    assert.equal(h.nickname.value, '保留昵称');
    h.text.value = '修改后的观点';
    const nextSubmit = h.form.emit('submit');
    assert.equal(h.requests[3].options.method, 'PUT');
    assert.deepEqual(JSON.parse(h.requests[3].options.body), {
      roundId: current.opinionRound.id, roundSecret: 'test-only', topicId: 'test-topic', lane: 0,
      nickname: '保留昵称', text: '修改后的观点', avatar,
    });
    await h.respond(h.requests[3], { opinion: { ...opinion, text: '修改后的观点' } }); await nextSubmit;
    assert.equal(h.editor.isOpen, false);
  });
});

test('unavailable thumbnails fall back to originals before enabling selection and preview', async t => {
  const h = harness(t); h.mode.failThumbnails = true; await h.ready();
  for (const option of h.choices.children) {
    assert.ok(option.children[1].src.endsWith(`/avatars/${option.children[0].value}`));
  }
  await h.choose(h.radios()[0]);
  assert.ok(h.preview.src.endsWith(`/avatars/${h.radios()[0].value}`));
  assert.equal(h.submit.disabled, false);
});

test('generated visitor avatars still use their SVG when built-in avatars are taken', async t => {
  const h = harness(t); h.editor.open(player());
  await h.respond(h.requests[0], { usedAvatars: AVATAR_FILES });
  assert.equal(h.radios().length, 8);
  for (const option of h.choices.children) {
    assert.match(option.children[0].value, /^generated-/);
    assert.match(option.children[1].src, /^data:image\/svg\+xml/);
  }
  await h.choose(h.radios()[0]);
  assert.match(h.preview.src, /^data:image\/svg\+xml/);
  assert.equal(h.submit.disabled, false);
});
