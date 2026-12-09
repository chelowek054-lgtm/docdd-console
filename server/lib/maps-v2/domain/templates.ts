import type { MapV2Kind, MapV2TemplateRules } from './graph';

export const MAP_V2_TEMPLATES: Readonly<Record<MapV2Kind, MapV2TemplateRules>> = {
  strategic: { nodeTypes: ['group', 'capability'], edgeTypes: ['depends', 'supports'] },
  domain: { nodeTypes: ['group', 'context', 'aggregate', 'event', 'command', 'policy', 'rule'], edgeTypes: ['triggers', 'depends', 'governs'] },
  codebase: { nodeTypes: ['group', 'module', 'file'], edgeTypes: ['imports', 'calls'] },
  sysdesign: { nodeTypes: ['group', 'component', 'database', 'queue', 'external'], edgeTypes: ['calls', 'reads', 'writes', 'publishes'] },
  custom: { nodeTypes: ['group', 'item'], edgeTypes: ['relates'] }
};
