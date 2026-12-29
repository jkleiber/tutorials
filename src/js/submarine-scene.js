// Draws the submarine and passing bubbles on a canvas.
import submarineUrl from '../img/big-submarine.png';
import bubbleUrl from '../img/bubble.png';

// The scene is laid out in these units and scaled to the canvas's real size.
const WIDTH = 300;
const HEIGHT = 150;
const SUBMARINE = { x: 50, y: 50, width: 132, height: 52 };
const BUBBLE_SIZE = 19;
const BUBBLE_COUNT = 14;
const OCEAN = '#5291f7';

function loadImage(src) {
  const image = new Image();
  image.src = src;
  return image;
}

const submarineImage = loadImage(submarineUrl);
const bubbleImage = loadImage(bubbleUrl);

// Bubbles start off-screen to the right. Velocities are in units per second.
const newBubble = () => ({
  x: WIDTH + Math.random() * 200,
  y: Math.random() * HEIGHT,
  vx: Math.random() * 200,
  vy: Math.random() * 100 - 50,
});

const isReady = (image) => image.complete && image.naturalWidth > 0;

export function createScene(canvas) {
  const ctx = canvas.getContext('2d');
  const bubbles = Array.from({ length: BUBBLE_COUNT }, newBubble);

  const resize = () => {
    canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
    canvas.height = Math.round((canvas.width * HEIGHT) / WIDTH);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  function moveBubbles(seconds) {
    bubbles.forEach((bubble, i) => {
      bubble.x -= bubble.vx * seconds;
      bubble.y -= bubble.vy * seconds;
      const gone =
        bubble.x < -BUBBLE_SIZE || bubble.y < -BUBBLE_SIZE || bubble.y > HEIGHT + BUBBLE_SIZE;
      if (gone) bubbles[i] = newBubble();
    });
  }

  return {
    /** Draws a frame: pitch in degrees, seconds since the previous frame. */
    draw(pitch, seconds) {
      moveBubbles(seconds);

      const scale = canvas.width / WIDTH;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.fillStyle = OCEAN;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      if (isReady(bubbleImage)) {
        for (const { x, y } of bubbles) ctx.drawImage(bubbleImage, x, y, BUBBLE_SIZE, BUBBLE_SIZE);
      }

      if (isReady(submarineImage)) {
        const { x, y, width, height } = SUBMARINE;
        ctx.translate(x + width / 2, y + height / 2);
        ctx.rotate((pitch * Math.PI) / 180);
        ctx.drawImage(submarineImage, -width / 2, -height / 2, width, height);
      }
    },
  };
}
