import type { InjectionKey } from 'vue';

export const linkEditorKey: InjectionKey<{
  options: () => { id: string; title: string }[];
  reviewerRequired: () => boolean;
  publish: (data: Record<string, unknown>) => Promise<boolean>;
}> = Symbol('mapLinkEditor');
