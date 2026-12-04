const reactionEndpoint = 'https://yueyao-questions.loganpeng1992.workers.dev/api/story';
const visitorKey = 'yueyao-story-visitor';
let storyVisitor = crypto.randomUUID();
try {
  const saved = localStorage.getItem(visitorKey);
  if (saved && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(saved)) storyVisitor = saved;
  else localStorage.setItem(visitorKey, storyVisitor);
} catch {}

const storyReactions = new Map();
let readRequest;
let writing = false;
let retryMessage;
let statusKey = '';
let playbackPhoto;
const reactionCopy = {
  loading: ['正在读取互动…', 'Loading reactions…'],
  unavailable: ['暂时无法连接。', 'Could not connect.'],
  rejected: ['保存失败，请重试。', 'Could not save. Please try again.'],
  sent: ['弹幕已发送。', 'Message sent.'],
};

const storyInteractions = document.querySelector('.story-interactions');
const reactionForm = storyInteractions.querySelector('form');
const likeButton = reactionForm.querySelector('button');
const commentInput = reactionForm.querySelector('input');
const sendButton = reactionForm.querySelector('button[type="submit"]');
const status = storyInteractions.querySelector('.story-reaction-status');
const reactionHint = storyInteractions.querySelector('.story-reaction-hint');
const retryButton = document.createElement('button');
retryButton.type = 'button';
retryButton.className = 'story-reaction-retry';
retryButton.hidden = true;
status.after(retryButton);
const overlay = document.createElement('div');
overlay.className = 'story-preview-overlay';
overlay.setAttribute('aria-live', 'polite');
const palettes = [
  ['#74344d', '#ffe1ed'],
  ['#284e43', '#dcf5da'],
  ['#513682', '#eee2fb'],
  ['#294876', '#e0edff'],
  ['#794407', '#ffeab5'],
  ['#84382a', '#ffe0cf'],
];
let activeImage;
let activePhotoKey;
const messageInterval = 1000;
const messageDuration = 10000;
let nextMessageAt = 0;
const pendingMessages = new Set();

function clearStoryMessages() {
  pendingMessages.forEach(timer => clearTimeout(timer));
  pendingMessages.clear();
  overlay.remove();
  overlay.replaceChildren();
  nextMessageAt = 0;
}

function queueStoryMessages(messages) {
  const slide = activeImage.closest('li');
  if (!messages.length || !slide.classList.contains('story-active')) return;
  const now = performance.now();
  const remaining = Math.max(0, ...slide.querySelector('figcaption').getAnimations({subtree: true})
    .map(animation => animation.effect.getComputedTiming().endTime - (animation.currentTime ?? 0)));
  let startAt = Math.max(nextMessageAt, now + remaining + 600);
  messages.forEach((message, index) => {
    const timer = setTimeout(() => {
      pendingMessages.delete(timer);
      if (activeImage.closest('li') !== slide || !slide.classList.contains('story-active')) return;
      const bubble = document.createElement('span');
      bubble.className = 'story-preview-bubble';
      bubble.style.setProperty('--story-message-duration', `${messageDuration}ms`);
      bubble.textContent = message;
      bubble.style.top = `${[2, 34, 66][index % 3]}%`;
      const [ink, paper] = palettes[Math.floor(Math.random() * palettes.length)];
      bubble.style.color = ink;
      bubble.style.backgroundColor = paper;
      bubble.addEventListener('animationend', () => bubble.remove(), {once: true});
      if (overlay.parentElement !== activeImage) activeImage.append(overlay);
      overlay.append(bubble);
    }, startAt - now);
    pendingMessages.add(timer);
    startAt += messageInterval;
  });
  nextMessageAt = startAt;
  scheduleNextPhoto();
}

const mobileLayout = matchMedia('(max-width: 700px)');
const figureSizeObserver = new ResizeObserver(() => {
  if (!mobileLayout.matches || !activeImage) return;
  const height = Math.ceil(activeImage.closest('figure').getBoundingClientRect().height);
  if (height) strip.style.setProperty('--preview-figure-height', `${height}px`);
});

function renderStoryReactions() {
  const image = slides[currentSlide()].querySelector('.story-image');
  const key = image.querySelector('img').getAttribute('src').split('/').at(-1);
  if (key !== activePhotoKey) {
    clearStoryMessages();
    activeImage = image;
    activePhotoKey = key;
    playbackPhoto = undefined;
    commentInput.value = '';
    retryMessage = undefined;
    statusKey = '';
    figureSizeObserver.disconnect();
    figureSizeObserver.observe(activeImage.closest('figure'));
    void loadStoryReactions(key);
  }
  const state = storyReactions.get(key);
  const english = document.documentElement.lang === 'en';
  likeButton.setAttribute('aria-pressed', String(Boolean(state?.liked)));
  likeButton.textContent = `${state?.liked ? '♥' : '♡'} ${state?.count ?? '–'}`;
  likeButton.setAttribute('aria-label', state?.liked ? (english ? 'Unlike' : '取消点赞') : (english ? 'Like' : '点赞'));
  commentInput.placeholder = english ? 'Leave a message on this photo' : '给这张照片留句话';
  commentInput.setAttribute('aria-label', commentInput.placeholder);
  likeButton.disabled = sendButton.disabled = !state || writing || statusKey === 'loading';
  reactionHint.hidden = Boolean(statusKey);
  status.textContent = reactionCopy[statusKey]?.[Number(english)] || '';
  retryButton.hidden = statusKey !== 'unavailable';
  retryButton.textContent = english ? 'Retry' : '重试';
}

function playSavedMessages() {
  const state = storyReactions.get(activePhotoKey);
  if (!state || statusKey === 'loading' || playbackPhoto === activePhotoKey || !activeImage.closest('li').classList.contains('story-active')) return;
  playbackPhoto = activePhotoKey;
  queueStoryMessages(state.messages.map(item => item.message));
}

async function fetchStoryReaction(photo, payload, signal) {
  const url = new URL(reactionEndpoint);
  url.search = new URLSearchParams({photo, visitor: storyVisitor});
  const response = await fetch(url, payload ? {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  } : {signal});
  if (!response.ok) throw new Error('Reaction request failed');
  return response.json();
}

async function loadStoryReactions(photo) {
  readRequest?.abort();
  const controller = new AbortController();
  readRequest = controller;
  statusKey = 'loading';
  try {
    const state = await fetchStoryReaction(photo, null, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]));
    if (readRequest !== controller || activePhotoKey !== photo) return;
    storyReactions.set(photo, state);
    statusKey = '';
    playSavedMessages();
  } catch {
    if (readRequest !== controller || activePhotoKey !== photo) return;
    storyReactions.delete(photo);
    statusKey = 'unavailable';
  }
  renderStoryReactions();
}

async function saveStoryReaction(payload) {
  if (writing) return;
  const photo = activePhotoKey;
  writing = true;
  statusKey = '';
  renderStoryReactions();
  try {
    const state = await fetchStoryReaction(photo, payload);
    storyReactions.set(photo, state);
    if (activePhotoKey !== photo) return;
    if (payload.message) {
      if (commentInput.value.trim() === payload.message) commentInput.value = '';
      retryMessage = undefined;
      statusKey = 'sent';
      queueStoryMessages([payload.message]);
    }
  } catch {
    if (activePhotoKey === photo) statusKey = 'rejected';
  } finally {
    writing = false;
    renderStoryReactions();
    if (photo !== activePhotoKey && !storyReactions.has(activePhotoKey)) void loadStoryReactions(activePhotoKey);
  }
}

reactionForm.addEventListener('focusin', () => setPlayback(false));
likeButton.addEventListener('click', () => {
  const state = storyReactions.get(activePhotoKey);
  if (state) void saveStoryReaction({liked: !state.liked});
});
reactionForm.addEventListener('submit', event => {
  event.preventDefault();
  const message = commentInput.value.trim();
  if (!message || writing || !storyReactions.has(activePhotoKey)) return;
  if (retryMessage?.message !== message) retryMessage = {message, id: crypto.randomUUID()};
  void saveStoryReaction(retryMessage);
});
retryButton.addEventListener('click', () => {
  void loadStoryReactions(activePhotoKey);
  renderStoryReactions();
});
strip.addEventListener('scroll', () => renderStoryReactions(), {passive: true});
new MutationObserver(() => renderStoryReactions()).observe(document.documentElement, {
  attributes: true, attributeFilter: ['lang'],
});
const storyPlaybackObserver = new MutationObserver(records => {
  renderStoryReactions();
  const slide = activeImage.closest('li');
  if (!records.some(record => record.target === slide)) return;
  clearStoryMessages();
  playbackPhoto = undefined;
  playSavedMessages();
});
for (const slide of slides) {
  storyPlaybackObserver.observe(slide, {attributes: true, attributeFilter: ['class']});
}
window.storyReactionPlaybackRemaining = () => nextMessageAt ? nextMessageAt - messageInterval + messageDuration - performance.now() : 0;
renderStoryReactions();
