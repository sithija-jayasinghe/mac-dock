const el = document.getElementById('toast');
let timer;

export function toast(message, { error = false } = {}) {
  el.textContent = message;
  el.classList.toggle('toast-error', error);
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => {
    el.hidden = true;
  }, 1800);
}
