// Christmas: Santa's sleigh flies across the sky now and then, behind everything else on the page (under the board,
// paws, cards and chat, and under the falling snow), so it never gets in the way of the game. One unhurried pass,
// then a long pause before the next, from a random side. Clicking Santa turns the sleigh around (see poke in
// theme.js). Not shown on narrow screens, where the game fills the page, nor with reduced motion.
import { reducedMotion } from './dom.js';
import { sleighSvg } from './art.js';

const WIDTH = 200; // px on screen (the artwork is 240 × 90)
const HEIGHT = 75;
const SPEED = 95; // px per second: a pass across a wide window takes about 15 s
const PAUSE = [30000, 60000]; // ms between passes
const FIRST = 4000; // ms before the first pass after Christmas mode turns on

let el = null, raf = 0, wait = 0, last = 0;
let x = 0, dir = 1, baseY = 0, phase = 0;

const wideEnough = () => innerWidth > 600;

function place() {
  const y = baseY + Math.sin(x / 150 + phase) * 16; // a gentle wave
  el.style.transform = `translate(${x}px, ${y}px)${dir < 0 ? ' scaleX(-1)' : ''}`;
}

function tick(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0); // a hidden tab pauses it rather than jumping ahead
  last = t;
  x += dir * SPEED * dt;
  place();
  if ((dir > 0 && x > innerWidth + 20) || (dir < 0 && x < -WIDTH - 20)) return land();
  raf = requestAnimationFrame(tick);
}

// Off screen: hide it and wait for the next pass.
function land() {
  raf = 0;
  el.hidden = true;
  schedule(PAUSE[0] + Math.random() * (PAUSE[1] - PAUSE[0]));
}

function schedule(ms) {
  clearTimeout(wait);
  wait = setTimeout(fly, ms);
}

function fly() {
  if (!el) return;
  if (!wideEnough() || document.hidden) return schedule(PAUSE[0]); // try again later
  dir = Math.random() < 0.5 ? 1 : -1;
  x = dir > 0 ? -WIDTH : innerWidth;
  baseY = 60 + Math.random() * Math.max(0, innerHeight * 0.3 - 60); // somewhere in the upper part of the sky
  phase = Math.random() * Math.PI * 2;
  el.hidden = false;
  place();
  last = performance.now();
  raf = requestAnimationFrame(tick);
}

// Turn around mid-flight and head back the way it came.
export function turnSleigh() {
  if (!el || el.hidden) return;
  dir = -dir;
  place();
}

export function startSleigh() {
  if (el || reducedMotion()) return;
  el = document.querySelector('.deco-sleigh');
  if (!el) return;
  el.innerHTML = sleighSvg(WIDTH, HEIGHT);
  el.hidden = true;
  schedule(FIRST);
}

export function stopSleigh() {
  cancelAnimationFrame(raf);
  clearTimeout(wait);
  raf = 0;
  if (el) { el.hidden = true; el.innerHTML = ''; }
  el = null;
}
