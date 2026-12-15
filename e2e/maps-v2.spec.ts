import { expect, test, type Page } from '@playwright/test';

const path = '/projects/browser-maps/maps-v2';
const api = '/api' + path;

async function login(page: Page, login: string) {
  const response = await page.request.post('/api/auth/login', { data: { login, password: 'fixture-password' } });
  expect(response.ok()).toBe(true);
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Карты V2' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Alpha( edited)?$/ })).toBeVisible();
}

test('selects and edits nodes, reviews a team layout, and previews template changes', async ({ page, browser }) => {
  await login(page, 'reviewer');
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Добавить узел' }) });
  const canvas = form.locator('.vue-flow');
  const alpha = canvas.locator('.vue-flow__node[data-id="alpha"]');
  const beta = canvas.locator('.vue-flow__node[data-id="beta"]');
  await expect(alpha).toBeVisible();
  await expect(beta).toBeVisible();
  await alpha.scrollIntoViewIfNeeded();
  await expect(alpha).toBeInViewport();
  await expect(beta).toBeInViewport();
  const [a, b] = await Promise.all([alpha.boundingBox(), beta.boundingBox()]);
  if (!a || !b) throw new Error('Canvas nodes have no bounds');
  await page.keyboard.down('Shift');
  try {
    await page.mouse.move(Math.min(a.x, b.x) - 6, Math.min(a.y, b.y) - 6);
    await page.mouse.down();
    await page.mouse.move(Math.max(a.x + a.width, b.x + b.width) + 6,
      Math.max(a.y + a.height, b.y + b.height) + 6, { steps: 15 });
    await page.mouse.up();
  } finally {
    await page.keyboard.up('Shift');
  }
  await expect(form.getByRole('checkbox', { name: 'Выбрать узел Alpha' })).toBeChecked();
  await expect(form.getByRole('checkbox', { name: 'Выбрать узел Beta' })).toBeChecked();
  await expect(form.getByRole('button', { name: 'Объединить выбранные узлы' })).toBeVisible();

  await alpha.click();
  await form.getByLabel('Название узла', { exact: true }).first().fill('Alpha edited');
  await expect(alpha).toContainText('Alpha edited');
  await form.getByRole('button', { name: 'Сохранить', exact: true }).first().click();
  await expect.poll(async () => (await (await page.request.get(api + '/sample?view=full')).json()).graph.nodes[0].title)
    .toBe('Alpha edited');
  await page.reload();

  const editor = await browser.newPage({ baseURL: new URL(page.url()).origin });
  try {
    await login(editor, 'editor');
    await editor.getByRole('button', { name: 'Редактировать', exact: true }).click();
    await editor.getByLabel('Логин проверяющего').fill('reviewer');
    const node = editor.locator('form .vue-flow__node[data-id="alpha"]');
    await node.scrollIntoViewIfNeeded();
    const position = await node.evaluate(element => getComputedStyle(element).transform);
    const box = await node.boundingBox();
    if (!box) throw new Error('Draggable node has no bounds');
    await editor.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await editor.mouse.down();
    await editor.mouse.move(box.x + box.width / 2 + 55, box.y + box.height / 2 + 25, { steps: 10 });
    await editor.mouse.up();
    await expect.poll(() => node.evaluate(element => getComputedStyle(element).transform)).not.toBe(position);
    const moved = await node.evaluate(element => {
      const transform = new DOMMatrixReadOnly(getComputedStyle(element).transform);
      return { x: transform.e, y: transform.f };
    });
    await editor.getByRole('button', { name: 'Предложить раскладку' }).click();
    await expect(editor.getByRole('button', { name: 'Просмотреть изменения · Canvas fixture' })).toBeVisible();
    expect((await (await page.request.get(api + '/sample')).json()).map.layout).toBeUndefined();

    await page.reload();
    await page.getByRole('button', { name: 'Просмотреть изменения · Canvas fixture' }).click();
    const review = page.getByRole('dialog', { name: 'Было / Стало' });
    await expect(review.locator('.vue-flow__node[data-id="alpha"]')).toHaveCount(2);
    await review.getByRole('button', { name: 'Подтвердить', exact: true }).click();
    await expect(review).toBeHidden();
    const published = (await (await page.request.get(api + '/sample')).json()).map.layout.root.alpha;
    expect(published.x).toBeCloseTo(moved.x, 2);
    expect(published.y).toBeCloseTo(moved.y, 2);
  } finally {
    await editor.close();
  }

  await page.getByRole('button', { name: 'Редактировать шаблон' }).click();
  const template = page.locator('form').filter({ has: page.getByRole('button', { name: 'Сохранить версию шаблона' }) });
  const preview = template.locator('svg[aria-label="Предпросмотр формы"] path').first();
  const before = await preview.getAttribute('d');
  await template.getByLabel('Форма', { exact: true }).first().click();
  await page.getByRole('option', { name: 'circle', exact: true }).click();
  await expect(preview).not.toHaveAttribute('d', before ?? '');
  await template.getByLabel('Цвет', { exact: true }).first().fill('#aa3377');
  await expect(preview).toHaveAttribute('stroke', '#aa3377');
  await template.getByRole('button', { name: 'Сохранить версию шаблона' }).click();
  await expect(template).toBeHidden();
  await expect(page.locator('.vue-flow__node[data-id="alpha"] path[stroke="#aa3377"]')).toBeVisible();
  await page.getByRole('button', { name: 'Редактировать шаблон' }).click();
  await expect(preview).toHaveAttribute('stroke', '#aa3377');
});

test('Рыба → питание → источник и возврат, доступ ограничен с обеих сторон', async ({ page }) => {
  await login(page, 'editor');
  const response = await page.request.get(api + '/sample');
  expect(response.ok()).toBe(true);
  expect((await response.json()).links).toEqual([]);
  await login(page, 'reviewer');
  await page.goto(path + '?map=water&node=fish');
  await page.getByRole('link', { name: /Перейти к питанию/ }).click();
  await expect(page).toHaveURL(/edge=ration/);
  const source = page.getByRole('link', { name: /Изучить источник/ });
  await source.click();
  await expect(page).toHaveURL(/records\/D-0016/);
  await page.goBack();
  await expect(source).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('link', { name: /Перейти к питанию/ })).toBeVisible();
});

test('публикация перехода из инспектора', async ({ page }) => {
  await login(page, 'reviewer');
  await page.goto(path + '?map=water&node=fish');
  const panel = page.locator('aside').filter({ hasText: 'Рыба' });
  await panel.getByText('Добавить переход', { exact: true }).click();
  await panel.getByLabel('Подпись перехода').fill('Смотреть пищевую сеть');
  await panel.getByLabel('Целевая карта').selectOption('trophic');
  await panel.getByRole('button', { name: 'Опубликовать' }).click();
  await expect(panel.getByRole('link', { name: /Смотреть пищевую сеть/ })).toBeVisible();
});

test('шеврон, выбор и закрытие инспектора работают независимо', async ({ page }) => {
  await login(page, 'reviewer');
  const card = page.locator('[data-card="alpha"]');
  const toggle = card.getByRole('button', { name: /^Описание · Alpha/ });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await card.press('Enter');
  await expect(page.locator('aside').filter({ hasText: /Alpha/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});

test('reopens System Design groups after returning through breadcrumbs', async ({ page }) => {
  await login(page, 'reviewer');
  const nodes = ['server', 'client'].flatMap(id => [
    { id, title: id, kind: 'group' },
    { id: id + '-child', title: id + ' child', kind: 'component', parent: id }
  ]);
  await page.route('**/map?kind=sysdesign', route => route.fulfill({ json: { sysdesign: { nodes, standards: [], relations: [] } } }));
  await page.goto('/projects/browser-maps/maps?rmap=sysdesign');
  const graph = page.locator('[data-map-fullscreen]');
  for (const id of ['server', 'client', 'server']) {
    await graph.locator(`[data-card][aria-label="${id}"]`).dblclick();
    await expect(graph.locator(`[data-card][aria-label="${id} child"]`)).toBeVisible();
    await graph.locator('nav button').first().click();
    await expect(page).not.toHaveURL(/group-sysdesign/);
  }
  await graph.locator('[data-card][aria-label="server"]').click();
  await expect(graph.locator('aside')).toContainText('server');
});

test('opens code groups on direct load and after breadcrumb return', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await login(page, 'reviewer');
  await page.goto('/projects/browser-maps/maps?view=groups');
  const graph = page.locator('[data-map-fullscreen]');
  const cli = graph.locator('[data-card][aria-label="cli"]');
  for (let i = 0; i < 2; i++) {
    await expect(cli).toBeVisible({ timeout: 15000 });
    await cli.dblclick();
    await expect(page).toHaveURL(/[?&]group=cli/);
    await expect(cli).toHaveCount(0);
    await graph.locator('nav button').first().click();
    await expect(cli).toBeVisible();
  }
  expect(errors).toEqual([]);
});
