import { expect, it } from 'vitest';
import { expandedCards, cardRoutes } from '../app/utils/map-card-layout';
import { flowNode } from '../app/utils/map-flow';
import { displaceMapNodes, frameCollision } from '../app/utils/map-presentation';
import { standardFor } from '../server/lib/map-core';

const card = (id: string, x: number, y: number) => ({
  ...flowNode({ id }, standardFor('domain')!.standard, 'light'), position: { x, y }
});

it('pushes a chain without moving the dragged card or distant neighbours', () => {
  const nodes = [card('a', 0, 0), card('b', 0, 72), card('c', 0, 174), card('d', 400, 56)];
  const result = displaceMapNodes([], nodes, new Set(), new Set(['a']));
  expect(result.map(n => n.position.y)).toEqual([0, 98, 196, 56]);
  expect(nodes[1]?.position.y).toBe(72);
  expect(expandedCards(result, new Set(['d']))).toEqual(result);
  expect(displaceMapNodes([], result, new Set(), new Set(['a']))).toEqual(result);
});

it('moves nested neighbours together and keeps outsiders outside the frame', () => {
  const hierarchy = [{ id: 'a' }, { id: 'outer' }, { id: 'g', parent: 'outer' },
    { id: 'b', parent: 'g' }, { id: 'c', parent: 'g' }];
  const result = displaceMapNodes(hierarchy, [card('a', 0, 0), card('b', 0, 70), card('c', 0, 180)],
    new Set(), new Set(['a']));
  expect(frameCollision(hierarchy, result, new Set())).toBe(false);
  expect(result[2]!.position.y - result[1]!.position.y).toBe(110);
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
