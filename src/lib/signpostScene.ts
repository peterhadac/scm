// The homepage's crossroads in 3D: a Slovak hiking post with one plate per
// kind of coffee. PriceSigns.astro turns it with the scroll and the pointer,
// and lays its links over the plates, whose places on screen `render` returns.
// Units: the post is 6 high (more on a narrow screen) and stands on y = 0, at x = z = 0.
import * as THREE from 'three';

export interface Plate {
  name: string;
  coffee: string;
  price: string;
  left: boolean;
}
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const YELLOW = '#ffcd1c';
const INK = '#10291f';
const DISPLAY = '"Sofia Sans Extra Condensed Variable", sans-serif';
const TEXT = '"Sofia Sans Variable", sans-serif';
const THICK = 0.07;
const TIP = 0.42;
const HEIGHT = 6.7;
const FOV = 26;

// The two mountains every Slovak knows by outline, traced from photos: [x, y]
// from the summit. Kriváň from the south, Veľký Choč from Dolný Kubín.
// `wide` and `tall` are the summit and the size, where it shows at the post's own depth:
// beside the plates, or below them.
type Outline = [x: number, y: number][];
const PEAKS: { z: number; mix: number; wide: number[]; tall: number[]; outline: Outline; light: { white: number; outline: Outline }[] }[] = [
  {
    // Kriváň: the bent tip, snow down to the dwarf pines, its right face in the sun.
    z: -9,
    mix: 0.52,
    wide: [-4.3, 5.7, 1.5],
    tall: [-1.3, 3.1, 0.95],
    outline: [[-9, -5], [-4.2, -1.5], [-3.2, -1.05], [-2.4, -0.85], [-2.1, -0.73], [-1.8, -0.79], [-1.45, -0.79], [-1.35, -0.88], [-1.22, -0.77], [-0.9, -0.75], [-0.8, -0.64], [-0.55, -0.59], [-0.35, -0.37], [-0.2, -0.29], [-0.08, -0.06], [0, 0], [0.22, -0.12], [0.6, -0.29], [1.05, -0.39], [1.6, -0.61], [1.95, -0.85], [2.02, -0.75], [2.3, -0.76], [2.75, -0.88], [4.2, -1.7], [9, -5]],
    light: [
      { white: 0.3, outline: [[-2.4, -0.85], [-2.1, -0.73], [-1.8, -0.79], [-1.45, -0.79], [-1.35, -0.88], [-1.22, -0.77], [-0.9, -0.75], [-0.8, -0.64], [-0.55, -0.59], [-0.35, -0.37], [-0.2, -0.29], [-0.08, -0.06], [0, 0], [0.12, -0.35], [0.32, -0.62], [0.3, -0.95], [0.05, -1.15], [-0.12, -0.92], [-0.3, -1.3], [-0.5, -1.05], [-0.72, -1.42], [-0.95, -1.12], [-1.2, -1.4], [-1.45, -1.12], [-1.75, -1.35], [-2.05, -1.05]] },
      { white: 0.72, outline: [[0, 0], [0.22, -0.12], [0.6, -0.29], [1.05, -0.39], [1.6, -0.61], [1.95, -0.85], [2.02, -0.75], [2.3, -0.76], [2.75, -0.88], [2.4, -1.12], [2.1, -1.05], [1.85, -1.3], [1.5, -1.08], [1.25, -1.36], [1, -1.1], [0.75, -1.34], [0.55, -1.05], [0.3, -0.95], [0.32, -0.62], [0.12, -0.35]] },
      // The gullies above the pines on the shaded side.
      { white: 0.72, outline: [[-0.08, -0.06], [-0.2, -0.29], [-0.35, -0.37], [-0.55, -0.72], [-0.3, -0.6], [-0.18, -0.75], [-0.1, -0.4]] },
      { white: 0.72, outline: [[-0.8, -0.64], [-0.9, -0.75], [-1.22, -0.77], [-1.4, -1.02], [-1.1, -0.92], [-0.95, -1.05], [-0.82, -0.85]] },
    ],
  },
  {
    // Veľký Choč: steep and rocky on the left, a long wooded back on the right.
    z: -8,
    mix: 0.68,
    wide: [4.75, 4.7, 1.2],
    tall: [1.45, 2.8, 0.75],
    outline: [[-9, -5], [-4, -1.9], [-2.5, -1.15], [-1.9, -1.05], [-1.35, -0.8], [-0.95, -0.45], [-0.5, -0.15], [-0.42, -0.08], [-0.33, -0.13], [-0.05, 0], [0.25, -0.03], [0.7, -0.15], [1.25, -0.33], [1.85, -0.48], [2.48, -0.67], [4, -1.2], [9, -5]],
    light: [
      { white: 0.5, outline: [[-0.95, -0.45], [-0.5, -0.15], [-0.42, -0.08], [-0.33, -0.13], [-0.05, 0], [0.25, -0.03], [0.1, -0.14], [0.16, -0.28], [-0.06, -0.2], [-0.12, -0.42], [-0.3, -0.28], [-0.42, -0.52], [-0.55, -0.36], [-0.75, -0.58]] },
    ],
  },
];
// How much higher the plates hang when the peaks go below them.
const LIFT = 1.7;

// Always the same "random" numbers, so the drawing is the same on every visit.
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function texture(width: number, height: number, paint: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  const scale = 300;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const c = canvas.getContext('2d')!;
  c.scale(scale, scale);
  c.fillStyle = YELLOW;
  c.fillRect(0, 0, width, height);
  // Years outdoors: faint specks and a little dirt along the lower edge.
  const random = seeded(Math.round(width * 1000));
  for (let i = 0; i < 260; i++) {
    c.fillStyle = `rgba(90, 60, 0, ${random() * 0.1})`;
    c.fillRect(random() * width, random() * height, 0.004 + random() * 0.012, 0.004 + random() * 0.012);
  }
  const dirt = c.createLinearGradient(0, height * 0.7, 0, height);
  dirt.addColorStop(0, 'rgba(110, 70, 0, 0)');
  dirt.addColorStop(1, 'rgba(110, 70, 0, 0.12)');
  c.fillStyle = dirt;
  c.fillRect(0, 0, width, height);
  c.fillStyle = INK;
  c.textBaseline = 'alphabetic';
  paint(c);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

// `text`, cut with an ellipsis to fit.
function fit(c: CanvasRenderingContext2D, text: string, width: number) {
  if (c.measureText(text).width <= width) return text;
  while (text && c.measureText(`${text}…`).width > width) text = text.slice(0, -1);
  return `${text.trimEnd()}…`;
}

export async function createSignpostScene(canvas: HTMLCanvasElement, plates: Plate[], place: [name: string, note: string]) {
  // Without spaces and separate accents (NFC joins them to their letters): the Cyrillic and Greek font files hold those too.
  const words = [...plates.flatMap((p) => [p.name, p.coffee, p.price]), ...place].join('').normalize('NFC').replace(/\s/g, '');
  await Promise.all([document.fonts.load(`800 40px ${DISPLAY}`, words), document.fonts.load(`500 40px ${TEXT}`, words)]);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  const sky = new THREE.HemisphereLight('#ffffff', '#c9cfb4', 2.3);
  const sun = new THREE.DirectionalLight('#fff8ea', 2.3);
  sun.position.set(-5, 9, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0006;
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 9, bottom: -4 });
  scene.add(sky, sun);

  const post = new THREE.Group();
  const land = new THREE.Group();
  scene.add(land, post);
  const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // The post: a galvanised tube with a cap.
  const steel = new THREE.MeshStandardMaterial({ color: '#a9b3ae', roughness: 0.45, metalness: 0.35 });
  const bolt = new THREE.MeshStandardMaterial({ color: '#7d8883', roughness: 0.4, metalness: 0.5 });
  const top = new THREE.Group();
  post.add(top);
  add(top, new THREE.CylinderGeometry(0.11, 0.11, 6.1 + LIFT, 32), steel, 0, 2.95 - LIFT / 2);
  add(top, new THREE.SphereGeometry(0.135, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), bolt, 0, 6);
  add(top, new THREE.CylinderGeometry(0.135, 0.135, 0.07, 32), bolt, 0, 5.98);

  // The ground: a low mound with stones, spruces to both sides.
  const random = seeded(7);
  const grass = new THREE.MeshStandardMaterial({ color: '#557a4c', roughness: 1, flatShading: true });
  const rock = new THREE.MeshStandardMaterial({ color: '#97a09a', roughness: 1, flatShading: true });
  const needles = new THREE.MeshStandardMaterial({ color: '#2f5a42', roughness: 1, flatShading: true });
  const bark = new THREE.MeshStandardMaterial({ color: '#6a4e38', roughness: 1 });
  function rough(geometry: THREE.BufferGeometry, by: number) {
    const at = geometry.attributes.position;
    // Corners that share a place have to move together.
    const moved = new Map<string, number>();
    for (let i = 0; i < at.count; i++) {
      const key = [at.getX(i), at.getY(i), at.getZ(i)].map((n) => n.toFixed(3)).join();
      if (!moved.has(key)) moved.set(key, 1 + (random() - 0.5) * by);
      const k = moved.get(key)!;
      at.setXYZ(i, at.getX(i) * k, at.getY(i) * k, at.getZ(i) * k);
    }
    geometry.computeVertexNormals();
    return geometry;
  }
  const mound = add(land, rough(new THREE.IcosahedronGeometry(1, 5), 0.05), grass, 0, -0.42);
  mound.scale.set(4.6, 0.5, 2.6);
  mound.castShadow = false;
  for (const [x, z, r] of [[0.42, 0.35, 0.24], [-0.4, 0.42, 0.18], [0.12, 0.62, 0.14], [-0.75, 0.2, 0.12], [2.1, 0.7, 0.16], [-2.3, 0.6, 0.2]]) {
    const stone = add(land, rough(new THREE.IcosahedronGeometry(r, 1), 0.35), rock, x, 0.02 - Math.abs(x) * 0.03, z);
    stone.rotation.set(random() * 3, random() * 3, 0);
    stone.scale.y = 0.75;
  }
  for (const [x, z, h] of [[-3.35, -0.9, 1.9], [-2.6, -1.5, 1.35], [3.2, -1.1, 1.6], [2.45, -1.6, 2.1], [3.9, -0.6, 1.05], [-4, -0.5, 1.1]]) {
    const tree = new THREE.Group();
    tree.position.set(x, -0.22 - Math.abs(x) * 0.03, z);
    land.add(tree);
    add(tree, new THREE.CylinderGeometry(0.04 * h, 0.05 * h, 0.3 * h, 8), bark, 0, 0.12 * h);
    for (let i = 0; i < 4; i++) add(tree, rough(new THREE.ConeGeometry((0.34 - i * 0.07) * h, 0.4 * h, 9), 0.12), needles, 0, (0.38 + i * 0.2) * h).rotation.y = i;
  }

  // Mountains behind, flat like cut paper, fading into the page.
  const papers: { material: THREE.MeshBasicMaterial; mix: number; white: number }[] = [];
  function cut(parent: THREE.Object3D, outline: Outline, mix: number, white: number, z: number) {
    const material = new THREE.MeshBasicMaterial();
    const mesh = add(parent, new THREE.ShapeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)))), material, 0, 0, z);
    mesh.castShadow = mesh.receiveShadow = false;
    papers.push({ material, mix, white });
  }
  const peaks = PEAKS.map((peak) => {
    const group = new THREE.Group();
    land.add(group);
    cut(group, peak.outline, peak.mix, 0, 0);
    peak.light.forEach(({ outline, white }, i) => cut(group, outline, peak.mix, white, 0.03 * (i + 1)));
    return { ...peak, group };
  });
  // The foothills they stand on.
  const foothills = [0.2, 0.5, 0.1, 0.4, 0, 0.3, -0.1, 0.2, -0.1, 0.3, 0, 0.5, 0.2, 0.6, 0.3];
  cut(land, [[-12, -4], ...foothills.map((y, i): [number, number] => [(i / (foothills.length - 1) - 0.5) * 24, y]), [12, -4]], 0.85, 0, -6);

  // The plates, longer and off-centre where there is room.
  const signs: { group: THREE.Group; corners: THREE.Vector3[]; out: number }[] = [];
  const edge = new THREE.MeshStandardMaterial({ color: '#c79a08', roughness: 0.7 });
  let narrow: boolean | undefined;
  function hang() {
    for (const { group } of signs) {
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const m of [o.material].flat()) if (m.map) (m.map.dispose(), m.dispose());
      });
      top.remove(group);
    }
    signs.length = 0;
    const L = narrow ? 4.15 : 5;
    const H = narrow ? 0.98 : 0.92;
    const behind = L * (narrow ? 0.46 : 0.3);
    plates.forEach((plate, i) => {
      const group = new THREE.Group();
      // From the pole outwards; a left plate is the same shape turned round.
      const side = plate.left ? -1 : 1;
      const [from, to] = [-behind * side, (L - behind) * side];
      const points = [[from, 0], [to - TIP * side, 0], [to, H / 2], [to - TIP * side, H], [from, H]].map(([x, y]) => new THREE.Vector2(x, y - H / 2));
      if (plate.left) points.reverse();
      const x0 = Math.min(from, to);
      const map = texture(L, H, (c) => {
        const inner = 0.24;
        const [a, b] = plate.left ? [TIP + 0.08, L - inner] : [inner, L - TIP - 0.08];
        c.font = `800 ${H * 0.52}px ${DISPLAY}`;
        const price = c.measureText(plate.price).width;
        c.fillText(plate.name, a, H * 0.53);
        c.fillText(plate.price, b - price, H * 0.68);
        c.font = `500 ${H * 0.185}px ${TEXT}`;
        c.fillText(fit(c, plate.coffee, b - a - price - 0.2), a, H * 0.81);
      });
      const front = new THREE.MeshStandardMaterial({ map, roughness: 1 });
      const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(points), {
        depth: THICK,
        bevelEnabled: false,
        UVGenerator: {
          generateTopUV: (_, v, ...corners) => corners.map((n) => new THREE.Vector2((v[n * 3] - x0) / L, v[n * 3 + 1] / H + 0.5)),
          generateSideWallUV: () => [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()],
        },
      });
      // Another plate's shadow on it would look like a stain.
      add(group, geometry, [front, edge], 0, 0, 0.13).receiveShadow = false;
      // The clamp that holds it, and its two bolts.
      add(group, new THREE.CylinderGeometry(0.135, 0.135, H * 0.55, 32), bolt);
      for (const y of [H * 0.42, -H * 0.42]) {
        const head = add(group, new THREE.CylinderGeometry(0.032, 0.032, 0.03, 6), bolt, 0, y, 0.13 + THICK + 0.012);
        head.rotation.x = Math.PI / 2;
      }
      group.position.y = 5.4 - i * (H + 0.13);
      // Nobody hangs them quite straight.
      group.rotation.y = [0.1, -0.12, 0.06, -0.08][i % 4];
      group.rotation.z = [0.006, -0.008, -0.005, 0.007][i % 4];
      top.add(group);
      const z = 0.13 + THICK;
      signs.push({ group, out: 0, corners: [from, to].flatMap((x) => [-H / 2, H / 2].map((y) => new THREE.Vector3(x, y, z))) });
    });
  }
  // Where you are, as on every Slovak crossroads.
  const placeMap = texture(1.7, 0.52, (c) => {
    c.textAlign = 'center';
    c.font = `800 0.25px ${DISPLAY}`;
    c.fillText(place[0], 0.85, 0.25);
    c.font = `500 0.125px ${TEXT}`;
    c.fillText(place[1], 0.85, 0.42);
  });
  const placeFront = new THREE.MeshStandardMaterial({ map: placeMap, roughness: 1 });
  add(post, new THREE.BoxGeometry(1.7, 0.52, THICK), [edge, edge, edge, edge, placeFront, edge], 0, 0.92, 0.16);

  const paper = new THREE.Color();
  const haze = new THREE.Color('#6d9181');
  const snow = new THREE.Color('#ffffff');
  // Draws one frame. `turn` is the post's in radians; `lit` the plate under the
  // pointer or the keyboard. Says where the plates are, and whether one still moves.
  return function render(turn: number, lit: number, still: boolean): { boxes: Box[]; moving: boolean } {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
    }
    if (narrow !== width < 560) {
      narrow = width < 560;
      hang();
    }
    paper.set(getComputedStyle(canvas).getPropertyValue('--background'));
    // On a light page full white would melt into the sky.
    const bright = paper.g > 0.5 ? 0.5 : 1;
    for (const { material, mix, white } of papers) material.color.lerpColors(paper, haze, mix).lerp(snow, white * bright);

    // Everything fits, also on a narrow phone.
    const aspect = width / height;
    // Too narrow for the peaks beside the plates: they go below.
    const lift = aspect < 1.5 ? LIFT : 0;
    const tall = Math.max(HEIGHT + lift, (narrow ? 4.75 : 7.6) / aspect);
    const eye = 2.9 + lift / 2;
    const away = tall / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    camera.aspect = aspect;
    camera.position.set(0, eye, away);
    camera.lookAt(0, eye + 0.08, 0);
    camera.updateProjectionMatrix();
    top.position.y = lift;
    for (const { group, z, wide, tall: below } of peaks) {
      const [x, y, size] = lift ? below : wide;
      const far = (away - z) / away;
      group.position.set(x * far, eye + (y - eye) * far, z);
      group.scale.set(size * far, size * far, 1);
    }
    post.rotation.y = turn;
    // The land turns less, which gives the picture its depth.
    land.rotation.y = turn * 0.25;

    let moving = false;
    signs.forEach((sign, i) => {
      const goal = i === lit ? 1 : 0;
      sign.out = still ? goal : sign.out + (goal - sign.out) * 0.22;
      if (Math.abs(goal - sign.out) < 0.01) sign.out = goal;
      else moving = true;
      sign.group.position.z = sign.out * 0.3;
    });
    renderer.render(scene, camera);

    const point = new THREE.Vector3();
    const boxes = signs.map(({ group, corners }) => {
      const at = corners.map((corner) => {
        group.localToWorld(point.copy(corner)).project(camera);
        return [((point.x + 1) / 2) * width, ((1 - point.y) / 2) * height];
      });
      const [xs, ys] = [at.map(([x]) => x), at.map(([, y]) => y)];
      const [left, top] = [Math.min(...xs), Math.min(...ys)];
      return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
    });
    return { boxes, moving };
  };
}
