// Night mode: a deep red tint over the whole dock, and the phone's screen kept on,
// for a phone on its charger by the bed. It turns on at 21:00 and off at 07:00;
// the moon button overrides that until the next change.
//
// Keeping the screen on: the Screen Wake Lock API needs HTTPS, which mac-dock
// doesn't have on the LAN, so it falls back to a tiny muted video on a loop,
// which also stops the iPhone from locking itself.

import { isNight, toggled } from './nightTime.js';

const KEY = 'mac-dock.night';
const root = document.documentElement;
const button = document.getElementById('night');

let override = load();
let wakeLock = null;
let video = null;
let timer;

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(override));
  } catch {
    // Private mode: the tap still works until the page reloads.
  }
}

function awakeVideo() {
  if (video) return video;
  video = document.createElement('video');
  video.src = '/media/awake.mp4';
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('aria-hidden', 'true');
  video.className = 'awake-video';
  document.body.append(video);
  return video;
}

async function stayAwake(on) {
  if ('wakeLock' in navigator && window.isSecureContext) {
    if (on && !wakeLock && document.visibilityState === 'visible') {
      try {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => (wakeLock = null));
      } catch {
        wakeLock = null;
      }
    } else if (!on && wakeLock) {
      wakeLock.release().catch(() => {});
      wakeLock = null;
    }
    return;
  }
  if (on) {
    // Muted inline video may play without a tap; if not (Low Power Mode), the next tap starts it.
    awakeVideo().play().catch(() => {});
  } else if (video) {
    video.pause();
  }
}

function apply() {
  const on = isNight(new Date(), override);
  root.classList.toggle('night', on);
  button.setAttribute('aria-pressed', String(on));
  button.setAttribute('aria-label', on ? 'Night mode on' : 'Night mode off');
  stayAwake(on);
}

export function startNightMode() {
  button.addEventListener('click', () => {
    override = toggled(new Date(), override);
    save();
    apply();
  });
  // Any tap is a chance to start the video if it couldn't start on its own.
  document.addEventListener('pointerdown', () => {
    if (root.classList.contains('night') && video?.paused) video.play().catch(() => {});
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') apply();
  });
  clearInterval(timer);
  timer = setInterval(apply, 30_000);
  apply();
}
