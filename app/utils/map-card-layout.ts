import { NODE_HEIGHT, NODE_WIDTH, type FlowNode } from './map-flow';

export const CARD_EXTRA = 108;
export const CARD_GAP = 14;

/** Display-only displacement, preserving the original manual coordinates. */
export function expandedCards(nodes: FlowNode[], expanded: ReadonlySet<string>) {
  if (!expanded.size) return nodes;
  const rows = [...nodes].sort((a, b) => a.position.y - b.position.y);
  const placed: FlowNode[] = [];
  for (const node of rows) {
    let y = node.position.y;
    for (const other of placed) {
      if (Math.abs(other.position.x - node.position.x) >= NODE_WIDTH + 8) continue;
      const bottom = other.position.y + NODE_HEIGHT + (expanded.has(other.id) ? CARD_EXTRA : 0);
      if (bottom > y - CARD_GAP) y = bottom + CARD_GAP;
    }
    placed.push({ ...node, position: { x: node.position.x, y } });
  }
  const byId = new Map(placed.map((n) => [n.id, n]));
  return nodes.map((n) => byId.get(n.id) ?? n);
}

interface PointNode {
  id: string;
  data?: { kind: string };
  position: { x: number; y: number };
  width?: number;
  height?: number;
}
interface Connection {
  id: string;
  from: string;
  to: string;
}

type Point = { x: number; y: number };
const normals = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 }
] as const;
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mix = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const xy = (p: Point) => p.x + ' ' + p.y;
function rounded(points: Point[]) {
  let path = 'M' + xy(points[0]!);
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1]!,
      b = points[i]!,
      c = points[i + 1]!;
    const r = Math.min(12, dist(a, b) / 2, dist(b, c) / 2);
    if (r) path += ' L' + xy(mix(b, a, r / dist(a, b))) + ' Q' + xy(b) + ' ' + xy(mix(b, c, r / dist(b, c)));
  }
  return path + ' L' + xy(points[points.length - 1]!);
}

function box(n: PointNode, expanded: ReadonlySet<string>) {
  const w = n.width ?? NODE_WIDTH,
    h = n.height ?? NODE_HEIGHT + (expanded.has(n.id) ? CARD_EXTRA : 0);
  return { id: n.id, x: n.position.x + w / 2, y: n.position.y + h / 2, w, h, frame: !!n.width };
}
type Box = ReturnType<typeof box>;
function port(n: Box, side: number, offset: number) {
  const d = normals[side]!;
  return { x: n.x + (d.x * n.w) / 2 + (d.y ? offset : 0), y: n.y + (d.y * n.h) / 2 + (d.x ? offset : 0) };
}
function advance(p: Point, side: number, length: number) {
  const d = normals[side]!;
  return { x: p.x + d.x * length, y: p.y + d.y * length };
}
// Segment clipping against a padded obstacle, including long straight segments.
function hits(a: Point, b: Point, n: Box, gap: number) {
  let lo = 0,
    hi = 1;
  for (const axis of ['x', 'y'] as const) {
    const radius = (axis === 'x' ? n.w : n.h) / 2 + gap;
    const delta = b[axis] - a[axis],
      center = n[axis] - a[axis];
    if (!delta) {
      if (Math.abs(center) >= radius) return false;
      continue;
    }
    const t = (center - radius) / delta,
      u = (center + radius) / delta;
    lo = Math.max(lo, Math.min(t, u));
    hi = Math.min(hi, Math.max(t, u));
    if (lo >= hi) return false;
  }
  return true;
}
function turn(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}
function interference(a: Point, b: Point, c: Point, d: Point) {
  if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) return 80;
  if (
    a.x === b.x &&
    c.x === d.x &&
    Math.abs(a.x - c.x) < 8 &&
    Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)) < Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y))
  )
    return 180;
  if (
    a.y === b.y &&
    c.y === d.y &&
    Math.abs(a.y - c.y) < 8 &&
    Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)) < Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x))
  )
    return 180;
  return 0;
}

/** Select sides first, then spread ports and evaluate the actual paths in stable order. */
export function cardRoutes(
  nodes: PointNode[],
  lines: Connection[],
  expanded: ReadonlySet<string>,
  previous = new Map<string, string>(),
  preview = false,
  shapes?: ReadonlyMap<string, string>
) {
  const packages = new Set(nodes.filter(n => n.data && shapes?.get(n.data.kind) === 'package').map(n => n.id));
  const boxes = nodes.map((n) => box(n, expanded));
  const index = new Map(boxes.map((n) => [n.id, n]));
  const used: [Point, Point][] = [];
  const sides = new Map<string, { key: string; order: number; size: number }[]>();
  const offsets = new Map<string, number>();
  const key = (id: string, side: number, line: string) => JSON.stringify([id, side, line]);
  function choose(line: Connection, fan: boolean) {
    const a = index.get(line.from)!,
      b = index.get(line.to)!;
    // A membership edge travels inside its own frame. Use the nearest
    // unobstructed boundary instead of treating the parent as an obstacle.
    const frame = a.frame ? a : b.frame ? b : undefined;
    const child = frame === a ? b : a;
    if (frame && Math.abs(child.x-frame.x) + child.w/2 <= frame.w/2 &&
        Math.abs(child.y-frame.y) + child.h/2 <= frame.h/2) {
      const options = [0, 1, 2, 3].map(side => {
        const inner = port(child, side, offsets.get(key(child.id, side, line.id)) ?? 0);
        const outer = port(frame, side, side < 2 ? inner.y-frame.y : inner.x-frame.x);
        const points = frame === a ? [outer,inner] : [inner,outer];
        const blocked = boxes.some(n => n !== child && !n.frame && hits(inner, outer, n, 4));
        const score = dist(inner,outer) + (blocked ? 1e6 : 0) + (side === 3 ? 24 : 0);
        return { i:side, j:side, points, blocked, score, path:'M'+xy(points[0]!)+' L'+xy(points[1]!) };
      });
      return options.sort((x,y) => x.score-y.score)[0]!;
    }
    const obstacles = preview ? [] : boxes.filter(
      (n) =>
        n !== a &&
        n !== b &&
        !(n.frame && [a, b].some((p) => Math.abs(p.x - n.x) <= n.w / 2 && Math.abs(p.y - n.y) <= n.h / 2))
    );
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const horizontal = dx >= 0 ? 0 : 1,
      vertical = dy >= 0 ? 2 : 3;
    const gapX = Math.abs(dx) - (a.w + b.w) / 2,
      gapY = Math.abs(dy) - (a.h + b.h) / 2;
    const candidates: { score: number; points: Point[]; path: string; i: number; j: number; blocked: boolean }[] = [];
    const get = (n: Box, i: number) => port(n, i, offsets.get(key(n.id, i, line.id)) ?? 0);
    function consider(i: number, j: number, points: Point[], path: string, penalty: number) {
      let score = penalty + (previous.get(line.id) === i + ':' + j ? -24 : 0);
      let blocked = false;
      for (let k = 1; k < points.length; k++) {
        const p = points[k - 1]!,
          q = points[k]!;
        score += dist(p, q);
        if (hits(p, q, a, -0.1) || hits(p, q, b, -0.1)) return;
        if (!blocked && obstacles.some((n) => hits(p, q, n, 7))) blocked = true;
        if (!preview && lines.length <= 48) for (const [u, v] of used) score += interference(p, q, u, v);
      }
      candidates.push({ score: score + (blocked ? 1e6 : 0), points, path, i, j, blocked });
    }
    function curve(i: number, j: number, penalty: number) {
      const p = get(a, i),
        q = get(b, j);
      const length = (s: number) => Math.abs(s < 2 ? q.x - p.x : q.y - p.y) * (i < 2 === j < 2 ? 0.5 : 0.65);
      const u = advance(p, i, length(i)),
        v = advance(q, j, length(j));
      const points = [p];
      const steps = preview ? 2 : 10;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        points.push(mix(mix(mix(p, u, t), mix(u, v, t), t), mix(mix(u, v, t), mix(v, q, t), t), t));
      }
      consider(i, j, points, 'M' + xy(p) + ' C' + xy(u) + ' ' + xy(v) + ' ' + xy(q), penalty);
    }
    if (gapX > 0) curve(horizontal, horizontal ^ 1, gapX < 28 && gapY > 0 ? 300 : 0);
    if (gapY > 0) curve(vertical, vertical ^ 1, gapY < 28 && gapX > 0 ? 300 : 0);
    if (Math.abs(dx) > a.w / 2 + 6 && Math.abs(dy) > b.h / 2 + 6) curve(horizontal, vertical ^ 1, dy > 0 ? 24 : 0);
    if (Math.abs(dy) > a.h / 2 + 6 && Math.abs(dx) > b.w / 2 + 6) curve(vertical, horizontal ^ 1, dy > 0 ? 0 : 24);

    if (!preview && !candidates.some((c) => !c.blocked && (lines.length > 48 || c.score < dist(a, b) + 40))) {
      for (const i of [horizontal, vertical]) {
        const p = get(a, i),
          q = get(b, i ^ 1);
        const axis = i < 2 ? 'x' : 'y';
        const sign = normals[i]![axis];
        const low = sign * p[axis] + 10,
          high = sign * q[axis] - 10;
        if (low >= high) continue;
        for (const track of [low, high, (low + high) / 2]) {
          const points = [p, { ...p, [axis]: track * sign }, { ...q, [axis]: track * sign }, q];
          consider(i, i ^ 1, points, rounded(points), 18);
        }
      }
      // Route between staggered rows through a clear vertical or horizontal aisle.
      for (const i of [horizontal, vertical]) {
        if ((i < 2 ? gapX : gapY) < 48) continue;
        const p = get(a, i),
          q = get(b, i ^ 1);
        const s = advance(p, i, 20),
          t = advance(q, i ^ 1, 20);
        const axis = i < 2 ? 'y' : 'x';
        const tracks = new Set([p[axis], q[axis], (p[axis] + q[axis]) / 2]);
        for (const n of obstacles) {
          const r = (i < 2 ? n.h : n.w) / 2 + 12;
          tracks.add(n[axis] - r);
          tracks.add(n[axis] + r);
        }
        const sortedTracks = [...tracks].sort((x, y) => x - y);
        for (let k = 1; k < sortedTracks.length; k++) {
          const low = sortedTracks[k - 1]!,
            high = sortedTracks[k]!;
          if (high - low < 12) tracks.add((low + high) / 2);
        }
        for (const lane of [...tracks].sort((x, y) => Math.abs(x - p[axis]) - Math.abs(y - p[axis])).slice(0, 20)) {
          const points = [p, s, { ...s, [axis]: lane }, { ...t, [axis]: lane }, t, q].filter(
            (point, k, array) => !k || dist(point, array[k - 1]!) > 0
          );
          consider(i, i ^ 1, points, rounded(points), 40);
        }
      }
      // Parallel tracks beside the closest obstacles and outside the pair.
      for (const i of [3, 2, 0, 1]) {
        const p = get(a, i),
          q = get(b, i),
          axis = i < 2 ? 'x' : 'y';
        const sign = normals[i]![axis];
        const start = Math.max(sign * p[axis], sign * q[axis]) + 18;
        const tracks = new Set([start, start + 12]);
        for (const n of obstacles) {
          const track = sign * n[axis] + (i < 2 ? n.w : n.h) / 2 + 18;
          if (track > start) tracks.add(track);
        }
        const sorted = [...tracks].sort((x, y) => x - y);
        for (const track of [...sorted.slice(0, 6), sorted[sorted.length - 1]!]) {
          if (Math.abs(i < 2 ? p.y - q.y : p.x - q.x) < 12) continue;
          const points = [p, { ...p, [axis]: track * sign }, { ...q, [axis]: track * sign }, q];
          consider(i, i, points, rounded(points), 26);
        }
      }
    }
    const best =
      candidates
        .sort((u, v) => u.score - v.score)
        .find(
          (c) => !fan || (!c.blocked && offsets.has(key(a.id, c.i, line.id)) && offsets.has(key(b.id, c.j, line.id)))
        ) ?? candidates[0];
    if (best) return best;
    const p = get(a, 0),
      q = get(b, 1);
    return { i: 0, j: 1, points: [p, q], blocked: true, path: 'M' + xy(p) + ' L' + xy(q) };
  }
  const valid = lines.filter((line) => index.has(line.from) && index.has(line.to));
  const span = (line: Connection) => dist(index.get(line.from)!, index.get(line.to)!);
  valid.sort((a, b) => span(a) - span(b));
  for (const line of valid) {
    const { i, j, points } = choose(line, false);
    for (let k = 1; k < points.length; k++) used.push([points[k - 1]!, points[k]!]);
    for (const [id, s, other] of [
      [line.from, i, line.to],
      [line.to, j, line.from]
    ] as const) {
      const n = index.get(id)!,
        peer = index.get(other)!;
      const group = JSON.stringify([id, s]);
      const list = sides.get(group) ?? [];
      // Outside bypasses must exit beyond the shorter links on the same side.
      const order = s < 2 ? peer.y : peer.x;
      const center = s < 2 ? n.y : n.x;
      const near = id === line.from ? points[1]! : points[points.length - 2]!;
      // Sort by departure angle. A long straight run may pass below a
      // short upward curve even when its destination is higher.
      const departure = s < 2 ? near.y : near.x;
      list.push({
        key: key(id, s, line.id),
        order: i === j ? center - Math.sign(order - center) * 1e6 : departure,
        size: s < 2 ? n.h : n.w
      });
      sides.set(group, list);
    }
  }
  for (const list of sides.values()) {
    list.sort((a, b) => a.order - b.order);
    list.forEach((v, k) => offsets.set(v.key, (v.size - 28) * ((k + 1) / (list.length + 1) - 0.5)));
  }
  used.length = 0;
  const routes = new Map<string, ReturnType<typeof finish>>();
  function finish(line: Connection) {
    const { i, j, points, path, blocked } = choose(line, true);
    previous.set(line.id, i + ':' + j);
    const p = points[0]!,
      q = points[points.length - 1]!;
    for (let k = 1; k < points.length; k++) used.push([points[k - 1]!, points[k]!]);
    const mid = points.length === 2 ? mix(p,q,0.5) :
      points.length === 4 ? mix(points[1]!, points[2]!, 0.5) : points[Math.floor(points.length / 2)]!;
    // The top of a package drops from the tab to the lid (MAP_SHAPES.package).
    function lid(id: string, side: number, point: Point) {
      if (side !== 3 || !packages.has(id)) return point;
      const x = (point.x - index.get(id)!.x) / NODE_WIDTH + 0.5;
      return { x: point.x, y: point.y + NODE_HEIGHT * Math.min(1, Math.max(0, (x - 0.39) / 0.06)) / 6 };
    }
    const start = lid(line.from,i,p), end = lid(line.to,j,q);
    const connected = (start === p ? path : 'M'+xy(start)+' L'+path.slice(1)) + (end === q ? '' : ' L'+xy(end));
    return { x1: start.x, y1: start.y, x2: end.x, y2: end.y, x: mid.x, y: mid.y, path: connected, blocked };
  }
  for (const line of valid) routes.set(line.id, finish(line));
  return (line: Connection, _ports?: unknown) => routes.get(line.id)!;
}

/** Last resort on drop. Accept a small move only if it clears the blocked link
 * without obstructing another link or changing any other saved position. */
export function freeMapPassage(
  nodes: FlowNode[],
  lines: Connection[],
  fixed: ReadonlySet<string>,
  frames: PointNode[],
  allowed: (next: FlowNode[]) => boolean
) {
  const empty = new Set<string>();
  const local = lines.filter((l) => fixed.has(l.from) || fixed.has(l.to));
  if (!local.length) return nodes;
  const all = [...nodes, ...frames];
  const route = cardRoutes(all, local, empty);
  const blocked = local.find((l) => route(l)?.blocked);
  if (!blocked) return nodes;
  const target = fixed.has(blocked.from) ? blocked.to : blocked.from;
  const node = nodes.find((n) => n.id === target);
  if (!node || fixed.has(target)) return nodes;
  const original = cardRoutes(all, lines, empty);
  for (const step of [16, 32, 48]) {
    for (let side = 0; side < 4; side++) {
      const position = advance(node.position, side, step);
      if (
        nodes.some(
          (n) =>
            n !== node &&
            Math.abs(n.position.x - position.x) < NODE_WIDTH + CARD_GAP &&
            Math.abs(n.position.y - position.y) < NODE_HEIGHT + CARD_GAP
        )
      )
        continue;
      const next = nodes.map((n) => (n === node ? { ...n, position } : n));
      if (!allowed(next)) continue;
      const candidate = cardRoutes([...next, ...frames], lines, empty);
      if (!candidate(blocked)?.blocked && !lines.some((l) => candidate(l)?.blocked && !original(l)?.blocked))
        return next;
    }
  }
  return nodes;
}
