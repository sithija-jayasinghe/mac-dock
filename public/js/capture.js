// Quick capture: the + next to Ask Claude adds a note or a task to the Log
// section of today's daily note on the Mac.
import { api, UnauthorizedError } from './api.js';
import { renderSchedule } from './schedule.js';
import { toast } from './toast.js';

const KIND_KEY = 'mac-dock.capture-kind';

const dialog = document.getElementById('capture');
const form = document.getElementById('capture-form');
const input = document.getElementById('capture-text');
const save = form.querySelector('.capture-save');
const options = [...form.querySelectorAll('.capture-kind-option')];

let kind = localStorage.getItem(KIND_KEY) === 'task' ? 'task' : 'note';
let busy = false;

function showKind() {
  for (const option of options) option.setAttribute('aria-checked', String(option.dataset.kind === kind));
  input.placeholder = kind === 'task' ? 'Something to do' : 'A thought, a link, anything';
}

function updateSave() {
  save.disabled = busy || !input.value.trim();
}

function open() {
  dialog.hidden = false;
  dialog.classList.remove('is-closing');
  showKind();
  updateSave();
  // Inside the tap, so iOS brings up the keyboard.
  input.focus();
}

function close() {
  if (dialog.hidden) return;
  input.blur();
  dialog.classList.add('is-closing');
  setTimeout(() => {
    dialog.hidden = true;
    dialog.classList.remove('is-closing');
  }, 220);
}

async function submit() {
  const text = input.value.trim();
  if (!text || busy) return;
  busy = true;
  updateSave();
  try {
    await api('/capture', { method: 'POST', body: JSON.stringify({ text, task: kind === 'task' }) });
    input.value = '';
    close();
    toast(kind === 'task' ? "Task added to today's note" : "Added to today's note");
    renderSchedule().catch(() => {});
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    // Keep the text so nothing is lost.
    toast(err.status === 409 ? 'The note was busy. Try again' : "Couldn't reach the Mac", { error: true });
  } finally {
    busy = false;
    updateSave();
  }
}

export function startCapture() {
  document.getElementById('capture-open').addEventListener('click', open);
  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-close]')) close();
  });
  for (const option of options) {
    option.addEventListener('click', () => {
      kind = option.dataset.kind;
      localStorage.setItem(KIND_KEY, kind);
      showKind();
      input.focus();
    });
  }
  input.addEventListener('input', updateSave);
  // Return adds it (it's one line anyway).
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      submit();
    }
    if (event.key === 'Escape') close();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit();
  });
}
