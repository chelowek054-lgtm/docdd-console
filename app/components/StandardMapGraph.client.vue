<script setup lang="ts">
import { cardRoutes, expandedCards, freeMapPassage, CARD_EXTRA } from '~/utils/map-card-layout';
import { displaceMapNodes } from '~/utils/map-presentation';
import { Controls } from '@vue-flow/controls';
import { BaseEdge, Handle, MarkerType, Position, VueFlow, useVueFlow } from '@vue-flow/core';
import ELK from 'elkjs/lib/elk.bundled.js';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import '@vue-flow/controls/dist/style.css';

import { isolatedMapNodes, standardFor } from '~~/server/lib/map-core';
import { flowNode, layoutWithElk, type FlowCapability, type FlowNode, type FlowRelation } from '~/utils/map-flow';
import { compactMapFrame, filterMapRelations, frameCollision, frameEndpoint, frameMembers, mapFrames, mapLinePorts, mapLinkAppearance, mapSvg, relationLevel, seedGroupedMapLayout, simpleMapLines, spaceMapGroups } from '~/utils/map-presentation';
import { mapScope } from '~/utils/map-scope';
import { boundedMapLevels } from '~/utils/map-levels';
import { MAP_SHAPES } from '~/utils/map-shapes';
import { restoreMapPositions, type MapPositions } from '~/utils/map-layout-restore';
import type { MapV2TemplateDefinition } from '~~/server/lib/maps-v2/domain/template-definition';

const props = defineProps<{
  template: string;
  nodes: FlowCapability[];
  edges: FlowRelation[];
  projected?: boolean;
  linkedView?: boolean;
  inspectLines?: boolean;
  inspectOnClick?: boolean;
  selectArea?: boolean;
  reviewLayout?: boolean;
  initialPositions?: MapPositions | undefined;
  notation?: MapV2TemplateDefinition | undefined;
  viewId?: string;
  mapId?: string;
  frameTitle?: string;
  endpointTitles?: Record<string, string> | undefined;
  frameHierarchy?: { id: string; title: string; parent?: string; external?: boolean }[];
  indicators?: Record<string, { children?: number; incoming?: number; outgoing?: number; muted?: boolean; expandable?: boolean }>;
}>();
const emit = defineEmits<{
  select: [id: string];
  open: [id: string];
  relation: [from: string, to: string, kind?: string];
  clear: [];
  selectArea: [ids: string[]];
  proposeLayout: [positions: MapPositions];
}>();
const flowId = useId();
const { t } = useT();
const fullscreenRoot = ref<HTMLElement>();
const fullscreen = ref(false);
function updateFullscreen() {
  if (!document.fullscreenElement) setExpanded(false);
}
function setExpanded(expanded: boolean) {
  fullscreen.value = expanded;
  void nextTick(() => document.dispatchEvent(new Event('docdd-map-expanded')));
}
function toggleFullscreen() {
  const root = fullscreenRoot.value;
  if (!root) return;
  if (fullscreen.value) {
    setExpanded(false);
    if (document.fullscreenElement === root) void document.exitFullscreen().catch(() => {});
  } else {
    setExpanded(true);
    void root.requestFullscreen?.().then(() => {
      if (!fullscreen.value && document.fullscreenElement === root) return document.exitFullscreen();
    }).catch(() => {});
  }
}
function exitOnEscape(event: KeyboardEvent) {
  if (event.key === 'Escape' && (cardDrag || drag)) {
    event.preventDefault();
    cancelCardDrag();
    if (drag) {
      placed.value = drag.original;
      suppressFrameClick = drag.moved;
      drag = undefined;
    }
    return;
  }
  if (event.key === 'Escape' && (selectedNode.value || link.value)) {
    emit('clear');
    dismissInspector();
    return;
  }
  if (event.key === 'Escape' && fullscreen.value && !document.fullscreenElement) setExpanded(false);
}
onMounted(() => {
  document.addEventListener('fullscreenchange', updateFullscreen);
  document.addEventListener('keydown', exitOnEscape);
});
onUnmounted(() => {
  document.removeEventListener('fullscreenchange', updateFullscreen);
  document.removeEventListener('keydown', exitOnEscape);
  if (fullscreen.value) setExpanded(false);
});
const { fitView, setViewport, viewport: flowViewport, getSelectedNodes } = useVueFlow(flowId);
defineExpose({
  editorViewport: () => ({ ...flowViewport.value }),
  editorPositions: () => Object.fromEntries(placed.value.map(({ id, position }) => [id, position]))
});
const mode = useColorMode();
const standard = computed(() => {
  const base = standardFor(props.template)!.standard;
  const notation = props.notation;
  if (!notation) return base;
  return {
    ...base, title: notation.title,
    nodeKinds: notation.nodes.map(node => ({ ...node, icon: 'i-lucide-circle' })),
    edgeKinds: notation.edges.map(edge => ({ ...edge, head: 'arrow' as const, label: 'optional' as const }))
  };
});
const mapTitle = computed(() => props.template === 'domain' || props.template === 'sysdesign'
  ? t('maps.v.' + props.template) : standard.value.title);
const shapes = computed(() => new Map(standard.value.nodeKinds.map((kind) => [kind.id, kind.shape])));
const nodeStyles = computed(() => new Map(props.notation?.nodes.map(node => [node.id, node])));
function textBox(kind: string) {
  const shape = shapes.value.get(kind);
  const safeInset = shape === 'diamond' ? 65 : shape === 'cloud' ? 46
    : shape === 'circle' ? 39 : shape === 'hexagon' ? 30 : shape === 'note' ? 27 : 14;
  const padding = Math.max(safeInset, safeInset + 12 + (nodeStyles.value.get(kind)?.padding ?? 0));
  return { left: `${padding}px`, right: `${Math.max(padding, 38)}px`, top: shape === 'person' ? '22px' : '10px', bottom: '6px' };
}
const route = useRoute();
const router = useRouter();
const groupKey = computed(() => 'group-' + props.template);
const browseNodes = computed(() => props.projected ? props.nodes : boundedMapLevels(props.nodes,
  (id, title, parent) => ({ id, title, kind: 'group', ...(parent ? { parent } : {}) })));
const open = computed(() => {
  const id = route.query[groupKey.value];
  return typeof id === 'string' && browseNodes.value.some((node) => node.id === id) ? id : undefined;
});
const legacyStorageKey = computed(() => JSON.stringify(['docdd-map-layout', route.params.id, props.viewId ?? props.template, open.value, scope.value.level]));
const projectId = computed(() => String(route.params.id ?? ''));
const logicalMap = computed(() => props.mapId ?? props.template);
const viewKey = computed(() => JSON.stringify(props.projected
  ? [props.viewId, route.query.group, route.query.capgroup, route.query.fgroup, route.query.cgroup,
    route.query.depth, route.query.cdepth, route.query.open, route.query.copen]
  : [props.viewId, open.value, scope.value.level]));
const storageKey = computed(() => props.projected ? JSON.stringify([legacyStorageKey.value, viewKey.value]) : legacyStorageKey.value);
const renderedStorageKey = ref('');
type NodePosition = FlowNode['position'];
type Viewport = NodePosition & { zoom: number };
const { state: shared, pending: sharedPending, publishing, issue: presentationIssue, load, publish } =
  useSharedMapLayout(projectId, computed(() => props.reviewLayout ? '' : logicalMap.value));
const sharedPositions = computed(() => props.initialPositions ?? (props.reviewLayout ? undefined : shared.value?.views[viewKey.value]));
function readLayout(): { positions?: MapPositions; viewport?: Viewport; manualZoom?: boolean; exact?: boolean; automatic?: boolean } {
  try {
    return JSON.parse(localStorage.getItem(storageKey.value) ?? localStorage.getItem(legacyStorageKey.value) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
function saveLayout(layout: ReturnType<typeof readLayout>) {
  try {
    localStorage.setItem(storageKey.value, JSON.stringify(layout));
  } catch {
    // The current view still works without browser storage.
  }
}
let movingIds = new Set<string>();
let cardDrag: { original: FlowNode[]; offsets: Map<string, NodePosition> } | undefined;
function startCardDrag() {
  const offsets = new Map<string, NodePosition>();
  displayed.value.forEach((card, i) => {
    const base = placed.value[i]!.position;
    offsets.set(card.id, { x: card.position.x - base.x, y: card.position.y - base.y });
  });
  cardDrag = { original: placed.value, offsets };
}
function moveCards(nodes: { id: string; position: NodePosition }[], finish = false) {
  const gesture = cardDrag;
  if (!gesture) {
    // Vue Flow can still emit a final position after Escape.
    if (finish) placed.value = [...placed.value];
    return;
  }
  const targets = new Map(nodes.map(node => [node.id, { ...node.position }]));
  const next = placed.value.map(item => {
    const target = targets.get(item.id);
    const offset = gesture.offsets.get(item.id);
    if (!target || !offset) return item;
    return { ...item, position: { x: target.x - offset.x, y: target.y - offset.y } };
  });
  movingIds = new Set(targets.keys());
  placed.value = displaceMapNodes(frameNodes.value, next, externalNodes.value, movingIds);
  if (finish) {
    cardDrag = undefined;
    storePositions(clearPassage(movingIds));
  }
}
function cancelCardDrag() {
  if (cardDrag) placed.value = cardDrag.original;
  cardDrag = undefined;
}
let manualZoom = false;
function fitCards() {
  const box = fullscreenRoot.value?.querySelector('.vue-flow')?.getBoundingClientRect();
  if (!box || !displayed.value.length || !box.width || !box.height) return;
  const cards = targetCards.value;
  const bounds = mapFrames(frameNodes.value, cards, externalNodes.value, expanded.value);
  const left = Math.min(...cards.map(n => n.position.x), ...bounds.map(f => f.left));
  const top = Math.min(...cards.map(n => n.position.y), ...bounds.map(f => f.top));
  const right = Math.max(...cards.map(n => n.position.x + 240), ...bounds.map(f => f.right));
  const bottom = Math.max(...cards.map(n => n.position.y + 84 + (expanded.value.has(n.id) ? CARD_EXTRA : 0)), ...bounds.map(f => f.bottom));
  const zoom = Math.max(0.1, Math.min(1.45, (box.width - 44) / (right - left), (box.height - 44) / (bottom - top)));
  manualZoom = false;
  void setViewport({ x: (box.width - (left + right) * zoom) / 2, y: (box.height - (top + bottom) * zoom) / 2, zoom });
}
function restoreViewport() {
  const viewport = readLayout().viewport;
  if (viewport) { manualZoom = readLayout().manualZoom ?? false; void setViewport(viewport); }
  else fitCards();
}
const indicators = computed(() => props.projected ? props.indicators ?? {} : Object.fromEntries(scope.value.groups));
const scope = computed(() => mapScope(browseNodes.value, props.edges, open.value));
const trail = computed(() => scope.value.path.map((node) => ({ id: node.id, title: node.title ?? node.id })));
const orphanCount = computed(() => props.projected ? 0 : isolatedMapNodes(props.nodes, props.edges).size);
const selectedNode = ref<string>();
const selectedEdge = ref<string>();
const detail = computed(() => props.projected && !props.notation ? undefined : props.nodes.find((node) => node.id === selectedNode.value));
const link = computed(() => lines.value.find((edge) => edge.id === selectedEdge.value));
const titleOf = computed(() => new Map([
  ...Object.entries(props.endpointTitles ?? {}),
  ...props.nodes.map(node => [node.id, node.title ?? node.id] as const)
]));
const endpointTitle = (id: string) => titleOf.value.get(id) ?? id;
function clearSelection() {
  selectedNode.value = undefined;
  selectedEdge.value = undefined;
}
watch([open, () => scope.value.level, () => props.viewId, () => route.query.depth, () => route.query.cdepth,
  () => route.query.cgroup], () => {
  clearSelection();
  if (props.projected) emit('clear');
});
function enter(id?: string) {
  clearSelection();
  void router.push({ query: { ...route.query, [groupKey.value]: id } });
}
function pickNode(id: string) {
  emit('select', id);
  if (props.projected && !props.notation) {
    selectedEdge.value = undefined;
    selectedNode.value = id;
    return;
  }
  clearSelection();
  selectedNode.value = id;
  rememberSelection(id);
}
function pickEdge(edge: { id: string }) {
  cancelClick();
  const line = lines.value.find((item) => item.id === edge.id);
  if (props.projected && !props.inspectLines && line?.members.length === 1) {
    const member = line.members[0]!;
    return emit('relation', member.from, member.to, member.type);
  }
  clearSelection();
  selectedEdge.value = edge.id;
  rememberSelection(undefined, line?.members[0]?.members[0]?.originalId);
}
function openNode(id: string) {
  cancelClick();
  if (props.projected) emit('open', id);
  else if (scope.value.groups.has(id)) enter(id);
}
function canOpenNode(id: string) {
  return props.projected ? props.indicators?.[id]?.expandable === true : scope.value.groups.has(id);
}
let pendingClick: ReturnType<typeof setTimeout> | undefined;
function cancelClick() {
  clearTimeout(pendingClick);
  pendingClick = undefined;
}
onBeforeUnmount(cancelClick);
watch(storageKey, cancelClick);
function clickCard(id: string) {
  cancelClick();
  if (canOpenNode(id) && !props.selectArea) pendingClick = setTimeout(() => pickNode(id), 280);
  else pickNode(id);
}
function activateNode(id: string) {
  pickNode(id);
}
const visibleNodes = computed(() => props.projected ? props.nodes : scope.value.nodes);
const relations = computed(() => props.projected
  ? props.edges.map((edge) => ({ ...edge, members: [edge] }))
  : scope.value.edges);
const hiddenLevels = ref<number[]>([]);
const hiddenTypes = ref<string[]>([]);
const projectedDepth = computed(() => props.frameTitle ? 2 : 1);
const linkLevel = (edge: FlowRelation) => props.projected
  ? (props.indicators?.[edge.from]?.children && props.indicators?.[edge.to]?.children ? 1 : projectedDepth.value)
  : relationLevel(edge, scope.value.nodeDepths);
const linkType = (edge: FlowRelation) => edge.filterType ?? edge.type;
const bidirectional = (edge: FlowRelation) =>
  edge.filterType === 'both' || Boolean(standard.value.edgeKinds.find((kind) => kind.id === edge.type)?.twoWay);
const lineLevels = computed(() => [...new Set(props.edges.map(linkLevel))].sort((a, b) => a - b));
const lineTypes = computed(() => [...new Set(props.edges.map(linkType))]);
function lineTypeTitle(type: string) {
  if (props.notation) return standard.value.edgeKinds.find((kind) => kind.id === type)?.title ?? type;
  if (props.projected) return t('mapGraph.projectedLink.' + type);
  return standard.value.edgeKinds.find((kind) => kind.id === type)?.title ?? type;
}
function toggleFilter<T extends string | number>(hidden: T[], value: T, shown: boolean) {
  return shown ? hidden.filter((item) => item !== value) : [...hidden, value];
}
const fullLines = computed(() => simpleMapLines(
  relations.value, bidirectional,
  (edge) => edge.members.length
));
const lines = computed(() => simpleMapLines(
  filterMapRelations(relations.value, (member) =>
    !hiddenLevels.value.includes(linkLevel(member)) && !hiddenTypes.value.includes(linkType(member))),
  bidirectional,
  (edge) => edge.members.reduce((count, member) => count + (member.count ?? 1), 0),
  (edge) => Math.min(...edge.members.map(linkLevel))
));
function rememberSelection(node?: string, edge?: string) {
  if (props.linkedView) void router.replace({ query: { ...route.query, node, edge } });
}
function dismissInspector() {
  cancelClick();
  const prior = selectedNode.value;
  if (prior) nextTick(() => fullscreenRoot.value?.querySelector<HTMLElement>('[data-card="' + CSS.escape(prior) + '"]')?.focus({ preventScroll: true }));
  clearSelection();
  rememberSelection();
}
watch([() => route.query.node, () => route.query.edge, lines], ([node, edge]) => {
  if (!props.linkedView) return;
  selectedNode.value = typeof node === 'string' ? node : undefined;
  selectedEdge.value = typeof edge === 'string'
    ? lines.value.find(line => line.members.some(item => item.members.some(member => member.originalId === edge)))?.id
    : undefined;
}, { immediate: true });
const hoveredEdge = ref('');
function relationLabel(members: FlowRelation[]) {
  const types = [...new Set(members.map(member => lineTypeTitle(member.type)))];
  if (members.length === 1) {
    const text = members[0]?.summary?.trim() || types[0] || '';
    return text.length > 36 ? text.slice(0, 35) + '…' : text;
  }
  const label = types.slice(0, 2).join(' / ');
  return `${label}${types.length > 2 ? '…' : ''} · ${members.length}`;
}
const graph = computed(() => {
  const ids = new Set(visibleNodes.value.map((node) => node.id));
  return {
    nodes: visibleNodes.value.map((node) => {
      const card = flowNode(node, standard.value, mode.value === 'dark' ? 'dark' : 'light');
      const style = props.notation?.nodes.find(item => item.id === node.kind);
      return style ? { ...card, data: { ...card.data, color: style.color } } : card;
    }),
    edges: fullLines.value.filter((line) => ids.has(line.from) && ids.has(line.to))
      .map((line) => ({ id: line.id, source: line.from, target: line.to }))
  };
});
const placed = shallowRef<FlowNode[]>([]);
const expanded = ref(new Set<string>());
const expansions = new Map<string, Set<string>>();
watch(storageKey, (key, previous) => {
  expansions.set(previous, expanded.value);
  expanded.value = expansions.get(key) ?? new Set<string>();
});
const targetCards = computed(() => {
  const cards = expandedCards(placed.value, expanded.value);
  if (!expanded.value.size || !frameNodes.value.some(node => node.parent)) return cards;
  return displaceMapNodes(frameNodes.value, cards, externalNodes.value, expanded.value, expanded.value);
});
const animated = shallowRef<FlowNode[]>();
const displayed = computed(() => animated.value ?? targetCards.value);
let motion = 0;
function stopMotion() {
  cancelAnimationFrame(motion);
  animated.value = undefined;
}
onBeforeUnmount(stopMotion);
watch(targetCards, (cards, previous) => {
  const from = animated.value ?? previous;
  stopMotion();
  const fixed = drag?.members ?? movingIds;
  movingIds = new Set();
  if (!from.length || cards.length !== from.length || cards.some((n, i) => n.id !== from[i]?.id) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (cards.every((n,i) => fixed.has(n.id) ||
      (n.position.x === from[i]!.position.x && n.position.y === from[i]!.position.y))) return;
  const started = performance.now();
  const duration = drag || cardDrag ? 80 : 155;
  function tick(now: number) {
    const remaining = Math.max(0, 1 - Math.max(0, now - started) / duration) ** 3;
    if (!remaining) { animated.value = undefined; return; }
    animated.value = cards.map((node, i) => {
      if (fixed.has(node.id)) return node;
      const a = from[i]!.position, b = node.position;
      return { ...node, position: { x: b.x + (a.x - b.x) * remaining, y: b.y + (a.y - b.y) * remaining } };
    });
    motion = requestAnimationFrame(tick);
  }
  tick(started + (drag || cardDrag ? 10 : 0));
});
function toggleCard(id: string) {
  if (expanded.value.has(id)) expanded.value.delete(id);
  else expanded.value.add(id);
  if (manualZoom) void reveal(id);
  else nextTick(fitCards);
}
async function reveal(id: string) {
  await nextTick();
  const el = fullscreenRoot.value?.querySelector<HTMLElement>('[data-card="' + CSS.escape(id) + '"]');
  const box = el?.closest('.vue-flow')?.getBoundingClientRect();
  if (!el || !box) return;
  const r = el.getBoundingClientRect();
  const { x, y, zoom } = flowViewport.value;
  const dx = Math.max(0, box.left + 12 - r.left) - Math.max(0, r.right - box.right + 12);
  const dy = Math.max(0, box.top + 12 - r.top) - Math.max(0, r.bottom - box.bottom + 12);
  if (dx || dy) void setViewport({ x: x + dx, y: y + dy, zoom });
}
watch([selectedNode, selectedEdge, fullscreen], ([id]) => {
  nextTick(() => requestAnimationFrame(() => {
    if (!manualZoom) fitCards();
    else if (id) void reveal(id);
  }));
});
const frameNodes = computed(() => {
  if (props.frameHierarchy) {
    const index = new Map(props.frameHierarchy.map(n => [n.id, n]));
    const keep = new Set<string>();
    for (const card of props.nodes) {
      let node = index.get(card.id);
      while (node && !keep.has(node.id)) {
        keep.add(node.id);
        node = node.parent && !node.external ? index.get(node.parent) : undefined;
      }
    }
    return props.frameHierarchy.filter(n => keep.has(n.id));
  }
  if (!props.frameTitle) return browseNodes.value.map((node) => {
    if (node.id !== open.value) return node;
    const root = { ...node };
    delete root.parent;
    return root;
  });
  const frameId = '__open-group-frame';
  return [{ id: frameId, title: props.frameTitle }, ...props.nodes.map((node) => ({ ...node, parent: frameId }))];
});
const externalNodes = computed(() => props.frameHierarchy
  ? new Set(frameNodes.value.filter((node) => 'external' in node && node.external).map((node) => node.id))
  : props.frameTitle ? new Set(Object.keys(props.indicators ?? {}).filter((id) => props.indicators?.[id]?.muted))
    : scope.value.outside);
const frames = computed(() => mapFrames(frameNodes.value, displayed.value, externalNodes.value, expanded.value)
  .sort((a, b) => (b.right - b.left) * (b.bottom - b.top) - (a.right - a.left) * (a.bottom - a.top)));
let drag: {
  pointer: number; start: NodePosition; original: FlowNode[]; members: Set<string>; moved: boolean;
} | undefined;
let suppressFrameClick = false;

function storePositions(nodes: FlowNode[]) {
  placed.value = nodes;
  saveLayout({ ...readLayout(), exact: true, positions: Object.fromEntries(nodes.map((node) => [node.id, node.position])) });
}
async function publishLayout() {
  const key = storageKey.value;
  if (renderedStorageKey.value !== key || drag) return;
  const snapshot = placed.value;
  const positions = Object.fromEntries(snapshot.map(({ id, position }) => [id, position]));
  saveLayout({ ...readLayout(), positions, exact: true });
  if (await publish(viewKey.value, positions) &&
      storageKey.value === key && placed.value === snapshot) {
    const { viewport } = readLayout();
    saveLayout(viewport ? { viewport } : {});
  }
}
const compactStatus = ref('');
watch(storageKey, () => { compactStatus.value = '' });
async function compactFrame(id: string) {
  const nodes = compactMapFrame(frameNodes.value, placed.value, externalNodes.value, fullLines.value, id, Boolean(props.notation));
  if (nodes === placed.value) {
    if (props.notation) compactStatus.value = t('mapGraph.compactUnchanged');
    return;
  }
  storePositions(nodes);
  if (props.notation) {
    compactStatus.value = t('mapGraph.compactApplied');
    await nextTick();
    void fitView({ padding: 0.15 });
  }
}
function startFrameDrag(event: PointerEvent, id: string) {
  if (event.button !== 0 || drag) return;
  suppressFrameClick = false;
  drag = {
    pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, original: placed.value,
    members: frameMembers(frameNodes.value, id, externalNodes.value), moved: false
  };
  (event.target as HTMLElement).setPointerCapture(event.pointerId);
}
function moveFrameDrag(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointer) return;
  const { start, original, members } = drag;
  const dx = event.clientX - start.x, dy = event.clientY - start.y;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true;
  const zoom = flowViewport.value.zoom;
  const next = original.map((node) => members.has(node.id) ? {
    ...node, position: { x: node.position.x + dx / zoom, y: node.position.y + dy / zoom }
  } : node);
  placed.value = displaceMapNodes(frameNodes.value, next, externalNodes.value, members);
}
function endFrameDrag(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointer) return;
  const { original, moved, members } = drag;
  drag = undefined;
  suppressFrameClick = moved;
  if (!moved) return;
  if (event.type !== 'pointerup' || frameCollision(frameNodes.value, placed.value, externalNodes.value)) placed.value = original;
  else storePositions(clearPassage(members));
}
function clearPassage(fixed: ReadonlySet<string>) {
  const bounds = mapFrames(frameNodes.value, placed.value, externalNodes.value);
  return freeMapPassage(placed.value, lines.value, fixed, bounds.map(frameEndpoint), next =>
    !frameCollision(frameNodes.value, next, externalNodes.value) &&
    mapFrames(frameNodes.value, next, externalNodes.value).every((f,i) => {
      const old = bounds[i];
      return old && f.left === old.left && f.right === old.right && f.top === old.top && f.bottom === old.bottom;
    }));
}
// Vue Flow merges state by ID. A frame must never lend its dimensions or pointer policy to a card.
const frameKeys = computed(() => {
  const keys = new Map<string, string>();
  const occupied = new Set(displayed.value.map(node => node.id));
  for (const frame of frames.value) {
    let key = '__frame__' + frame.id;
    while (occupied.has(key)) key = '_' + key;
    occupied.add(key);
    keys.set(frame.id, key);
  }
  return keys;
});
const canvasNodes = computed(() => [
  ...displayed.value,
  ...frames.value.map((frame) => {
    const bounds = frameEndpoint(frame);
    return { ...bounds, id: frameKeys.value.get(frame.id)!, type: 'frame', draggable: false, style: { pointerEvents: 'none' } };
  })
]);
const arrange = (nodes: FlowNode[], balanceOverview: boolean) =>
  spaceMapGroups(frameNodes.value, nodes, externalNodes.value, fullLines.value, balanceOverview,
    props.notation ? { x: 120, y: 48 } : undefined);
const priorSides = new Map<string,string>();
watch(storageKey, () => priorSides.clear());
const edges = computed(() => {
  const routed = lines.value.map(line => ({
    ...line, from: frameKeys.value.get(line.from) ?? line.from, to: frameKeys.value.get(line.to) ?? line.to
  }));
  const moving = !!(drag || cardDrag || animated.value);
  const routeLine = cardRoutes(canvasNodes.value, routed, expanded.value, moving ? priorSides : new Map(), moving, shapes.value);
  const nodes = new Map(canvasNodes.value.map((node) => [node.id, node]));
  return routed.flatMap((line) => {
    const a = nodes.get(line.from), b = nodes.get(line.to);
    if (!a || !b) return [];
    const { sourceHandle, targetHandle } = mapLinePorts(a, b);
    const { width, opacity } = mapLinkAppearance(line.level, a.type === 'frame' || b.type === 'frame');
    const active = selectedNode.value === line.from || selectedNode.value === line.to;
    const stroke = active ? 'var(--ds-color-accent-text)' : `color-mix(in srgb, var(--ui-text) ${opacity * 100}%, transparent)`;
    const marker = { type: MarkerType.ArrowClosed, color: stroke, width: 8, height: 8, markerUnits: 'userSpaceOnUse' as const };
    const members = line.members.flatMap(item => item.members);
    const summary = props.notation && (members.length > 1 || members.some(member =>
      (member.originalFrom ?? member.from) !== member.from || (member.originalTo ?? member.to) !== member.to));
    const lineStyle = summary ? 'dashed' : props.notation?.edges.find(item => item.id === line.members[0]?.type)?.line;
    const caption = relationLabel(members);
    const label = props.notation
      ? lines.value.length <= 9 || hoveredEdge.value === line.id || selectedEdge.value === line.id ? caption : undefined
      : line.count > 1 ? String(line.count) : undefined;
    return [{
      id: line.id, source: line.from, target: line.to, sourceHandle, targetHandle, type: 'card', data: routeLine(line, mapLinePorts(a, b)),
      markerEnd: marker, ...(line.twoWay ? { markerStart: marker } : {}),
      interactionWidth: props.notation ? 22 : 15,
      ...(props.notation ? { ariaLabel: `${endpointTitle(line.from)} → ${endpointTitle(line.to)}. ${caption}` } : {}),
      style: { stroke, strokeWidth: active ? width + 1.5 : width, strokeDasharray: lineStyle === 'dashed' ? '7 5' : lineStyle === 'dotted' ? '2 4' : undefined },
      ...(label ? { label } : {})
    }];
  });
});
const visiblePorts = computed(() => {
  const result = new Map<string, { top: number; left: number }[]>();
  const positions = new Map(canvasNodes.value.map(node => [node.id, node.position]));
  function add(id: string, x: number, y: number) {
    const origin = positions.get(id);
    if (origin === undefined) return;
    const ports = result.get(id) ?? [];
    ports.push({ top: y - origin.y, left: x - origin.x });
    result.set(id, ports);
  }
  for (const edge of edges.value) {
    add(edge.source, edge.data.x1, edge.data.y1);
    add(edge.target, edge.data.x2, edge.data.y2);
  }
  return result;
});
function downloadSvg() {
  const blob = new Blob([mapSvg(displayed.value, lines.value, frames.value, standard.value, mode.value === 'dark', expanded.value)], { type: 'image/svg+xml' });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = `map-${props.template}.svg`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
const elk = new ELK();
const resetVersion = ref(0);
function resetLayout() {
  saveLayout({ automatic: true });
  ++resetVersion.value;
}

watch([graph, resetVersion, storageKey, sharedPositions], async ([value], _, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  const nodes = props.frameHierarchy && value.nodes.length > 150
    ? seedGroupedMapLayout(value.nodes, frameNodes.value)
    : await layoutWithElk(elk, value.nodes, value.edges, props.notation ? 132 : 54);
  // Domain dependencies point to suppliers. Show suppliers on the left without reversing edges.
  if (props.template === 'domain' && !props.notation && nodes.length) {
    const right = Math.max(...nodes.map(node => node.position.x));
    for (const node of nodes) node.position.x = right - node.position.x;
  }
  const { positions, exact, automatic } = readLayout();
  if (current) {
    drag = undefined;
    cardDrag = undefined;
    stopMotion();
    const saved = positions ?? (automatic ? undefined : sharedPositions.value);
    if (saved && (exact || !positions)) {
      placed.value = restoreMapPositions(arrange(nodes, true), saved, frameNodes.value, externalNodes.value);
    } else {
      const preferred = nodes.map((node) => ({ ...node, position: positions?.[node.id] ?? node.position }));
      placed.value = arrange(preferred, !positions);
    }
    renderedStorageKey.value = storageKey.value;
    await nextTick();
    if (current) restoreViewport();
  }
}, { immediate: true });
const toolbarSize = inject('mapsToolbarSize', 'xs' as 'xs' | 'sm');
</script>

<template>
  <div ref="fullscreenRoot" data-map-fullscreen :data-map-expanded="fullscreen ? '' : undefined"
    :class="fullscreen ? 'fixed inset-0 z-[60] flex flex-col bg-default p-3' : undefined">
    <MapNotation :template="template" :visual-standard="notation ? standard : undefined" />
    <div v-if="projected" data-map-depth-target><slot name="navigation" /></div>
    <MapGraphNavigation v-else :title="mapTitle" :trail="trail" @enter="enter" />
    <div class="relative z-10 mb-3 flex flex-wrap items-center gap-2">
      <UButton v-if="placed.length" :size="toolbarSize" variant="ghost" @click="resetLayout">{{ t('mapGraph.reset') }}</UButton>
      <UButton v-if="placed.length" :size="toolbarSize" variant="ghost" @click="fitCards">{{ t('mapGraph.fit') }}</UButton>
      <UPopover v-if="lineTypes.length" :portal="false">
        <UButton :size="toolbarSize" variant="ghost" icon="i-lucide-list-filter">{{ t('mapGraph.links') }}</UButton>
        <template #content>
          <div class="grid max-h-72 min-w-44 gap-3 overflow-auto p-3">
            <fieldset class="space-y-1">
              <legend class="mb-1 text-xs font-medium text-muted">{{ t('mapGraph.linkLevels') }}</legend>
              <UCheckbox v-for="level in lineLevels" :key="level" :model-value="!hiddenLevels.includes(level)"
                :label="t('mapGraph.currentLevel', { n: level })" :size="toolbarSize"
                @update:model-value="hiddenLevels = toggleFilter(hiddenLevels, level, $event === true)" />
            </fieldset>
            <fieldset class="space-y-1">
              <legend class="mb-1 text-xs font-medium text-muted">{{ t('mapGraph.linkTypes') }}</legend>
              <UCheckbox v-for="type in lineTypes" :key="type" :model-value="!hiddenTypes.includes(type)"
                :label="lineTypeTitle(type)" :size="toolbarSize"
                @update:model-value="hiddenTypes = toggleFilter(hiddenTypes, type, $event === true)" />
            </fieldset>
          </div>
        </template>
      </UPopover>
      <UButton v-if="placed.length" :size="toolbarSize" variant="ghost" icon="i-lucide-download" @click="downloadSvg">{{ t('mapGraph.svg') }}</UButton>
      <UButton v-if="reviewLayout && selectArea && placed.length && renderedStorageKey === storageKey" :size="toolbarSize" variant="soft"
        @click="emit('proposeLayout', Object.fromEntries(placed.map(({ id, position }) => [id, position])))">Предложить раскладку</UButton>
      <UButton v-if="placed.length" :size="toolbarSize" variant="ghost" :icon="fullscreen ? 'i-lucide-minimize' : 'i-lucide-maximize'"
        :aria-pressed="fullscreen" @click="toggleFullscreen">{{ t(fullscreen ? 't83.m2.fs.exit' : 't83.m2.fs.enter') }}</UButton>
      <span v-if="orphanCount" class="text-xs text-warning">{{ t('mapGraph.orphans', { n: orphanCount }) }}</span>
      <UPopover v-if="projectId && !reviewLayout" :portal="false">
        <UButton :size="toolbarSize" variant="ghost" icon="i-lucide-history">{{ t('mapGraph.history') }}</UButton>
        <template #content>
          <div class="w-72 space-y-2 p-3">
            <UButton v-if="!reviewLayout && shared?.canPublish" :size="toolbarSize" :loading="publishing"
              :disabled="sharedPending || !placed.length || renderedStorageKey !== storageKey" @click="publishLayout">{{ t('mapGraph.publishLayout') }}</UButton>
            <p v-if="presentationIssue" role="status" class="text-xs text-warning">{{ t('mapGraph.presentation.' + presentationIssue) }}</p>
            <UButton v-if="presentationIssue === 'load'" :size="toolbarSize" variant="ghost" @click="load">{{ t('mapGraph.retryHistory') }}</UButton>
            <p v-else-if="shared && !shared.history.length" class="text-xs text-muted">{{ t('mapGraph.historyEmpty') }}</p>
            <ol v-else class="max-h-64 space-y-2 overflow-auto text-sm">
              <li v-for="(entry, index) in shared?.history" :key="index" class="border-b border-default pb-1">
                <span>{{ t('mapGraph.history.' + entry.kind) }} · {{ entry.accountId }}<template v-if="entry.recordId"> · {{ entry.recordId }}</template></span>
                <time :datetime="entry.at" class="block text-xs text-muted">{{ new Date(entry.at).toLocaleString() }}</time>
              </li>
            </ol>
          </div>
        </template>
      </UPopover>
      <slot name="toolbar" />
      <span v-if="compactStatus" role="status" class="text-xs text-muted">{{ compactStatus }}</span>
    </div>
    <div class="relative isolate overflow-hidden rounded-lg border border-default" style="background-image: radial-gradient(var(--ui-border) 0.8px, transparent 0.8px); background-size: 18px 18px"
      :class="[fullscreen ? 'min-h-0 flex-1' : 'aspect-video min-h-64 w-full max-h-[75vh]', (detail || link) && 'md:pr-80']">
      <aside v-if="detail || link" class="absolute inset-y-0 right-0 z-20 w-full max-w-xs space-y-3 overflow-auto break-words [overflow-wrap:anywhere] border-l border-default bg-elevated p-5 shadow-sm" :aria-label="t('mapGraph.inspector')">
        <UButton class="float-right" icon="i-lucide-x" :aria-label="t('mapGraph.close')" variant="ghost" @click="dismissInspector" />
        <template v-if="detail">
          <div class="flex items-center gap-3">
            <UIcon :name="canOpenNode(detail.id) ? 'i-lucide-layers' : displayed.find(n => n.id === detail.id)?.data.icon || 'i-lucide-box'" class="size-8 shrink-0 text-primary" />
            <UBadge variant="soft">{{ nodeStyles.get(detail.kind ?? '')?.title || displayed.find(n => n.id === detail.id)?.data.kindTitle || detail.kind }}{{ indicators[detail.id]?.muted ? ' · Внешний' : '' }}</UBadge>
          </div>
          <h3 class="text-xl font-bold tracking-tight">{{ detail.title ?? detail.id }}</h3>
          <p v-if="detail.summary" class="text-sm leading-6">{{ detail.summary }}</p>
          <UButton v-if="canOpenNode(detail.id) && detail.id !== open && !selectArea" class="mt-2" @click="openNode(detail.id)">{{ t('mapGraph.open') }}</UButton>
          <slot name="node-details" :node="detail" :select="pickNode" />
        </template>
        <template v-else-if="link">
          <h3 class="pr-8 font-semibold">{{ endpointTitle(link.from) }} {{ link.twoWay ? '↔' : '→' }} {{ endpointTitle(link.to) }}</h3>
          <ul class="mt-3 space-y-3 text-sm">
            <li v-for="(member, index) in link.members.flatMap(item => item.members)" :key="index" class="border-t border-default pt-2">
              <p class="font-medium">{{ lineTypeTitle(member.type) }}</p>
              <p class="text-muted">{{ endpointTitle(member.originalFrom ?? member.from) }} → {{ endpointTitle(member.originalTo ?? member.to) }}</p>
              <p v-if="member.summary">{{ member.summary }}</p>
              <slot name="edge-details" :member="member" />
            </li>
          </ul>
        </template>
      </aside>
      <VueFlow v-if="placed.length"
        :class="{ 'maps-v2-area-selection': selectArea }"
        :id="flowId" :nodes="canvasNodes" :edges="edges" :nodes-connectable="false" :nodes-draggable="true" :elements-selectable="selectArea ?? false"
        :selection-key-code="selectArea ? undefined : false"
        @selection-end="selectArea && emit('selectArea', getSelectedNodes.map(node => node.id))"
        @node-click="clickCard($event.node.id)" @edge-click="pickEdge($event.edge)"
        @edge-mouse-enter="hoveredEdge = $event.edge.id" @edge-mouse-leave="hoveredEdge = ''"

        @pane-click="dismissInspector(); emit('clear')"
        @node-drag-start="startCardDrag" @node-drag="moveCards($event.nodes)"
        @node-drag-stop="moveCards($event.nodes, true)" @pointercancel.capture="cancelCardDrag"
        :delete-key-code="null" :min-zoom="0.1" @nodes-initialized="restoreViewport"
        @wheel.capture="manualZoom = true" @click.capture="($event.target as Element).closest('.vue-flow__controls') && (manualZoom = true)"
        @viewport-change-end="saveLayout({ ...readLayout(), manualZoom, viewport: $event })"
      >
        <template #zoom-pane>
          <div v-for="frame in frames" :key="frame.id" class="nodrag nopan pointer-events-auto absolute -z-10 cursor-grab touch-none rounded-lg border border-accented px-2 text-xs text-highlighted active:cursor-grabbing"
            @pointerdown.stop="startFrameDrag($event, frame.id)" @pointermove="moveFrameDrag"
            @pointerup.stop="endFrameDrag" @pointercancel="endFrameDrag" @lostpointercapture="endFrameDrag"
            :style="{ left: frame.left + 'px', top: frame.top + 'px', width: (frame.right - frame.left) + 'px', height: (frame.bottom - frame.top) + 'px' }">
            <span v-for="(port, i) of visiblePorts.get(frameKeys.get(frame.id)!)" :key="i" aria-hidden="true"
              class="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-current bg-default"
              :style="{ top: (port.top - 1) + 'px', left: (port.left - 1) + 'px' }" />
            <div class="flex items-center justify-between gap-1">
              <button v-if="!projected" type="button" class="min-w-0 truncate text-left"
                :title="frame.title" @click.stop="(!suppressFrameClick || $event.detail === 0) && pickNode(frame.id)"
                @dblclick.stop="!suppressFrameClick && openNode(frame.id)">{{ frame.title }}</button>
              <div v-else class="truncate" :title="frame.title">{{ frame.title }}</div>
              <button type="button" class="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-primary/15"
                :title="t('mapGraph.compactGroup')" :aria-label="t('mapGraph.compactGroup')"
                @pointerdown.stop @dblclick.stop @click.stop="compactFrame(frame.id)">
                <UIcon name="i-lucide-minimize-2" class="size-3" />
              </button>
            </div>
          </div>
        </template>
        <template #edge-card="edge">
          <BaseEdge :id="edge.id" :path="edge.data.path" :style="edge.style" :marker-end="edge.markerEnd" :marker-start="edge.markerStart"
            :label="edge.label" :label-x="edge.data.x" :label-y="edge.data.y" :interaction-width="22" />
        </template>
        <template #node-frame>
          <Handle id="in" type="target" :position="Position.Left" class="opacity-0" />
          <Handle id="out" type="source" :position="Position.Right" class="opacity-0" />
          <Handle id="out-left" type="source" :position="Position.Left" class="opacity-0" />
          <Handle id="in-right" type="target" :position="Position.Right" class="opacity-0" />
        </template>
        <template #node-map="{ data, id }">
          <div class="relative flex h-[84px] w-[240px] flex-col justify-center px-7 text-left" :data-card="id"
            role="button" tabindex="0" :aria-label="data.title" @dblclick.stop="canOpenNode(id) && !selectArea && openNode(id)"
            :class="{ 'cursor-zoom-in': canOpenNode(id), 'cursor-pointer': !canOpenNode(id), 'pt-5': shapes.get(data.kind) === 'person', 'opacity-60': scope.outside.has(id) || props.indicators?.[id]?.muted }"
            @keydown.enter.self.stop.prevent="activateNode(id)" @keydown.space.self.stop.prevent="activateNode(id)">
            <svg viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true" class="pointer-events-none absolute inset-0 -z-10 size-full overflow-visible"
              :style="expanded.has(id) && (shapes.get(data.kind) ?? 'rounded') === 'rounded' ? { height: (84 + CARD_EXTRA) + 'px' } : undefined">
              <path :d="MAP_SHAPES[shapes.get(data.kind) ?? 'rounded']" :fill="'color-mix(in srgb, ' + data.color + ' 9%, var(--ui-bg))'" :stroke="data.color" :stroke-width="selectedNode === id ? 4 : 2" vector-effect="non-scaling-stroke" />
            </svg>
            <div class="pointer-events-none absolute flex min-w-0 items-center gap-2" :style="textBox(data.kind)">
              <UIcon :name="canOpenNode(id) ? 'i-lucide-layers' : data.icon && data.icon !== 'i-lucide-circle' ? data.icon : 'i-lucide-box'" class="size-7 shrink-0 text-highlighted" />
              <div class="min-w-0 flex-1">
                <p class="truncate text-[11px] leading-4 text-muted">{{ notation || !canOpenNode(id) ? data.kindTitle : t('mapGraph.groupKind') }}
                  <span v-if="indicators[id]?.muted"> · Внешний</span>
                  <span v-if="indicators[id]?.expandable && indicators[id]?.children"> · ↳ {{ indicators[id]?.children }}</span>
                </p>
                <p class="line-clamp-2 break-words text-[15px] font-bold leading-[18px] tracking-tight" :title="data.title">{{ data.title }}</p>
                <p v-if="!notation && indicators[id]?.children !== undefined" class="text-[11px] text-muted">{{ indicators[id]?.children }} · ↓{{ indicators[id]?.incoming ?? 0 }} ↑{{ indicators[id]?.outgoing ?? 0 }}</p>
              </div>
            </div>
            <button type="button" class="nodrag absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 hover:bg-elevated"
              :aria-expanded="expanded.has(id)" :aria-label="'Описание · ' + data.title" @click.stop="toggleCard(id)" @dblclick.stop>
              <UIcon :name="expanded.has(id) ? 'i-lucide-chevron-up' : 'i-lucide-chevron-right'" class="block size-5" />
            </button>
            <div v-if="expanded.has(id)" class="absolute inset-x-0 top-full flex flex-col justify-between rounded-b-xl p-2 text-sm"
              :class="(shapes.get(data.kind) ?? 'rounded') === 'rounded' ? 'mx-2 border-t border-default' : 'border bg-default'"
              :style="{ height: CARD_EXTRA + 'px' }">
              <p class="line-clamp-3 break-words">{{ data.summary || t('mapGraph.noSummary') }}</p>
              <button v-if="canOpenNode(id) && id !== open && !selectArea" type="button" class="nodrag rounded border py-1 font-semibold" @click.stop="openNode(id)" @dblclick.stop>{{ t('mapGraph.open') }}</button>
            </div>
            <span v-for="(port, i) of visiblePorts.get(id)" :key="i" aria-hidden="true"
              class="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-default"
              :style="{ top: port.top + 'px', left: port.left + 'px', borderColor: data.color }" />
            <Handle id="in" type="target" :position="Position.Left" class="opacity-0" />
            <Handle id="out" type="source" :position="Position.Right" class="opacity-0" />
            <Handle id="out-left" type="source" :position="Position.Left" class="opacity-0" />
            <Handle id="in-right" type="target" :position="Position.Right" class="opacity-0" />
          </div>
        </template>
        <Controls :show-interactive="false" />
      </VueFlow>
    </div>
  </div>
</template>

<style scoped>
:deep(.vue-flow__edge-textbg) { fill: var(--ui-bg); }
:deep(.vue-flow__edge-text) { fill: var(--ui-text); }
.maps-v2-area-selection :deep(.vue-flow__nodesselection-rect) { pointer-events: none; }
</style>
