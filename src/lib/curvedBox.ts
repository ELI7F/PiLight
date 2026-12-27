// Curved box: one wall bent round the corners with rows of relief cuts, finger-jointed to the bottom (and lid).
// The curved box, its settings and its three cut shapes come from LaserDog by VileDog Labs
// (https://github.com/VileDog/LaserDog, MIT or Apache-2.0).
//
// The bottom reaches the wall's inside face; between the wall's tabs its own tabs go through to the outside face.
// The wall is as long as its middle layer once bent: the outside stretches there and the inside is squeezed.
import { t as tr } from "./i18n";
import { circlePath, fingerCount, type Panel } from "./boxMaker";
import type { Path, Pt } from "./types";

export type CutShape = "line" | "rectangle" | "arc";

export interface CurvedParams {
  width: number;
  depth: number;
  height: number;
  /** true: sizes are inside dimensions; false: outside */
  inside: boolean;
  thickness: number;
  finger: number;
  kerf: number;
  spacing: number;
  /** outside radius of the large corners, mm */
  radius: number;
  /** how many corners get the large radius; the others are as tight as is sensible */
  bends: 1 | 2 | 4;
  /** between the columns of relief cuts, mm */
  cutPitch: number;
  /** material left between two cuts of a column, mm */
  cutGap: number;
  /** cuts in a column */
  cutRows: number;
  cutShape: CutShape;
  /** width of the Rectangle cuts, mm */
  cutWidth: number;
  closedTop: boolean;
  lidHole: number;
}

export const DEFAULT_CURVED: CurvedParams = {
  width: 120, depth: 80, height: 60, inside: false, thickness: 3, finger: 10, kerf: 0.15, spacing: 6,
  radius: 20, bends: 4, cutPitch: 2, cutGap: 3, cutRows: 3, cutShape: "line", cutWidth: 0.6, closedTop: false, lidHole: 0,
};

/** A piece of the way round, along the wall's inside face; `s0` to `s1` is its part of the flat wall. */
type Piece = { s0: number; s1: number } & (
  | { kind: "line"; x: number; y: number; dx: number; dy: number }
  | { kind: "arc"; cx: number; cy: number; r: number; a0: number }
);

/** Along the flat wall: a stretch that belongs to the wall (it has tabs there) or to the bottom's tabs. */
export interface WallSpan { x0: number; x1: number; tab: boolean; bend: boolean }

export interface CurvedResult {
  panels: Panel[];
  outer: { w: number; d: number; h: number };
  inner: { w: number; d: number; h: number };
  warnings: string[];
  /** how many relief cuts the wall has */
  cuts: number;
  /** The wall bent into shape, for the 3D view */
  wall: {
    length: number;
    /** height between bottom and lid */
    body: number;
    spans: WallSpan[];
    /** where a point of the flat wall ends up: on the inside face, with the way out (box coordinates, 0..w, 0..d) */
    at: (x: number) => { x: number; y: number; nx: number; ny: number };
  };
}

/** Round the box along the inside of its wall, the back first, with y towards the back. `rs`: inside radii, front left, front right, back right, back left. */
function wayRound(w: number, d: number, rs: number[], t: number): Piece[] {
  const [fl, fr, br, bl] = rs;
  const out: Piece[] = [];
  let s = 0;
  const line = (x: number, y: number, dx: number, dy: number, len: number) => { out.push({ kind: "line", x, y, dx, dy, s0: s, s1: s + len }); s += len; };
  const arc = (cx: number, cy: number, r: number, a0: number) => { const len = (r + t / 2) * Math.PI / 2; out.push({ kind: "arc", cx, cy, r, a0, s0: s, s1: s + len }); s += len; };
  line(w - br, d, -1, 0, w - br - bl); // the back first: the wall's ends meet in the middle of it
  arc(bl, d - bl, bl, Math.PI / 2);
  line(0, d - bl, 0, -1, d - bl - fl);
  arc(fl, fl, fl, Math.PI);
  line(fl, 0, 1, 0, w - fl - fr);
  arc(w - fr, fr, fr, -Math.PI / 2);
  line(w, fr, 0, 1, d - fr - br);
  arc(w - br, d - br, br, 0);
  return out;
}

function pointAt(p: Piece, s: number) {
  const u = Math.min(1, Math.max(0, (s - p.s0) / (p.s1 - p.s0)));
  if (p.kind === "line") return { x: p.x + p.dx * u * (p.s1 - p.s0), y: p.y + p.dy * u * (p.s1 - p.s0), nx: p.dy, ny: -p.dx };
  const a = p.a0 + u * Math.PI / 2, nx = Math.cos(a), ny = Math.sin(a);
  return { x: p.cx + p.r * nx, y: p.cy + p.r * ny, nx, ny };
}

/** The columns of relief cuts across one bend. Every other column is shifted by half a cut, so each strip hangs on to
 *  the next one and the wall stays in one piece; the shifted columns run out through both edges. */
function reliefCuts(x0: number, x1: number, y0: number, y1: number, p: CurvedParams): Path[] {
  const pitch = Math.max(p.cutPitch, 0.5, p.kerf * 2);
  const rows = Math.max(1, Math.min(20, Math.round(p.cutRows)));
  const height = y1 - y0;
  // never more bridge than cut: that wouldn't bend
  const gap = Math.min(Math.max(p.cutGap, 0.5), height / (2 * rows + 1));
  const period = (height - gap) / rows;
  // spread evenly over the bend
  const n = Math.max(1, Math.floor((x1 - x0) / pitch));
  const step = (x1 - x0) / n;
  const bow = Math.min(step * 0.35, period * 0.1);
  const half = Math.min(Math.max(p.cutWidth, 0.1), step * 0.6) / 2;
  const out: Path[] = [];
  for (let j = 0; j < n; j++) {
    const x = x0 + step * (j + 0.5), shifted = j % 2 === 1;
    for (let r = 0; r < rows + (shifted ? 1 : 0); r++) {
      const from = y0 + gap + (r - (shifted ? 0.5 : 0)) * period, to = from + period - gap;
      const a = Math.max(y0, from), b = Math.min(y1, to);
      if (b - a < 0.3) continue;
      if (p.cutShape === "rectangle") {
        const c = [{ x: x - half, y: a }, { x: x - half, y: b }, { x: x + half, y: b }, { x: x + half, y: a }];
        if (from < y0) out.push({ closed: false, pts: c }); // open where it runs out through the edge
        else if (to > y1) out.push({ closed: false, pts: [c[1], c[0], c[3], c[2]] });
        else out.push({ closed: true, pts: c });
      } else if (p.cutShape === "arc") {
        // all bowed the same way, so neighbors stay equally far apart
        const steps = 12;
        out.push({ closed: false, pts: Array.from({ length: steps + 1 }, (_, i) => {
          const y = a + (b - a) * i / steps;
          return { x: x - bow / 2 + bow * Math.sin(Math.PI * (y - from) / (to - from)), y };
        }) });
      } else out.push({ closed: false, pts: [{ x, y: a }, { x, y: b }] });
    }
  }
  return out;
}

export function makeCurvedBox(p: CurvedParams): CurvedResult {
  const t = Math.max(0.1, p.thickness);
  const warnings: string[] = [];
  const lid = p.closedTop ? t : 0;
  const w = Math.max(2, p.inside ? p.width : p.width - 2 * t); // inside sizes
  const d = Math.max(2, p.inside ? p.depth : p.depth - 2 * t);
  const body = Math.max(2, p.inside ? p.height : p.height - t - lid);
  const outer = { w: w + 2 * t, d: d + 2 * t, h: body + t + lid };
  if (Math.min(outer.w, outer.d, outer.h) < 4 * t) warnings.push(tr("The box is very small for this material thickness."));
  if (p.finger < 2 * t) warnings.push(tr("Fingers narrower than twice the thickness are fragile."));

  // every side keeps a straight piece for its fingers
  const most = Math.max(0.5, (Math.min(w, d) - Math.min(4.5 * t, Math.min(w, d) / 2)) / 2);
  const large = Math.min(Math.max(p.radius - t, 0.5), most);
  if (Math.abs(large - (p.radius - t)) > 1e-6) warnings.push(tr("The bend radius was changed to fit the box."));
  const small = Math.min(2 * t, large);
  if (large < 2 * t - 1e-6) warnings.push(tr("A bend this tight can break the material. Test the cuts on a scrap piece first."));
  const big = p.bends === 4 ? [0, 1, 2, 3] : p.bends === 2 ? [0, 2] : [1];
  const pieces = wayRound(w, d, [0, 1, 2, 3].map((i) => (big.includes(i) ? large : small)), t);

  // the bottom (and lid), from the box's outside corner, and what the wall has along the way
  const base: Pt[] = [];
  const push = (q: Pt) => { const l = base.at(-1); if (!l || Math.hypot(l.x - q.x, l.y - q.y) > 1e-7) base.push(q); };
  const round: WallSpan[] = [];
  for (const piece of pieces) {
    const len = piece.s1 - piece.s0;
    if (piece.kind === "line") {
      const n = fingerCount(len, p.finger, t);
      for (let k = 0; k < n; k++) {
        const x0 = piece.s0 + (len * k) / n, x1 = piece.s0 + (len * (k + 1)) / n, tab = k % 2 === 0;
        for (const s of [x0, x1]) { const q = pointAt(piece, s), off = tab ? 0 : t; push({ x: q.x + q.nx * off + t, y: q.y + q.ny * off + t }); }
        round.push({ x0, x1, tab, bend: false });
      }
    } else {
      const n = Math.max(8, Math.ceil(len / 0.8));
      for (let k = 0; k <= n; k++) { const q = pointAt(piece, piece.s0 + (len * k) / n); push({ x: q.x + t, y: q.y + t }); }
      round.push({ x0: piece.s0, x1: piece.s1, tab: true, bend: true });
    }
  }
  if (Math.hypot(base[0].x - base.at(-1)!.x, base[0].y - base.at(-1)!.y) < 1e-7) base.pop();

  // the flat wall starts and ends in the middle of the back
  const length = pieces.at(-1)!.s1, seam = pieces[0].s1 / 2;
  const spans: WallSpan[] = [];
  for (const s of round) {
    if (s.x0 < seam && s.x1 > seam) spans.push({ ...s, x0: 0, x1: s.x1 - seam }, { ...s, x0: s.x0 - seam + length, x1: length });
    else if (s.x1 <= seam) spans.push({ ...s, x0: s.x0 - seam + length, x1: s.x1 - seam + length });
    else spans.push({ ...s, x0: s.x0 - seam, x1: s.x1 - seam });
  }
  spans.sort((a, b) => a.x0 - b.x0);
  const at = (x: number) => {
    const s = (((x + seam) % length) + length) % length;
    return pointAt(pieces.find((q) => s <= q.s1) ?? pieces.at(-1)!, s);
  };

  const top = lid, bottom = lid + body, wallH = bottom + t;
  const outline: Pt[] = [];
  const add = (q: Pt) => {
    const l = outline.at(-1), k = outline.at(-2);
    if (l && Math.hypot(l.x - q.x, l.y - q.y) < 1e-7) return;
    if (l && k && Math.abs(k.y - l.y) < 1e-9 && Math.abs(l.y - q.y) < 1e-9) outline.pop(); // one straight line, not several
    outline.push(q);
  };
  for (const s of spans) { const y = s.tab ? 0 : top; add({ x: s.x0, y }); add({ x: s.x1, y }); }
  for (const s of [...spans].reverse()) { const y = s.tab ? wallH : bottom; add({ x: s.x1, y }); add({ x: s.x0, y }); }
  const cuts = spans.filter((s) => s.bend).flatMap((s) => reliefCuts(s.x0, s.x1, 0, wallH, p));

  const lidHoles: Path[] = [];
  if (p.closedTop && p.lidHole > 0) {
    if (p.lidHole / 2 > Math.min(w, d) / 2 - t) warnings.push(tr("The lid hole is too big for the lid — choose a smaller diameter."));
    else lidHoles.push(circlePath(outer.w / 2, outer.d / 2, p.lidHole / 2));
  }
  const panels: Panel[] = [{ name: tr("Bottom||box panel"), w: outer.w, h: outer.d, paths: [{ closed: true, pts: base }] }];
  if (p.closedTop) panels.push({ name: tr("Lid"), w: outer.w, h: outer.d, paths: [{ closed: true, pts: base.map((q) => ({ ...q })) }, ...lidHoles] });
  panels.push({ name: tr("Curved wall"), w: length, h: wallH, paths: [{ closed: true, pts: outline }, ...cuts] });
  return { panels, outer, inner: { w, d, h: body }, warnings, cuts: cuts.length, wall: { length, body, spans, at: (x) => { const q = at(x); return { ...q, x: q.x + t, y: q.y + t }; } } };
}
