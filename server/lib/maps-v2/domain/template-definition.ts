import { validFields, type Field } from './facts';
import type { MapV2TemplateRules } from './graph';

export const MAP_V2_SHAPES = ['rounded', 'rect', 'person', 'cylinder', 'queue', 'package', 'cloud', 'hexagon', 'note', 'circle', 'diamond'] as const;
type Shape = typeof MAP_V2_SHAPES[number];
export interface MapV2NodeStyle { id: string; title: string; color: string; shape: Shape; padding?: number }
export const MAP_V2_PADDING_MIN = -12;
export const MAP_V2_PADDING_MAX = 32;
export interface MapV2EdgeStyle { id: string; title: string; line: 'solid' | 'dashed' | 'dotted' }
export interface MapV2TemplateDefinition {
  title: string;
  fields?: Field[];
  nodes: MapV2NodeStyle[];
  edges: MapV2EdgeStyle[];
  requireNodeDescriptions: boolean;
  requireEdgeDescriptions: boolean;
}

function row(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function named(value: Record<string, unknown>): value is { id: string; title: string } & Record<string, unknown> {
  return typeof value.id === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value.id)
    && typeof value.title === 'string' && value.title.trim().length > 0 && value.title.length <= 160;
}

export function parseMapV2Template(value: unknown): MapV2TemplateDefinition | null {
  const input = row(value);
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 160
      || !Array.isArray(input.nodes) || !input.nodes.length || input.nodes.length > 100
      || !Array.isArray(input.edges) || input.edges.length > 100
      || typeof input.requireNodeDescriptions !== 'boolean' || typeof input.requireEdgeDescriptions !== 'boolean') return null;
  const nodes: MapV2NodeStyle[] = [];
  const edges: MapV2EdgeStyle[] = [];
  for (const raw of input.nodes) {
    const item = row(raw);
    const shape = MAP_V2_SHAPES.find(candidate => candidate === item.shape);
    if (!named(item) || !shape || typeof item.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(item.color)
        || nodes.some(node => node.id === item.id)) return null;
    const padding = item.padding;
    if (padding !== undefined && (typeof padding !== 'number' || !Number.isInteger(padding) ||
        padding < MAP_V2_PADDING_MIN || padding > MAP_V2_PADDING_MAX)) return null;
    nodes.push({ id: item.id, title: item.title, shape, color: item.color,
      ...(padding === undefined ? {} : { padding }) });
  }
  for (const raw of input.edges) {
    const item = row(raw);
    if (!named(item) || (item.line !== 'solid' && item.line !== 'dashed' && item.line !== 'dotted')
        || edges.some(edge => edge.id === item.id)) return null;
    edges.push({ id: item.id, title: item.title, line: item.line });
  }
  const fields = input.fields as Field[] | undefined;
  if (fields !== undefined && !validFields(fields)) return null;
  return { ...(fields && { fields }), title: input.title, nodes, edges, requireNodeDescriptions: input.requireNodeDescriptions,
    requireEdgeDescriptions: input.requireEdgeDescriptions };
}

export function mapV2TemplateRules(template: MapV2TemplateDefinition): MapV2TemplateRules {
  return {
    ...(template.fields && { fields: template.fields }),
    nodeTypes: template.nodes.map(node => node.id), edgeTypes: template.edges.map(edge => edge.id),
    ...(template.requireNodeDescriptions ? { nodeDescription: 'required' } : {}),
    ...(template.requireEdgeDescriptions ? { edgeDescription: 'required' } : {})
  };
}
