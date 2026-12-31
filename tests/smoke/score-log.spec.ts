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

  await test.step('사용 탄 내역은 한 줄 머리띠에서 메뉴를 열지 않고 확인한다', async () => {
    const rounds = band.getByRole('status', { name: '사용 탄' });
    const trigger = band.getByRole('button', { name: '사용 탄 내역' });
    const log = page.getByRole('dialog', { name: '사용 탄 내역' });
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
      await expect(rounds).toHaveText('0발');
      const stat = (await rounds.boundingBox())!;
      const button = (await trigger.boundingBox())!;
      expect(button.x).toBeLessThanOrEqual(stat.x);
      expect(button.x + button.width).toBeGreaterThanOrEqual(stat.x + stat.width);
      expect(Math.abs(stat.y - (await score.boundingBox())!.y)).toBeLessThanOrEqual(3);
      expect(await band.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await trigger.click();
      await expect(log).toContainText('합계 0발');
      await expect(log).toContainText('조정 1발 + 6문 × 3발 × 5회 = 91발');
      await expect(log).toContainText('아직 발사한 탄이 없습니다.');
      const bounds = (await log.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      if (width === 390) await page.keyboard.press('Escape');
      else await log.getByRole('button', { name: '닫기' }).click();
      await expect(log).toBeHidden();
      await expect(trigger).toBeFocused();
    }
  });
});
