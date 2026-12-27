// The Box Maker's box put together, to turn and zoom. The idea and how the straight parts are placed come from LaserDog
// by VileDog Labs (https://github.com/VileDog/LaserDog, MIT or Apache-2.0).
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Panel, RectBoxResult } from "../lib/boxMaker";
import type { CurvedResult } from "../lib/curvedBox";
import { hexCorners, type HexResult } from "../lib/hexBox";
import { t as tr } from "../lib/i18n";
import { cssHex, themeColor, useThemeSeq } from "../lib/themes";
import { pixelRatio } from "../lib/uiScale";

export type BoxModel = { kind: "box"; box: RectBoxResult } | { kind: "hex"; box: HexResult } | { kind: "curved"; box: CurvedResult };

const FLAT = 0xc8925d, WALL = 0xd7a873, EDGE = 0x5a3d22;

const sizeOf = (m: BoxModel) => (m.kind === "hex" ? { w: m.box.outer.corners, d: m.box.outer.across, h: m.box.outer.height } : m.box.outer);

/** Every part of the box, standing where it goes. */
function parts(m: BoxModel, t: number, lid: boolean): THREE.Group {
  const all = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, color: number) => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide }));
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: EDGE })));
    all.add(mesh);
    return mesh;
  };
  const solid = (panel: Panel) => {
    const [outline, ...holes] = panel.paths.filter((p) => p.closed).map((p) => p.pts.map((q) => new THREE.Vector2(q.x, q.y)));
    const shape = new THREE.Shape(outline);
    shape.holes = holes.map((h) => new THREE.Path(h));
    return new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
  };
  const lying = (panel: Panel, x: number, y: number, z: number) => add(solid(panel), FLAT).position.set(x, y, z);
  const standing = (panel: Panel, x: number, y: number, angle: number) => {
    // the drawing's y runs down, and the thickness goes towards the inside of the box
    const mesh = add(solid(panel), WALL);
    mesh.rotation.set(-Math.PI / 2, 0, angle, "ZXY");
    mesh.position.set(x, y, panel.h);
  };
  if (m.kind === "box") {
    for (const panel of m.box.panels) {
      const at = panel.placement;
      if ("angle" in at) standing(panel, at.x, at.y, at.angle);
      else if (lid || !at.lid) lying(panel, at.x ?? 0, at.y ?? 0, at.z);
    }
  } else if (m.kind === "hex") {
    const { w, d, h } = sizeOf(m), corners = hexCorners(w / 2), first = m.box.panels.length - 6;
    m.box.panels.forEach((panel, i) => {
      if (i < first) { if (i === 0 || lid) lying(panel, 0, 0, i === 0 ? 0 : h - t); return; }
      const a = corners[i - first], b = corners[(i - first + 1) % 6];
      standing(panel, w / 2 + a.x, d / 2 + a.y, Math.atan2(b.y - a.y, b.x - a.x));
    });
  } else {
    const { panels, wall } = m.box, wallPanel = panels[panels.length - 1];
    lying(panels[0], 0, 0, 0);
    if (lid && panels.length > 2) lying(panels[1], 0, 0, t + wall.body);
    add(bentWall(wall, t, panels.length > 2), WALL);
    // the relief cuts and the seam where the wall's ends meet, drawn on both faces
    const ends: number[] = [];
    const seam = [{ x: 0, y: 0 }, { x: 0, y: wallPanel.h }];
    for (const pts of [seam, ...wallPanel.paths.slice(1).map((c) => (c.closed ? [...c.pts, c.pts[0]] : c.pts))]) {
      for (const out of [-0.05, t + 0.05]) for (let i = 1; i < pts.length; i++) for (const q of [pts[i - 1], pts[i]]) {
        const p = wall.at(q.x);
        ends.push(p.x + p.nx * out, p.y + p.ny * out, wallPanel.h - q.y);
      }
    }
    const lines = new THREE.BufferGeometry();
    lines.setAttribute("position", new THREE.Float32BufferAttribute(ends, 3));
    all.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: EDGE })));
  }
  return all;
}

/** The curved box's wall: short blocks set side by side round the box, in up to three bands: the tabs down into the
 *  bottom, the wall itself, the tabs up into the lid. Faces between two blocks are left out, so no lines show there. */
function bentWall(wall: CurvedResult["wall"], t: number, lid: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const quad = (...c: number[][]) => { for (const i of [0, 1, 2, 0, 2, 3]) pos.push(...c[i]); };
  const { spans } = wall, up = t + wall.body;
  type Span = (typeof spans)[number];
  const bands: { lo: number; hi: number; has: (s: Span) => boolean }[] = [
    { lo: 0, hi: t, has: (s) => s.tab }, { lo: t, hi: up, has: () => true }, { lo: up, hi: up + t, has: (s) => lid && s.tab },
  ];
  spans.forEach((s, k) => {
    const n = s.bend ? 24 : 1, before = spans[(k + spans.length - 1) % spans.length], after = spans[(k + 1) % spans.length];
    for (let i = 0; i < n; i++) {
      const a = wall.at(s.x0 + ((s.x1 - s.x0) * i) / n), b = wall.at(s.x0 + ((s.x1 - s.x0) * (i + 1)) / n);
      const at = (p: typeof a, out: number, z: number) => [p.x + p.nx * out, p.y + p.ny * out, z];
      bands.forEach(({ lo, hi, has }, j) => {
        if (!has(s)) return;
        quad(at(a, 0, lo), at(a, 0, hi), at(b, 0, hi), at(b, 0, lo));
        quad(at(a, t, lo), at(b, t, lo), at(b, t, hi), at(a, t, hi));
        if (!bands[j + 1]?.has(s)) quad(at(a, 0, hi), at(a, t, hi), at(b, t, hi), at(b, 0, hi));
        if (!bands[j - 1]?.has(s)) quad(at(a, 0, lo), at(b, 0, lo), at(b, t, lo), at(a, t, lo));
        if (i === 0 && !has(before)) quad(at(a, 0, lo), at(a, t, lo), at(a, t, hi), at(a, 0, hi));
        if (i === n - 1 && !has(after)) quad(at(b, 0, lo), at(b, 0, hi), at(b, t, hi), at(b, t, lo));
      });
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

const clear = (g: THREE.Object3D) => g.traverse((o) => {
  if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
});

export default function Box3D({ model, thickness, lid }: { model: BoxModel; thickness: number; lid: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<{ show: (m: BoxModel, t: number, lid: boolean) => void; backdrop: () => void } | null>(null);
  const [failed, setFailed] = useState(false);
  const themeSeq = useThemeSeq();

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { setFailed(true); return; }
    renderer.setPixelRatio(pixelRatio());
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 1, 10000);
    camera.up.set(0, 0, 1);
    camera.position.set(-0.55, -1, 0.8); // from the front, a little from the left and above
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8c8175, 2));
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(-0.4, -1, 1.6);
    scene.add(sun);
    const controls = new OrbitControls(camera, renderer.domElement);
    let shown: THREE.Group | null = null, size = 0;
    const draw = () => renderer.render(scene, camera);
    controls.addEventListener("change", draw);
    const resize = () => {
      const w = Math.max(el.clientWidth, 1), h = Math.max(el.clientHeight, 1);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      draw();
    };
    view.current = {
      backdrop: () => { scene.background = new THREE.Color(cssHex(themeColor("canvas-bg"))); draw(); },
      show: (m, t, withLid) => {
        if (shown) { scene.remove(shown); clear(shown); }
        shown = parts(m, t, withLid);
        const { w, d, h } = sizeOf(m), now = Math.hypot(w, d, h);
        shown.position.set(-w / 2, -d / 2, -h / 2);
        scene.add(shown);
        // the same view as before, at the new box's size
        if (Math.abs(now - size) > 1e-6) camera.position.multiplyScalar(size ? now / size : (now * 1.9) / camera.position.length());
        size = now;
        controls.minDistance = now * 0.6;
        controls.maxDistance = now * 6;
        controls.update();
        draw();
      },
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    return () => {
      view.current = null;
      ro.disconnect();
      controls.dispose();
      if (shown) clear(shown);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);
  useEffect(() => view.current?.backdrop(), [themeSeq]);
  useEffect(() => view.current?.show(model, thickness, lid), [model, thickness, lid]);

  return <div ref={host} className="box-3d" title={failed ? undefined : tr("Drag to turn the box, scroll to zoom")}>{failed && <p className="muted-text">{tr("The 3D view doesn't work on this computer.")}</p>}</div>;
}
