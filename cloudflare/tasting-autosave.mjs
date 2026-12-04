export const tastingAutosave = String.raw`
const pending = new Map();

function updateDecisionPlacement(form, decided) {
  const dish = form.closest('.dish');
  const group = dish.closest('[data-decision-group]');
  const picks = group.querySelector('[data-decided-dishes]');
  const remaining = group.querySelector('[data-candidate-dishes]');
  const candidates = remaining.querySelector('div');
  const target = decided ? picks : candidates;
  if (dish.parentElement === target) return;

  const firstDecision = !picks.childElementCount;
  const next = Array.from(target.children).find(row =>
    Number(row.dataset.menuOrder) > Number(dish.dataset.menuOrder));
  const focused = dish.contains(document.activeElement) ? document.activeElement : null;
  target.insertBefore(dish, next || null);
  const summary = remaining.querySelector('summary');
  remaining.hidden = !candidates.childElementCount;
  summary.hidden = !picks.childElementCount;
  remaining.querySelector('[data-candidate-count]').textContent = candidates.childElementCount;
  if (!picks.childElementCount) remaining.open = true;
  else if (firstDecision) remaining.open = false;

  if (focused && (decided || remaining.open)) focused.focus({preventScroll: true});
  else if (focused) summary.focus({preventScroll: true});
}

for (const form of document.querySelectorAll('form[data-autosave]')) {
  const endpoint = form.getAttribute('action');
  const status = form.querySelector('[data-save-status]');
  const fallback = form.querySelector('[data-save-button]');
  fallback.hidden = true;
  fallback.textContent = '重试';

  let failedField;
  const save = field => {
    const body = new URLSearchParams(new FormData(form));
    if (field) body.set('changed', field);
    status.textContent = '正在保存…';
    fallback.hidden = true;
    const previous = pending.get(form);
    const task = Promise.resolve(previous).then(async () => {
      try {
        const response = await fetch(endpoint, {
          method: 'POST', body, headers: {Accept: 'application/json'}, redirect: 'error'
        });
        if (response.status !== 204) throw new Error('Save failed');
        if (field === 'decided' || (!field && body.has('decision-control'))) {
          updateDecisionPlacement(form, body.get('decided') === '1');
        }
        if (pending.get(form) !== task) return;
        status.textContent = '已保存';
      } catch {
        if (pending.get(form) !== task) return;
        failedField = field;
        status.textContent = '保存失败，请重试';
        fallback.hidden = false;
      } finally {
        if (pending.get(form) === task) pending.delete(form);
      }
    });
    pending.set(form, task);
  };

  for (const field of form.elements) {
    if (field.name && !['hidden', 'submit'].includes(field.type)) {
      field.addEventListener('change', () => save(field.name));
    }
  }
  fallback.addEventListener('click', event => {
    event.preventDefault();
    save(failedField);
  });
}

document.addEventListener('submit', event => {
  if (!pending.size) return;
  event.preventDefault();
  const {target: form, submitter} = event;
  const resume = async () => {
    while (pending.size) await Promise.all(pending.values());
    form.requestSubmit(submitter || undefined);
  };
  void resume();
});
`;
