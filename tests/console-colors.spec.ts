import { expect, it } from 'vitest';
import { designTokens } from '../app/design-tokens';
import { contrastRatio } from '../server/lib/design';

const { palette, themes } = designTokens;
const colors = {
  ...palette,
  contrast: { ...palette.dark, ...themes.contrast.palette },
  oled: { ...palette.dark, ...themes.oled.palette }
};

for (const [name, theme] of Object.entries(colors)) {
  it(`D-0023 · ${name} · действия, ссылки и фокус`, () => {
    const minimum = name === 'contrast' ? 7 : 4.5;
    expect(contrastRatio(theme.onAccent, theme.accent)).toBeGreaterThanOrEqual(minimum);
    expect(theme.accent).not.toBe(theme.ok);
    for (const bg of [theme.bg, theme.surface, theme.surfaceAlt]) {
      expect(contrastRatio(theme.accentText, bg)).toBeGreaterThanOrEqual(minimum);
      expect(contrastRatio(theme.focus, bg)).toBeGreaterThanOrEqual(3);
    }
  });
}
