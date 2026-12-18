import { CARD_EXTRA, CARD_GAP as ITEM_GAP, cardRoutes } from './map-card-layout';
import { NODE_HEIGHT, NODE_WIDTH, type FlowCapability, type FlowNode, type FlowRelation } from './map-flow';
import { MAP_SHAPES } from './map-shapes';
import type { MapStandard } from '../../server/lib/map-core';

export interface VisibleLine<T> {
  id: string;
  from: string;
  to: string;
  twoWay: boolean;
  members: T[];
  count: number;
  level?: number;
}

export function simpleMapLines<T extends { from: string; to: string }>(
  edges: T[], twoWay: (edge: T) => boolean, size: (edge: T) => number, levelOf?: (edge: T) => number
): VisibleLine<T>[] {
  const lines = new Map<string, VisibleLine<T>>();
  for (const edge of edges) {
    if (edge.from === edge.to) continue;
    const id = JSON.stringify([edge.from, edge.to].sort());
    const line = lines.get(id) ?? { id, from: edge.from, to: edge.to, twoWay: false, members: [], count: 0 };
    line.twoWay ||= line.from !== edge.from || twoWay(edge);
    line.members.push(edge);
    line.count += size(edge);
    if (levelOf) line.level = Math.min(line.level ?? Infinity, levelOf(edge));
    lines.set(id, line);
  }
  return [...lines.values()];
}

export function relationLevel(edge: FlowRelation, depths: ReadonlyMap<string, number>) {
  return Math.max(depths.get(edge.from) ?? 1, depths.get(edge.to) ?? 1);
}

export function filterMapRelations<T extends { members: FlowRelation[] }>(edges: T[], visible: (edge: FlowRelation) => boolean) {
  return edges.flatMap((edge) => {
    const members = edge.members.filter(visible);
    return members.length ? [{ ...edge, members }] : [];
  });
}

export function mapLinkAppearance(level: number | undefined, isFrame: boolean) {
  if (level === undefined) return { width: isFrame ? GROUP_LINK_WIDTH : 1, opacity: isFrame ? 1 : 0.65 };
  return {
    width: 1 + 2 * 0.54 ** (level - 1),
    opacity: 0.65 + 0.35 * 0.59 ** (level - 1)
  };
}

const FRAME_PADDING = 12;
const FRAME_HEADER = 16;

export function seedGroupedMapLayout(nodes: readonly FlowNode[], hierarchy: readonly FlowCapability[]) {
  const parents = new Map(hierarchy.map((node) => [node.id, node.parent]));
  const sizes = new Map<string | undefined, number>();
  const indexes = new Map<string | undefined, number>();
  for (const node of nodes) {
    const parent = parents.get(node.id);
    sizes.set(parent, (sizes.get(parent) ?? 0) + 1);
  }
  return nodes.map((node) => {
    const parent = parents.get(node.id);
    const index = indexes.get(parent) ?? 0;
    indexes.set(parent, index + 1);
    const columns = Math.ceil(Math.sqrt((sizes.get(parent) ?? 1) * 0.75));
    return { ...node, position: {
      x: (index % columns) * (NODE_WIDTH + ITEM_GAP),
      y: Math.floor(index / columns) * (NODE_HEIGHT + ITEM_GAP)
    } };
  });
}

interface Displacement {
  fixed: ReadonlySet<string>;
  expanded?: ReadonlySet<string>;
}

export function spaceMapGroups(all: FlowCapability[], visible: FlowNode[], external: ReadonlySet<string>,
  links: readonly { from: string; to: string }[] = [], balanceOverview = true, compactGaps = { x: 32, y: 20 },
  displacement?: Displacement) {
  const parents = new Map(all.map((node) => [node.id, node.parent]));
  type Block = { nodes: FlowNode[]; left: number; right: number; top: number; bottom: number };
  type Branch = { blocks: Block[]; children: Map<string, Branch> };
  const root: Branch = { blocks: [], children: new Map() };
  if (!displacement && !visible.some((node) => !external.has(node.id) && parents.get(node.id))) return visible;
  for (const node of visible) {
    const path: string[] = [];
    const seen = new Set([node.id]);
    for (let id = external.has(node.id) ? undefined : parents.get(node.id); id && !seen.has(id); id = parents.get(id)) {
      seen.add(id);
      path.unshift(id);
    }
    let branch: Branch = root;
    for (const id of path) {
      const child = branch.children.get(id) ?? { blocks: [], children: new Map<string, Branch>() };
      branch.children.set(id, child);
      branch = child;
    }
    const { x, y } = node.position;
    const extra = displacement?.expanded?.has(node.id) ? CARD_EXTRA : 0;
    branch.blocks.push({ nodes: [node], left: x, right: x + NODE_WIDTH, top: y, bottom: y + NODE_HEIGHT + extra });
  }
  function move(block: Block, dx: number, dy: number): Block {
    return {
      left: block.left + dx, right: block.right + dx, top: block.top + dy, bottom: block.bottom + dy,
      nodes: block.nodes.map((node) => ({
        ...node, position: { x: node.position.x + dx, y: node.position.y + dy }
      }))
    };
  }
  function compact(blocks: Block[], axis: 'x' | 'y', maxGap: number) {
    const [start, end] = axis === 'x' ? ['left', 'right'] as const : ['top', 'bottom'] as const;
    let previousEnd = -Infinity;
    let removed = 0;
    return blocks.sort((a, b) => a[start] - b[start]).map((block) => {
      if (Number.isFinite(previousEnd)) removed += Math.max(0, block[start] - previousEnd - maxGap);
      previousEnd = Math.max(previousEnd, block[end]);
      return axis === 'x' ? move(block, -removed, 0) : move(block, 0, -removed);
    });
  }
  function clearance(block: Block, neighbors: Block[], axis: 'x' | 'y') {
    const [start, end, crossStart, crossEnd] = axis === 'x'
      ? ['left', 'right', 'top', 'bottom'] as const
      : ['top', 'bottom', 'left', 'right'] as const;
    let offset = 0;
    for (const other of [...neighbors].sort((a, b) => a[start] - b[start])) {
      if (block[crossStart] >= other[crossEnd] + ITEM_GAP || block[crossEnd] <= other[crossStart] - ITEM_GAP) continue;
      if (block[start] + offset < other[end] + ITEM_GAP && block[end] + offset > other[start] - ITEM_GAP) {
        offset = other[end] + ITEM_GAP - block[start];
      }
    }
    return offset;
  }
  function pack(branch: Branch, framed: boolean): Block {
    const items = [...branch.blocks, ...[...branch.children.values()].map((child) => pack(child, true))];
    function enclose(placed: Block[]) {
      const padding = framed ? FRAME_PADDING : 0;
      return {
        nodes: placed.flatMap((block) => block.nodes),
        left: Math.min(...placed.map((block) => block.left)) - padding,
        right: Math.max(...placed.map((block) => block.right)) + padding,
        top: Math.min(...placed.map((block) => block.top)) - padding - (framed ? FRAME_HEADER : 0),
        bottom: Math.max(...placed.map((block) => block.bottom)) + padding
      };
    }
    function place(blocks: Block[]) {
      const placed: Block[] = [];
      for (const block of blocks.sort((a, b) => a.top - b.top || a.left - b.left)) {
        const dx = clearance(block, placed, 'x');
        const dy = clearance(block, placed, 'y');
        placed.push(dx < dy ? move(block, dx, 0) : move(block, 0, dy));
      }
      return enclose(placed);
    }
    if (displacement) {
      // Resolve siblings from the dragged block outwards. A frame moves as a unit.
      const fixed = items.filter(block => block.nodes.some(node => displacement.fixed.has(node.id)));
      const pending = new Set(items.filter(block => !fixed.includes(block)));
      const settled = [...fixed];
      for (const obstacle of settled) {
        for (const block of pending) {
          if (block.left >= obstacle.right + ITEM_GAP || block.right <= obstacle.left - ITEM_GAP ||
              block.top >= obstacle.bottom + ITEM_GAP || block.bottom <= obstacle.top - ITEM_GAP) continue;
          const shifts = [
            { x: 0, y: obstacle.bottom + ITEM_GAP - block.top },
            { x: 0, y: obstacle.top - ITEM_GAP - block.bottom },
            { x: obstacle.right + ITEM_GAP - block.left, y: 0 },
            { x: obstacle.left - ITEM_GAP - block.right, y: 0 }
          ];
          // Extend each ray past already placed obstacles to prevent oscillation in a chain.
          for (const shift of shifts) {
            const horizontal = shift.x !== 0;
            const sign = Math.sign(horizontal ? shift.x : shift.y);
            const ordered = [...settled].sort((a, b) => sign * (horizontal ? a.left - b.left : a.top - b.top));
            for (const other of ordered) {
              if (block.left + shift.x >= other.right + ITEM_GAP || block.right + shift.x <= other.left - ITEM_GAP ||
                  block.top + shift.y >= other.bottom + ITEM_GAP || block.bottom + shift.y <= other.top - ITEM_GAP) continue;
              if (horizontal) shift.x = sign > 0 ? other.right + ITEM_GAP - block.left : other.left - ITEM_GAP - block.right;
              else shift.y = sign > 0 ? other.bottom + ITEM_GAP - block.top : other.top - ITEM_GAP - block.bottom;
            }
          }
          const best = shifts.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))[0]!;
          settled.push(move(block, best.x, best.y));
          pending.delete(block);
        }
      }
      return enclose([...settled, ...pending]);
    }
    const base = place([...items]);
    if (!framed && balanceOverview && branch.children.size >= 2 && items.length >= 3) {
      const ratio = 16 / 9;
      const gap = 48;
      const ordered = [...items].sort((a, b) => a.left - b.left || a.top - b.top);
      const area = ordered.reduce((sum, block) =>
        sum + (block.right - block.left + gap) * (block.bottom - block.top + gap), 0);
      const nominalWidth = Math.sqrt(area * ratio);
      const widest = Math.max(...ordered.map((block) => block.right - block.left));
      function rows(maxWidth: number) {
        let x = 0, y = 0, rowHeight = 0;
        return enclose(ordered.map((block) => {
          const width = block.right - block.left;
          if (x && x + width > maxWidth) {
            x = 0;
            y += rowHeight + gap;
            rowHeight = 0;
          }
          const next = move(block, base.left + x - block.left, base.top + y - block.top);
          rowHeight = Math.max(rowHeight, block.bottom - block.top);
          x += width + gap;
          return next;
        }));
      }
      const score = (block: Block) => {
        const width = block.right - block.left, height = block.bottom - block.top;
        return Math.max(width / ratio, height) + Math.sqrt(width * height / ratio) * 0.2;
      };
      const choices = [place(compact(compact([...items], 'x', gap), 'y', gap)),
        ...[0.85, 1, 1.2, 1.4].map((factor) => rows(Math.max(widest, nominalWidth * factor)))];
      return choices.reduce((best, candidate) => score(candidate) < score(best) ? candidate : best, base);
    }
    if (!framed || items.length < 2) return base;
    const tight = place(compact(compact(items, 'x', compactGaps.x), 'y', compactGaps.y));
    const area = (block: Block) => (block.right - block.left) * (block.bottom - block.top);
    if (area(tight) >= area(base)) return base;
    const segments = (block: Block) => {
      const byId = new Map(block.nodes.map((node) => [node.id, node]));
      return links.flatMap(({ from, to }) => {
        const a = byId.get(from), b = byId.get(to);
        return a && b ? [mapLinePorts(a, b)] : [];
      });
    };
    const before = segments(base), after = segments(tight);
    return after.every((line, i) => line.sourceHandle === before[i]?.sourceHandle) &&
      crossingCount(after) <= crossingCount(before) ? tight : base;
  }
  return pack(root, false).nodes;
}

export function displaceMapNodes(all: FlowCapability[], nodes: FlowNode[], external: ReadonlySet<string>,
  fixed: ReadonlySet<string>, expanded?: ReadonlySet<string>) {
  const resolved = spaceMapGroups(all, nodes, external, [], false, undefined, { fixed, expanded });
  const byId = new Map(resolved.map(node => [node.id, node]));
  return nodes.map(node => byId.get(node.id) ?? node);
}

function crossingCount(lines: ReturnType<typeof mapLinePorts>[]) {
  const side = (a: ReturnType<typeof mapLinePorts>, x: number, y: number) =>
    (a.x2 - a.x1) * (y - a.y1) - (a.y2 - a.y1) * (x - a.x1);
  let count = 0;
  for (const [i, a] of lines.entries()) {
    for (let j = i + 1; j < lines.length; j++) {
      const b = lines[j]!;
      if (side(a, b.x1, b.y1) * side(a, b.x2, b.y2) < 0 &&
        side(b, a.x1, a.y1) * side(b, a.x2, a.y2) < 0) count++;
    }
  }
  return count;
}

export function frameMembers(all: FlowCapability[], id: string, external: ReadonlySet<string>) {
  const parents = new Map(all.map((node) => [node.id, node.parent]));
  return new Set(all.filter((node) => {
    if (external.has(node.id)) return false;
    const seen = new Set([node.id]);
    for (let parent = node.parent; parent && !seen.has(parent); parent = parents.get(parent)) {
      if (parent === id) return true;
      seen.add(parent);
    }
    return false;
  }).map((node) => node.id));
}

export function frameCollision(
  all: FlowCapability[], nodes: FlowNode[], external: ReadonlySet<string>, changedFrames?: ReadonlySet<string>
) {
  const frames = mapFrames(all, nodes, external);
  const membersByFrame = new Map(frames.map((frame) => [frame.id, frameMembers(all, frame.id, external)]));
  const bounds = nodes.map(({ id, position: { x, y } }) => ({
    id, left: x, top: y, right: x + NODE_WIDTH, bottom: y + NODE_HEIGHT
  }));
  return frames.some((frame) => {
    if (changedFrames && !changedFrames.has(frame.id)) return false;
    const members = membersByFrame.get(frame.id);
    return [...frames, ...bounds].some((box) => box.id !== frame.id && !members?.has(box.id) &&
      !membersByFrame.get(box.id)?.has(frame.id) &&
      frame.left < box.right && frame.right > box.left && frame.top < box.bottom && frame.bottom > box.top);
  });
}

export function compactMapFrame(all: FlowCapability[], nodes: FlowNode[], external: ReadonlySet<string>,
  links: readonly { from: string; to: string }[], id: string, readable = false) {
  const frames = mapFrames(all, nodes, external);
  const frame = frames.find((box) => box.id === id);
  if (!frame) return nodes;
  const members = frameMembers(all, id, external);
  const subtree = [{ id, title: frame.title }, ...all.filter((node) => members.has(node.id))];
  const inside = nodes.filter((node) => members.has(node.id));
  const gaps = readable ? { x: 92, y: 44 } : { x: 20, y: ITEM_GAP };
  const choices = readable ? [] : [spaceMapGroups(subtree, inside, external, links, false, gaps)];
  const blocks = all.filter((node) => node.parent === id && members.has(node.id)).flatMap((node) => {
    const box = frames.find((item) => item.id === node.id);
    const card = inside.find((item) => item.id === node.id);
    if (box) {
      const descendants = frameMembers(all, node.id, external);
      return [{ ...box, nodes: inside.filter((item) => descendants.has(item.id)) }];
    }
    if (!card) return [];
    const { x, y } = card.position;
    return [{ id: node.id, title: node.title ?? node.id, left: x, top: y,
      right: x + NODE_WIDTH, bottom: y + NODE_HEIGHT, nodes: [card] }];
  });
  if (blocks.length >= 2) {
    const byRow = [...blocks].sort((a, b) => a.top - b.top || a.left - b.left);
    const byColumn = [...blocks].sort((a, b) => a.left - b.left || a.top - b.top);
    const center = (box: { top: number; bottom: number }) => (box.top + box.bottom) / 2;
    const blockByNode = new Map(blocks.flatMap(block => [[block.id, block] as const, ...block.nodes.map(node => [node.id, block] as const)]));
    const outsideY = new Map(nodes.map(node => [node.id, node.position.y + NODE_HEIGHT / 2]));
    const neighbors = new Map<string, number[]>();
    for (const { from, to } of links) {
      for (const [source, target] of [[from, to], [to, from]] as const) {
        const block = blockByNode.get(source);
        const other = blockByNode.get(target);
        const y = other ? center(other) : outsideY.get(target);
        if (!block || block === other || y === undefined) continue;
        const positions = neighbors.get(block.id) ?? [];
        positions.push(y);
        neighbors.set(block.id, positions);
      }
    }
    const preferredY = (block: typeof blocks[number]) => {
      const positions = neighbors.get(block.id);
      return positions ? positions.reduce((sum, y) => sum + y, 0) / positions.length : center(block);
    };
    const byNeighbors = [...blocks].sort((a, b) => preferredY(a) - preferredY(b) || a.left - b.left);
    const gridWidths = readable ? Array.from({ length: Math.min(blocks.length, 6) - 1 }, (_, index) => index + 2)
      .filter(columns => columns < blocks.length || blocks.length <= 3)
      : new Set([1, Math.ceil(Math.sqrt(blocks.length)), blocks.length]);
    for (const columns of gridWidths) {
      for (const order of readable ? [byRow, byColumn, byNeighbors] : [byRow, byColumn]) {
        const widths = Array.from({ length: columns }, (_, column) =>
          Math.max(...order.filter((_, i) => i % columns === column).map((box) => box.right - box.left)));
        let y = 0;
        const aligned: FlowNode[] = [];
        for (let index = 0; index < order.length; index += columns) {
          const row = order.slice(index, index + columns);
          let x = 0;
          for (const [column, box] of row.entries()) {
            aligned.push(...box.nodes.map((node) => ({
              ...node, position: { x: node.position.x + x - box.left, y: node.position.y + y - box.top }
            })));
            x += widths[column]! + (readable ? gaps.x : ITEM_GAP);
          }
          y += Math.max(...row.map((box) => box.bottom - box.top)) + gaps.y;
        }
        if (aligned.length === inside.length) choices.push(aligned);
      }
    }
  }
  const area = (box: typeof frame) => (box.right - box.left) * (box.bottom - box.top);
  function readability(cards: FlowNode[]) {
    const endpoints = new Map([...cards, ...mapFrames(all, cards, external).map(frameEndpoint)].map((node) => [node.id, node]));
    const segments = links.flatMap((link) => {
      const a = endpoints.get(link.from), b = endpoints.get(link.to);
      return a && b ? [{ ...mapLinePorts(a, b), from: link.from, to: link.to }] : [];
    });
    let obstructions = 0;
    for (const line of segments) {
      const movedEnd = members.has(line.from) || members.has(line.to) || line.from === id || line.to === id;
      for (const card of cards) {
        if ((movedEnd || members.has(card.id)) && card.id !== line.from && card.id !== line.to &&
            lineHitsCard(line, card)) obstructions++;
      }
    }
    return { crossings: crossingCount(segments), obstructions };
  }
  const baseline = readable ? undefined : readability(nodes);
  let bestArea = readable ? Infinity : area(frame);
  let bestScore = { crossings: Infinity, obstructions: Infinity };
  let best = nodes;
  const stationary = nodes.filter(node => !members.has(node.id));
  const stationaryFrames = frames.filter(box => box.id !== id && !members.has(box.id) &&
    !frameMembers(all, box.id, external).has(id));
  const changedFrames = readable ? new Set([id, ...members]) : undefined;
  const collides = (candidate: FlowNode[]) => frameCollision(all, candidate, external, changedFrames);
  for (const compacted of choices) {
    const nextFrame = mapFrames(subtree, compacted, external).find((box) => box.id === id);
    if (!nextFrame || (!readable && area(nextFrame) >= bestArea)) continue;
    const byId = new Map(compacted.map((node) => [node.id, node.position]));
    const place = (left: number, top: number) => nodes.map((node) => {
      const position = byId.get(node.id);
      return position ? { ...node, position: {
        x: position.x + left - nextFrame.left, y: position.y + top - nextFrame.top
      } } : node;
    });
    const width = nextFrame.right - nextFrame.left;
    const height = nextFrame.bottom - nextFrame.top;
    let next = place(frame.left, frame.top);
    if (collides(next)) {
      if (!readable || !stationary.length) continue;
      const bounds = [
        ...stationary.map(({ position }) => ({
          left: position.x, right: position.x + NODE_WIDTH, top: position.y, bottom: position.y + NODE_HEIGHT
        })),
        ...stationaryFrames
      ];
      // Try the closest side of the obstacles if a readable grid needs a bigger frame.
      const anchors = [
        { x: Math.min(...bounds.map(box => box.left)) - width - gaps.x, y: frame.top },
        { x: Math.max(...bounds.map(box => box.right)) + gaps.x, y: frame.top },
        { x: frame.left, y: Math.min(...bounds.map(box => box.top)) - height - gaps.y },
        { x: frame.left, y: Math.max(...bounds.map(box => box.bottom)) + gaps.y }
      ].sort((a, b) => Math.hypot(a.x - frame.left, a.y - frame.top) - Math.hypot(b.x - frame.left, b.y - frame.top));
      const available = anchors.map(anchor => place(anchor.x, anchor.y))
        .find(candidate => !collides(candidate));
      if (!available) continue;
      next = available;
    }
    const score = readability(next);
    if (baseline && (score.crossings > baseline.crossings || score.obstructions > baseline.obstructions)) continue;
    if (readable && (score.obstructions > bestScore.obstructions ||
        (score.obstructions === bestScore.obstructions && (score.crossings > bestScore.crossings ||
          (score.crossings === bestScore.crossings && area(nextFrame) >= bestArea))))) continue;
    bestArea = area(nextFrame);
    bestScore = score;
    best = next;
  }
  return best.every((node, index) => node.position.x === nodes[index]?.position.x &&
    node.position.y === nodes[index]?.position.y) ? nodes : best;
}

function lineHitsCard(line: ReturnType<typeof mapLinePorts>, card: FlowNode) {
  const { x, y } = card.position;
  const axes = [
    { start: line.x1, end: line.x2, min: x + 1, max: x + NODE_WIDTH - 1 },
    { start: line.y1, end: line.y2, min: y + 1, max: y + NODE_HEIGHT - 1 }
  ];
  let enter = 0, exit = 1;
  for (const { start, end, min, max } of axes) {
    const length = end - start;
    if (!length) {
      if (start < min || start > max) return false;
      continue;
    }
    const a = (min - start) / length, b = (max - start) / length;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }
  return enter < exit;
}

export const GROUP_LINK_WIDTH = 3;

export function mapFrames(all: FlowCapability[], visible: FlowNode[], external: ReadonlySet<string>, expanded: ReadonlySet<string> = new Set()) {
  const byId = new Map(all.map((node) => [node.id, node]));
  const bounds = new Map<string, { title: string; left: number; top: number; right: number; bottom: number }>();
  for (const node of visible) {
    if (external.has(node.id)) continue;
    const seen = new Set([node.id]);
    let padding = FRAME_PADDING;
    let header = FRAME_HEADER;
    for (let id = byId.get(node.id)?.parent; id && !seen.has(id); id = byId.get(id)?.parent) {
      seen.add(id);
      const other = bounds.get(id);
      const { x, y } = node.position;
      bounds.set(id, {
        title: byId.get(id)?.title ?? id,
        left: Math.min(other?.left ?? Infinity, x - padding),
        top: Math.min(other?.top ?? Infinity, y - padding - header),
        right: Math.max(other?.right ?? -Infinity, x + NODE_WIDTH + padding),
        bottom: Math.max(other?.bottom ?? -Infinity, y + NODE_HEIGHT + padding + (expanded.has(node.id) ? CARD_EXTRA : 0))
      });
      padding += FRAME_PADDING;
      header += FRAME_HEADER;
    }
  }
  return [...bounds].map(([id, box]) => ({ id, ...box })).reverse();
}

export function mapLinePorts(
  a: { position: FlowNode['position']; width?: number; height?: number },
  b: { position: FlowNode['position']; width?: number; height?: number }
) {
  const aw = a.width ?? NODE_WIDTH, bw = b.width ?? NODE_WIDTH;
  const forward = a.position.x + aw / 2 <= b.position.x + bw / 2;
  return {
    x1: a.position.x + (forward ? aw : 0), y1: a.position.y + (a.height ?? NODE_HEIGHT) / 2,
    x2: b.position.x + (forward ? 0 : bw), y2: b.position.y + (b.height ?? NODE_HEIGHT) / 2,
    sourceHandle: forward ? 'out' : 'out-left', targetHandle: forward ? 'in' : 'in-right'
  };
}

export function frameEndpoint(frame: ReturnType<typeof mapFrames>[number]) {
  return {
    id: frame.id, position: { x: frame.left, y: frame.top },
    width: frame.right - frame.left, height: frame.bottom - frame.top
  };
}

const xml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
}[char] ?? char));

export function mapSvg(nodes: FlowNode[], lines: VisibleLine<unknown>[], frames: ReturnType<typeof mapFrames>, standard: MapStandard, dark: boolean, expanded: ReadonlySet<string> = new Set()) {
  const byId = new Map([...nodes, ...frames.map(frameEndpoint)].map((node) => [node.id, node]));
  const background = dark ? '#111827' : '#ffffff';
  const foreground = dark ? '#f1f5f9' : '#172033';
  const frameIds = new Set(frames.map((frame) => frame.id));
  const boxes = [...frames, ...nodes.map(({ id, position: { x, y } }) => ({ left: x, top: y, right: x + NODE_WIDTH, bottom: y + NODE_HEIGHT + (expanded.has(id) ? CARD_EXTRA : 0) }))];
  const left = Math.min(0, ...boxes.map((box) => box.left)) - 24;
  const top = Math.min(0, ...boxes.map((box) => box.top)) - 24;
  const width = Math.max(0, ...boxes.map((box) => box.right)) - left + 24;
  const height = Math.max(0, ...boxes.map((box) => box.bottom)) - top + 24;
  const outlines = frames.map((f) => `<rect x="${f.left}" y="${f.top}" width="${f.right-f.left}" height="${f.bottom-f.top}" rx="8" fill="none" stroke="${foreground}" opacity=".5"/><text x="${f.left+8}" y="${f.top+16}">${xml(f.title)}</text>`);
  const routeLine = cardRoutes([...byId.values()], lines, expanded, new Map(), false,
    new Map(standard.nodeKinds.map(kind => [kind.id, kind.shape])));
  const connections = lines.flatMap((line) => {
    const a = byId.get(line.from), b = byId.get(line.to);
    if (!a || !b) return [];
    const { path, x, y } = routeLine(line, mapLinePorts(a, b));
    const { width, opacity } = mapLinkAppearance(line.level, frameIds.has(line.from) || frameIds.has(line.to));
    return [`<path fill="none" d="${path}" stroke="${foreground}" stroke-width="${width}" stroke-opacity="${opacity}" marker-end="url(#arrow)"${line.twoWay ? ' marker-start="url(#arrow)"' : ''}/>${line.count > 1 ? `<text x="${x}" y="${y-4}" text-anchor="middle">${line.count}</text>` : ''}`];
  });
  const cards = nodes.map(({ id, data, position }) => {
    const more = expanded.has(id) ? `<rect y="84" width="240" height="${CARD_EXTRA}" rx="8" fill="${background}" stroke="${xml(data.color)}"/>${(data.summary || '').match(/.{1,28}/gu)?.slice(0, 5).map((part, i) => `<text x="10" y="${104 + i * 17}">${xml(part)}</text>`).join('') ?? ''}` : '';
    const shape = standard.nodeKinds.find((kind) => kind.id === data.kind)?.shape ?? 'rounded';
    return `<g transform="translate(${position.x} ${position.y})"><svg width="${NODE_WIDTH}" height="${NODE_HEIGHT}" viewBox="0 0 100 60" preserveAspectRatio="none"><path d="${MAP_SHAPES[shape]}" fill="${background}" stroke="${xml(data.color)}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><text x="16" y="30" fill="${xml(data.color)}">${xml(data.kindTitle.substring(0,32))}</text><text x="16" y="54"><title>${xml(data.title)}</title>${xml(data.title.length > 28 ? data.title.slice(0,27) + '…' : data.title)}</text>${more}</g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${width} ${height}" width="${width}" height="${height}"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto-start-reverse"><path d="M0 0L8 4L0 8Z" fill="${foreground}"/></marker></defs><rect x="${left}" y="${top}" width="${width}" height="${height}" fill="${background}"/><g font-family="system-ui,sans-serif" font-size="13" fill="${foreground}">${[...outlines,...connections,...cards].join('')}</g></svg>`;
}
