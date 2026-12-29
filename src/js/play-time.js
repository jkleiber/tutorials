import { createLoop } from './lib/loop.js';

/**
 * Runs a clock from 0 to `duration()` with the demo's `[data-play]` button.
 * `show(time)` draws that moment, and is called whenever the time changes.
 */
export function createPlayer(section, { duration, show }) {
  const button = section.querySelector('[data-play]');
  let time = 0;

  const label = () => {
    button.textContent = loop.playing ? 'Pause' : 'Play';
  };
  const loop = createLoop(section, (seconds) => {
    // The first frame can carry a time from just before play() was called.
    time = Math.min(time + Math.max(seconds, 0), duration());
    if (time >= duration()) {
      loop.pause();
      label();
    }
    show(time);
  });

  button.addEventListener('click', () => {
    if (loop.playing) loop.pause();
    else {
      if (time >= duration()) time = 0;
      loop.play();
    }
    label();
  });

  return {
    get time() {
      return time;
    },
    /** Stops the clock and jumps to a moment, by default the start. */
    seek(to = 0) {
      loop.pause();
      label();
      time = Math.min(to, duration());
      show(time);
    },
  };
}
