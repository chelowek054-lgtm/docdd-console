import { expect, it } from 'vitest';
import { expandedCards, cardRoutes } from '../app/utils/map-card-layout';
import { flowNode } from '../app/utils/map-flow';
import { standardFor } from '../server/lib/map-core';

const card = (id: string, x: number, y: number) => ({
  ...flowNode({ id }, standardFor('domain')!.standard, 'light'), position: { x, y }
});

it('moves only obstructed neighbours and preserves manual coordinates', () => {
  const nodes = [card('a', 0, 0), card('b', 0, 115), card('c', 320, 120)];
  const result = expandedCards(nodes, new Set(['a']));
  expect(result[1]?.position.y).toBeGreaterThan(192);
  expect(result[2]?.position.y).toBe(120);
  expect(nodes[1]?.position.y).toBe(115);
  expect(expandedCards(nodes, new Set())).toBe(nodes);
});

it('separates outgoing ports and routes around an expanded obstacle', () => {
  const nodes = [card('a', 0, 0), card('b', 320, 0), card('c', 640, 0), card('d', 640, 240)];
  const first = { id: 'one', from: 'a', to: 'c' };
  const second = { id: 'two', from: 'a', to: 'd' };
  const route = cardRoutes(nodes, [first, second], new Set(['b']));
  const ports = { x1: 240, x2: 640, y1: 42, y2: 42 };
  expect(route(first, ports).y).toBeLessThan(0);
  expect(route(first, ports).path.split(' C')[0]).not.toBe(route(second, ports).path.split(' C')[0]);
});
