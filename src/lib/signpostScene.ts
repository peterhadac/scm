// The homepage's crossroads in 3D: a Slovak hiking post with one plate per
// kind of coffee. PriceSigns.astro turns it with the scroll and the pointer,
// and lays its links over the plates, whose places on screen `render` returns.
// Units: the post is 6 high and stands on y = 0, at x = z = 0.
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
  const words = [...plates.flatMap((p) => [p.name, p.coffee, p.price]), ...place].join('');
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
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 7, bottom: -4 });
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
  add(post, new THREE.CylinderGeometry(0.11, 0.11, 6.1, 32), steel, 0, 2.95);
  add(post, new THREE.SphereGeometry(0.135, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), bolt, 0, 6);
  add(post, new THREE.CylinderGeometry(0.135, 0.135, 0.07, 32), bolt, 0, 5.98);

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
  const hills = [
    { z: -9, at: [0.5, 1.5, 1.1, 2.5, 1.9, 3.5, 2.7, 4.1, 3.0, 3.6, 2.1, 2.7, 1.5, 1.9, 0.8], mix: 0.22 },
    { z: -6, at: [1.0, 0.6, 1.5, 1.0, 1.9, 1.3, 0.8, 1.1, 0.7, 1.6, 1.2, 2.2, 1.4, 1.7, 0.9], mix: 0.4 },
  ].map(({ z, at, mix }) => {
    const width = 24;
    const shape = new THREE.Shape([
      new THREE.Vector2(-width / 2, -4),
      ...at.map((y, i) => new THREE.Vector2((i / (at.length - 1) - 0.5) * width, y)),
      new THREE.Vector2(width / 2, -4),
    ]);
    const material = new THREE.MeshBasicMaterial();
    const mesh = add(land, new THREE.ShapeGeometry(shape), material, 0, 0, z);
    mesh.castShadow = mesh.receiveShadow = false;
    return { material, mix };
  });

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
      post.remove(group);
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
      post.add(group);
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
    for (const { material, mix } of hills) material.color.lerpColors(paper, haze, mix);

    // Everything fits, also on a narrow phone.
    const aspect = width / height;
    const tall = Math.max(HEIGHT, (narrow ? 4.75 : 7.6) / aspect);
    camera.aspect = aspect;
    camera.position.set(0, 2.9, tall / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
    camera.lookAt(0, 2.98, 0);
    camera.updateProjectionMatrix();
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
