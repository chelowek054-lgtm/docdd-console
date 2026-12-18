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
  const byId = new Map(placed.map(n => [n.id, n]));
  return nodes.map(n => byId.get(n.id) ?? n);
}

interface PointNode { id: string; position: { x: number; y: number }; width?: number; height?: number }
interface Connection { id: string; from: string; to: string }

/** Fan connections by neighbour height. Reuse exactly the same paths in SVG. */
export function cardRoutes(nodes: PointNode[], lines: Connection[], expanded: ReadonlySet<string>) {
  const index = new Map(nodes.map(n => [n.id, n]));
  const sides = new Map<string, { id: string; y: number; extra: number }[]>();
  const offsets = new Map<string, number>();
  for (const line of lines) {
    for (const [id, other] of [[line.from, line.to], [line.to, line.from]] as const) {
      const a = index.get(id), b = index.get(other);
      if (!a || !b) continue;
      const side = id + (b.position.x >= a.position.x ? ':r' : ':l');
      const list = sides.get(side) ?? [];
      list.push({ id: JSON.stringify([id, line.id]), y: b.position.y, extra: expanded.has(id) ? CARD_EXTRA : 0 });
      sides.set(side, list);
    }
  }
  for (const list of sides.values()) {
    list.sort((a, b) => a.y - b.y);
    list.forEach(({ id, extra }, i) => {
      const fraction = (i + 1) / (list.length + 1);
      offsets.set(id, extra / 2 + (56 + extra) * (fraction - 0.5));
    });
  }
  return (line: Connection, ports: { x1: number; x2: number; y1: number; y2: number }) => {
    const { x1, x2 } = ports;
    const y1 = ports.y1 + (offsets.get(JSON.stringify([line.from, line.id])) ?? 0);
    const y2 = ports.y2 + (offsets.get(JSON.stringify([line.to, line.id])) ?? 0);
    const x = (x1 + x2) / 2;
    const y = (y1 + y2) / 2;
    const right = x1 < x2;
    const direction = right ? 1 : -1;
    const boxes = nodes.filter(n => n.id !== line.from && n.id !== line.to && !n.width &&
      n.position.x < Math.max(x1, x2) && n.position.x + NODE_WIDTH > Math.min(x1, x2))
      .map(n => ({ top: n.position.y - 16, bottom: n.position.y + NODE_HEIGHT + (expanded.has(n.id) ? CARD_EXTRA : 0) + 16 }));
    const hit = boxes.some(box => box.top < Math.max(y1, y2) && box.bottom > Math.min(y1, y2));
    if (!hit && Math.abs(x2 - x1) > 24) return { x, y, y1, y2, path: `M${x1} ${y1} C${x} ${y1} ${x} ${y2} ${x2} ${y2}` };
    const lanes = boxes.flatMap(box => [box.top, box.bottom]).filter(v => !boxes.some(box => v > box.top && v < box.bottom));
    const lane = lanes.sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0] ?? y;
    const a = x1 + direction * 24, b = x2 - direction * 24;
    return { x, y: lane, y1, y2, path: `M${x1} ${y1} C${a} ${y1} ${a} ${lane} ${a + direction * 12} ${lane} H${b - direction * 12} C${b} ${lane} ${b} ${y2} ${x2} ${y2}` };
  };
}
