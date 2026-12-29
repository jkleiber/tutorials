/**
 * Calls `step(seconds)` every animation frame while playing and while `element` is
 * on screen. `seconds` is capped, so a background tab doesn't cause a jump.
 * Starts paused: animations begin when the reader asks for them.
 */
export function createLoop(element, step) {
  let playing = false;
  let visible = true;
  let frame = 0;
  let previous = 0;

  function tick(now) {
    // A frame's timestamp can be slightly earlier than performance.now() in update().
    const seconds = Math.min(Math.max((now - previous) / 1000, 0), 0.05);
    previous = now;
    frame = requestAnimationFrame(tick);
    step(seconds);
  }

  function update() {
    const run = playing && visible;
    if (run && !frame) {
      previous = performance.now();
      frame = requestAnimationFrame(tick);
    } else if (!run && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  }

  new IntersectionObserver((entries) => {
    visible = entries.at(-1).isIntersecting;
    update();
  }).observe(element);

  return {
    get playing() {
      return playing;
    },
    play() {
      playing = true;
      update();
    },
    pause() {
      playing = false;
      update();
    },
  };
}
