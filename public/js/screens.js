// Full screens that swipe sideways (Home, Claude, Dev, Mac), with dots at the bottom.
// Other modules listen for "screenchange" to know which screen is showing.

const pager = document.getElementById('screens');
const dots = [...document.querySelectorAll('.screen-dot')];
const screens = [...pager.children];

let current = 0;

export function currentScreen() {
  return screens[current]?.id;
}

function update() {
  const index = pager.clientWidth ? Math.round(pager.scrollLeft / pager.clientWidth) : 0;
  dots.forEach((dot, i) => {
    dot.classList.toggle('is-active', i === index);
    dot.setAttribute('aria-current', i === index ? 'true' : 'false');
  });
  screens.forEach((screen, i) => screen.toggleAttribute('inert', i !== index));
  if (index !== current) {
    current = index;
    document.dispatchEvent(new CustomEvent('screenchange', { detail: { id: currentScreen() } }));
  }
}

export function startScreens() {
  let frame = 0;
  pager.addEventListener('scroll', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  }, { passive: true });

  dots.forEach((dot) =>
    dot.addEventListener('click', () => {
      pager.scrollTo({ left: Number(dot.dataset.screen) * pager.clientWidth, behavior: 'smooth' });
    }),
  );

  // Keep the same screen in view when the phone rotates.
  window.addEventListener('resize', () => {
    pager.scrollTo({ left: current * pager.clientWidth, behavior: 'instant' });
  });

  update();
}
