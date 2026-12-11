import type { MapV2Kind, MapV2TemplateRules } from './graph';
import { mapV2TemplateRules, type MapV2EdgeStyle, type MapV2NodeStyle, type MapV2TemplateDefinition } from './template-definition';

const node = (id: string, title: string, shape: MapV2NodeStyle['shape'], color = '#64748b'): MapV2NodeStyle =>
  ({ id, title, shape, color });
const edge = (id: string, title: string, line: MapV2EdgeStyle['line'] = 'solid'): MapV2EdgeStyle =>
  ({ id, title, line });
const group = node('group', 'Группа', 'package');

export const MAP_V2_NOTATION: Readonly<Record<MapV2Kind, MapV2TemplateDefinition>> = {
  strategic: {
    title: 'Стратегическая карта',
    nodes: [group, node('capability', 'Возможность', 'rect'), node('goal', 'Цель', 'hexagon', '#8b5cf6'),
      node('metric', 'Показатель', 'note', '#0d9488'), node('initiative', 'Инициатива', 'rounded')],
    edges: [edge('depends', 'Зависит от'), edge('supports', 'Поддерживает'),
      edge('develops', 'Развивает'), edge('measures', 'Измеряет')],
    requireNodeDescriptions: false, requireEdgeDescriptions: false
  },
  domain: {
    title: 'Доменная карта',
    nodes: [group, node('context', 'Контекст', 'package', '#7c3aed'), node('aggregate', 'Агрегат', 'rect'),
      node('event', 'Событие', 'circle', '#0d9488'), node('command', 'Команда', 'rounded'),
      node('policy', 'Политика', 'hexagon', '#8b5cf6'), node('rule', 'Правило', 'note', '#8b5cf6')],
    edges: [edge('triggers', 'Запускает'), edge('depends', 'Зависит от'), edge('governs', 'Ограничивает'),
      edge('addresses', 'Адресована'), edge('produces', 'Порождает'), edge('reacts', 'Реагирует на')],
    requireNodeDescriptions: false, requireEdgeDescriptions: false
  },
  codebase: {
    title: 'Кодовая база',
    nodes: [group, node('module', 'Модуль', 'package'), node('file', 'Файл', 'note'),
      node('symbol', 'Символ', 'rect'), node('build-target', 'Цель сборки', 'rect')],
    edges: [edge('imports', 'Импортирует'), edge('calls', 'Вызывает'), edge('references', 'Ссылается на', 'dotted'),
      edge('build-depends', 'Зависит при сборке'), edge('implements', 'Реализует')],
    requireNodeDescriptions: false, requireEdgeDescriptions: false
  },
  sysdesign: {
    title: 'Системный дизайн',
    nodes: [group, node('system', 'Система', 'package'), node('component', 'Компонент', 'rect'),
      node('interface', 'Интерфейс', 'hexagon', '#0d9488'), node('database', 'Хранилище', 'cylinder', '#0d9488'),
      node('queue', 'Очередь', 'queue', '#0d9488'), node('external', 'Внешняя система', 'cloud'),
      node('environment', 'Окружение', 'package')],
    edges: [edge('calls', 'Вызывает'), edge('reads', 'Читает из'), edge('writes', 'Пишет в'),
      edge('publishes', 'Публикует в'), edge('consumes', 'Потребляет из'), edge('deploys', 'Развёрнут в', 'dotted')],
    requireNodeDescriptions: false, requireEdgeDescriptions: false
  },
  custom: {
    title: 'Кастомная карта',
    nodes: [group, node('item', 'Элемент', 'rect')],
    edges: [edge('relates', 'Связан с')],
    requireNodeDescriptions: false, requireEdgeDescriptions: false
  }
};

export const MAP_V2_TEMPLATES = Object.fromEntries(
  Object.entries(MAP_V2_NOTATION).map(([kind, notation]) => [kind, mapV2TemplateRules(notation)])
) as Readonly<Record<MapV2Kind, MapV2TemplateRules>>;
