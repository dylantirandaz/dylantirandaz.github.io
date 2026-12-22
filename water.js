// Water that flows behind the page, and the button that changes how it is painted.
//
// A fragment shader paints pigment on a canvas as large as the page, so the
// washes scroll with the text. The pigment follows a noise field that is bent
// by two more noise fields, and all three move with time. That is why the
// colour runs and folds as water does: no shape is drawn and then moved.
//
// The canvas has one cell for each few screen pixels. A wash has no fine
// detail, so the browser can enlarge it, and the cost for each frame stays low.
//
// Every wash shares the same currents. A wash only decides what they look like.
(() => {
  const CURRENTS = `
    #extension GL_OES_standard_derivatives : enable
    precision highp float;
    uniform vec2 size;   // canvas cells
    uniform float width; // screen pixels across the page
    uniform float time;  // seconds, at the speed of the flow
    uniform float dark;  // 1 in the dark theme, 0 in the light theme

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    float noise(vec2 p) {
      vec2 cell = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(cell), hash(cell + vec2(1.0, 0.0)), u.x),
        mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), u.x),
        u.y);
    }

    // Four octaves of noise; the result is between 0 and 1.
    float fbm(vec2 p) {
      float sum = 0.0;
      float weight = 0.5;
      for (int octave = 0; octave < 4; octave++) {
        sum += weight * noise(p);
        p = p * 2.03 + vec2(17.0, 9.0);
        weight *= 0.5;
      }
      return sum / 0.9375;
    }

    // Fresco pigments.
    const vec3 ROSE = vec3(0.843, 0.631, 0.600);
    const vec3 AZURITE = vec3(0.247, 0.369, 0.576);
    const vec3 OCHRE = vec3(0.784, 0.608, 0.235);
    const vec3 TERRA_VERDE = vec3(0.482, 0.549, 0.416);

    vec2 page;      // x from 0 to 1 across the page, y in the same unit from the top
    vec2 pixel;     // the same position in screen pixels
    vec2 p;         // position in the water
    vec2 slow;      // two currents that bend the field that holds the pigment
    vec2 fast;
    float pigment;

    // Set the currents for one place on the page.
    void flow(vec2 place) {
      // The water runs slowly down and to the right.
      p = place * 1.5 - time * vec2(0.012, 0.02);
      slow = vec2(
        fbm(p + vec2(0.0, 0.05 * time)),
        fbm(p + vec2(5.2, 1.3) - 0.04 * time));
      fast = vec2(
        fbm(p + 2.6 * slow + vec2(1.7, 9.2) + 0.11 * time),
        fbm(p + 2.6 * slow + vec2(8.3, 2.8) - 0.09 * time));
      pigment = fbm(p + 2.8 * fast);
    }

    // The currents also set which pigment is in the water, so colours run into each other.
    vec3 blend(vec3 a, vec3 b, vec3 c, vec3 d) {
      return mix(
        mix(a, b, smoothstep(0.38, 0.62, slow.x)),
        mix(c, d, smoothstep(0.38, 0.62, slow.y)),
        smoothstep(0.42, 0.58, fast.x));
    }

    // Paper grain; it stays with the page, not with the water.
    float grain() {
      return 0.82 + 0.36 * noise(page * 90.0);
    }

    vec2 hash2(vec2 p) {
      return vec2(hash(p), hash(p + 19.7));
    }

    mat2 turn(float angle) {
      return mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
    }

    // Lay one premultiplied colour over another.
    vec4 over(vec4 top, vec4 under) {
      return top + under * (1.0 - top.a);
    }

    // Thin bright threads where a noise field crosses its middle value.
    float threads(vec2 q, float sharpness) {
      return pow(1.0 - abs(2.0 * fbm(q) - 1.0), sharpness);
    }
  `;

  // Each paint() returns a colour that is already multiplied by its alpha.
  // A wash with fine detail asks for smaller cells.
  // The first wash is the default. The swatch colours fill the discs in the menu.
  const WASHES = [
    {
      name: 'Watercolour',
      swatch: ['#d7a199', '#c89b3c', '#7b8c6a'],
      paint: `
        vec4 paint() {
          flow(page);
          vec3 colour = blend(ROSE, AZURITE, OCHRE, TERRA_VERDE);
          // A soft body of colour, and a darker line at its edge where pigment collects.
          float body = smoothstep(0.50, 0.68, pigment);
          float rim = exp(-pow((pigment - 0.535) / 0.018, 2.0));
          float alpha = (0.62 * body + 0.16 * rim) * grain();
          return vec4(colour * alpha, alpha);
        }`,
    },
    {
      name: 'Dusk',
      swatch: ['#8073a8', '#db8061', '#f2bd5c'],
      paint: `
        vec4 paint() {
          flow(page);
          vec3 colour = blend(
            vec3(0.50, 0.45, 0.66), vec3(0.74, 0.46, 0.55),
            vec3(0.86, 0.50, 0.38), vec3(0.95, 0.74, 0.36));
          float body = smoothstep(0.42, 0.66, pigment);
          float gold = threads(p * 1.6 + 2.2 * fast, 22.0) * smoothstep(0.36, 0.56, pigment);
          float alpha = 0.60 * body * grain();
          return vec4(mix(colour * alpha, vec3(0.93, 0.68, 0.26) * 0.85, 0.7 * gold), mix(alpha, 0.85, 0.7 * gold));
        }`,
    },
    {
      name: 'Tide',
      swatch: ['#3f5e93', '#4f9a9a', '#a9d0c0'],
      paint: `
        vec4 paint() {
          flow(page);
          vec3 colour = blend(
            AZURITE, vec3(0.24, 0.53, 0.60),
            vec3(0.36, 0.66, 0.64), vec3(0.60, 0.78, 0.68));
          float body = smoothstep(0.36, 0.66, pigment);
          // Leave the paper bare along the crests, as foam.
          float foam = threads(p * 2.4 + 1.8 * fast + 0.05 * time, 12.0);
          float alpha = 0.58 * body * grain() * (1.0 - 0.85 * foam);
          return vec4(colour * alpha, alpha);
        }`,
    },
    {
      name: 'Contours',
      swatch: ['#7b8c6a', '#e0c07a', '#c4694a'],
      paint: `
        vec4 paint() {
          flow(page);
          float height = pigment * 18.0;
          float level = clamp((floor(height) / 18.0 - 0.30) / 0.42, 0.0, 1.0);
          vec3 land = level < 0.5
            ? mix(TERRA_VERDE, vec3(0.88, 0.75, 0.48), level * 2.0)
            : mix(vec3(0.88, 0.75, 0.48), vec3(0.77, 0.41, 0.29), level * 2.0 - 1.0);
          float line = 1.0 - smoothstep(0.4, 1.3, abs(fract(height - 0.5) - 0.5) / fwidth(height));
          float fill = (0.14 + 0.38 * level) * grain();
          vec3 pen = mix(vec3(0.42, 0.30, 0.24), vec3(0.90, 0.78, 0.58), dark);
          float drawn = mix(0.42, 0.75, dark) * line;
          return vec4(mix(land * fill, pen * 0.6, drawn), mix(fill, 0.6, drawn));
        }`,
    },
    {
      name: 'Brushwork',
      swatch: ['#3f5e93', '#c89b3c', '#c4694a'],
      paint: `
        // Cover the page with short strokes that turn with the current.
        float strokes() {
          vec2 q = pixel / 37.0;
          float cover = 0.0;
          for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
              vec2 cell = floor(q) + vec2(float(x), float(y));
              vec2 centre = cell + 0.5 + 0.5 * (vec2(hash(cell), hash(cell + 7.0)) - 0.5);
              float angle = 9.0 * noise(centre * 0.085 - 0.06 * time) + 0.5 * hash(cell + 3.0);
              vec2 d = q - centre;
              vec2 along = vec2(cos(angle), sin(angle));
              float across = dot(d, vec2(-along.y, along.x));
              float past = max(abs(dot(d, along)) - 0.62, 0.0);
              float stroke = 1.0 - smoothstep(0.20, 0.32, length(vec2(past, across)));
              cover = max(cover, stroke * (0.65 + 0.35 * hash(cell + 11.0)));
            }
          }
          return cover;
        }

        vec4 paint() {
          flow(page);
          vec3 colour = blend(ROSE, AZURITE, OCHRE, vec3(0.77, 0.41, 0.29));
          float alpha = strokes() * (0.12 + 0.62 * smoothstep(0.42, 0.64, pigment));
          return vec4(colour * alpha, alpha);
        }`,
    },
    {
      name: 'Koi',
      swatch: ['#8fc0b4', '#f0ead8', '#e0673a'],
      cellSize: 2,
      paint: `
        // Swim one fish in each stretch of a lane. Every other lane runs the other way.
        vec4 koi(float laneHeight, float spacing, float seed) {
          float lane = floor(pixel.y / laneHeight);
          float way = mod(lane, 2.0) * 2.0 - 1.0;
          float speed = 34.0 + 26.0 * hash(vec2(lane, seed));
          float x = pixel.x * way - speed * time + 900.0 * hash(vec2(lane, seed + 1.0));
          float id = floor(x / spacing);
          vec2 key = vec2(id, lane + seed * 31.0);
          float size = 46.0 + 24.0 * hash(key + 2.0);
          float path = 0.009 * x + 6.0 * hash(key);
          vec2 d = vec2(x - (id + 0.5) * spacing, pixel.y - (lane + 0.5) * laneHeight - 20.0 * sin(path));
          d /= size;
          float u = d.x;
          // The bend grows toward the tail.
          float v = d.y + 0.16 * (1.1 - u) * sin(2.6 * u + 5.0 * time + 6.0 * hash(key + 4.0));
          float body = 0.27 * sqrt(max(1.0 - u * u, 0.0)) * (0.80 + 0.28 * u);
          float tail = smoothstep(-0.78, -1.62, u) * 0.44 * step(-1.62 + 0.22 * cos(v * 7.0), u);
          vec2 fin = vec2(u - 0.28 + 0.75 * abs(v), abs(v) - 0.30);
          float fins = 1.0 - smoothstep(0.10, 0.15, length(fin * vec2(0.75, 1.0)));
          float edge = 0.035;
          float solid = smoothstep(-edge, edge, body - abs(v)) * step(abs(u), 1.0);
          float soft = max(smoothstep(-edge, edge, tail - abs(v)) * step(0.001, tail) * step(u, -0.70), fins) * (1.0 - solid);
          float patches = smoothstep(0.47, 0.53, noise(vec2(u, v) * 2.6 + 40.0 * hash(key + 5.0)));
          float spots = smoothstep(0.70, 0.76, noise(vec2(u, v) * 4.5 + 70.0 * hash(key + 6.0)));
          vec3 orange = mix(vec3(0.88, 0.38, 0.20), vec3(0.93, 0.62, 0.24), step(0.6, hash(key + 7.0)));
          vec3 skin = mix(vec3(0.98, 0.95, 0.88), orange, patches);
          skin = mix(skin, vec3(0.30, 0.26, 0.29), spots * 0.8);
          float shown = step(hash(key + 8.0), 0.74);
          float alpha = (0.76 * solid + 0.38 * soft) * shown;
          return vec4(mix(skin, orange, 0.5 * (1.0 - solid)) * alpha, alpha);
        }

        vec4 paint() {
          flow(page);
          vec3 water = blend(vec3(0.36, 0.60, 0.60), vec3(0.45, 0.68, 0.60), vec3(0.32, 0.52, 0.62), vec3(0.58, 0.74, 0.60));
          float light = threads(p * 3.0 + 1.6 * fast + 0.06 * time, 10.0);
          float depth = (0.24 + 0.22 * smoothstep(0.36, 0.66, pigment)) * (1.0 - 0.75 * light) * grain();
          vec4 pond = vec4(water * depth, depth);
          return over(koi(210.0, 430.0, 1.0), pond);
        }`,
    },
    {
      name: 'Petals',
      swatch: ['#f6dcd8', '#e79aa4', '#c9606f'],
      cellSize: 2,
      paint: `
        // Drop one petal down each cell of a falling grid.
        vec4 petals(float spacing, float speed, float seed) {
          float column = floor(pixel.x / spacing);
          vec2 q = vec2(pixel.x / spacing, pixel.y / spacing - speed * time * (0.8 + 0.4 * hash(vec2(column, seed))) + hash(vec2(column, seed + 3.0)));
          vec2 key = vec2(column, floor(q.y)) + seed * 17.0;
          vec2 centre = 0.5 + 0.16 * (hash2(key) - 0.5) + vec2(0.13 * sin(1.7 * time + 6.28 * hash(key + 1.0)), 0.0);
          vec2 d = turn(6.28 * hash(key + 2.0) + 1.1 * sin(0.9 * time + 6.28 * hash(key + 4.0))) * (fract(q) - centre);
          // Tip the petal in the wind, so that it narrows and widens.
          d.x /= 0.45 + 0.55 * abs(cos(1.1 * time + 6.28 * hash(key + 5.0)));
          float size = 0.11 + 0.07 * hash(key + 6.0);
          d /= size;
          float across = 0.72 * sqrt(max(1.0 - d.y * d.y, 0.0)) * (0.78 + 0.34 * d.y);
          float notch = smoothstep(0.10, 0.30, length(vec2(d.x * 1.5, d.y - 1.02)));
          float mask = smoothstep(-0.08, 0.08, across - abs(d.x)) * notch * step(abs(d.y), 1.0) * step(hash(key + 7.0), 0.62);
          vec3 colour = mix(vec3(0.82, 0.38, 0.45), vec3(0.96, 0.74, 0.74), smoothstep(-1.0, 0.7, d.y + 0.5 * hash(key + 8.0)));
          return vec4(colour * mask, mask) * 0.78;
        }

        vec4 paint() {
          flow(page);
          vec3 colour = blend(vec3(0.93, 0.72, 0.72), vec3(0.80, 0.70, 0.82), vec3(0.95, 0.80, 0.68), vec3(0.74, 0.80, 0.68));
          float alpha = 0.50 * smoothstep(0.40, 0.68, pigment) * grain();
          vec4 near = petals(170.0, 0.42, 1.0);
          vec4 far = petals(96.0, 0.40, 2.0) * 0.55;
          return over(near, over(far, vec4(colour * alpha, alpha)));
        }`,
    },
    {
      name: 'Starry',
      swatch: ['#2f4f86', '#6f94c4', '#f0c65a'],
      cellSize: 2,
      paint: `
        // Wind the sky around slow stars, each one a whirlpool of brush lines.
        vec4 paint() {
          flow(page);
          vec2 q = pixel / 330.0 + 0.55 * (slow - 0.5);
          float nearest = 9.0;
          float second = 9.0;
          vec2 star = vec2(0.0);
          vec2 key = vec2(0.0);
          for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
              vec2 cell = floor(q) + vec2(float(x), float(y));
              vec2 d = q - cell - 0.5 - 0.34 * sin(6.28 * hash2(cell) + 0.35 * time);
              float reach = length(d);
              if (reach < nearest) {
                second = nearest;
                nearest = reach;
                star = d;
                key = cell;
              } else if (reach < second) {
                second = reach;
              }
            }
          }
          float spin = hash(key) < 0.5 ? -1.0 : 1.0;
          float swirl = 34.0 * nearest + spin * 2.0 * atan(star.y, star.x) - 1.6 * time + 5.0 * noise(pixel / 60.0);
          float lines = smoothstep(-0.35, 0.55, sin(swirl));
          float seam = smoothstep(0.0, 0.22, second - nearest);
          float glow = exp(-9.0 * nearest);
          float size = 0.6 + 0.8 * hash(key + 5.0);
          vec3 night = mix(vec3(0.22, 0.36, 0.62), vec3(0.52, 0.68, 0.80), slow.x * 1.6 - 0.35);
          vec3 colour = mix(night, vec3(0.94, 0.73, 0.28), clamp(size * 2.6 * exp(-5.5 * nearest), 0.0, 1.0));
          float alpha = (0.16 + 0.42 * lines * mix(0.35, 1.0, seam)) * grain() + 0.4 * glow;
          alpha = min(alpha, 0.85);
          return vec4(colour * alpha, alpha);
        }`,
    },
    {
      name: 'Stained glass',
      swatch: ['#3f5e93', '#c4553a', '#e0b04a'],
      cellSize: 2,
      paint: `
        // Fit the pigment into panes that shift, and leave the leading bare.
        vec4 paint() {
          flow(page);
          vec2 q = pixel / 105.0 + 0.9 * (fast - 0.5);
          float nearest = 9.0;
          float second = 9.0;
          vec2 key = vec2(0.0);
          for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
              vec2 cell = floor(q) + vec2(float(x), float(y));
              float reach = length(q - cell - 0.5 - 0.36 * sin(6.28 * hash2(cell) + 0.8 * time));
              if (reach < nearest) {
                second = nearest;
                nearest = reach;
                key = cell;
              } else {
                second = min(second, reach);
              }
            }
          }
          float tone = fract(noise(key * 0.22 - 0.10 * time) * 1.5 + 0.35 * hash(key));
          vec3 colour = tone < 0.25 ? AZURITE
            : tone < 0.45 ? vec3(0.30, 0.58, 0.55)
            : tone < 0.65 ? vec3(0.90, 0.70, 0.30)
            : tone < 0.85 ? vec3(0.80, 0.38, 0.27)
            : vec3(0.60, 0.36, 0.50);
          float pane = smoothstep(0.045, 0.085, second - nearest);
          float light = 0.22 + 0.20 * smoothstep(0.35, 0.65, pigment) + 0.10 * hash(key + 3.0);
          float alpha = pane * light * (0.9 + 0.2 * noise(pixel / 14.0));
          return vec4(colour * alpha, alpha);
        }`,
    },
    {
      name: 'Mosaic',
      swatch: ['#d7a199', '#3f6f7a', '#c89b3c'],
      cellSize: 2,
      paint: `
        // Set small stones in rows, and let the currents choose each stone.
        vec4 paint() {
          vec2 q = pixel / 19.0;
          q.y += 0.55 * sin(pixel.x / 130.0) + 0.35 * sin(pixel.x / 47.0);
          q.x += 0.5 * mod(floor(q.y), 2.0);
          vec2 key = floor(q);
          flow((key + 0.5) * 19.0 / width);
          vec2 d = turn(0.22 * (hash(key) - 0.5)) * (fract(q) - 0.5);
          vec2 reach = 0.36 + 0.08 * (hash2(key + 2.0) - 0.5);
          vec2 past = abs(d) - reach;
          float stone = 1.0 - smoothstep(-0.03, 0.07, max(past.x, past.y));
          float chance = 0.10 * (hash(key + 4.0) - 0.5);
          float figure = pigment + chance;
          vec3 colour = figure < 0.47 ? vec3(0.86, 0.79, 0.68)
            : figure < 0.53 ? vec3(0.82, 0.62, 0.28)
            : fast.x + chance < 0.50 ? mix(vec3(0.22, 0.43, 0.50), vec3(0.42, 0.64, 0.62), hash(key + 5.0))
            : mix(vec3(0.76, 0.40, 0.31), vec3(0.88, 0.62, 0.55), hash(key + 5.0));
          float alpha = stone * (figure < 0.47 ? 0.38 : 0.56) * (0.8 + 0.35 * hash(key + 6.0));
          return vec4(colour * alpha, alpha);
        }`,
    },
    {
      name: 'Riso',
      swatch: ['#f2c84b', '#ec6a5c', '#3a6ea5'],
      cellSize: 2,
      paint: `
        // Print one ink as dots that swell with the current.
        vec4 dots(vec3 ink, float angle, float field) {
          mat2 screen = turn(angle);
          vec2 q = screen * pixel / 13.0;
          vec2 centre = (floor(q) + 0.5) * screen * 13.0;
          flow(centre / width);
          float amount = field < 0.5 ? smoothstep(0.42, 0.68, pigment)
            : field < 1.5 ? smoothstep(0.46, 0.66, fast.x)
            : smoothstep(0.50, 0.66, fast.y);
          float radius = 0.62 * sqrt(amount);
          float spot = (1.0 - smoothstep(radius - 0.09, radius + 0.09, length(fract(q) - 0.5))) * step(0.02, amount);
          return vec4(ink * spot, spot);
        }

        vec4 paint() {
          vec4 yellow = dots(vec3(0.96, 0.79, 0.30), 0.10, 0.0) * 0.55;
          vec4 coral = dots(vec3(0.93, 0.42, 0.37), 0.75, 1.0) * 0.36;
          vec4 blue = dots(vec3(0.24, 0.46, 0.68), 1.30, 2.0) * 0.28;
          return over(blue, over(coral, yellow));
        }`,
    },
    {
      name: 'Silk',
      swatch: ['#b98aa8', '#e9c6a4', '#7f9cc0'],
      cellSize: 2,
      paint: `
        // Drape fine threads over the currents, and let the folds catch the light.
        vec4 paint() {
          flow(page);
          float fold = 5.5 * fast.x + 3.0 * pigment;
          float thread = 0.5 + 0.5 * sin(6.28 * (pixel.y / 26.0 + pixel.x / 90.0 + 2.6 * fold));
          float sheen = 0.5 + 0.5 * sin(6.28 * (0.55 * fold + 0.05 * time));
          vec3 colour = blend(vec3(0.72, 0.50, 0.64), vec3(0.48, 0.58, 0.76), vec3(0.92, 0.70, 0.52), vec3(0.66, 0.50, 0.70));
          float alpha = (0.16 + 0.24 * sheen + 0.30 * pow(thread, 3.0) * (0.35 + 0.65 * sheen));
          return vec4(colour * alpha, alpha);
        }`,
    },
    {
      name: 'Aurora',
      swatch: ['#7a5fa8', '#4fb0a0', '#b5d98a'],
      paint: `
        // Hang curtains of light down the page, one below another.
        vec4 curtain(float layer) {
          float sway = 0.55 * fbm(vec2(page.x * 2.2 + 0.10 * time, layer * 7.0 + 0.07 * time));
          float y = page.y * 1.35 + sway + 0.47 * layer;
          float f = fract(y);
          float row = floor(y);
          float fade = pow(smoothstep(0.0, 0.80, f), 1.6) * (1.0 - smoothstep(0.80, 0.93, f));
          float x = page.x + 0.16 * fbm(vec2(page.x * 3.0 - 0.12 * time, row + layer * 5.0));
          float rays = 0.45 + 0.55 * noise(vec2(x * 38.0 + 0.5 * time, row * 3.0 + 0.4 * time));
          rays *= 0.55 + 0.75 * noise(vec2(x * 7.0 - 0.3 * time, row + layer));
          vec3 colour = mix(vec3(0.52, 0.38, 0.72), vec3(0.24, 0.66, 0.60), smoothstep(0.25, 0.72, f));
          colour = mix(colour, vec3(0.66, 0.82, 0.44), smoothstep(0.70, 0.88, f));
          float alpha = min(0.95 * fade * rays, 0.75);
          return vec4(colour * alpha, alpha);
        }

        vec4 paint() {
          flow(page);
          float alpha = 0.26 * smoothstep(0.34, 0.66, pigment) * grain();
          vec4 sky = vec4(mix(vec3(0.42, 0.46, 0.70), vec3(0.36, 0.62, 0.66), slow.x) * alpha, alpha);
          return over(curtain(0.0), over(curtain(1.0) * 0.6, sky));
        }`,
    },
  ];

  const VERTEX_SHADER = `
    attribute vec2 corner;
    void main() {
      gl_Position = vec4(corner, 0.0, 1.0);
    }
  `;

  const canvas = document.querySelector('.washes');
  const gl = canvas.getContext('webgl', { antialias: false });
  if (gl === null) {
    throw new Error('water.js: WebGL is not available, so the washes cannot be drawn.');
  }
  gl.getExtension('OES_standard_derivatives');

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error('water.js: ' + gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  // One triangle that covers the canvas.
  const CORNER = 0;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(CORNER);
  gl.vertexAttribPointer(CORNER, 2, gl.FLOAT, false, 0, 0);

  function buildProgram(wash) {
    const program = gl.createProgram();
    const main = `
      void main() {
        page = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / size.x;
        pixel = page * width;
        gl_FragColor = paint();
      }`;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, CURRENTS + wash.paint + main));
    gl.bindAttribLocation(program, CORNER, 'corner');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error('water.js: ' + gl.getProgramInfoLog(program));
    }
    return program;
  }

  let program = null;
  let uniforms = {};
  let cellSize = 3;

  function useWash(wash) {
    gl.deleteProgram(program);
    program = buildProgram(wash);
    gl.useProgram(program);
    cellSize = wash.cellSize ?? 3;
    uniforms = Object.fromEntries(
      ['size', 'width', 'time', 'dark'].map((name) => [name, gl.getUniformLocation(program, name)]));
  }

  function draw(seconds) {
    // A long page on a phone is taller than a canvas can be at this size of cell.
    const pixelsPerCell = Math.max(cellSize, Math.ceil(canvas.clientHeight / 4000));
    const width = Math.ceil(canvas.clientWidth / pixelsPerCell);
    const height = Math.ceil(canvas.clientHeight / pixelsPerCell);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    gl.uniform2f(uniforms.size, width, height);
    gl.uniform1f(uniforms.width, canvas.clientWidth);
    gl.uniform1f(uniforms.time, seconds);
    gl.uniform1f(uniforms.dark, document.documentElement.dataset.theme === 'dark' ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // The button shows the wash in use, and opens a menu of all of them.
  const picker = document.createElement('details');
  picker.className = 'wash-picker';
  picker.innerHTML = `
    <summary aria-label="Change the background"></summary>
    <fieldset>
      <legend>Background</legend>
      ${WASHES.map(({ name, swatch }) => `
        <label>
          <input type="radio" name="wash" value="${name}">
          <span class="swatch" style="--swatch: ${swatch.join(', ')}"></span>
          ${name}
        </label>`).join('')}
    </fieldset>`;
  const summary = picker.querySelector('summary');

  function selectWash(wash) {
    useWash(wash);
    summary.style.setProperty('--swatch', wash.swatch.join(', '));
    picker.querySelector(`input[value="${wash.name}"]`).checked = true;
    if (still) {
      draw(0);
    } else {
      canvas.animate([{ opacity: 0 }, {}], { duration: 900, easing: 'ease-out' });
    }
  }

  picker.addEventListener('change', (event) => {
    selectWash(WASHES.find(({ name }) => name === event.target.value));
    localStorage.setItem('wash', event.target.value);
  });
  document.addEventListener('click', (event) => {
    if (!picker.contains(event.target)) picker.open = false;
  });
  picker.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    picker.open = false;
    summary.focus();
  });
  document.body.appendChild(picker);

  selectWash(WASHES.find(({ name }) => name === localStorage.getItem('wash')) ?? WASHES[0]);

  if (still) {
    // Still water: one frame, and one more each time the page changes size or theme.
    new ResizeObserver(() => draw(0)).observe(canvas);
    new MutationObserver(() => draw(0)).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  } else {
    // Less than 1 makes the water slower than the clock.
    const FLOW_SPEED = 0.45;
    const step = (milliseconds) => {
      draw(milliseconds / 1000 * FLOW_SPEED);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
})();
