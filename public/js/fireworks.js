// Local New Year surprises. All coordinates are relative to the visible window.
import { $, reducedMotion } from './dom.js';

const colors = ['#ffda92', '#fff5ce', '#ffada8', '#a0efe6'];
const palettes = {
  heart: ['#ff97b2'], paw: ['#ffe19e'],
  spiral: ['#64e7fa', '#bdfff6', '#76f0ce'],
  willow: ['#ff89bd', '#ffbcda', '#ffe1c1'],
};
const circle = (cx, cy, r, count) => Array.from({ length: count }, (_, i) => {
  const a = i * 2 * Math.PI / count;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
});

function points(shape) {
  if (shape === 'paw') return [
    ...circle(0, 15, 23, 16), ...circle(-36, -9, 8, 6), ...circle(36, -9, 8, 6),
    ...circle(-14, -32, 9, 7), ...circle(14, -32, 9, 7),
  ];
  if (shape === 'heart') return Array.from({ length: 44 }, (_, i) => {
    const t = i * Math.PI / 22;
    return [48 * Math.sin(t) ** 3, -39 * Math.cos(t) + 15 * Math.cos(2 * t) + 6 * Math.cos(3 * t) + 3 * Math.cos(4 * t)];
  });
  if (shape === 'spiral') return Array.from({ length: 48 }, (_, i) => {
    const radius = 12 + 7 * (i % 12);
    const angle = Math.floor(i / 12) * Math.PI / 2 + (radius - 89) / 43;
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  });
  if (shape === 'willow') return Array.from({ length: 30 }, (_, i) => {
    const spread = (i - 14.5) / 14.5;
    return [spread * 90, 45 - 60 * spread ** 2 - (i % 3) * 12];
  });
  const start = Math.random() * Math.PI / 16;
  return Array.from({ length: 32 }, (_, i) => {
    const a = start + i * Math.PI / 16;
    const r = i % 2 ? 48 + Math.random() * 14 : 94 + Math.random() * 6;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
}

// Use the full sky minus docked chat. Short windows limit height independently.
function displayArea(rect, shape) {
  const radius = shape === 'spiral' ? 89 : shape === 'willow' ? 90 : 100;
  const scale = rect.width * .46 / radius;
  const vertical = Math.min(scale, rect.height * .44 / (shape === 'willow' ? 70 : 100));
  return { x: rect.width / 2, y: rect.height * (shape === 'willow' ? .56 : .5), scale, vertical };
}

function burst(x, y, shape = 'gold', delay = 0, scale = 1, layer = document.body, vertical = scale) {
  const sky = document.createElement('div');
  sky.className = 'burst ' + shape;
  sky.setAttribute('aria-hidden', 'true');
  sky.style.left = Math.max(55, Math.min(innerWidth - 55, x)) + 'px';
  sky.style.top = Math.max(55, Math.min(innerHeight - 60, y)) + 'px';
  const still = reducedMotion();
  const speed = 3;
  const palette = palettes[shape] || colors;
  sky.style.setProperty('--reach', Math.min(5, scale));
  const outline = shape === 'heart' || shape === 'paw';
  points(shape).forEach(([px, py], i) => {
    const spark = document.createElement('i');
    const dx = px * scale, dy = py * vertical;
    spark.style.color = palette[i % palette.length];
    spark.style.setProperty('--angle', Math.atan2(dy, dx) + 'rad');
    sky.append(spark);
    const target = `translate(${dx}px, ${dy}px)`;
    if (still) {
      spark.style.transform = target;
    } else if (shape === 'spiral') {
      // Rotate before fitting the spiral to the screen so its arms stay in bounds.
      const frames = Array.from({ length: 25 }, (_, j) => {
        const t = j / 24;
        const angle = (t - .75) * (t < .75 ? 4.8 : 1.8);
        const reach = Math.min(1, t / .7);
        const x = (px * Math.cos(angle) - py * Math.sin(angle)) * reach * scale;
        const y = (py * Math.cos(angle) + px * Math.sin(angle)) * reach * vertical;
        return { transform: `translate(${x}px, ${y}px)`, opacity: Math.min(1, t * 5, (1 - t) * 4) };
      });
      spark.animate(frames, { duration: speed * 1150, delay: (i % 12) * 18 * speed, fill: 'both' });
    } else if (shape === 'willow') {
      // Sample a falling arc, with the outer branches reaching a higher apex.
      const frames = Array.from({ length: 13 }, (_, j) => {
        const t = j / 12;
        const height = dy * t - 190 * vertical * t * (1 - t);
        return { transform: `translate(${dx * (1 - (1 - t) ** 2)}px, ${height}px)`, opacity: Math.min(1, t * 9, (1 - t) * 4) };
      });
      spark.animate(frames, { duration: speed * 1200, delay: (i % 3) * 65 * speed, fill: 'both' });
    } else {
      spark.animate([
        { transform: 'scale(.2)', opacity: 0 },
        { transform: target, opacity: 1, offset: .35 },
        { transform: target, opacity: 1, offset: .62 },
        { transform: `translate(${dx * 1.08}px, ${dy + 18 * vertical}px) scale(.5)`, opacity: 0 },
      ], { duration: speed * (outline ? 1350 : 1050 + Math.random() * 200), delay, easing: 'ease-out', fill: 'both' });
    }
  });
  layer.append(sky);
  setTimeout(() => sky.remove(), still ? 850 : delay + speed * 1400);
}

// Count keyboard activations and taps the same way, within a single short window.
function finaleTrigger() {
  let taps = 0, first = 0;
  return now => {
    if (!taps || now - first > 1600) { first = now; taps = 0; }
    if (++taps < 3) return false;
    taps = 0;
    return true;
  };
}

export function addFireworks() {
  const group = document.createElement('div');
  group.className = 'fireworks';
  group.hidden = true; // revealed by the New Year stylesheet during play
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Fireworks');
  const triggers = new Map();
  const clear = () => document.querySelectorAll('.burst').forEach(el => el.remove());
  $('themePick').addEventListener('change', clear);
  for (const [shape, title] of [['spiral', 'Turquoise spiral'], ['gold', 'Golden starburst'], ['willow', 'Rose willow']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = shape;
    button.title = title;
    button.setAttribute('aria-label', title);
    if (shape === 'gold') {
      button.hidden = true;
      $('logo').before(button);
    } else {
      group.append(button);
    }
    triggers.set(button, { shape, finale: finaleTrigger() });
  }
  $('logBox').before(group);

  const layer = document.createElement('div');
  layer.className = 'fireworkSky';
  layer.hidden = true;
  $('game').querySelector('.playArea').append(layer);

  document.addEventListener('click', e => {
    if (document.documentElement.dataset.theme !== 'newyear') return;
    const kitten = e.target.closest('.lobby-cats .kitten');
    const onSky = e.target === document.body || e.target === $('lobby');
    const trigger = triggers.get(e.target);
    if (!kitten && !onSky && !trigger) return;

    // A new launch replaces any pending display, including delayed finale sparks.
    clear();
    if (kitten) {
      const r = kitten.getBoundingClientRect();
      const direction = r.left + r.width / 2 < innerWidth / 2 ? -1 : 1;
      const side = Math.min(290, innerWidth / 2 - 60);
      burst(innerWidth / 2 + direction * side, r.top + 16,
        kitten.parentElement.matches(':nth-child(even)') ? 'heart' : 'paw');
    } else if (onSky) {
      burst(e.clientX, e.clientY);
    } else {
      const { x, y, scale, vertical } = displayArea(layer.getBoundingClientRect(), trigger.shape);
      if (trigger.finale(performance.now())) {
        const size = Math.min(x / 200, y / 110);
        burst(x * .52, y, 'gold', 0, size, layer);
        burst(x * 1.52, y, 'heart', 540, size * 1.6, layer);
        burst(x, y, 'paw', 1080, size * 1.5, layer);
      } else {
        burst(x, y, trigger.shape, 0, scale, layer, vertical);
      }
    }
  });
}
