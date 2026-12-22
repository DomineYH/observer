import { expect, test } from '@playwright/test';
import { speedTo, standardGame } from './helpers';

test('스모크: 점수 내역 — 적의 사격으로 바뀐 점수의 사유와 증감, 합이 점수와 같다 (넓은 화면·좁은 화면, 표준 일시정지)', async ({ page }) => {
  test.setTimeout(180_000); // real time: the first enemy fire is minutes into the operation, at ×8
  await page.goto('/?seed=20261106');
  await standardGame(page);
  const band = page.getByRole('banner');
  const score = band.getByRole('status', { name: '점수' });
  const opener = band.getByRole('button', { name: '점수 내역' });
  const dialog = page.getByRole('dialog', { name: '점수 내역' });
  await opener.click();
  await expect(dialog).toContainText('아직 점수 변동이 없습니다.');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  // At the planned post, with nothing sent, only the enemy changes the score.
  await page.getByRole('button', { name: '관측소 점령 · 작전 개시' }).click();
  await speedTo(page, 8);
  await expect(score).not.toHaveText('0', { timeout: 150_000 });
  await page.getByRole('button', { name: '일시정지' }).click(); // 표준: the view and map are covered, the 머리띠 stays
  const total = Number(await score.textContent());

  const shown = async () => {
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(`합계 ${total}점`);
    const rows = await dialog.getByRole('listitem').allTextContents();
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row).toMatch(/^\d\d:\d\d \S.* [+-]\d+$/);
    expect(rows.reduce((a, r) => a + Number(r.split(' ').at(-1)), 0)).toBe(total);
  };
  await opener.click();
  await shown();
  await dialog.getByRole('button', { name: '닫기' }).click();
  await expect(dialog).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await opener.click();
  await shown();
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});
