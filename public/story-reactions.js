const storyReactionKey = 'yueyao-story-reactions-v1';
let storyReactions = {};
try {
  storyReactions = JSON.parse(localStorage.getItem(storyReactionKey)) || {};
} catch {}

const storyInteractions = document.querySelector('.story-interactions');
const reactionForm = storyInteractions.querySelector('form');
const likeButton = reactionForm.querySelector('button');
const commentInput = reactionForm.querySelector('input');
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
    startAt += 1000;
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
  const key = image.querySelector('img').getAttribute('src');
  if (key !== activePhotoKey) {
    clearStoryMessages();
    activeImage = image;
    figureSizeObserver.disconnect();
    figureSizeObserver.observe(activeImage.closest('figure'));
    activePhotoKey = key;
    commentInput.value = '';
  }
  const state = storyReactions[key] || {};
  const english = document.documentElement.lang === 'en';
  likeButton.setAttribute('aria-pressed', String(Boolean(state.liked)));
  likeButton.textContent = `${state.liked ? '♥' : '♡'} ${state.liked ? 1 : 0}`;
  likeButton.setAttribute('aria-label', state.liked ? (english ? 'Unlike' : '取消点赞') : (english ? 'Like' : '点赞'));
  commentInput.placeholder = english ? 'Leave a message on this photo' : '给这张照片留句话';
  commentInput.setAttribute('aria-label', commentInput.placeholder);

}

function saveStoryReaction(change) {
  renderStoryReactions();
  const state = storyReactions[activePhotoKey] ||= {liked: false, comments: []};
  change(state);
  try { localStorage.setItem(storyReactionKey, JSON.stringify(storyReactions)); } catch {}
}

reactionForm.addEventListener('focusin', () => setPlayback(false));
likeButton.addEventListener('click', () => {
  saveStoryReaction(state => { state.liked = !state.liked; });
  renderStoryReactions();
});
reactionForm.addEventListener('submit', event => {
  event.preventDefault();
  const message = commentInput.value.trim();
  if (!message) return;
  saveStoryReaction(state => { state.comments = [...state.comments.slice(-19), message]; });
  commentInput.value = '';
  queueStoryMessages([message]);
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
  queueStoryMessages(storyReactions[activePhotoKey]?.comments || []);
});
for (const slide of slides) {
  storyPlaybackObserver.observe(slide, {attributes: true, attributeFilter: ['class']});
}
renderStoryReactions();
if (activeImage.closest('li').classList.contains('story-active')) {
  queueStoryMessages(storyReactions[activePhotoKey]?.comments || []);
}

window.storyReactionPlaybackRemaining = () => nextMessageAt ? nextMessageAt + 4000 - performance.now() : 0;
