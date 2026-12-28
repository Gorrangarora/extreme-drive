/**
 * Centripetal Catmull-Rom Spline road generator with curvature-based banking
 * (superelevation), C1-smooth vertical grading, and cross-section shoulder geometry.
 */

export interface SplineNode {
  x: number;
  y: number;
  z: number;
}

export interface SampledRoadFrame {
  x: number;
  y: number;
  z: number;
  /** Unit horizontal tangent along road travel direction */
  tx: number;
  tz: number;
  /** Unit horizontal right vector (-tz, tx) */
  rx: number;
  rz: number;
  /** Signed horizontal curvature (rad/m); positive = curving left */
  curvature: number;
  /** Computed superelevation bank angle (radians); >0 tilts outer edge up */
  bankAngle: number;
  /** Cumulative arc length in meters */
  distance: number;
}

function dist3Sq(a: SplineNode, b: SplineNode): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return dx * dx + dy * dy + dz * dz;
}

/**
 * Evaluate a single point on a Centripetal Catmull-Rom curve (alpha = 0.5)
 * across control points p0 -> p1 -> p2 -> p3 at normalized parameter u in [0, 1].
 * Centripetal parameterization prevents cusps and self-loops on tight hairpins.
 */
export function evaluateCentripetalCatmullRom(
  p0: SplineNode,
  p1: SplineNode,
  p2: SplineNode,
  p3: SplineNode,
  u: number
): SplineNode {
  const alpha = 0.25; // half of 0.5 because input is squared distance
  const d01 = Math.max(1e-4, Math.pow(dist3Sq(p0, p1), alpha));
  const d12 = Math.max(1e-4, Math.pow(dist3Sq(p1, p2), alpha));
  const d23 = Math.max(1e-4, Math.pow(dist3Sq(p2, p3), alpha));

  const t0 = 0;
  const t1 = t0 + d01;
  const t2 = t1 + d12;
  const t3 = t2 + d23;
  const t = t1 + u * (t2 - t1);

  const lerpNode = (a: SplineNode, b: SplineNode, ta: number, tb: number): SplineNode => {
    const denom = tb - ta;
    if (Math.abs(denom) < 1e-6) return a;
    const w = (t - ta) / denom;
    return {
      x: a.x + (b.x - a.x) * w,
      y: a.y + (b.y - a.y) * w,
      z: a.z + (b.z - a.z) * w,
    };
  };

  const A1 = lerpNode(p0, p1, t0, t1);
  const A2 = lerpNode(p1, p2, t1, t2);
  const A3 = lerpNode(p2, p3, t2, t3);

  const B1 = lerpNode(A1, A2, t0, t2);
  const B2 = lerpNode(A2, A3, t1, t3);

  return lerpNode(B1, B2, t1, t2);
}

/**
 * Generates dense C1-smooth Centripetal Catmull-Rom road polyline nodes.
 * Preserves endpoints cleanly and rounds corners smoothly without cusps.
 */
export function buildCentripetalSplinePoints(
  pts: SplineNode[],
  subPerSeg = 4,
  closed = false
): SplineNode[] {
  if (pts.length < 3) return pts;
  const out: SplineNode[] = [];
  const n = pts.length;
  const segCount = closed ? n : n - 1;

  for (let i = 0; i < segCount; i++) {
    const p0 = closed
      ? pts[(i - 1 + n) % n]
      : i === 0
      ? { x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y, z: 2 * pts[0].z - pts[1].z }
      : pts[i - 1];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = closed
      ? pts[(i + 2) % n]
      : i + 2 >= n
      ? {
          x: 2 * pts[n - 1].x - pts[n - 2].x,
          y: 2 * pts[n - 1].y - pts[n - 2].y,
          z: 2 * pts[n - 1].z - pts[n - 2].z,
        }
      : pts[i + 2];

    for (let s = 0; s < subPerSeg; s++) {
      const pt = evaluateCentripetalCatmullRom(p0, p1, p2, p3, s / subPerSeg);
      out.push({
        x: Math.round(pt.x * 10) / 10,
        y: Math.round(pt.y * 100) / 100,
        z: Math.round(pt.z * 10) / 10,
      });
    }
  }
  if (!closed) {
    out.push(pts[n - 1]);
  }
  return out;
}

/**
 * Subdivides a road polyline at `stepDist` meters and computes smooth tangents,
 * curvature, and physical superelevation bank angles for road surfaces & guardrails.
 */
export function sampleRoadFrames(
  srcPts: SplineNode[],
  closed: boolean,
  stepDist: number,
  maxBankRad: number
): SampledRoadFrame[] {
  const srcCount = srcPts.length;
  if (srcCount < 2) return [];

  const densePts: SplineNode[] = [];
  const edgeLimit = closed ? srcCount : srcCount - 1;
  for (let i = 0; i < edgeLimit; i++) {
    const a = srcPts[i];
    const b = srcPts[(i + 1) % srcCount];
    const edgeLen = Math.hypot(b.x - a.x, b.z - a.z);
    const subSteps = Math.max(1, Math.ceil(edgeLen / stepDist));
    for (let s = 0; s < subSteps; s++) {
      const t = s / subSteps;
      densePts.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  if (!closed) densePts.push(srcPts[srcCount - 1]);

  const n = densePts.length;
  const frames: SampledRoadFrame[] = [];
  let accumDist = 0;

  for (let i = 0; i < n; i++) {
    const p = densePts[i];
    const prev = closed ? densePts[(i - 1 + n) % n] : densePts[Math.max(0, i - 1)];
    const next = closed ? densePts[(i + 1) % n] : densePts[Math.min(n - 1, i + 1)];

    if (i > 0) {
      accumDist += Math.hypot(p.x - densePts[i - 1].x, p.z - densePts[i - 1].z);
    }

    const v1x = p.x - prev.x;
    const v1z = p.z - prev.z;
    const v2x = next.x - p.x;
    const v2z = next.z - p.z;
    const l1 = Math.hypot(v1x, v1z);
    const l2 = Math.hypot(v2x, v2z);

    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;

    // Cross product of unit consecutive chords estimates signed curvature (rad / meter)
    let curvature = 0;
    if (l1 > 0.25 && l2 > 0.25 && maxBankRad > 0) {
      const cross = (v1x / l1) * (v2z / l2) - (v1z / l1) * (v2x / l2);
      curvature = cross / ((l1 + l2) * 0.5);
    }

    // Fade banking smoothly near non-closed endpoints so junctions stay completely flat
    const endFade = closed
      ? 1
      : Math.min(1, accumDist / 35) * Math.min(1, (n - 1 - i) * (stepDist / 35));
    const rawBank = Math.max(-maxBankRad, Math.min(maxBankRad, curvature * 6.5)) * endFade;

    frames.push({
      x: p.x,
      y: p.y,
      z: p.z,
      tx,
      tz,
      rx: -tz,
      rz: tx,
      curvature,
      bankAngle: rawBank,
      distance: accumDist,
    });
  }

  // Two-pass box filter on curvature & bankAngle so banking rolls in/out gracefully
  if (maxBankRad > 0 && frames.length >= 3) {
    const smoothed = frames.map((f, idx) => {
      const p = frames[closed ? (idx - 1 + frames.length) % frames.length : Math.max(0, idx - 1)];
      const q = frames[closed ? (idx + 1) % frames.length : Math.min(frames.length - 1, idx + 1)];
      return (p.bankAngle + f.bankAngle * 2 + q.bankAngle) * 0.25;
    });
    for (let i = 0; i < frames.length; i++) {
      frames[i].bankAngle = smoothed[i];
    }
  }

  return frames;
}
