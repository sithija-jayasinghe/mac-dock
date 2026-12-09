// A light haptic tick when you tap something.
//
// Safari on iPhone has no navigator.vibrate. From iOS 18 it plays the system
// haptic when a switch control (<input type="checkbox" switch>) is toggled, so
// a hidden switch is toggled through its label. This works only while handling
// a tap, which is why the tick fires on taps and not when a launch finishes.
// Other browsers that support it use navigator.vibrate.

const TAPPABLE = [
  '.app-tile',
  '.page-dot',
  '#today-card',
  '.sheet-close',
  '.sheet-scrim',
  '.task',
  '.claude-pill',
  '.screen-dot',
  '.dev-refresh',
  '.pr-row',
  '.run-stop',
  '.agent-open',
  '.ctl-button',
  '.ctl-tile',
  '.shortcut',
  '.night-toggle',
  '.approval-btn',
  '.capture-open',
  '.capture-kind-option',
  '.capture-save',
].join(',');

const canVibrate = typeof navigator.vibrate === 'function';
let label;

function hiddenSwitch() {
  if (label) return label;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.id = 'haptic-switch';
  input.setAttribute('switch', '');
  input.tabIndex = -1;

  label = document.createElement('label');
  label.htmlFor = input.id;
  label.className = 'visually-hidden';
  label.setAttribute('aria-hidden', 'true');
  label.append(input);
  document.body.append(label);
  return label;
}

export function tick() {
  if (canVibrate) {
    if (navigator.userActivation?.isActive !== false) navigator.vibrate(8);
    return;
  }
  // Clicking the label can move focus to the hidden switch; put it back.
  const focused = document.activeElement;
  hiddenSwitch().click();
  if (focused && focused !== document.activeElement) focused.focus({ preventScroll: true });
}

export function startHaptics() {
  document.addEventListener('click', (event) => {
    if (label?.contains(event.target)) return;
    if (event.target.closest(TAPPABLE)) tick();
  });
}
