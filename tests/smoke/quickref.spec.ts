import { expect, test } from '@playwright/test';
import { everyControlNamed, ticks } from './helpers';

test('스모크: 교신 빠른 참조와 열린 대화상자 단축키 차단', async ({ page }) => {
  await page.goto('/?seed=20261106');
  await expect(page.getByRole('banner')).toBeVisible();

  const trigger = page.getByRole('button', { name: '교신 절차', exact: true });
  const dialog = page.getByRole('dialog', { name: '교신 빠른 참조' });
  const ranking = page.getByRole('dialog', { name: '랭킹' });
  const bino = page.getByRole('button', { name: '쌍안경', includeHidden: true });
  const laseReadout = page.getByRole('group', { name: '레이저 측정' });

  // Sibling button below 작전 준비 inside [data-panel="input"] (visible in 훈련 mode on load).
  await expect(trigger).toBeVisible();
  await expect(page.getByRole('region', { name: '작전 준비' }).getByRole('button', { name: '교신 절차' })).toHaveCount(0);
  await expect(page.locator('[data-panel="input"]').getByRole('button', { name: '교신 절차', exact: true })).toBeVisible();
  // Switch to 표준 before scanning controls so software 3D preview does not slow down the prep checks.
  await page.getByRole('button', { name: '표준', exact: true }).click();
  await expect(page.locator('output:not([aria-live="off"])')).toHaveCount(0);
  await everyControlNamed(page);

  // Open via click -> 3 static sections sourced from RADIO_GRAMMAR -> close via 닫기 -> focus returns to trigger.
  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('section')).toHaveCount(3);
  await expect(dialog).toContainText('기러기, 여기는 갈매기, 조정, 이상.');
  await expect(dialog).toContainText('좌표 찰리호텔 넷칠둘공 삼공오공, 이상.');
  await expect(dialog).toContainText('순발신관');
  await expect(dialog).toContainText('실전 복창');
  const close = dialog.getByRole('button', { name: '닫기', exact: true });
  await expect(dialog.locator('button, input, select, textarea')).toHaveCount(1);
  await expect(close).toBeVisible();
  await close.click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  // Open via keyboard Enter -> close via Escape -> focus returns to trigger.
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  // Start in 표준 mode: open QuickRef keeps the simulation clock running and blocks Arrow / B / R shortcuts.
  await page.getByRole('button', { name: '관측소 점령 · 작전 개시' }).click();
  await expect.poll(() => ticks(page)).toBeGreaterThan(0);

  await trigger.click();
  await expect(dialog).toBeVisible();
  const startedAt = await ticks(page);
  await expect.poll(() => ticks(page)).toBeGreaterThan(startedAt + 2);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('b');
  await page.keyboard.press('r');
  await page.waitForTimeout(150);
  await expect(bino).toHaveAttribute('aria-pressed', 'false');
  await expect(laseReadout).toHaveCount(0);

  // Standard pause (covered === true) closes an open QuickRef dialog and hides the trigger; resume restores it.
  await page.getByRole('button', { name: '일시정지', exact: true, includeHidden: true }).evaluate((b: HTMLButtonElement) => b.click());
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeHidden();
  await page.getByRole('button', { name: '재개', exact: true }).click();
  await expect(trigger).toBeVisible();

  // Ranking dialog also blocks Arrow / B / R shortcuts while open.
  await page.getByRole('button', { name: '랭킹', exact: true }).click();
  await expect(ranking).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('b');
  await page.keyboard.press('r');
  await page.waitForTimeout(150);
  await page.keyboard.press('Escape');
  await expect(ranking).toBeHidden();
  await expect(bino).toHaveAttribute('aria-pressed', 'false');
  await expect(laseReadout).toHaveCount(0);

  // Once closed, shortcuts resume normally and aim remained at the opening 0020 mil (no ArrowRight leak).
  await page.keyboard.press('r');
  await expect(laseReadout).toContainText('레이저: 방위각 0020 밀');
  await page.keyboard.press('b');
  await expect(bino).toHaveAttribute('aria-pressed', 'true');

  // 실전 mode: QuickRef opens and R behind the dialog does not spend the laser limit.
  await page.goto('/?seed=20261106');
  await expect(page.getByRole('banner')).toBeVisible();
  await page.getByRole('radiogroup', { name: '모드' }).getByRole('radio', { name: '실전' }).check();
  await page.getByRole('button', { name: '관측소 점령 · 작전 개시' }).click();
  await expect.poll(() => ticks(page)).toBeGreaterThan(0);
  const laserBtn = page.getByRole('button', { name: /^레이저 R · 남은 \d+$/ });
  const initialLaser = await laserBtn.textContent();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('r');
  await page.waitForTimeout(150);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(laserBtn).toHaveText(initialLaser!);
  // Once closed in 실전, R spends one lase (proving the guard actually blocked R while open).
  await page.keyboard.press('r');
  await expect(laserBtn).not.toHaveText(initialLaser!);
});
