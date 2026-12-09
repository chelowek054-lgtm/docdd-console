export const MAP_V2_KINDS = ['strategic', 'domain', 'codebase', 'sysdesign', 'custom'] as const;
export type MapV2Kind = typeof MAP_V2_KINDS[number];
export const DEFAULT_CHILD_LIMIT = 13;

export interface MapV2Node {
  id: string;
  type: string;
  title: string;
  parent?: string;
  description?: string;
}

export interface MapV2Edge {
  id: string;
  type: string;
  from: string;
  to: string;
  description?: string;
}

export interface MapV2Graph {
  nodes: readonly MapV2Node[];
  edges: readonly MapV2Edge[];
}

export interface MapV2TemplateRules {
  nodeTypes: readonly string[];
  edgeTypes: readonly string[];
  nodeDescription?: 'recommended' | 'required';
  edgeDescription?: 'recommended' | 'required';
}

export interface MapV2Finding {
  code: string;
  severity: 'error' | 'warning';
  path: string;
  id?: string;
  message: string;
}

export function lintMapV2(
  graph: MapV2Graph, rules: MapV2TemplateRules, operation: 'create' | 'update', limit = DEFAULT_CHILD_LIMIT
): MapV2Finding[] {
  const findings: MapV2Finding[] = [];
  function add(code: string, path: string, message: string, id?: string, severity: MapV2Finding['severity'] = 'error') {
    findings.push({ code, severity, path, message, ...(id === undefined ? {} : { id }) });
  }
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const counts = new Map<string | undefined, number>();
  const seen = new Set<string>();
  for (const [index, node] of graph.nodes.entries()) {
    const path = `/nodes/${index}`;
    if (!node.id.trim() || seen.has(node.id)) add('node_id', path + '/id', 'Пустой или повторный ID узла', node.id);
    seen.add(node.id);
    if (!rules.nodeTypes.includes(node.type)) add('node_type', path + '/type', 'Тип узла отсутствует в шаблоне', node.id);
    if (node.parent !== undefined && !nodes.has(node.parent)) add('missing_parent', path + '/parent', 'Родитель не найден', node.id);
    if (rules.nodeDescription && !node.description?.trim()) add('node_description', path + '/description', 'Нужно описание узла', node.id, rules.nodeDescription === 'required' ? 'error' : 'warning');
    counts.set(node.parent, (counts.get(node.parent) ?? 0) + 1);
    const ancestors = new Set([node.id]);
    let parent = node.parent;
    while (parent !== undefined && nodes.has(parent)) {
      if (ancestors.has(parent)) {
        add('parent_cycle', path + '/parent', 'Цикл вложенности', node.id);
        break;
      }
      ancestors.add(parent);
      parent = nodes.get(parent)?.parent;
    }
  }
  seen.clear();
  for (const [index, edge] of graph.edges.entries()) {
    const path = `/edges/${index}`;
    if (!edge.id.trim() || seen.has(edge.id)) add('edge_id', path + '/id', 'Пустой или повторный ID связи', edge.id);
    seen.add(edge.id);
    if (!rules.edgeTypes.includes(edge.type)) add('edge_type', path + '/type', 'Тип связи отсутствует в шаблоне', edge.id);
    if (!nodes.has(edge.from)) add('missing_endpoint', path + '/from', 'Исходный узел не найден', edge.id);
    if (!nodes.has(edge.to)) add('missing_endpoint', path + '/to', 'Целевой узел не найден', edge.id);
    if (rules.edgeDescription && !edge.description?.trim()) add('edge_description', path + '/description', 'Нужно описание связи', edge.id, rules.edgeDescription === 'required' ? 'error' : 'warning');
  }
  if (!Number.isSafeInteger(limit) || limit < 1) add('invalid_limit', '/childLimit', 'Лимит должен быть положительным целым числом');
  else for (const [parent, count] of counts) {
    if (count > limit) add('child_limit', '/nodes', `Элементов: ${count}, лимит: ${limit}`, parent, operation === 'create' ? 'error' : 'warning');
  }
  return findings;
}
