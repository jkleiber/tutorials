# Writing a tutorial

A tutorial called `my-topic` is:

| File | Purpose |
| --- | --- |
| `my-topic.html` | The page. Every HTML file in the project root is built. |
| `src/js/my-topic.js` | Its demos. Imports `./site.js` and `katex/dist/katex.min.css` first. |
| `src/js/my-topic-math.js` | The algorithm, without any DOM code, so that it can be tested. |
| `src/img/my-topic.svg` | Title image, 532 x 259. |
| `tests/my-topic.test.js` | Tests of the algorithm with `node:test`. |
| `src/tutorials.js` | Add an entry here. The home page and previous/next links come from it. |

Copy the page skeleton from `pid-control.html`. These are filled in at build time:

| Syntax | Result |
| --- | --- |
| `<!-- @include header -->` | The contents of `src/partials/header.html` |
| `<!-- @toc -->` | Links to each `<h2 id="...">` on the page |
| `<!-- @lesson-nav -->` | Links to the previous and next tutorial |
| `\( ... \)` and `\[ ... \]` | Inline and display LaTeX equations, rendered with KaTeX |

In equations, write `&lt;`, `&gt;` and `&amp;` for `<`, `>` and `&`.

## Style

Follow the voice of the PID control tutorial: talk to a newcomer, in plain words, one idea at a
time. Explain what something is for and how it behaves before showing its equation. Start from the
question the tutorial answers. Use a `<aside class="callout">` with an `<h3>Definition</h3>` for a
new term. End with a conclusion that says what comes next.

Put a small demo next to each idea that is easier to see than to read, and one main demo with a
**Design Goal** that the page checks. A demo should answer a question the text just raised.

## Demos

```html
<section class="demo" id="my-demo" aria-label="Name of the demo">
  <h3>Name of the demo</h3>
  <div class="demo-grid">
    <form>
      <h4>Controls</h4>
      <label>
        Top speed <output for="speed"></output>
        <input type="range" name="speed" min="0" max="4" step="0.1" value="2" data-unit=" m/s" />
      </label>
      <button type="button" data-play>Play</button>
      <button type="reset" class="secondary">Reset</button>
    </form>
    <div>
      <h4>Arm</h4>
      <canvas role="img" aria-label="What the drawing shows"></canvas>
      <p class="hint">Drag the circles, or focus the drawing and use the arrow keys. N selects the next circle.</p>
    </div>
    <div class="wide" data-plot="speed"></div>
    <p class="goal wide" role="status"></p>
  </div>
</section>
```

`.demo-grid` has two columns, and one on a phone. `.wide` spans both.

The building blocks are in `src/js/lib/`, each documented in its file:

- `stage.js`: a canvas in world units, with draggable handles and drawing helpers
- `plot.js`: a light line plot with limits, a cursor and a hover readout
- `controls.js`: reads a form, shows slider values, handles Reset, and shows goal progress
- `loop.js`: an animation loop that pauses off screen
- `arm.js`, `vec.js`, `random.js`, `colors.js`: planar arms, vectors, seeded random numbers, colours

Rules that keep demos usable:

- They work with a finger at 375 px wide, without the page scrolling sideways.
- Every demo has a Reset button. Nothing moves until the reader starts it.
- Colour is never the only cue. Label things, or differ in dash or shape too.
- Goals are checked by the page with `setGoal`, never on trust, and must be reachable.
- No scripts, fonts or images from other sites. The Content Security Policy blocks them.

## Checks

```sh
npm test
npm run build
npm run preview
```
