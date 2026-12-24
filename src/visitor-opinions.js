import { AVATAR_FILES } from './avatar-manifest.js';
import { builtInAvatarUrl, setBuiltInAvatarSource } from './avatar-assets.js?v=1';
import { communityApiUrl } from './community-api.js';
import { createGeneratedOpinionAvatarId, generatedOpinionAvatarImageUrl, isGeneratedOpinionAvatar } from './opinion-avatar-id.js?v=1';
import { TOPICS } from './topics.js?v=10';

const AVATAR_OPTION_COUNT = 8;
const AVATAR_LOAD_TIMEOUT_MS = 10000;
const avatarFiles = new Set(AVATAR_FILES);
const avatarImages = new Map();
const savedOpinions = new Map();
const topicNames = new Map(TOPICS.map(topic => [topic.id, topic.title]));
const adminUrl = '/api/opinions/admin';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className = 'opinion-button') {
  const node = element('button', className, text);
  node.type = 'button';
  return node;
}

function avatarUrl(file) {
  if (avatarFiles.has(file)) return builtInAvatarUrl(file);
  return isGeneratedOpinionAvatar(file) ? generatedOpinionAvatarImageUrl(file) : null;
}

export function opinionAvatar(opinion) {
  const file = opinion?.avatar;
  if (!avatarImages.has(file)) {
    const url = avatarUrl(file);
    if (!url) return null;
    const image = new Image();
    image.decoding = 'async';
    if (!setBuiltInAvatarSource(image, file)) image.src = url;
    avatarImages.set(file, image);
  }
  return avatarImages.get(file);
}

async function request(url, options) {
  const response = await fetch(communityApiUrl(url), { cache: 'no-store', credentials: 'omit', ...options });
  if (!response.ok) {
    const error = new Error(`Opinion request failed (${response.status})`);
    error.status = response.status;
    error.code = (await response.json().catch(() => null))?.error;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

async function loadOpinionPage(topicId, lane, cursor) {
  const query = new URLSearchParams({ topicId, lane });
  if (cursor) query.set('cursor', cursor);
  return request(`/api/opinions?${query}`);
}

export function createShoalOpinionFeed(topicId, lane, history) {
  const opinions = new Map();
  const reservedAvatars = new Set(history.avatars);
  let cursor, pending;
  let localId;

  function remember(opinion) {
    if (opinion?.id && opinion.topicId === topicId && Number(opinion.lane) === lane
      && (avatarFiles.has(opinion.avatar) || isGeneratedOpinionAvatar(opinion.avatar))) {
      if (opinion.id !== localId || !opinions.has(opinion.id)) opinions.set(opinion.id, opinion);
      reservedAvatars.add(opinion.avatar);
    }
  }

  function addLocal(opinion) {
    localId = opinion.id;
    opinions.delete(localId);
    remember(opinion);
  }

  function load() {
    if (cursor === null) return Promise.resolve();
    if (!pending) pending = loadOpinionPage(topicId, lane, cursor).then(page => {
      page.opinions.forEach(remember);
      cursor = page.nextCursor ?? null;
    }).finally(() => { pending = null; });
    return pending;
  }

  function ordered() {
    return [...opinions.values()].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  }

  function hasUnread() {
    for (const id of opinions.keys()) if (!history.ids.has(id)) return true;
    return false;
  }

  function take(builtInAvatars) {
    const candidates = ordered().filter(opinion => !history.ids.has(opinion.id));
    const opinion = candidates.find(item => !history.avatars.has(item.avatar) && !builtInAvatars.has(item.avatar))
      ?? candidates[0];
    if (opinion) {
      history.ids.add(opinion.id);
      history.avatars.add(opinion.avatar);
      if (candidates.length <= 4) void load().catch(() => {});
    }
    return opinion;
  }

  function after(id) {
    const items = ordered();
    if (!id) return items[0];
    const index = items.findIndex(opinion => opinion.id === id);
    return index < 0 ? undefined : items[index + 1];
  }

  return {
    addLocal, load, take, reservedAvatars,
    get canTake() { return cursor !== null || hasUnread(); },
    async waitForUnread() {
      while (!hasUnread() && cursor !== null) await load();
    },
    hasAfter: id => Boolean(after(id) || cursor !== null),
    async getAfter(id) {
      const current = after(id);
      if (current) return current;
      await load();
      return after(id);
    },
  };
}

function freshAvatars(chosen, ownAvatar, previous, used, nextGenerated) {
  const options = [...new Set([chosen, ownAvatar].filter(Boolean))];
  const previousFiles = new Set(previous);
  const available = AVATAR_FILES.filter(file => !options.includes(file) && !used.has(file));
  const recent = available.filter(file => previousFiles.has(file));
  const fresh = available.filter(file => !previousFiles.has(file));
  while (options.length < AVATAR_OPTION_COUNT && (fresh.length || recent.length)) {
    const pool = fresh.length ? fresh : recent;
    const index = Math.floor(Math.random() * pool.length);
    options.push(pool.splice(index, 1)[0]);
  }
  while (options.length < AVATAR_OPTION_COUNT) {
    const generated = nextGenerated();
    if (!generated) break;
    if (!options.includes(generated) && !used.has(generated)) options.push(generated);
  }
  return options;
}

function laneLabel(lane) {
  return Number(lane) === 1 ? '红线' : '蓝线';
}

export function createVisitorOpinions({ onSaved = () => {}, onOpenChange = () => {} } = {}) {
  const dialog = element('dialog', 'opinion-compose');
  dialog.setAttribute('aria-labelledby', 'opinion-compose-title');
  const form = element('form', 'opinion-form');
  const header = element('header', 'opinion-form-header');
  const heading = element('h2', '', '留下你的观点');
  heading.id = 'opinion-compose-title';
  const close = button('×', 'opinion-close');
  close.setAttribute('aria-label', '关闭观点窗口');
  header.append(heading, close);
  const topic = element('p', 'opinion-topic');

  const nicknameLabel = element('label', 'opinion-field', '昵称');
  const nickname = element('input');
  nickname.type = 'text';
  nickname.name = 'nickname';
  nickname.autocomplete = 'off';
  nickname.autofocus = true;
  nickname.required = true;
  nickname.maxLength = 48;
  nicknameLabel.append(nickname);

  const textLabel = element('label', 'opinion-field', '观点');
  const text = element('textarea');
  text.name = 'text';
  text.required = true;
  text.maxLength = 1000;
  text.rows = 4;
  textLabel.append(text);

  const count = element('p', 'opinion-count');
  count.id = 'opinion-character-count';
  text.setAttribute('aria-describedby', count.id);

  const avatarSet = element('fieldset', 'opinion-avatar-set');
  const legend = element('legend', '', '头像');
  const choices = element('div', 'opinion-avatar-options');
  const preview = element('img', 'opinion-avatar-preview');
  preview.alt = '已选头像预览';
  preview.decoding = 'async';
  preview.hidden = true;
  const previewWrap = element('div', 'opinion-avatar-placeholder');
  previewWrap.append(preview);
  const refresh = button('换一批');
  const avatarLayout = element('div', 'opinion-avatar-layout');
  avatarLayout.append(choices, previewWrap);
  const avatarStatus = element('p', 'opinion-feedback opinion-avatar-status');
  avatarStatus.setAttribute('role', 'status');
  avatarSet.append(legend, avatarLayout, avatarStatus, refresh);

  const feedback = element('p', 'opinion-feedback');
  feedback.setAttribute('role', 'status');
  const footer = element('footer', 'opinion-form-footer');
  const submit = element('button', 'opinion-button opinion-button--primary', '发布观点');
  submit.type = 'submit';
  footer.append(feedback, submit);
  form.append(header, topic, nicknameLabel, textLabel, count, avatarSet, footer);
  dialog.append(form);
  document.body.append(dialog);

  let player, avatarFetch;
  let chosen = '';
  let ownAvatar = '';
  let candidates = [];
  let nextAvatarIndex = 0;
  const rejectedAvatars = new Set();
  const preparedAvatars = new Map();
  let validatedAvatars = new Set();
  let optionRadios = [];
  let openVersion = 0;
  let previewVersion = 0;
  let saving = false;

  function updateAvatarControls() {
    refresh.disabled = saving || Boolean(avatarFetch);
    submit.disabled = saving || !chosen || !validatedAvatars.has(chosen);
    optionRadios.forEach(radio => {
      radio.checked = radio.value === chosen;
      radio.disabled = saving || !validatedAvatars.has(radio.value);
    });
  }

  function prepareAvatar(file) {
    if (!preparedAvatars.has(file)) {
      const image = element('img');
      image.alt = '';
      image.decoding = 'async';
      const entry = { image, url: avatarUrl(file), ready: false };
      let failed;
      const loaded = new Promise((resolve, reject) => {
        image.onload = resolve;
        failed = () => reject(new Error('Avatar image unavailable'));
        image.onerror = failed;
      });
      if (!setBuiltInAvatarSource(image, file, { onError: failed })) image.src = entry.url;
      // The thumbnail is decoded before its radio becomes available.
      entry.promise = loaded.then(() => {
        entry.url = image.currentSrc || image.src;
        return image.decode?.();
      }).then(() => {
        entry.ready = true;
        image.onload = image.onerror = null;
        return entry;
      });
      entry.promise.catch(() => {
        if (preparedAvatars.get(file) === entry) preparedAvatars.delete(file);
      });
      preparedAvatars.set(file, entry);
    }
    return preparedAvatars.get(file);
  }

  function prunePreparedAvatars() {
    const retained = new Set([...candidates, chosen]);
    for (const file of preparedAvatars.keys()) {
      if (!retained.has(file)) preparedAvatars.delete(file);
    }
  }

  function waitForAvatars(promise, signal) {
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason ?? new Error('Avatar loading cancelled'));
      if (signal.aborted) { abort(); return; }
      signal.addEventListener('abort', abort, { once: true });
      promise.then(value => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      }, error => {
        signal.removeEventListener('abort', abort);
        reject(error);
      });
    });
  }

  function cancelAvatarLoad() {
    const controller = avatarFetch;
    avatarFetch = null;
    controller?.abort();
    choices.setAttribute('aria-busy', 'false');
    if (controller) avatarStatus.textContent = '';
  }

  function selectAvatar(file) {
    chosen = file;
    const version = ++previewVersion;
    const display = entry => {
      if (version !== previewVersion || chosen !== file) return;
      preview.src = entry.url;
      preview.hidden = false;
    };
    if (file) {
      const entry = prepareAvatar(file);
      if (entry.ready) display(entry);
      else {
        preview.hidden = true;
        preview.removeAttribute('src');
        void entry.promise.then(display).catch(() => {});
      }
    } else {
      preview.hidden = true;
      preview.removeAttribute('src');
    }
    updateAvatarControls();
  }

  function showAvatarOptions(options) {
    choices.replaceChildren();
    optionRadios = [];
    options.forEach((file, index) => {
      const option = element('label', 'opinion-avatar-option');
      const radio = element('input');
      radio.type = 'radio';
      radio.name = 'avatar';
      radio.value = file;
      radio.required = true;
      radio.checked = file === chosen;
      radio.setAttribute('aria-label', `头像 ${index + 1}`);
      radio.addEventListener('change', () => selectAvatar(file));
      const { image } = prepareAvatar(file);
      option.append(radio, image);
      choices.append(option);
      optionRadios.push(radio);
    });
    updateAvatarControls();
  }

  async function loadAvatarOptions() {
    if (!dialog.open || saving) return;
    cancelAvatarLoad();
    const controller = new AbortController();
    avatarFetch = controller;
    const version = openVersion;
    const isCurrent = () => avatarFetch === controller && openVersion === version && dialog.open;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, AVATAR_LOAD_TIMEOUT_MS);
    const { topicId, lane, opinionRound } = player;
    const query = new URLSearchParams({ topicId, lane });
    choices.setAttribute('aria-busy', 'true');
    avatarStatus.textContent = '正在加载可用头像…';
    updateAvatarControls();
    try {
      const { usedAvatars } = await waitForAvatars(
        request(`/api/opinions/avatars?${query}`, { signal: controller.signal }), controller.signal);
      if (!isCurrent()) return;
      if (!Array.isArray(usedAvatars)) throw new Error('Invalid avatar availability');
      const used = new Set([...usedAvatars, ...rejectedAvatars]);
      const wasTaken = chosen !== ownAvatar && used.has(chosen);
      validatedAvatars = new Set([...validatedAvatars].filter(file => file === ownAvatar || !used.has(file)));
      if (wasTaken) selectAvatar('');
      updateAvatarControls();
      const options = freshAvatars(chosen, ownAvatar, candidates, used,
        () => createGeneratedOpinionAvatarId(opinionRound.id, nextAvatarIndex++));
      await waitForAvatars(Promise.all(options.map(file => prepareAvatar(file).promise)), controller.signal);
      if (!isCurrent()) return;
      // A selection made while the next batch decodes must remain selected.
      candidates = [...new Set([chosen, ownAvatar, ...options].filter(Boolean))].slice(0, AVATAR_OPTION_COUNT);
      validatedAvatars = new Set(candidates);
      showAvatarOptions(candidates);
      avatarStatus.textContent = wasTaken && !chosen ? '此前选择的头像刚被他人使用，请重新选择。' : '';
    } catch {
      if (!isCurrent() || (controller.signal.aborted && !timedOut)) return;
      avatarStatus.textContent = timedOut
        ? '头像加载超时，可点击「换一批」重试。'
        : '暂时无法读取可用头像，可点击「换一批」重试。';
    } finally {
      clearTimeout(timeout);
      if (avatarFetch === controller) {
        avatarFetch = null;
        choices.setAttribute('aria-busy', 'false');
        prunePreparedAvatars();
        updateAvatarControls();
      }
    }
  }

  function constrain(field, limit) {
    const length = [...field.value.trim()].length;
    field.setCustomValidity(length >= 1 && length <= limit ? '' : `请输入 1 至 ${limit} 个字。`);
    return length;
  }

  function updateCount() {
    count.textContent = `${constrain(text, 500)} / 500`;
  }

  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    cancelAvatarLoad();
    previewVersion++;
    prunePreparedAvatars();
    onOpenChange(false);
  });
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  refresh.addEventListener('click', () => { void loadAvatarOptions(); });
  nickname.addEventListener('input', () => constrain(nickname, 24));
  text.addEventListener('input', updateCount);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!dialog.open || !player || saving || !chosen || !validatedAvatars.has(chosen)) return;
    cancelAvatarLoad();
    prunePreparedAvatars();
    const { topicId, lane, opinionRound } = player;
    const avatar = chosen;
    saving = true;
    nickname.readOnly = text.readOnly = true;
    close.disabled = avatarSet.disabled = true;
    updateAvatarControls();
    feedback.textContent = '正在发布…';
    let saved;
    let avatarTaken = false;
    try {
      const { opinion } = await request('/api/opinions/mine', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roundId: opinionRound.id,
          roundSecret: opinionRound.secret,
          topicId,
          lane,
          nickname: nickname.value.trim(),
          text: text.value.trim(),
          avatar,
        }),
      });
      saved = opinion;
      savedOpinions.set(opinionRound.id, opinion);
      dialog.close();
    } catch (error) {
      if (error.status === 409 && error.code === 'avatar_taken') {
        avatarTaken = true;
        rejectedAvatars.add(avatar);
        validatedAvatars.delete(avatar);
        selectAvatar('');
        feedback.textContent = '这个头像刚被他人选用，请重新选择后发布。';
      } else {
        feedback.textContent = error.status === 410 ? '这条观点已由作品所有者移除。' : '暂时无法发布，请稍后重试。';
      }
    } finally {
      saving = false;
      nickname.readOnly = text.readOnly = false;
      close.disabled = avatarSet.disabled = false;
      updateAvatarControls();
    }
    if (avatarTaken) void loadAvatarOptions();
    if (saved) onSaved(saved);
  });

  return {
    get isOpen() { return dialog.open; },
    open(currentPlayer) {
      if (!currentPlayer?.opinionRound || dialog.open || saving) return;
      cancelAvatarLoad();
      openVersion++;
      if (player?.opinionRound.id !== currentPlayer.opinionRound.id) nextAvatarIndex = 0;
      player = currentPlayer;
      const saved = savedOpinions.get(player.opinionRound.id);
      topic.textContent = `${topicNames.get(player.topicId) ?? player.topicId} · ${laneLabel(player.lane)}`;
      topic.dataset.lane = player.lane;
      heading.textContent = saved ? '修改你的观点' : '留下你的观点';
      submit.textContent = saved ? '保存修改' : '发布观点';
      nickname.value = saved?.nickname ?? '';
      text.value = saved?.text ?? '';
      constrain(nickname, 24);
      updateCount();
      feedback.textContent = '发布后，其他观众可以看到你的观点。';
      candidates = [];
      validatedAvatars.clear();
      showAvatarOptions([]);
      rejectedAvatars.clear();
      ownAvatar = saved?.avatar ?? '';
      selectAvatar(ownAvatar);
      prunePreparedAvatars();
      dialog.showModal();
      onOpenChange(true);
      if (ownAvatar) {
        const avatar = ownAvatar, version = openVersion;
        // A saved opinion already establishes ownership of its original avatar.
        void prepareAvatar(avatar).promise.then(() => {
          if (!dialog.open || openVersion !== version || ownAvatar !== avatar || rejectedAvatars.has(avatar)) return;
          validatedAvatars.add(avatar);
          if (!candidates.includes(avatar)) {
            candidates = [avatar, ...candidates].slice(0, AVATAR_OPTION_COUNT);
            showAvatarOptions(candidates);
          } else updateAvatarControls();
        }).catch(() => {});
      }
      void loadAvatarOptions();
    },
  };
}

const timeFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

function adminRow(opinion, { onRemoved, onDenied }) {
  const row = element('li', 'opinion-admin-row');
  const header = element('header', 'opinion-admin-row-header');
  const portrait = opinionAvatar(opinion);
  if (portrait) {
    const image = element('img', 'opinion-admin-avatar');
    image.alt = '';
    if (!setBuiltInAvatarSource(image, opinion.avatar)) image.src = portrait.src;
    header.append(image);
  }
  const author = element('div', 'opinion-admin-author');
  author.append(element('h2', '', opinion.nickname));
  const date = new Date(opinion.updatedAt ?? opinion.createdAt);
  const dateLabel = Number.isNaN(date.getTime()) ? '' : ` · ${timeFormat.format(date)}`;
  author.append(element('p', 'opinion-topic', `${topicNames.get(opinion.topicId) ?? opinion.topicId} · ${laneLabel(opinion.lane)}${dateLabel}`));
  header.append(author);
  const body = element('p', 'opinion-admin-text', opinion.text);
  const controls = element('div', 'opinion-admin-controls');
  const remove = button('删除');
  const confirm = element('div', 'opinion-admin-confirm');
  confirm.hidden = true;
  const prompt = element('p', 'opinion-feedback', '删除后，观众将看不到这条观点。');
  prompt.setAttribute('role', 'status');
  const cancel = button('取消');
  const deleteNow = button('确认删除', 'opinion-button opinion-button--danger');
  confirm.append(prompt, cancel, deleteNow);
  controls.append(remove, confirm);
  row.append(header, body, controls);

  remove.addEventListener('click', () => {
    remove.hidden = true;
    confirm.hidden = false;
    cancel.focus();
  });
  cancel.addEventListener('click', () => {
    remove.hidden = false;
    confirm.hidden = true;
    prompt.textContent = '删除后，观众将看不到这条观点。';
    remove.focus();
  });
  deleteNow.addEventListener('click', async () => {
    cancel.disabled = deleteNow.disabled = true;
    prompt.textContent = '正在删除…';
    try {
      await request(`${adminUrl}/${encodeURIComponent(opinion.id)}`, { method: 'DELETE' });
      onRemoved(row);
    } catch (error) {
      if (error.status === 404) onRemoved(row);
      else if (!onDenied(error.status)) prompt.textContent = '删除失败，请重试。';
    } finally {
      cancel.disabled = deleteNow.disabled = false;
    }
  });
  return row;
}

export function mountOpinionAdmin(container = document.body) {
  const admin = element('main', 'opinion-admin');
  const header = element('header', 'opinion-admin-heading');
  const back = element('a', 'opinion-button', '返回作品');
  back.href = '/';
  header.append(element('h1', '', '观点管理'), back);
  const status = element('p', 'opinion-feedback');
  status.setAttribute('role', 'status');
  status.tabIndex = -1;
  const signIn = element('a', 'opinion-button', '登录 ChatGPT');
  signIn.href = '/signin-with-chatgpt?return_to=%2Fopinions%2Fmanage';
  signIn.hidden = true;
  const list = element('ul', 'opinion-admin-list');
  const more = button('加载更多');
  more.hidden = true;
  admin.append(header, status, signIn, list, more);
  container.replaceChildren(admin);

  let nextCursor = null;
  let loading = false;
  const ids = new Set();

  function onDenied(code) {
    if (code !== 401 && code !== 403) return false;
    list.replaceChildren();
    ids.clear();
    nextCursor = null;
    more.hidden = true;
    signIn.hidden = code !== 401;
    status.textContent = code === 401 ? '请登录作品所有者的 ChatGPT 账号。' : '当前账号无权管理观点。';
    return true;
  }

  async function load(cursor) {
    if (loading) return;
    loading = true;
    more.hidden = true;
    status.textContent = '正在读取观点…';
    try {
      const query = cursor ? `?${new URLSearchParams({ cursor })}` : '';
      const page = await request(`${adminUrl}${query}`);
      nextCursor = page.nextCursor ?? null;
      for (const opinion of page.opinions) {
        if (ids.has(opinion.id)) continue;
        ids.add(opinion.id);
        list.append(adminRow(opinion, {
          onDenied,
          onRemoved(row) {
            row.remove();
            status.textContent = list.children.length || nextCursor ? '已删除。' : '已删除，当前没有已发布的观点。';
            status.focus();
          },
        }));
      }
      status.textContent = !list.children.length && !nextCursor ? '还没有已发布的观点。' : '';
      more.textContent = '加载更多';
      more.hidden = !nextCursor;
    } catch (error) {
      if (!onDenied(error.status)) {
        status.textContent = '暂时无法读取观点。';
        more.textContent = '重试';
        more.hidden = false;
      }
    } finally {
      loading = false;
    }
  }

  more.addEventListener('click', () => load(nextCursor));
  load(null);
}
