// 튜토리얼 E2E 스모크 (#237): compressed full 10-step completion on mock (×8 + timescale=4) and narrow 390×844 layout/tab substitution.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { everyControlNamed, speedTo, tab, ticks } from './helpers';

/** Reads the SVG highlight ring's viewport centre (for click pass-through assertions). */
async function circleCenter(ring: Locator): Promise<{ x: number; y: number }> {
  await expect(ring).toBeVisible();
  return ring.evaluate((el) => ({
    x: Number(el.getAttribute('cx')),
    y: Number(el.getAttribute('cy')),
  }));
}

/** Reads the SVG highlight box's viewport centre. */
async function rectCenter(ring: Locator): Promise<{ x: number; y: number }> {
  await expect(ring).toBeVisible();
  return ring.evaluate((el) => {
    const x = Number(el.getAttribute('x'));
    const y = Number(el.getAttribute('y'));
    const w = Number(el.getAttribute('width'));
    const h = Number(el.getAttribute('height'));
    return { x: x + w / 2, y: y + h / 2 };
  });
}

/** Waits for two animation frames so ObservationView and TutorialOverlay redraw after a drag/toggle. */
const nextFrames = (page: Page) =>
  page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/** Centres the 3D observation view crosshair on the cyan target ring by dragging the canvas, so clicking identifies and
 * lasing gets a direct 표적 반사 on the enemy platoon. */
async function centerViewOnRing(page: Page, view: Locator, ring: Locator) {
  const viewBox = (await view.boundingBox())!;
  const targetX = viewBox.x + viewBox.width / 2;
  const targetY = viewBox.y + viewBox.height / 2;
  for (let i = 0; i < 3; i++) {
    await nextFrames(page);
    const c = await circleCenter(ring);
    if (Math.hypot(targetX - c.x, targetY - c.y) <= 8) return;
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(targetX, targetY, { steps: 2 });
    await page.mouse.up();
  }
  await nextFrames(page);
}

/** Records what the 교관 띠 says from now on, as a stage may pass between two polls at ×8. The returned reader gives the
 * instruction and note of each message under a step's title, in order, without the 탄착 direction the view may add. */
async function recordBar(page: Page) {
  await page.evaluate(() => {
    const said: { title: string; text: string }[] = [];
    (window as unknown as Record<string, unknown>).__barSaid = said;
    const copy = document.querySelector('.tutorial-bar-copy')!;
    new MutationObserver(() => {
      const part = (selector: string) => copy.querySelector(selector)?.textContent?.trim() ?? '';
      const text = [part('.tutorial-bar-inst'), part('.tutorial-bar-note').replace(/^.*탄착은 [^—]*(— )?/, '')].filter(Boolean).join(' ');
      const title = part('strong');
      const last = said.at(-1);
      if (last?.title !== title || last.text !== text) said.push({ title, text });
    }).observe(copy, { childList: true, characterData: true, subtree: true });
  });
  return (title: string) =>
    page.evaluate(
      (t) => (window as unknown as { __barSaid: { title: string; text: string }[] }).__barSaid.filter((m) => m.title === t).map((m) => m.text),
      title,
    );
}

async function toTutorialDescription(page: Page, miss = false) {
  await page.goto(miss ? '/?tutorial=1&timescale=4' : '/?timescale=4');
  if (!miss) {
    // First-visit non-modal entry strip above 작전 준비.
    const entry = page.getByRole('region', { name: '튜토리얼', exact: true });
    await expect(entry).toBeVisible();
    await expect(entry).toHaveAttribute('data-state', 'first-visit');
    await expect(entry).toContainText('처음이신가요?');
    await entry.getByRole('button', { name: '튜토리얼 시작', exact: true }).click();
    await expect(page).toHaveURL(/\?tutorial=1&timescale=4$/);
  }

  const bar = page.getByRole('complementary', { name: '튜토리얼 안내' });
  const overlay = page.locator('svg[data-tutorial-overlay="true"]');
  const prep = page.getByRole('region', { name: '작전 준비' });
  const map = page.getByRole('img', { name: '지도' });
  const view = page.getByRole('img', { name: '관측 화면' });
  const composer = page.getByRole('region', { name: '입력기' });
  const log = page.getByRole('region', { name: '무전 기록' });
  const send = composer.getByRole('button', { name: '송신' });

  // Step 1 (pick-op): sticky strip, non-blocking cyan SVG overlay, rejected map-edge click keeps step 1/10.
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('튜토리얼 1/10');
  await expect(bar).toContainText('관측소 고르기');
  await expect(overlay).toHaveCSS('pointer-events', 'none');
  if (!miss) await everyControlNamed(page);

  const mapRing = overlay.locator('circle.tutorial-ring');
  await expect(mapRing).toHaveCount(1);
  // Invalid/rejected action: clicking within the 200 m edge margin is refused by onMap, keeping step 1/10.
  await map.click({ position: { x: 2, y: 2 } });
  await page.waitForTimeout(200);
  await expect(bar).toContainText('튜토리얼 1/10');
  await expect(prep).toContainText('지도를 눌러 관측소 후보를 고르십시오.');

  // Click pass-through directly over the cyan map-point ring -> picks planned OP and advances to step 2/10.
  const opPt = await circleCenter(mapRing);
  await page.mouse.click(opPt.x, opPt.y);
  await expect(prep).toContainText('관측소 후보:');
  await expect(bar).toContainText('튜토리얼 2/10');
  await expect(bar).toContainText('작전 개시');

  // Step 2 (start-op): click pass-through over cyan DOM box wrapping start-btn -> advances to step 3/10.
  const startBox = overlay.locator('rect.tutorial-ring');
  const startPt = await rectCenter(startBox);
  await page.mouse.click(startPt.x, startPt.y);
  await expect(bar).toContainText('튜토리얼 3/10');
  await expect(bar).toContainText('표적 식별');

  // Rule 1: wait for TutorialOverlay's smooth scrollIntoView to bring 관측 화면 cleanly below the sticky top bar.
  await expect.poll(async () => {
    const [vb, bb] = await Promise.all([view.boundingBox(), bar.boundingBox()]);
    return vb && bb ? vb.y - (bb.y + bb.height) : -999;
  }, { timeout: 5_000 }).toBeGreaterThanOrEqual(-1);

  // Step 3 (identify-target): stay at ×1 (with timescale=4) while turning on bino, waiting for VIS_TICKS visibility, centring on target, and clicking ring.
  const bino = page.getByRole('button', { name: '쌍안경' });
  await bino.click();
  await expect(bino).toHaveAttribute('aria-pressed', 'true');
  const binoTick = await ticks(page);
  await expect.poll(() => ticks(page), { timeout: 10_000 }).toBeGreaterThanOrEqual(binoTick + 8);
  const viewRing = overlay.locator('circle.tutorial-ring');
  await centerViewOnRing(page, view, viewRing);
  const targetPt = await circleCenter(viewRing);
  await page.mouse.click(targetPt.x, targetPt.y);
  await expect(bar).toContainText('튜토리얼 4/10');
  await expect(bar).toContainText('레이저 거리측정');

  // Step 4 (lase-target): lase the centred enemy platoon -> 표적 반사, advances to step 5/10 without stealing focus.
  const laseBtn = page.getByRole('button', { name: '레이저 R' });
  await laseBtn.click();
  await expect(bar).toContainText('튜토리얼 5/10');
  await expect(bar).toContainText('사격요구(경고명령)');
  await expect(page.getByRole('group', { name: '레이저 측정' })).toContainText('표적 반사');
  await expect(laseBtn).toBeFocused();

  // Compress FDC wait & shell flight at ×8 × timescale=4.
  await speedTo(page, 8);

  // Step 5 (call-fire): default 경고명령 '조정' -> send.
  const warning = composer.getByRole('combobox', { name: '경고명령' });
  await expect(warning).toBeVisible({ timeout: 15_000 });
  await expect(warning).toHaveValue('adjust');
  if (miss) await warning.selectOption('ffe');
  await send.click();
  await expect(bar).toContainText('튜토리얼 6/10');
  await expect(bar).toContainText('표적위치 송신');

  // Step 6 (send-loc): Composer focus retention across ticks/overlay updates while cyan box wraps composer.
  const east = composer.getByRole('textbox', { name: '동', exact: true });
  await expect(east).toBeVisible({ timeout: 15_000 });
  await expect(east).toHaveValue(/^\d{4}$/);
  await expect(overlay.locator('rect.tutorial-ring')).toHaveCount(1);
  await east.click();
  await expect(east).toBeFocused();
  const t0 = await ticks(page);
  await expect.poll(() => ticks(page), { timeout: 10_000 }).toBeGreaterThan(t0);
  await expect(east).toBeFocused();
  if (miss) await east.fill(String(Number(await east.inputValue()) + 60));
  // The 표적성질 form freezes its options when it opens, so the unit size must be observed before this send.
  await expect(page.getByRole('region', { name: '표적 목록' })).toContainText('1개 소대', { timeout: 15_000 });
  await send.click();
  await expect(bar).toContainText('튜토리얼 7/10');
  await expect(bar).toContainText('표적성질 송신');

  // Step 7 (send-desc): the identified platoon is on offer even when aiming off it.
  const targetSel = composer.getByRole('combobox', { name: '표적성질' });
  await expect(targetSel).toBeVisible({ timeout: 15_000 });
  if (miss) await targetSel.selectOption({ label: '이동중인 적 보병 1개 소대' });
  await expect(targetSel).not.toHaveValue('{"targetType":"unknown"}');
  return { bar, composer, log, send };
}

test('스모크: 튜토리얼 9단계 — 살아 있는 적에는 후속 사격을 안내한다', async ({ page }) => {
  test.setTimeout(90_000);
  const { bar, composer, log, send } = await toTutorialDescription(page, true);
  await send.click();
  await expect(composer.getByRole('combobox', { name: '효과', exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(bar).toContainText('튜토리얼 9/10');
  await expect(bar).toContainText('적이 아직 살아 있습니다.');
  await expect.soft(bar).not.toContainText("'임무끝'", { timeout: 500 });
  await expect.soft(bar.locator('.tutorial-bar-note')).toContainText(/재효력사.*수정 후 효력사.*송신/, { timeout: 500 });
  await expect(page.getByRole('region', { name: '표적 목록' })).toContainText('전투력 100%');
  await expect.soft(composer.getByRole('status', { name: '보낼 문장' })).not.toContainText('무력화', { timeout: 500 });
  await expect.soft(send).toBeDisabled({ timeout: 500 });
  const before = await ticks(page);
  await send.evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => ticks(page)).toBeGreaterThan(before);
  await expect(log).not.toContainText('임무끝');
});

test('스모크: 튜토리얼 완주 — 진입·무효 조작·클릭 통과·포커스 유지·강평·저장·다시 하기', async ({ page }) => {
  test.setTimeout(90_000);
  const { bar, composer, log, send } = await toTutorialDescription(page);
  const said = await recordBar(page);
  await send.click();
  await expect(bar).toContainText('튜토리얼 8/10');
  await expect(bar).toContainText('수정 및 효력사 요청');

  // Step 8 (send-corr): wait for adjusting round impact, lead the 2.2 m/s approaching infantry by 150 m drop, switch 다음 to 효력사 while keeping Composer focus -> send.
  const nextSel = composer.getByRole('combobox', { name: '다음' });
  await expect(nextSel).toBeVisible({ timeout: 30_000 });
  await expect(bar).toContainText("'송신'을 누르세요.");
  expect.soft(await said('수정 및 효력사 요청'), '8단계: 대기, 비행, 수정 송신을 하나씩 안내한다 (#311)').toEqual([
    '기러기 응답을 기다리는 중입니다…',
    '수정탄이 날아가고 있습니다. 탄착을 관측하세요.',
    "제안된 수정량을 확인하고 '다음'을 '효력사'로 바꿔 '송신'을 누르세요.",
  ]);
  const rangeDirSel = composer.getByRole('combobox', { name: '사거리', exact: true });
  const rangeInput = composer.getByRole('textbox', { name: '사거리 거리' });
  const curDir = await rangeDirSel.inputValue();
  const curRange = Number(await rangeInput.inputValue()) || 0;
  const lead = 150;
  if (curDir === 'drop') {
    await rangeInput.fill(String(curRange + lead));
  } else if (curRange >= lead) {
    await rangeInput.fill(String(curRange - lead));
  } else {
    await rangeDirSel.selectOption('drop');
    await rangeInput.fill(String(lead - curRange));
  }
  await nextSel.focus();
  await nextSel.selectOption('ffe');
  await expect(nextSel).toBeFocused();
  await send.click();
  await expect(bar).toContainText('튜토리얼 9/10');
  await expect(bar).toContainText('효과 관측과 임무끝');
  await expect.soft(bar, '효력사가 진행 중이면 임무끝 송신을 안내하지 않는다').not.toContainText("'임무끝'", { timeout: 500 });

  // Step 9 (send-eom): wait for FFE effect & tutorial auto-pause (if a slow runner leaves survivors, follow up with 수정 후 효력사 drop 150), then pick matching effect and send 임무끝.
  const effectSel = composer.getByRole('combobox', { name: '효과' });
  const actionSel = composer.getByRole('combobox', { name: '다음 조치' });
  for (let volley = 0; volley < 3; volley++) {
    await expect(effectSel).toBeVisible({ timeout: 30_000 });
    if (volley === 0)
      expect.soft((await said('효과 관측과 임무끝')).slice(0, 2), '9단계: 대기와 효력사 비행을 하나씩 안내한다 (#311)').toEqual([
        '기러기 응답을 기다리는 중입니다…',
        '효력사가 진행 중입니다. 탄착과 효과를 관측하세요.',
      ]);
    await expect(bar).toContainText(/시간이 잠시 멈췄습니다\.|적이 아직 살아 있습니다\./, { timeout: 10_000 });
    const barText = (await bar.textContent()) ?? '';
    if (barText.includes('시간이 잠시 멈췄습니다.')) break;
    await expect(bar).not.toContainText("'임무끝'");
    await expect(bar.locator('.tutorial-bar-note')).toContainText(/재효력사.*수정 후 효력사.*송신/);
    await effectSel.selectOption('ineffective');
    await actionSel.selectOption('corr');
    await composer.getByRole('combobox', { name: '사거리', exact: true }).selectOption('drop');
    await composer.getByRole('textbox', { name: '사거리 거리' }).fill('150');
    await send.click();
    await expect(effectSel).toHaveCount(0, { timeout: 10_000 });
  }
  await expect(bar).toContainText('시간이 잠시 멈췄습니다.');
  await expect.soft(bar.locator('.tutorial-bar-inst')).toContainText(/효과를 고르고.*'임무끝'.*'송신'/, { timeout: 500 });
  await expect(page.getByRole('button', { name: '재개', exact: true })).toBeVisible();
  await expect.soft(effectSel).toHaveValue('', { timeout: 500 });
  await expect.soft(effectSel.locator('option:checked')).toHaveText('효과 선택', { timeout: 500 });
  await expect(actionSel).toHaveValue('eom');
  for (const action of ['eom', 'repeat', 'corr']) {
    await actionSel.selectOption(action);
    await expect.soft(send, `효과를 고르기 전 ${action} 송신`).toBeDisabled({ timeout: 500 });
  }
  await actionSel.selectOption('eom');
  const shown = (await composer.textContent())!.match(/\(훈련\) 표적 1 실제 사상 \d+\/\d+ \((\d+)%\)/);
  expect(shown).not.toBeNull();
  const pct = Number(shown![1]);
  await effectSel.selectOption(pct >= 60 ? 'destroyed' : pct >= 30 ? 'neutralized' : 'ineffective');
  await expect(actionSel).toHaveValue('eom');
  await send.click();

  // Step 10 (review-debrief): Debrief opens, sticky bar hides, non-saved notice & omitted preview, observer.tutorial written, observer.runs untouched.
  const debrief = page.getByRole('region', { name: '사후강평' });
  await expect(debrief).toBeVisible({ timeout: 30_000 });
  await expect(bar).toHaveCount(0);
  await expect(debrief).toContainText('튜토리얼 완료');
  await expect(debrief).toContainText('튜토리얼 판은 기록·랭킹에 저장하지 않습니다.');
  await expect(debrief.getByText('전송 데이터 미리보기')).toHaveCount(0);
  await expect(debrief.getByRole('button', { name: '튜토리얼 나가기', exact: true })).toBeVisible();

  const stored = await page.evaluate(() => ({
    tutorial: localStorage.getItem('observer.tutorial'),
    runs: localStorage.getItem('observer.runs'),
  }));
  expect(stored.runs).toBeNull();
  expect(stored.tutorial).not.toBeNull();
  const record = JSON.parse(stored.tutorial!) as { version: number; completedAt?: number };
  expect(record.version).toBe(1);
  expect(typeof record.completedAt).toBe('number');
  expect(record.completedAt).toBeGreaterThan(0);

  // In-page restart ('다시 하기'): resets to step 1/10, empty radio log, ×1 speed, with zero page reloads.
  let loads = 0;
  page.on('load', () => loads++);
  await page.evaluate(() => {
    (window as unknown as Record<string, boolean>).__tutorialNoReload = true;
  });
  const changes = page.locator('dialog.scorelog li');
  await expect(changes.filter({ hasText: '전과 보고 일치 +30' })).not.toHaveCount(0); // this game's 점수 내역, a gain (#284)
  await debrief.getByRole('button', { name: '다시 하기', exact: true }).click();
  await expect(debrief).toHaveCount(0);
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('튜토리얼 1/10');
  await expect(bar).toContainText('관측소 고르기');
  await expect(log.locator('li')).toHaveCount(0);
  await expect(changes).toHaveCount(0); // none of it in the new game
  await page.getByRole('button', { name: '점수 내역' }).click();
  await expect(page.getByRole('dialog', { name: '점수 내역' })).toContainText('아직 점수 변동이 없습니다.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^배속 ×/ })).toHaveAccessibleName('배속 ×1');
  expect(loads).toBe(0);
  expect(await page.evaluate(() => (window as unknown as Record<string, boolean>).__tutorialNoReload)).toBe(true);
});

/** Opens the tutorial at step 3 (표적 식별), once the view has scrolled clear of the sticky bar. */
async function toIdentifyStep(page: Page) {
  await page.goto('/?tutorial=1');
  const bar = page.getByRole('complementary', { name: '튜토리얼 안내' });
  const overlay = page.locator('svg[data-tutorial-overlay="true"]');
  const view = page.getByRole('img', { name: '관측 화면' });
  const op = await circleCenter(overlay.locator('circle.tutorial-ring'));
  await page.mouse.click(op.x, op.y);
  await expect(bar).toContainText('튜토리얼 2/10');
  const start = await rectCenter(overlay.locator('rect.tutorial-ring'));
  await page.mouse.click(start.x, start.y);
  await expect(bar).toContainText('튜토리얼 3/10');
  await expect.poll(async () => {
    const [vb, bb] = await Promise.all([view.boundingBox(), bar.boundingBox()]);
    return vb && bb ? vb.y - (bb.y + bb.height) : -999;
  }, { timeout: 5_000 }).toBeGreaterThanOrEqual(-1);
  return { bar, overlay, view };
}

/** Step 3 with the view partly or wholly covered, by the sticky bar or the window's edge: each direction is said in whole
 * words, on what shows of the view or else in the bar. Leaves the platoon in sight, 쌍안경 off. */
async function checkCoveredArrows(page: Page, { bar, overlay, view }: { bar: Locator; overlay: Locator; view: Locator }) {
  const arrow = overlay.locator('text');
  /** In one call, as the page is busy drawing: the view, the arrow's words (if any), and what shows of the view between the
   * sticky bar and the window's bottom edge. */
  const measure = () =>
    page.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().toJSON() as DOMRect | undefined;
      const v = rect('canvas[aria-label="관측 화면"]')!;
      const barBottom = rect('.tutorial-bar')!.bottom;
      return {
        view: v,
        barBottom,
        arrow: rect('svg[data-tutorial-overlay="true"] text'),
        band: { left: v.left, right: v.right, top: Math.max(v.top, barBottom), bottom: Math.min(v.bottom, window.innerHeight) },
      };
    });
  const drag = async (dx: number, dy: number, from?: { x: number; y: number }) => {
    const { band } = await measure();
    const at = from ?? { x: (band.left + band.right) / 2, y: (band.top + band.bottom) / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + dx, at.y + dy, { steps: 4 });
    await page.mouse.up();
    await nextFrames(page);
  };
  /** Scrolls until `px` of the view show under the bar (its top is covered). */
  const coverTop = async (px: number) => {
    await page.setViewportSize({ width: 1280, height: 500 }); // short enough for the page to scroll the view right out
    const m = await measure();
    await page.evaluate((dy) => window.scrollBy(0, dy), m.view.bottom - px - m.barBottom);
    await nextFrames(page);
  };
  /** Shortens the window until `px` of the view show above its bottom edge. */
  const coverBottom = async (px: number) => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.setViewportSize({ width: 1280, height: Math.round((await measure()).band.top + px) });
    await nextFrames(page);
  };
  const uncover = async () => {
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await nextFrames(page);
  };
  const expectWhole = async (text: string) => {
    await expect(arrow).toHaveText(text);
    await expect(async () => {
      const { arrow: words, band } = await measure();
      expect(words!.left).toBeGreaterThanOrEqual(band.left);
      expect(words!.right).toBeLessThanOrEqual(band.right);
      expect(words!.top).toBeGreaterThanOrEqual(band.top);
      expect(words!.bottom).toBeLessThanOrEqual(band.bottom);
    }).toPass({ timeout: 3_000 });
    await expect(bar).not.toContainText(text);
    await expect(overlay).toHaveCSS('pointer-events', 'none');
  };
  const expectInBar = async (text: string) => {
    await expect(arrow).toHaveCount(0);
    await expect(bar).toContainText(text);
  };

  await uncover();
  // Only 쌍안경 is narrow enough for the platoon to leave the view up or down (조준 stops at ±200 mils).
  const bino = page.getByRole('button', { name: '쌍안경' });
  await bino.click();
  const ring = overlay.locator('circle.tutorial-ring');
  await expect(ring).toHaveCount(1, { timeout: 20_000 });
  await centerViewOnRing(page, view, ring);
  for (const { text, dx, dy } of [
    { text: '▲ 표적은 위', dx: 0, dy: -100 },
    { text: '▼ 표적은 아래', dx: 0, dy: 100 },
    { text: '표적은 오른쪽 ▶', dx: 300, dy: 0 },
    { text: '◀ 표적은 왼쪽', dx: -300, dy: 0 },
  ])
    await test.step(text, async () => {
      let turns = 0;
      for (; turns < 12 && !(await arrow.allTextContents()).includes(text); turns++) await drag(dx, dy);
      await expectWhole(text);
      await coverTop(-40); // wholly behind the bar
      await expectInBar(text);
      await coverTop(200);
      await expectWhole(text);
      await coverBottom(16);
      await expectInBar(text);
      await coverBottom(200);
      await expectWhole(text);

      // A drag that starts on the moved arrow still turns the view: it brings the platoon back into sight.
      const { arrow: words } = await measure();
      await drag(-dx, -dy, { x: words!.x + words!.width / 2, y: words!.y + words!.height / 2 });
      await uncover();
      for (let i = 1; i < turns; i++) await drag(-dx, -dy);
      // In sight again: the ring alone, no direction left in the overlay or the bar.
      await expect(ring).toHaveCount(1, { timeout: 20_000 });
      await expect(arrow).toHaveText('적 보병');
      await expect(bar).not.toContainText('표적은');
      await expect(bar).not.toContainText('화면을 화살표 반대쪽으로');
    });
  await bino.click();
  await nextFrames(page);
}

test('스모크: 튜토리얼 3단계 화살표 — 단추가 아니며 화면 드래그·1밀 조준이 그대로 듣는다', async ({ page }) => {
  test.setTimeout(240_000);
  const { bar, overlay, view } = await toIdentifyStep(page);
  await checkCoveredArrows(page, { bar, overlay, view });

  const drag = async (from: { x: number; y: number }, dx: number) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y, { steps: 4 });
    await page.mouse.up();
    await nextFrames(page);
  };
  // Every call lases a new aim: the changed line, not elapsed ticks, shows the press has landed.
  const readout = page.getByRole('group', { name: '레이저 측정' }).locator('p');
  const readLine = async () => (await readout.allTextContents()).join('');
  const azimuth = async () => {
    const stale = await readLine();
    await page.getByRole('button', { name: '레이저 R' }).click();
    await expect.poll(readLine).not.toBe(stale);
    return Number(/방위각 (\d+)/.exec(await readLine())![1]);
  };

  // A drag to the right turns the view left, so the platoon ends up off the right edge.
  const box = (await view.boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const label = overlay.locator('text');
  for (let i = 0; i < 12 && !(await label.allTextContents()).join('').includes('▶'); i++) await drag(centre, box.width * 0.3);
  await expect(label).toHaveText('표적은 오른쪽 ▶');
  await expect(bar).toContainText('화면을 화살표 반대쪽으로 드래그하거나 1밀 조준으로');
  await expect(overlay.locator('g rect')).toHaveCount(1); // the view's dashed border only: no pill
  await expect(overlay.locator('[tabindex], [role="button"]')).toHaveCount(0);

  // A drag that starts on the arrow reaches the view.
  const before = await azimuth();
  const at = (await label.boundingBox())!;
  await drag({ x: at.x + at.width / 2, y: at.y + at.height / 2 }, -100);
  const dragged = await azimuth();
  expect(dragged).not.toBe(before);

  // That drag may have brought the platoon back into view: turn away past the start so the arrow is up for 1밀 조준.
  await drag(centre, 200);
  const away = await azimuth();
  await expect(label).toHaveText('표적은 오른쪽 ▶');
  await page.getByRole('button', { name: '오른쪽 1밀' }).click();
  expect(await azimuth()).toBe((away + 1) % 6400);
});

test('스모크: 튜토리얼 좁은 화면 390×844 — 탭 강조 치환·지도 강조·비가림', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?tutorial=1');

  const bar = page.getByRole('complementary', { name: '튜토리얼 안내' });
  const overlay = page.locator('svg[data-tutorial-overlay="true"]');
  const tabsGroup = page.getByRole('group', { name: '아래 탭' });
  const mapTab = tab(page, '지도');

  // Step 1 on narrow screen starts on '입력' tab: inactive '지도' tab gets border-only SVG box (no floating <text> label) + strip tab hint.
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('튜토리얼 1/10');
  await expect(bar).toContainText("먼저 아래 '지도' 탭을 누르세요.");
  await expect(overlay).toHaveCSS('pointer-events', 'none');
  const tabRing = overlay.locator('rect.tutorial-ring');
  await expect(tabRing).toHaveCount(1);
  await expect(overlay.locator('text')).toHaveCount(0);

  const barBox = (await bar.boundingBox())!;
  const tabsBox = (await tabsGroup.boundingBox())!;
  const mapTabBox = (await mapTab.boundingBox())!;
  const ringBox = await tabRing.evaluate((el) => ({
    x: Number(el.getAttribute('x')),
    y: Number(el.getAttribute('y')),
    w: Number(el.getAttribute('width')),
    h: Number(el.getAttribute('height')),
  }));
  // Cyan border wraps the '지도' tab closely (2 px pad) without intruding on upper observation controls.
  const laserBox = (await page.getByRole('button', { name: '레이저 R' }).boundingBox())!;
  expect(Math.abs(ringBox.x - (mapTabBox.x - 2))).toBeLessThanOrEqual(2);
  expect(Math.abs(ringBox.y - (mapTabBox.y - 2))).toBeLessThanOrEqual(2);
  expect(Math.abs(ringBox.w - (mapTabBox.width + 4))).toBeLessThanOrEqual(2);
  expect(Math.abs(ringBox.h - (mapTabBox.height + 4))).toBeLessThanOrEqual(2);
  expect(ringBox.y).toBeGreaterThanOrEqual(laserBox.y + laserBox.height);

  // Sticky top strip does not clip lower tabs or push them past the 844 px viewport.
  expect(barBox.y).toBeGreaterThanOrEqual(0);
  expect(tabsBox.y).toBeGreaterThanOrEqual(barBox.y + barBox.height - 1);
  expect(tabsBox.y + tabsBox.height).toBeLessThanOrEqual(844);

  // Switch to '지도' tab: tab hint clears, map-point cyan circle appears inside the visible map canvas, and main map controls stay unclipped within 844 px.
  await mapTab.click();
  await expect(bar).not.toContainText("먼저 아래 '지도' 탭을 누르세요.");
  const mapCircle = overlay.locator('circle.tutorial-ring');
  await expect(mapCircle).toHaveCount(1);

  const mapCanvasBox = (await page.getByRole('img', { name: '지도' }).boundingBox())!;
  const c = await circleCenter(mapCircle);
  expect(c.x).toBeGreaterThanOrEqual(mapCanvasBox.x);
  expect(c.x).toBeLessThanOrEqual(mapCanvasBox.x + mapCanvasBox.width);
  expect(c.y).toBeGreaterThanOrEqual(mapCanvasBox.y);
  expect(c.y).toBeLessThanOrEqual(mapCanvasBox.y + mapCanvasBox.height);

  const barAfter = (await bar.boundingBox())!;
  const tabsAfter = (await tabsGroup.boundingBox())!;
  expect(tabsAfter.y).toBeGreaterThanOrEqual(barAfter.y + barAfter.height - 1);
  expect(tabsAfter.y + tabsAfter.height).toBeLessThanOrEqual(844);

  const layout = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    scrollY: window.scrollY,
  }));
  expect(layout.scrollHeight).toBeLessThanOrEqual(844);
  expect(layout.scrollY).toBe(0);

  for (const name of ['확대', '축소', '전체 지도', '관측소로']) {
    const btn = page.getByRole('button', { name, exact: true });
    const b = (await btn.boundingBox())!;
    expect(b.y, `${name} top`).toBeGreaterThanOrEqual(tabsAfter.y + tabsAfter.height - 1);
    expect(b.y + b.height, `${name} bottom`).toBeLessThanOrEqual(844);
  }
  await everyControlNamed(page);
});

test('스모크: 튜토리얼 차단 저장소 — localStorage 접근이 SecurityError를 던져도 부팅된다', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });

  await page.goto('/?tutorial=1');
  const bar = page.getByRole('complementary', { name: '튜토리얼 안내' });
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('튜토리얼 1/10');
  await expect(bar).toContainText('관측소 고르기');
  await expect(page.locator('svg[data-tutorial-overlay="true"] circle.tutorial-ring')).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('스모크: 튜토리얼 좁은 화면 390×600 — 계획 관측소 링 노출과 입력 패널 클리핑', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('/?tutorial=1');

  const bar = page.getByRole('complementary', { name: '튜토리얼 안내' });
  const overlay = page.locator('svg[data-tutorial-overlay="true"]');
  await expect(bar).toBeVisible();

  // Short portrait viewport: opening the map tab must scroll the map pane so the planned OP ring is visible inside the pane.
  await tab(page, '지도').click();
  const mapPane = page.locator('[data-panel="map"]');
  const mapCircle = overlay.locator('circle.tutorial-ring');
  await expect(mapCircle).toHaveCount(1);
  await expect
    .poll(async () => {
      const paneBox = (await mapPane.boundingBox())!;
      const ring = await mapCircle.evaluate((el) => ({
        cy: Number(el.getAttribute('cy')),
        r: Number(el.getAttribute('r')),
      }));
      return {
        topOk: ring.cy - ring.r >= paneBox.y - 1,
        bottomOk: ring.cy + ring.r <= paneBox.y + paneBox.height + 1,
      };
    }, { timeout: 5_000 })
    .toEqual({ topOk: true, bottomOk: true });

  // Zoom into the north-west corner of the map until plannedOp leaves the canvas -> fallback highlights '전체 지도' and scrolls it into the pane.
  const mapPaneBox = (await mapPane.boundingBox())!;
  await page.mouse.move(mapPaneBox.x + 40, mapPaneBox.y + 40);
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -200);
  const fullMapBtn = page.locator('[data-tutorial="full-map-btn"]');
  const fallbackBox = overlay.locator('rect.tutorial-ring');
  await expect(fallbackBox).toHaveCount(1);
  await expect(overlay).toContainText('전체 지도');
  await expect
    .poll(async () => {
      const p = (await mapPane.boundingBox())!;
      const b = (await fullMapBtn.boundingBox())!;
      const r = await fallbackBox.evaluate((el) => ({ y: Number(el.getAttribute('y')), h: Number(el.getAttribute('height')) }));
      return b.y >= p.y - 1 && b.y + b.height <= p.y + p.height + 1 && r.y >= p.y - 1 && r.y + r.h <= p.y + p.height + 1;
    }, { timeout: 5_000 })
    .toBe(true);

  // Closing and reopening the map tab while still zoomed away must still scroll the '전체 지도' fallback into view.
  await tab(page, '입력').click();
  await tab(page, '지도').click();
  await expect(fallbackBox).toHaveCount(1);
  await expect
    .poll(async () => {
      const p = (await mapPane.boundingBox())!;
      const b = (await fullMapBtn.boundingBox())!;
      return b.y >= p.y - 1 && b.y + b.height <= p.y + p.height + 1;
    }, { timeout: 5_000 })
    .toBe(true);

  // Clicking '전체 지도' resets the view and restores the planned OP ring inside the pane.
  await fullMapBtn.click();
  await expect(mapCircle).toHaveCount(1);
  await expect
    .poll(async () => {
      const p = (await mapPane.boundingBox())!;
      const ring = await mapCircle.evaluate((el) => ({ cy: Number(el.getAttribute('cy')), r: Number(el.getAttribute('r')) }));
      return ring.cy - ring.r >= p.y - 1 && ring.cy + ring.r <= p.y + p.height + 1;
    }, { timeout: 5_000 })
    .toBe(true);

  // Click planned OP to advance to Step 2 (start-op), then switch to '입력' tab.
  const opPt = await circleCenter(mapCircle);
  await page.mouse.click(opPt.x, opPt.y);
  await expect(bar).toContainText('튜토리얼 2/10');
  await tab(page, '입력').click();

  const inputPane = page.locator('[data-panel="input"]');
  const startBtn = page.locator('[data-tutorial="start-btn"]');
  await expect(startBtn).toBeVisible();
  const startBox = overlay.locator('rect.tutorial-ring');
  await expect(startBox).toHaveCount(1);

  // Step 2 must auto-scroll start-btn into the narrow input pane's visible bounds.
  await expect
    .poll(async () => {
      const p = (await inputPane.boundingBox())!;
      const b = (await startBtn.boundingBox())!;
      return b.y >= p.y - 1 && b.y + b.height <= p.y + p.height + 1;
    }, { timeout: 5_000 })
    .toBe(true);

  // Scroll input pane so the top half of start-btn sits above the pane (behind lower tabs) while still below the sticky bar.
  await inputPane.evaluate((pane) => {
    (pane as HTMLElement).style.paddingBottom = '320px';
    const btn = pane.querySelector('[data-tutorial="start-btn"]')!;
    const pr = pane.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    pane.scrollTop += br.top - pr.top + br.height / 2;
  });
  await nextFrames(page);

  const paneBox = (await inputPane.boundingBox())!;
  const barBox = (await bar.boundingBox())!;
  const btnBox = (await startBtn.boundingBox())!;
  // Confirm the test actually placed start-btn's top above the pane yet below the sticky bar.
  expect(btnBox.y).toBeLessThan(paneBox.y);
  expect(btnBox.y).toBeGreaterThan(barBox.y + barBox.height);

  // SVG highlight border must stay clipped within the visible input pane (never bleeding upward over lower tabs).
  const ringTop = await startBox.evaluate((el) => Number(el.getAttribute('y')));
  expect(ringTop).toBeGreaterThanOrEqual(paneBox.y - 1);
  await expect(overlay.locator('clipPath rect')).toHaveCount(1);

  // Scroll start-btn completely above the pane: overlay must hide instead of drawing across lower tabs.
  await inputPane.evaluate((pane) => {
    const btn = pane.querySelector('[data-tutorial="start-btn"]')!;
    const pr = pane.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    pane.scrollTop += br.bottom - pr.top + 8;
  });
  await nextFrames(page);
  await expect(startBox).toHaveCount(0);
});
