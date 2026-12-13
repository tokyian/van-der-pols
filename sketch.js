// My week in one picture: lots of lines, all days drawn on top of each other
// sleep → loop shape (mu), steps → how many lines, mood → colour (one per mood, editable)
// totalLines from data.json is split between the days in proportion to steps
// lines are drawn in batches so the browser doesn't think the page has frozen

let S;             // data from data.json
let counts = [];   // how many lines each day gets
let dayIdx = 0;    // which day we are drawing
let lineIdx = 0;   // which line of that day we are drawing
let paths = [];    // every drawn line is also remembered here — for the SVG

// preload() runs before setup(): p5 waits until data.json has loaded
function preload() {
  S = loadJSON('data.json');
}

function setup() {
  pixelDensity(2);
  createCanvas(800, 800).parent('art');   // 500 × 500, no background (transparent)

  // split totalLines between the days: more steps → more lines
  const weights = S.days.map(d => map(d.steps, S.stepsRange[0], S.stepsRange[1],
                                      S.linesRange[0], S.linesRange[1], true));
  const sum = weights.reduce((a, b) => a + b, 0);
  counts = weights.map(w => floor((S.totalLines || 10000) * w / sum));

  setupMenus();
  setupColours();
  document.getElementById('save').addEventListener('click', saveSVG);
  noFill();
  restart();
}

// ---------- dropdowns: the options come from "moods" in data.json ----------
function setupMenus() {
  for (const sel of document.querySelectorAll('select')) {
    for (const m in S.moods) {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m;
      sel.append(opt);
    }
    sel.value = S.days[sel.dataset.day].mood;    // starting value from the data
    sel.addEventListener('change', () => {
      S.days[sel.dataset.day].mood = sel.value;  // remember the choice
      restart();                                 // and draw again
    });
  }
}

// ---------- colour pickers: one per mood ----------
function setupColours() {
  const box = document.getElementById('colours');
  for (const m in S.moods) {
    const p = document.createElement('p');
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'color';
    input.value = S.moods[m];                 // starting colour from data.json
    input.addEventListener('change', () => {  // 'change' fires when the picker closes
      S.moods[m] = input.value;               // new colour for this mood
      restart();                              // and draw again
    });
    label.append(m + ' ', input);
    p.append(label);
    box.append(p);
  }
}

// start the drawing from scratch
function restart() {
  clear();                 // wipe the canvas (it stays transparent)
  paths = [];              // forget the old lines
  randomSeed(S.seed);      // same choices → same drawing
  dayIdx = 0;
  lineIdx = 0;
  loop();
}

function draw() {
  for (let n = 0; n < (S.linesPerFrame || 40); n++) {
    if (dayIdx >= S.days.length) {   // every day is done — stop
      noLoop();
      return;
    }
    drawLine(S.days[dayIdx]);
    lineIdx++;
    if (lineIdx >= counts[dayIdx]) { // this day is finished — next day
      dayIdx++;
      lineIdx = 0;
    }
  }
}

function drawLine(d) {
  // DATA → FORMULA PARAMETERS
  const mu = map(d.sleep, S.sleepRange[0], S.sleepRange[1],
                 S.muRange[0], S.muRange[1], true);
  const hex = S.moods[d.mood];           // the colour of this day's mood

  const left = S.margin, top = S.margin;
  const side = width - 2 * S.margin;     // width = canvas width (500)
  const R = 4, h = R * 0.006;

  // random start point and thickness
  let x = random(-R, R);
  let y = random(-R, R);
  const c = color(hex);
  c.setAlpha(S.alpha || 5);              // more lines → more transparent
  stroke(c);
  const w = random(0.3, 1.0);
  strokeWeight(w);

  const pts = [];                         // points of this line, for the SVG
  beginShape();
  for (let s = 0; s < 600; s++) {
    const u = y;                          // x′ = y
    const v = mu * (1 - x * x) * y - x;   // y′ = mu(1 − x²)y − x  (Van der Pol)
    const len = Math.hypot(u, v);
    if (len < 1e-6) break;                // stuck at a rest point — end the line
    x += (u / len) * h;
    y += (v / len) * h;
    if (abs(x) > R || abs(y) > R) break;  // left the square — end the line
    const px = map(x, -R, R, left, left + side);
    const py = map(y, -R, R, top + side, top);
    vertex(px, py);
    pts.push([px, py]);
  }
  endShape();

  if (pts.length > 1) paths.push({ hex, w, pts });
}

// ---------- SAVING SVG ----------
// builds an SVG file from the remembered lines: no background, same colours,
// same transparency and thickness as on the canvas
function saveSVG() {
  if (isLooping()) {
    alert('The drawing is not finished yet — wait a moment and try again.');
    return;
  }
  const opacity = (S.alpha || 5) / 255;
  const lines = [];
  for (const p of paths) {
    // keep only the points needed to draw the curve (error under 0.15 px):
    // the line looks the same, the file gets many times smaller
    const kept = simplify(p.pts, 0.15);
    const d = 'M' + kept.map(([x, y]) => x.toFixed(1) + ' ' + y.toFixed(1)).join(' ');
    lines.push('<path d="' + d + '" stroke="' + p.hex + '" stroke-width="' +
               p.w.toFixed(2) + '"/>');
  }
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
    '" viewBox="0 0 ' + width + ' ' + height + '">\n' +
    '<g fill="none" stroke-opacity="' + opacity.toFixed(4) +
    '" stroke-linecap="round" stroke-linejoin="round">\n' +
    lines.join('\n') + '\n</g>\n</svg>\n';

  // hand the text to the browser as a file to download
  const blob = new Blob([svg], { type: 'image/svg+xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'my-week.svg';
  a.click();
  URL.revokeObjectURL(a.href);
}

// simplify(): drops points that lie almost on a straight line between their neighbours
// (Ramer–Douglas–Peucker). tol — how far (in px) a dropped point may be from the line
function simplify(pts, tol) {
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let far = -1, farD = tol;
    for (let k = a + 1; k < b; k++) {
      const [x, y] = pts[k];
      const dist = Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / len;
      if (dist > farD) { farD = dist; far = k; }
    }
    if (far !== -1) { keep[far] = true; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, k) => keep[k]);
}

// S on the keyboard does the same as the button
// (s, S, or ы / Ы on a Russian keyboard layout)
function keyPressed() {
  if (key === 's' || key === 'S' || key === 'ы' || key === 'Ы') saveSVG();
}
