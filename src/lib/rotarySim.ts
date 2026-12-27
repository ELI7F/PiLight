// Geometry for showing a rotary job on a turning cylinder in the 3D view.
//
// "s" is distance along the object's surface (mm) — the same quantity as the
// design's Y on a rotary job. The cylinder's axis runs along the bed's X; the
// laser sits over its top. When the surface position under the laser is s,
// the cylinder has turned by φ = s / r.
import { rotarySteps } from "./rotarySteps";
import type { Machine } from "./types";

export const rotaryOn = (m: Machine | null): boolean => !!m && m.motion === "gantry" && !!m.rotary?.enabled;

/** Machine units (Y mm or A degrees) per mm along the surface — same formula as the Rust core. */
export function unitsPerSurfaceMm(m: Machine): number {
  const r = m.rotary;
  const surf = Math.PI * (r.kind === "roller" ? r.rollerDiameter : r.objectDiameter);
  const perTurn = r.axis === "y" ? rotarySteps(r) / Math.max(r.yStepsPerMm, 1e-9) : 360;
  return perTurn / Math.max(surf, 1e-9);
}

/**
 * Surface position from the machine: on the Y port, the design-space Y the
 * controller reports (already origin-corrected); on an A axis, the A value.
 */
export function surfaceFrom(m: Machine, designY: number, a: number, y0 = 0): number {
  // inverse of the G-code mapping (y' = y0 + sign·k·(s − y0), or A = sign·k·(s − y0))
  const k = unitsPerSurfaceMm(m);
  const sign = m.rotary.reverse ? -1 : 1;
  return m.rotary.axis === "a" ? y0 + (sign * a) / k : y0 + (sign * (designY - y0)) / k;
}

export const circumference = (m: Machine) => Math.PI * m.rotary.objectDiameter;

/**
 * Cylinder rotation about its axis (radians, three.js rotation.x) for surface position s. Negative: the top of
 * the cylinder turns away from the front, so lines already burned move to the back and later ones are burned
 * nearer the front, as on the flat bed (design top = back). The other way round mirrored the text (2026-12-04).
 */
export const angleFor = (m: Machine, s: number) => -s / (m.rotary.objectDiameter / 2);

/** Test rotation on the Virtual Laser (the user, 2026-12-27). Its G-code laser can't play it: a galvo's rotary turns by
 *  motor steps, and a gantry's whole turn is often further than the bed, which it refuses. So its window shows the turn. */
export interface SimTurn {
  /** when it began (Date.now, the same in both windows) */
  from: number;
  /** how far the object's surface goes before it comes back, mm (as `s` above) */
  surface: number;
  /** each way, s */
  seconds: number;
}

/** The turn Test rotation makes: the object once round; on a galvo, the chuck or the roller once round. A roller turns
 *  the way a job does, a chuck starts the other way (galvo_rotary.rs). */
export function testTurn(m: Machine, from: number): SimTurn {
  const r = m.rotary;
  if (m.motion !== "galvo") return { from, surface: circumference(m), seconds: 3 };
  return { from, surface: r.kind === "roller" ? Math.PI * r.rollerDiameter : -circumference(m), seconds: 2.5 };
}

/** How far round the surface is at `now`: out and back, easing in and out; 0 before and after. */
export function turnAt(turn: SimTurn | null | undefined, now: number): number {
  if (!turn) return 0;
  const t = (now - turn.from) / 1000 / turn.seconds;
  if (!(t > 0 && t < 2)) return 0;
  const way = t < 1 ? t : 2 - t;
  return turn.surface * way * way * (3 - 2 * way);
}

/**
 * Where surface position s lands on the cylinder's texture, as a fraction
 * 0..1 around it. three.js' CylinderGeometry (axis laid along X) puts u = 0.75
 * at the top before any rotation, u growing towards the front; turning by −φ (angleFor) brings
 * u = 0.75 + φ/2π to the top.
 */
export function aroundFraction(m: Machine, s: number): number {
  const f = 0.75 + s / circumference(m);
  return f - Math.floor(f);
}
