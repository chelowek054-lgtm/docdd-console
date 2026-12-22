/** Масштаб вкладок и элементов управления картами. Содержимое графа масштабируется отдельно. */
export const mapControlSize = 'sm' as const;
export const mapButtonProps = {
  size: mapControlSize,
  ui: { leadingIcon: 'size-4', trailingIcon: 'size-4' }
};
