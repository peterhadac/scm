// The 3D drawings RecipeBuild.astro fills while you scroll. Each step i has
// one number, t(i), that runs 0 to 1 as its text crosses the screen, and every
// position below follows from those, so scrolling back un-pours the drink.
// Units: a glass is about 3.4 high and stands on y = 0, centred on x = z = 0.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RECIPES, clock as minutes } from './recipes';

const COFFEE = '#2f1a11';
const CREMA = '#6b4a35';
const LATTE = '#98705a';
const MILK = '#fffdf8';
const TONIC = '#cfe3f1';
const WATER = '#6fa9dc';

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ramp = (t: number, from: number, to: number) => clamp((t - from) / (to - from));

interface Frame {
  t: (step: number) => number;
  // The pour itself; before it the tool swings in, after it the tool leaves.
  r: (step: number) => number;
}
// A value that moves to values[i] during step i.
const track = (start: number, values: number[]) => (f: Frame) =>
  values.reduce((sum, v, i) => sum + (v - (values[i - 1] ?? start)) * f.r(i), start);

interface Vessel {
  r: number;
  y: number;
  h: number;
}
const GLASS: Vessel = { r: 1.1, y: 0, h: 3.4 };
const BEAKER: Vessel = { r: 1.05, y: 0, h: 3.8 };
const CARAFE: Vessel = { r: 0.95, y: 0, h: 2.75 };
const MUG: Vessel = { r: 0.95, y: 0, h: 2.1 };
const CHAMBER: Vessel = { r: 0.65, y: 2.5, h: 2.5 };
const WALL = 0.07;

type Point = [number, number];
type Point3 = [number, number, number];
const lathe = (points: Point[]) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 72);
const tube = (points: Point[], radius: number) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0))), 48, radius, 12);

function kit() {
  const root = new THREE.Group();
  const updates: ((f: Frame) => void)[] = [];
  const ink = new THREE.Color();
  // What the camera frames, where the table is, and what the scale reads.
  const view = { centre: 3.3, height: 7.4, floor: 0, grams: '', time: '' };

  const solid = (color: string, more: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, ...more });
  const clear = (color: string, opacity: number) => solid(color, { transparent: true, opacity, depthWrite: false, roughness: 0.1 });
  const steel = solid('#b4beb9', { metalness: 0.9, roughness: 0.28 });
  // Mid-tones: white is lost on the light page, black on the dark one.
  const black = solid('#434e54', { roughness: 0.5 });
  const ceramic = solid('#8a9c93', { roughness: 0.25 });
  // Glass as its outline in the page's own text colour, so it shows on both
  // the light and the dark page, which refraction of an empty page would not.
  const glass = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ink: { value: ink } },
    vertexShader: `varying vec3 n; varying vec3 v;
      void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalMatrix * normal; v = -p.xyz; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform vec3 ink; varying vec3 n; varying vec3 v;
      void main() {
        vec3 N = normalize(n);
        float edge = pow(1.0 - abs(dot(N, normalize(v))), 2.2);
        float shine = smoothstep(0.07, 0.0, abs(N.x + 0.62)) * 0.55 + smoothstep(0.03, 0.0, abs(N.x - 0.75)) * 0.35;
        shine *= step(0.0, N.z) * step(abs(N.y), 0.1);
        gl_FragColor = vec4(mix(ink, vec3(1.0), shine), clamp(0.05 + edge * 0.7 + shine, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
  });
  const inked = new THREE.MeshBasicMaterial();

  function mesh(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], at: Point3 = [0, 0, 0], parent: THREE.Object3D = root) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(...at);
    // See-through things last, glass after what it holds.
    m.renderOrder = material === glass ? 3 : !Array.isArray(material) && material.transparent ? 2 : 0;
    parent.add(m);
    return m;
  }
  const disc = (r: number, h: number, material: THREE.Material, at: Point3, parent?: THREE.Object3D) =>
    mesh(new THREE.CylinderGeometry(r, r, h, 64), material, at, parent);
  function group(update?: (g: THREE.Group, f: Frame) => void, parent: THREE.Object3D = root) {
    const g = new THREE.Group();
    parent.add(g);
    if (update) updates.push((f) => update(g, f));
    return g;
  }

  const vessel = ({ r, y, h }: Vessel, parent?: THREE.Object3D) =>
    mesh(lathe([[0, 0], [r - 0.08, 0], [r - 0.02, 0.03], [r, 0.1], [r, h - 0.02], [r - WALL / 2, h], [r - WALL, h - 0.02], [r - WALL, 0.14], [0, 0.12]]), glass, [0, y, 0], parent);

  // `levels` are shares of the vessel's height. A layer lies on a fixed
  // `base`, or `on` another layer's levels.
  function liquid(of: Vessel, levels: number[], color: string, { base = 0, on, surface = color, opacity = 1, turnsTo, during = 0, parent }: {
    base?: number;
    on?: number[];
    surface?: string;
    opacity?: number;
    turnsTo?: string;
    during?: number;
    parent?: THREE.Object3D;
  } = {}) {
    const make = (c: string) => (opacity < 1 ? clear(c, opacity) : solid(c, { roughness: 0.18 }));
    const side = make(color);
    const top = make(surface);
    top.roughness = 0.45;
    const body = mesh(new THREE.CylinderGeometry(1, 1, 1, 72).translate(0, 0.5, 0), [side, top, side], [0, 0, 0], parent);
    if (opacity < 1) body.renderOrder = 1;
    const level = track(on ? 0 : base, levels);
    const floor = on ? track(0, on) : () => base;
    const [from, to] = [new THREE.Color(color), new THREE.Color(turnsTo ?? color)];
    updates.push((f) => {
      const low = Math.max(0.13, floor(f) * of.h);
      const height = level(f) * of.h - low;
      body.visible = height > 0.01;
      body.position.y = of.y + low;
      body.scale.set(of.r - WALL - 0.005, Math.max(0.01, height), of.r - WALL - 0.005);
      if (turnsTo) side.color.lerpColors(from, to, f.r(during));
    });
  }

  function stream(step: number, from: number, to: number, color: string, { x = 0, r = 0.045, parent }: { x?: number; r?: number; parent?: THREE.Object3D } = {}) {
    const m = mesh(new THREE.CylinderGeometry(r, r * 0.75, 1, 16).translate(0, -0.5, 0), solid(color, { roughness: 0.15 }), [x, from, 0], parent);
    updates.push((f) => {
      const head = ramp(f.t(step), 0.2, 0.27);
      const tail = ramp(f.t(step), 0.76, 0.82);
      m.visible = head > tail;
      m.position.y = from + (to - from) * tail;
      m.scale.y = Math.max(0.001, (from - to) * (head - tail));
    });
  }

  // Swings in from above, tilts around its spout (the group's origin), pours,
  // leaves. Angles in degrees; positive lifts what is right of the spout.
  function tool(step: number, y: number, { x = 0, from = 0, tilt = 0, sway = 0 } = {}) {
    return group((g, f) => {
      const t = f.t(step);
      const away = 1 - ramp(t, 0, 0.2) + ramp(t, 0.82, 1);
      const tilted = ramp(t, 0.12, 0.24) - ramp(t, 0.76, 0.86);
      g.visible = away < 1;
      g.position.set(x + sway * Math.sin(t * 25), y + 8 * away, sway * Math.cos(t * 25));
      g.rotation.z = THREE.MathUtils.degToRad(from + (tilt - from) * tilted);
    });
  }

  // Drops from above; `at` is when, as a share of the step.
  const fall = (step: number, at: number, parent?: THREE.Object3D) =>
    group((g, f) => {
      const done = ramp(f.t(step), at, at + 0.22);
      g.visible = done > 0;
      g.position.y = 8 * (1 - done * done);
    }, parent);

  function grounds(step: number, y: number, { at = 0, parent }: { at?: number; parent?: THREE.Object3D } = {}) {
    const grain = new THREE.DodecahedronGeometry(0.05);
    const material = solid(CREMA, { roughness: 0.9 });
    // Gone once the bed or the water has covered them.
    const all = group((g, f) => (g.visible = f.t(step) < Math.max(0.75, at + 0.42)), parent);
    for (let i = 0; i < 40; i++) {
      const spread = 0.38 * Math.sqrt(i / 40);
      mesh(grain, material, [Math.cos(i * 2.4) * spread, y + ((i * 29) % 40) / 100, Math.sin(i * 2.4) * spread], fall(step, at + i * 0.005, all));
    }
  }

  // The dry coffee on the bottom, piling up as the grounds land.
  function bed(step: number, of: Vessel, from: number, to: number, parent?: THREE.Object3D) {
    const pile = mesh(new THREE.CylinderGeometry(1, 1, 1, 48).translate(0, 0.5, 0), solid('#3b2217', { roughness: 0.9 }), [0, of.y + 0.13, 0], parent);
    updates.push((f) => {
      const height = 0.3 * ramp(f.t(step), from, to);
      pile.visible = height > 0;
      // A little narrower than the liquid that will cover it.
      pile.scale.set(of.r - WALL - 0.02, Math.max(0.01, height), of.r - WALL - 0.02);
    });
  }

  // Each lies on the bottom until step `floats` lifts it, or with `afloat`
  // drops onto coffee already there, which then rises by that much.
  function cubes(step: number, { floats, afloat, ice }: { floats?: number; afloat?: number; ice?: boolean } = {}) {
    const shape = new RoundedBoxGeometry(0.74, 0.74, 0.74, 4, 0.1);
    const material = ice ? clear(TONIC, 0.55) : solid('#3a2217', { roughness: 0.3, clearcoat: 0.6 });
    // Where it lies, its turn, and how far it floats up.
    const places: [Point3, Point3, number][] = [
      [[-0.45, 0.55, 0.15], [0.1, 0.4, 0.12], 2.05],
      [[0.45, 0.56, -0.1], [-0.1, -0.5, -0.15], 2.0],
      [[-0.05, 1.3, 0.1], [0.3, 0.9, 0.35], 1.25],
    ];
    places.forEach(([at, turn, rise], i) => {
      const up = rise * (ice ? 0.62 : 1);
      const floating = group((g, f) => {
        g.position.y = afloat !== undefined ? up + afloat * f.r(step) : floats !== undefined ? up * f.r(floats) : 0;
      });
      const cube = mesh(shape, material, at, fall(step, ice ? i * 0.04 : 0.15 + i * 0.2, floating));
      cube.rotation.set(...turn);
    });
  }

  function kettle(step: number, y: number, to: number) {
    stream(step, y, to, WATER, { r: 0.035 });
    const g = tool(step, y, { tilt: 24 });
    mesh(lathe([[0, -1.35], [0.66, -1.35], [0.68, -1.28], [0.46, -0.3], [0.42, -0.24], [0, -0.2]]), steel, [1.6, 0, 0], g);
    mesh(new THREE.SphereGeometry(0.09, 24, 16), black, [1.6, -0.1, 0], g);
    mesh(tube([[0, 0], [0.2, 0.06], [0.42, -0.2], [0.62, -0.85], [1.1, -1.1]], 0.065), steel, [0, 0, 0], g);
    mesh(tube([[2.03, -0.36], [2.45, -0.32], [2.66, -0.7], [2.2, -1.15]], 0.07), black, [0, 0, 0], g);
  }

  const plunger = (parent: THREE.Object3D, x: number, lid: number, disk: number, knob: number, r: number) => {
    disc(0.035, knob - disk, steel, [x, (knob + disk) / 2, 0], parent);
    disc(r - 0.1, 0.07, steel, [x, disk, 0], parent);
    mesh(new THREE.SphereGeometry(0.13, 24, 16), black, [x, knob, 0], parent);
    mesh(lathe([[0, 0.14], [r * 0.6, 0.12], [r, 0.02], [r, -0.05], [0, -0.05]]), steel, [x, lid, 0], parent);
  };

  // A jug whose lip is at the group's origin.
  function jugShape(g: THREE.Group, holds: string, step: number) {
    const wall = holds === MILK ? steel : glass;
    const shape = lathe([[0, -1.6], [0.56, -1.6], [0.62, -1.5], [0.6, -0.9], [0.5, -0.35], [0.58, 0], [0.54, 0], [0.46, -0.35], [0.55, -0.9], [0.56, -1.45], [0, -1.5]]);
    const p = shape.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const facing = Math.max(0, -x / (Math.hypot(x, z) || 1)) ** 10;
      p.setX(i, x - 0.24 * facing * ramp(y, -0.5, 0));
    }
    shape.computeVertexNormals();
    mesh(shape, wall, [0.8, 0, 0], g);
    mesh(tube([[1.33, -0.3], [1.75, -0.3], [1.8, -0.9], [1.4, -1.25]], 0.065), wall === steel ? steel : black, [0, 0, 0], g);
    if (wall === glass) {
      const inside = mesh(new THREE.CylinderGeometry(0.45, 0.53, 1, 48).translate(0, 0.5, 0), holds === TONIC ? clear(WATER, 0.35) : solid(holds, { roughness: 0.18 }), [0.8, -1.48, 0], g);
      updates.push((f) => (inside.scale.y = 1 - 0.6 * f.r(step)));
    }
  }
  function jug(step: number, holds: string) {
    // White milk is lost on the light page.
    stream(step, 4.9, 0.14, holds === MILK ? '#e6d5c0' : holds === COFFEE ? CREMA : holds);
    const g = tool(step, 4.9, { tilt: 50 });
    jugShape(g, holds, step);
    return g;
  }

  // A barista's scale under the vessel: seconds on the left, whole grams on
  // the right ("--" for no reading), or nothing at all while it is off.
  function scale(read: (f: Frame) => { time: number; grams?: number } | undefined) {
    Object.assign(view, { centre: 2.9, height: 8.5, floor: -0.62 });
    mesh(new RoundedBoxGeometry(2.9, 0.6, 2.6, 4, 0.08), black, [0, -0.32, 0]);
    const screen = document.createElement('canvas');
    screen.width = 768;
    screen.height = 144;
    const pen = screen.getContext('2d')!;
    let shown: string | undefined;
    const texture = new THREE.CanvasTexture(screen);
    texture.colorSpace = THREE.SRGBColorSpace;
    mesh(new THREE.PlaneGeometry(2.4, 0.45), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }), [0, -0.32, 1.305]);
    updates.push((f) => {
      const now = read(f);
      view.time = now ? minutes(now.time) : '';
      view.grams = now?.grams === undefined ? '' : String(Math.round(now.grams));
      if (shown === view.time + view.grams) return;
      shown = view.time + view.grams;
      pen.fillStyle = '#0c1d16';
      pen.fillRect(0, 0, 768, 144);
      if (now) {
        pen.fillStyle = '#ffffff';
        pen.font = "800 132px 'Sofia Sans Extra Condensed Variable', 'Arial Narrow', sans-serif";
        pen.textBaseline = 'middle';
        pen.fillText(view.time, 36, 78);
        const weight = view.grams ? `${view.grams} g` : '--';
        pen.fillText(weight, 732 - pen.measureText(weight).width, 78);
      }
      texture.needsUpdate = true;
    });
  }

  // Weighs and times a recipe's own amounts: the coffee in step `coffee`,
  // landing between `lands`, then from zero again the water, with the brew
  // timer's clock. Off during a rinse before that, and from `off` on (a jar in
  // the fridge). No weight from `press` on: a plunger and a hand would count.
  function weigh(slug: string, coffee: number, { lands = [0.25, 0.78], press, off }: { lands?: [number, number]; press?: [step: number, from: number]; off?: [step: number, from: number] } = {}) {
    const { dose, water: allWater, times } = RECIPES[slug];
    const pours = times?.pours.map((p) => p.grams) ?? [parseInt(allWater, 10)];
    const water = track(0, [...Array<number>(coffee + 1).fill(0), ...pours]);
    const past = (f: Frame, point?: [number, number]) => point !== undefined && f.t(point[0]) > point[1];
    // Each timed step runs to the start of the next. While it pours, the time
    // is the pour's; what is left of the step is the wait.
    const time = (f: Frame) =>
      (times?.steps ?? []).reduce((sum, { at }, i, all) => {
        const t = f.t(coffee + 1 + i);
        const end = all[i + 1]?.at ?? times!.total;
        const poured = times!.pours.find((p) => p.from === at)?.to;
        return sum + (poured === undefined ? (end - at) * ramp(t, 0.1, 0.95) : (poured - at) * ramp(t, 0.25, 0.78) + (end - poured) * ramp(t, 0.78, 0.95));
      }, 0);
    scale((f) => {
      if ((coffee > 0 && f.t(coffee) < 0.15) || past(f, off)) return undefined;
      const grams = f.t(coffee + 1) > 0.1 ? water(f) : parseInt(dose, 10) * ramp(f.t(coffee), ...lands);
      return { time: time(f), grams: past(f, press) ? undefined : grams };
    });
  }

  // The filter is rinsed into the empty vessel in step 0; the water is tipped
  // out as step 1 begins.
  function rinse(of: Vessel, y: number, filter: number) {
    kettle(0, y, filter);
    stream(0, filter - 0.3, of.y + 0.14, WATER, { r: 0.03 });
    const pool = disc(of.r - WALL - 0.005, 1, clear(WATER, 0.45), [0, 0, 0]);
    pool.renderOrder = 1;
    updates.push((f) => {
      const depth = 0.4 * f.r(0) * (1 - ramp(f.t(1), 0, 0.15));
      pool.visible = depth > 0.01;
      pool.scale.y = Math.max(0.01, depth);
      pool.position.y = of.y + 0.13 + depth / 2;
    });
  }

  function clock(step: number) {
    const g = tool(step, 5.4);
    mesh(new THREE.TorusGeometry(0.62, 0.035, 12, 72), inked, [0, 0, 0], g);
    for (const [length, turns] of [[0.46, 12], [0.28, 1]]) {
      const hand = mesh(new THREE.BoxGeometry(0.05, length, 0.03).translate(0, length / 2, 0), inked, [0, 0, 0], g);
      updates.push((f) => (hand.rotation.z = -turns * Math.PI * 2 * f.r(step)));
    }
  }

  function spoon(step: number, y: number, sway: number) {
    const g = tool(step, y, { sway });
    disc(0.045, 3.2, steel, [0, 1.75, 0], g);
    mesh(new THREE.SphereGeometry(0.2, 24, 16).scale(1, 1.4, 0.4), steel, [0, 0, 0], g);
  }

  function bubbles(step: number, count: number, place: (i: number) => Point3, material: THREE.Material) {
    const g = group((b, f) => b.scale.setScalar(Math.max(0.001, ramp(f.t(step), 0.6, 0.85))));
    for (let i = 0; i < count; i++) mesh(new THREE.SphereGeometry(0.03 + (i % 4) * 0.018, 12, 8), material, place(i), g);
  }

  return { root, updates, view, weigh, rinse, ink, inked, solid, clear, steel, black, ceramic, glass, mesh, disc, group, vessel, liquid, stream, tool, fall, grounds, bed, cubes, kettle, plunger, jugShape, jug, clock, spoon, bubbles };
}
type Kit = ReturnType<typeof kit>;

const SCENES: Record<'drinks' | 'brew', Record<string, (k: Kit) => void>> = {
  drinks: {
    'espresso-cube-tonic': (k) => {
      const tray = k.tool(0, 4.3);
      const frame = new THREE.Shape().moveTo(-1.3, -0.45).lineTo(1.3, -0.45).lineTo(1.3, 0.45).lineTo(-1.3, 0.45);
      for (const x of [-0.8, 0, 0.8]) {
        frame.holes.push(new THREE.Path().moveTo(x - 0.33, -0.33).lineTo(x - 0.33, 0.33).lineTo(x + 0.33, 0.33).lineTo(x + 0.33, -0.33));
        k.stream(0, 8.5, 4.35, CREMA, { x, r: 0.03 });
        const well = k.mesh(new THREE.BoxGeometry(0.65, 0.55, 0.65).translate(0, 0.275, 0), k.solid(COFFEE, { roughness: 0.18 }), [x, 0.03, 0], tray);
        k.updates.push((f) => (well.scale.y = Math.max(0.01, f.r(0))));
      }
      k.mesh(new THREE.ExtrudeGeometry(frame, { depth: 0.65, bevelEnabled: false }).rotateX(-Math.PI / 2), k.clear('#8fa39a', 0.6), [0, 0, 0], tray);
      k.cubes(1);
      k.stream(2, 4.9, 0.14, TONIC);
      k.liquid(GLASS, [0, 0, 0.86], TONIC, { opacity: 0.38 });
      k.bubbles(2, 40, (i) => [Math.cos(i * 2.4) * 0.95, 0.4 + ((i * 37) % 24) / 10, Math.sin(i * 2.4) * 0.95], k.clear('#ffffff', 0.7));
      const bottle = k.tool(2, 4.9, { from: 80, tilt: 122 });
      k.mesh(lathe([[0, -2.4], [0.36, -2.4], [0.4, -2.3], [0.4, -1.2], [0.14, -0.6], [0.13, 0], [0, 0]]), k.clear('#9cc7e4', 0.75), [0, 0, 0], bottle);
      k.disc(0.41, 0.7, k.solid('#1f5fae'), [0, -1.75, 0], bottle);
      k.vessel(GLASS);
    },
    'espresso-cube-cappuccino': (k) => {
      k.cubes(0, { floats: 1 });
      k.jug(1, MILK);
      k.liquid(GLASS, [0, 0.72], MILK, { surface: '#f1e2d2' });
      k.vessel(GLASS);
    },
    filterccino: (k) => {
      k.jug(0, COFFEE);
      k.jug(1, MILK);
      k.liquid(GLASS, [0.45, 0.45], COFFEE, { surface: '#4a2f22' });
      k.liquid(GLASS, [0.45, 0.88], MILK, { base: 0.45, surface: '#f3e8da' });
      // Hot milk poured on coffee doesn't sit in a clean line.
      const band = new THREE.CylinderGeometry(GLASS.r - WALL, GLASS.r - WALL, 0.9, 72, 16, true);
      const [low, high, c] = [new THREE.Color('#5a3a28'), new THREE.Color(MILK), new THREE.Color()];
      const y = band.getAttribute('position');
      band.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: y.count }, (_, i) => c.lerpColors(low, high, (y.getY(i) + 0.45) / 0.9).toArray()).flat(), 3));
      const mix = k.solid('#ffffff', { vertexColors: true, transparent: true, depthWrite: false });
      k.mesh(band, mix, [0, 1.53 + 0.45, 0]);
      k.updates.push((f) => (mix.opacity = ramp(f.t(1), 0.6, 0.78)));
      k.vessel(GLASS);
    },
    'filter-ice-cappuccino': (k) => {
      k.jug(0, COFFEE);
      k.jug(1, MILK);
      k.liquid(GLASS, [0.6, 0.6], COFFEE, { surface: '#4a2f22' });
      k.cubes(0, { floats: 0, ice: true });
      k.liquid(GLASS, [0.6, 0.93], MILK, { base: 0.6 });
      k.bubbles(1, 70, (i) => [Math.cos(i * 2.4) * Math.sqrt(i / 70), 0.93 * GLASS.h, Math.sin(i * 2.4) * Math.sqrt(i / 70)], k.solid(MILK));
      k.vessel(GLASS);
    },
    'french-press': (k) => {
      const press = k.tool(0, 5.6, { x: -0.8 });
      k.jugShape(press, COFFEE, 1);
      k.plunger(k.group((g, f) => (g.position.y = (1 - f.r(0)) * 0.7), press), 0.8, 0.05, -0.4, 0.75, 0.6);
      k.plunger(k.jug(1, COFFEE), 0.8, 0.05, -1.2, 0.3, 0.6);
      k.liquid(GLASS, [0, 0.8], COFFEE, { surface: '#4a2f22' });
      k.vessel(GLASS);
    },
  },
  brew: {
    v60: (k) => {
      // The dripper, and a paper cone that runs on to its point (y = TIP).
      const TIP = 2.46;
      const cone = (levels: number[], from: number, material: THREE.Material, r: number) => {
        const level = track(from, levels);
        const m = k.mesh(new THREE.CylinderGeometry(r, 0, 1.94, 72).translate(0, 0.97, 0), material, [0, TIP, 0]);
        k.updates.push((f) => {
          const size = (0.44 + 1.5 * level(f)) / 1.94;
          m.visible = level(f) > from + 0.01;
          m.scale.setScalar(size);
        });
      };
      cone([0, 0.42, 0.5, 0.5, 0.5, 0.42], 0, k.solid('#3b2217', { roughness: 0.9 }), 1.0);
      cone([0.1, 0.1, 0.6, 0.78, 0.9, 0.1], 0.1, k.solid(LATTE, { roughness: 0.18 }), 0.98);
      const paper = k.clear(MILK, 0.16);
      paper.side = THREE.DoubleSide;
      k.mesh(new THREE.CylinderGeometry(1.12, 0.02, 2.06, 72, 1, true).translate(0, 1.03, 0), paper, [0, TIP, 0], k.fall(0, 0));
      k.rinse(CARAFE, 5.6, 3);
      k.grounds(1, 3.3);
      for (const step of [2, 3, 4]) k.kettle(step, 5.6, 3);
      for (const step of [2, 3, 4, 5]) k.stream(step, 2.7, 0.14, CREMA, { r: 0.03 });
      k.liquid(CARAFE, [0, 0, 0.08, 0.32, 0.55, 0.82], COFFEE, { surface: '#4a2f22' });
      k.vessel(CARAFE);
      k.weigh('v60', 1);
      k.mesh(lathe([[0.27, 2.86], [1.14, 4.4], [1.17, 4.43], [1.2, 4.4], [0.34, 2.86]]), k.glass);
      k.mesh(lathe([[0.27, 2.77], [1.05, 2.77], [1.08, 2.81], [1.05, 2.85], [0.42, 2.88], [0.27, 2.88]]), k.ceramic);
      k.mesh(tube([[1.1, 4.25], [1.5, 4.25], [1.62, 3.85], [1.2, 3.45], [0.66, 3.42]], 0.07), k.ceramic);
    },
    aeropress: (k) => {
      k.weigh('aeropress', 1, { lands: [0.68, 0.92], press: [3, 0.82] });
      k.rinse(MUG, 4.8, 2.5);
      k.disc(0.6, 0.03, k.solid(MILK), [0, 2.57, 0], k.fall(0, 0));
      k.stream(4, 2.2, 0.14, CREMA, { r: 0.03 });
      k.liquid(MUG, [0, 0, 0.07, 0.12, 0.78], COFFEE, { surface: '#4a2f22' });
      k.vessel(MUG);
      k.grounds(1, 2.75, { at: 0.5 });
      k.bed(1, CHAMBER, 0.68, 0.92);
      k.kettle(2, 5.9, 2.6);
      k.spoon(3, 3.4, 0.28);
      k.liquid(CHAMBER, [0, 0, 0.8, 0.8, 0.09], CREMA, { surface: LATTE });
      const press = k.group((g, f) => (g.position.y = (1 - ramp(f.t(3), 0.82, 1)) * 6 - f.r(4) * 1.78));
      k.disc(0.5, 2.3, k.solid('#59636a'), [0, 5.75, 0], press);
      k.disc(0.75, 0.12, k.black, [0, 6.95, 0], press);
      k.disc(0.57, 0.2, k.black, [0, 4.65, 0], press);
      const body = k.group((g, f) => (g.position.y = (1 - ramp(f.t(1), 0.05, 0.45)) * 6));
      k.vessel(CHAMBER, body);
      k.mesh(lathe([[0.66, 4.9], [0.95, 4.9], [0.95, 5], [0.66, 5]]), k.black, [0, 0, 0], body);
      // The cap waits on the mug.
      k.disc(0.74, 0.3, k.black, [0, 2.4, 0]);
      k.disc(1.05, 0.08, k.black, [0, 2.2, 0]);
    },
    'french-press': (k) => {
      k.mesh(tube([[1.03, 3.2], [1.6, 3.2], [1.75, 2.0], [1.6, 0.8], [1.03, 0.8]], 0.09), k.black);
      k.weigh('french-press', 0, { press: [4, 0.25] });
      k.grounds(0, 0.2);
      k.bed(0, BEAKER, 0.2, 0.7);
      k.kettle(1, 5.4, 0.14);
      k.spoon(2, 2.7, 0.5);
      const coffee = [0, 0.78, 0.78, 0.78, 0.78];
      k.liquid(BEAKER, coffee, COFFEE, { surface: '#4a2f22' });
      k.liquid(BEAKER, [0, 0.86, 0.785, 0.785, 0.785], CREMA, { on: coffee, surface: LATTE });
      k.clock(3);
      // The fines, just outside the coffee they have settled in.
      k.liquid({ ...BEAKER, r: BEAKER.r + 0.004 }, [0, 0, 0, 0.12, 0.12], CREMA);
      k.plunger(k.group((g, f) => (g.position.y = (1 - f.r(4)) * 6)), 0, 3.85, 3.02, 5.2, 1.1);
      k.vessel(BEAKER);
    },
    'cold-brew': (k) => {
      k.weigh('cold-brew', 0, { off: [2, 0.1] });
      const jar = k.group((g, f) => {
        const gone = ramp(f.t(3), 0, 0.2);
        g.position.y = gone * 9;
        g.visible = gone < 1;
      });
      k.grounds(0, 0.2, { parent: jar });
      k.bed(0, BEAKER, 0.2, 0.7, jar);
      k.liquid(BEAKER, [0, 0.84], LATTE, { surface: CREMA, turnsTo: COFFEE, during: 2, parent: jar });
      k.vessel(BEAKER, jar);
      k.jug(1, TONIC);
      k.clock(2);
      const glass = k.group((g, f) => {
        const here = ramp(f.t(3), 0, 0.2);
        g.position.y = (here - 1) * 9;
        g.visible = here > 0;
      });
      k.vessel(GLASS, glass);
      k.jug(3, COFFEE);
      k.liquid(GLASS, [0, 0, 0, 0.58, 0.7], COFFEE, { surface: '#4a2f22' });
      k.cubes(4, { afloat: 0.4, ice: true });
      const sieve = k.tool(3, 3.45);
      const net = k.clear('#8d9994', 0.75);
      net.side = THREE.DoubleSide;
      k.mesh(new THREE.SphereGeometry(0.9, 48, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.6, 1), net, [0, 0, 0], sieve);
      k.mesh(new THREE.TorusGeometry(0.92, 0.045, 12, 72).rotateX(Math.PI / 2), k.steel, [0, 0, 0], sieve);
      k.mesh(tube([[0.92, 0], [1.8, 0.05], [2.6, 0.1]], 0.05), k.steel, [0, 0, 0], sieve);
    },
  },
};

export function createRecipeScene(canvas: HTMLCanvasElement, kind: keyof typeof SCENES, slug: string) {
  const build = SCENES[kind][slug];
  if (!build) throw new Error(`recipeScene.ts has no drawing for ${kind}/${slug}`);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const environment = new THREE.PMREMGenerator(renderer);
  scene.environment = environment.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;
  const sun = new THREE.DirectionalLight('#ffffff', 1.6);
  sun.position.set(-4, 8, 6);
  scene.add(sun);
  const k = kit();
  build(k);
  scene.add(k.root);

  // A soft shadow on the table.
  const shade = document.createElement('canvas');
  shade.width = shade.height = 128;
  const pen = shade.getContext('2d')!;
  const fade = pen.createRadialGradient(64, 64, 20, 64, 64, 64);
  fade.addColorStop(0, 'rgb(0 0 0 / 0.28)');
  fade.addColorStop(1, 'rgb(0 0 0 / 0)');
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 128, 128);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 3.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shade), transparent: true, depthWrite: false }));
  shadow.position.set(0.35, k.view.floor - 0.02, 0);
  scene.add(shadow);

  const camera = new THREE.PerspectiveCamera(26, 1, 1, 60);

  // `turn` (-1 to 1) walks the camera around the glass.
  return function draw(steps: number[], turn: number) {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const ratio = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
    }
    k.ink.setStyle(getComputedStyle(canvas).color);
    k.inked.color.copy(k.ink);

    const t = (i: number) => steps[i] ?? 0;
    const frame: Frame = { t, r: (i) => ramp(t(i), 0.25, 0.78) };
    for (const update of k.updates) update(frame);

    // For the tests: the reading itself is only pixels.
    canvas.dataset.grams = k.view.grams;
    canvas.dataset.time = k.view.time;

    // Far enough back for the view's height and 6 units of width.
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const distance = Math.max(k.view.height, 6 / camera.aspect) / 2 / Math.tan(THREE.MathUtils.degToRad(13));
    const angle = turn * 0.3;
    const lift = 0.24;
    camera.position.set(Math.sin(angle) * Math.cos(lift) * distance, k.view.centre + Math.sin(lift) * distance, Math.cos(angle) * Math.cos(lift) * distance);
    camera.lookAt(0, k.view.centre, 0);
    renderer.render(scene, camera);
  };
}
