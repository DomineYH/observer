// 튜토리얼 안내 화면 (#236): Variant B sticky top instructor strip (TutorialBar) & non-dimming cyan SVG overlay (TutorialOverlaySvg).
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test, vi } from 'vitest';
import { TAB_NOTES, TUTORIAL_HINTS, type SectionId } from '@content/tutorial';
import { BASE } from '@content/scenarios/base';
import { FULL_VIEW, type MapView } from '@render/mapView';
import { terrainColours } from '@render/shade';
import { CALL_ADJUST, desc, openRadio, started, toReady } from '../../tests/acceptance/mission';
import { flatTerrain } from '../../tests/acceptance/terrain';
import { Composer } from './Composer';
import { LaserButton } from './Laser';
import { LowerTabs } from './LowerTabs';
import { MapPanel } from './MapPanel';
import { PositionForm } from './PositionForm';
import { PrepPanel, type PrepState } from './PrepPanel';
import { TutorialBar, type TutorialBarView } from './TutorialBar';
import { TutorialOverlaySvg } from './TutorialOverlay';
import { offFovCue, type HighlightGeometry, type OffFovCue } from './tutorialOverlay';

type ButtonEl = ReactElement<{ type?: string; onClick?: () => void; children?: ReactNode }>;

function findButtons(node: ReactNode): ButtonEl[] {
  const out: ButtonEl[] = [];
  const walk = (n: ReactNode) => {
    for (const child of Children.toArray(n)) {
      if (!isValidElement(child)) continue;
      if (child.type === 'button') out.push(child as ButtonEl);
      const props = child.props as { children?: ReactNode };
      if (props.children !== undefined) walk(props.children);
    }
  };
  walk(node);
  return out;
}

const buttonLabel = (b: ButtonEl) => renderToStaticMarkup(b).replace(/<[^>]*>/g, '').trim();

function makeView(overrides: Partial<TutorialBarView> = {}): TutorialBarView {
  return {
    stepIndex: 0,
    stepCount: 10,
    section: 1,
    status: 'active',
    title: '관측소 고르기',
    instruction: '지도에서 강조된 계획 관측소 부근을 눌러 관측소 후보를 정하세요.',
    note: undefined,
    hiddenTabNote: undefined,
    hideStrip: false,
    ...overrides,
  };
}

const TARGET = { kind: 'view-point' as const, at: 'target' as const };
/** The arrow is on the view; IN_BAR: it has no room there. */
const ON_VIEW: OffFovCue = { dir: 'up', label: '▲ 표적은 위', inBar: false };
const IN_BAR: OffFovCue = { ...ON_VIEW, inBar: true };

describe('TutorialBar 상단 교관 띠 (변형 B)', () => {
  test('단계 번호, 4구간 진행표(활성/완료), 제목·지시 문구, 다시 하기·튜토리얼 나가기 단추를 표시한다', () => {
    const html = renderToStaticMarkup(<TutorialBar view={makeView({ stepIndex: 4, section: 3, title: '사격요구(경고명령)', instruction: "입력기에서 경고명령 '조정'을 확인하고 '송신'을 누르세요." })} onRestart={() => {}} onExit={() => {}} />);
    expect(html).toMatch(/^<aside aria-label="튜토리얼 안내" class="tutorial-bar"/);
    expect(html).toContain('튜토리얼 5/10');
    expect(html).toContain('사격요구(경고명령)');
    expect(html).toContain("입력기에서 경고명령 &#x27;조정&#x27;을 확인하고 &#x27;송신&#x27;을 누르세요.");

    // 4-section stepper: sections 1 & 2 done, section 3 active, section 4 pending.
    expect(html).toContain('<span data-active="false" data-done="true">1 작전 준비</span>');
    expect(html).toContain('<span data-active="false" data-done="true">2 관측</span>');
    expect(html).toContain('<span data-active="true" data-done="false">3 입력</span>');
    expect(html).toContain('<span data-active="false" data-done="false">4 결과</span>');

    // Boundary-lock section done/active across all 4 sections.
    for (const sec of [1, 2, 3, 4] as SectionId[]) {
      const h = renderToStaticMarkup(<TutorialBar view={makeView({ section: sec })} onRestart={() => {}} onExit={() => {}} />);
      const activeCount = (h.match(/data-active="true"/g) ?? []).length;
      const doneCount = (h.match(/data-done="true"/g) ?? []).length;
      expect(activeCount, `section ${sec}`).toBe(1);
      expect(doneCount, `section ${sec}`).toBe(sec - 1);
    }

    const onRestart = vi.fn();
    const onExit = vi.fn();
    const buttons = findButtons(TutorialBar({ view: makeView(), onRestart, onExit }));
    expect(buttons.map(buttonLabel)).toEqual(['다시 하기', '튜토리얼 나가기']);
    buttons[0]!.props.onClick?.();
    buttons[1]!.props.onClick?.();
    expect(onRestart).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  test('대기·비활성 탭·시야각 밖·미완료 보조 문구를 표시하고 접근성 규칙을 지킨다', () => {
    const waiting = renderToStaticMarkup(<TutorialBar view={makeView({ note: TUTORIAL_HINTS.waitFdc })} onRestart={() => {}} onExit={() => {}} />);
    expect(waiting).toContain(TUTORIAL_HINTS.waitFdc);

    const hiddenTab = renderToStaticMarkup(<TutorialBar view={makeView({ hiddenTabNote: TAB_NOTES.map })} onRestart={() => {}} onExit={() => {}} />);
    expect(hiddenTab).toContain('지도');
    expect(hiddenTab).toContain('탭을 누르세요.');

    const offFov = renderToStaticMarkup(<TutorialBar view={makeView({ section: 2, target: TARGET })} offFov={ON_VIEW} onRestart={() => {}} onExit={() => {}} />);
    expect(offFov).toContain(TUTORIAL_HINTS.outOfView);

    const incomplete = renderToStaticMarkup(
      <TutorialBar view={makeView({ status: 'incomplete', note: TUTORIAL_HINTS.incomplete })} onRestart={() => {}} onExit={() => {}} />,
    );
    expect(incomplete).toContain('data-status="incomplete"');
    expect(incomplete).toContain('필수 단계를 마치기 전에 판이 끝났습니다.');
    expect(incomplete).toContain('class="tutorial-bar-primary"');

    // No uncontrolled <output>, no <dialog>, every visible button has native role and accessible name.
    for (const html of [waiting, hiddenTab, offFov, incomplete]) {
      expect(html).not.toContain('<dialog');
      expect(html).not.toMatch(/<output(?![^>]*aria-live="off")/);
      const buttons = [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)];
      expect(buttons.length).toBe(2);
      for (const [, attrs, inner] of buttons) {
        expect(attrs).toContain('type="button"');
        expect(attrs).not.toMatch(/\brole=/);
        expect(inner!.replace(/<[^>]*>/g, '').trim()).not.toBe('');
      }
    }
  });

  test('화살표가 떠 있으면 화면은 반대쪽으로 드래그하고 1밀 조준은 화살표 쪽을 쓰라고 알린다', () => {
    const html = renderToStaticMarkup(<TutorialBar view={makeView({ section: 2, target: TARGET })} offFov={ON_VIEW} onRestart={() => {}} onExit={() => {}} />);
    expect(html).toContain('화면을 화살표 반대쪽으로 드래그하거나 1밀 조준으로 시선을 화살표 쪽으로 돌려 적 보병을 찾으세요.');
  });

  test('보완 규칙 4: 사후강평이 열리면(hideStrip=true) 상단 교관 띠를 완전히 숨긴다', () => {
    const hidden = renderToStaticMarkup(<TutorialBar view={makeView({ stepIndex: 9, section: 4, status: 'complete', hideStrip: true })} onRestart={() => {}} onExit={() => {}} />);
    expect(hidden).toBe('');
  });

  test('시야각 밖 보병 안내 문구는 표적 식별(view-point target)에서만 표시하고 탄착(last-impact)에서는 표시하지 않는다', () => {
    const step3View = {
      ...makeView({ stepIndex: 2, section: 2, title: '표적 식별' }),
      target: TARGET,
    };
    const step8View = {
      ...makeView({ stepIndex: 7, section: 3, title: '수정 및 효력사 요청', note: TUTORIAL_HINTS.inFlight }),
      target: { kind: 'view-point' as const, at: 'last-impact' as const },
    };
    const step3Html = renderToStaticMarkup(<TutorialBar view={step3View} offFov={ON_VIEW} onRestart={() => {}} onExit={() => {}} />);
    expect(step3Html).toContain(TUTORIAL_HINTS.outOfView);

    const step8Html = renderToStaticMarkup(<TutorialBar view={step8View} offFov={ON_VIEW} onRestart={() => {}} onExit={() => {}} />);
    expect(step8Html).not.toContain(TUTORIAL_HINTS.outOfView);
    expect(step8Html).toContain(TUTORIAL_HINTS.inFlight);
  });

  test('화살표가 관측 화면에 들어갈 자리가 없을 때만 교관 띠가 같은 방향을 말한다', () => {
    const arrow: HighlightGeometry = {
      kind: 'arrow',
      dir: 'left',
      canvasRect: { x: 20, y: 60, w: 800, h: 450 },
      rect: { x: 32, y: 269, w: 148, h: 32 },
      label: '◀ 표적은 왼쪽',
    };
    expect(offFovCue(arrow, arrow)).toEqual({ dir: 'left', label: arrow.label, inBar: false });
    expect(offFovCue(arrow, { kind: 'none' })).toEqual({ dir: 'left', label: arrow.label, inBar: true });
    // In sight (a ring, shown or scrolled away) or nothing to point at: no cue.
    const circle: HighlightGeometry = { kind: 'circle', cx: 420, cy: 285, r: 26, label: '적 보병' };
    expect(offFovCue(circle, circle)).toBeNull();
    expect(offFovCue(circle, { kind: 'none' })).toBeNull();
    expect(offFovCue({ kind: 'none' }, { kind: 'none' })).toBeNull();

    const barOf = (view: TutorialBarView, offFov: OffFovCue | null) => renderToStaticMarkup(<TutorialBar view={view} offFov={offFov} onRestart={() => {}} onExit={() => {}} />);
    const step3 = makeView({ stepIndex: 2, section: 2, title: '표적 식별', target: TARGET });
    expect(barOf(step3, IN_BAR)).toContain(`▲ 표적은 위 — ${TUTORIAL_HINTS.outOfView}`);
    expect(barOf(step3, ON_VIEW)).not.toContain('표적은');
    expect(barOf(step3, ON_VIEW)).toContain(TUTORIAL_HINTS.outOfView);
    expect(barOf(step3, null)).not.toMatch(/표적은|화살표/);

    // The 탄착 arrow gives way to the bar too, without the words about finding the infantry.
    const step8 = makeView({ stepIndex: 7, section: 3, note: TUTORIAL_HINTS.inFlight, target: { kind: 'view-point', at: 'last-impact' } });
    const impact = barOf(step8, { dir: 'down', label: '▼ 탄착은 아래', inBar: true });
    expect(impact).toContain(`▼ 탄착은 아래 — ${TUTORIAL_HINTS.inFlight}`);
    expect(impact).not.toContain(TUTORIAL_HINTS.outOfView);
    // A cue left over from the step before is not shown.
    expect(barOf(makeView({ target: { kind: 'dom', key: 'lase-btn' } }), IN_BAR)).not.toMatch(/표적은|화살표/);
  });

  test('스크린 리더용 polite live region으로 현재 단계·지시 문구를 알리고 잦은 시야각 밖 조준 갱신은 제외한다', () => {
    const extractLive = (html: string) => {
      const m = html.match(/<[^>]*aria-live="polite"[^>]*>([\s\S]*?)<\/[a-z]+>/);
      return m ? m[1]!.replace(/<[^>]*>/g, '').replaceAll('&#x27;', "'").trim() : null;
    };

    const step5Inst = "입력기에서 경고명령 '조정'을 확인하고 '송신'을 누르세요.";
    const step5 = renderToStaticMarkup(
      <TutorialBar
        view={makeView({
          stepIndex: 4,
          section: 3,
          title: '사격요구(경고명령)',
          instruction: step5Inst,
          note: TUTORIAL_HINTS.waitFdc,
          hiddenTabNote: TAB_NOTES.input,
        })}
        onRestart={() => {}}
        onExit={() => {}}
      />,
    );
    expect(step5).toContain('aria-live="polite"');
    expect(step5).toContain('aria-atomic="true"');
    const step5Live = extractLive(step5);
    expect(step5Live).not.toBeNull();
    expect(step5Live).toContain('튜토리얼 5/10');
    expect(step5Live).toContain('사격요구(경고명령)');
    expect(step5Live).toContain(step5Inst);
    expect(step5Live).toContain(TUTORIAL_HINTS.waitFdc);
    expect(step5Live).toContain(TAB_NOTES.input);

    // Same step number & title with a changed instruction (e.g. recovery stage within step 9) must update live text with the new action.
    const eomInst = "사상 결과를 확인하고 '임무끝'으로 '송신'을 누르세요.";
    const locInst = "레이저로 채워진 방안좌표를 확인하고 '송신'을 누르세요.";
    const step9Before = extractLive(
      renderToStaticMarkup(
        <TutorialBar
          view={makeView({ stepIndex: 8, section: 3, title: '효과 관측과 임무끝', instruction: eomInst })}
          onRestart={() => {}}
          onExit={() => {}}
        />,
      ),
    );
    const step9After = extractLive(
      renderToStaticMarkup(
        <TutorialBar
          view={makeView({ stepIndex: 8, section: 3, title: '효과 관측과 임무끝', instruction: locInst })}
          onRestart={() => {}}
          onExit={() => {}}
        />,
      ),
    );
    expect(step9Before).toContain('튜토리얼 9/10');
    expect(step9Before).toContain(eomInst);
    expect(step9After).toContain('튜토리얼 9/10');
    expect(step9After).toContain(locInst);
    expect(step9After).not.toBe(step9Before);
    expect(step9After).not.toContain(eomInst);

    // Frequent visual aiming updates (off-FOV cue changes) must stay out of the polite live region.
    const step3Inst = '쌍안경을 켜고 강조된 적 보병을 눌러 표적으로 식별하세요.';
    const step3View = {
      ...makeView({ stepIndex: 2, section: 2, title: '표적 식별', instruction: step3Inst }),
      target: TARGET,
    };
    const inViewHtml = renderToStaticMarkup(<TutorialBar view={step3View} onRestart={() => {}} onExit={() => {}} />);
    const offViewHtml = renderToStaticMarkup(<TutorialBar view={step3View} offFov={IN_BAR} onRestart={() => {}} onExit={() => {}} />);
    expect(offViewHtml).toContain(TUTORIAL_HINTS.outOfView);
    const inViewLive = extractLive(inViewHtml);
    const offViewLive = extractLive(offViewHtml);
    expect(inViewLive).toContain(step3Inst);
    expect(offViewLive).toBe(inViewLive);
    expect(offViewLive).not.toContain(TUTORIAL_HINTS.outOfView);
    expect(offViewHtml).toContain(IN_BAR.label);
    expect(offViewLive).not.toContain(IN_BAR.label);
  });
});

describe('TutorialOverlaySvg 비차단 청록 SVG 강조', () => {
  const VP = { w: 1280, h: 900 };
  const svgOf = (highlight: HighlightGeometry) => renderToStaticMarkup(<TutorialOverlaySvg highlight={highlight} viewport={VP} />);

  test('none 강조는 아무것도 그리지 않는다', () => {
    expect(svgOf({ kind: 'none' })).toBe('');
  });

  test('모든 강조 SVG는 pointer-events:none이며 어둡힘 마스크(<mask>)를 전혀 쓰지 않는다', () => {
    const cases: HighlightGeometry[] = [
      { kind: 'box', rect: { x: 900, y: 620, w: 200, h: 36 } },
      { kind: 'box', rect: { x: 100, y: 310, w: 96, h: 40 }, tabOnly: true },
      { kind: 'box', rect: { x: 240, y: 780, w: 84, h: 30 }, label: '전체 지도' },
      { kind: 'circle', cx: 420, cy: 620, r: 24, label: '계획 관측소' },
      { kind: 'arrow', dir: 'left', canvasRect: { x: 20, y: 60, w: 800, h: 450 }, rect: { x: 32, y: 269, w: 148, h: 32 }, label: '◀ 표적은 왼쪽' },
      { kind: 'arrow', dir: 'right', canvasRect: { x: 20, y: 60, w: 800, h: 450 }, rect: { x: 660, y: 269, w: 148, h: 32 }, label: '표적은 오른쪽 ▶' },
    ];
    for (const hl of cases) {
      const html = svgOf(hl);
      expect(html, hl.kind).toContain('pointer-events:none');
      expect(html, hl.kind).toContain('aria-hidden="true"');
      expect(html, hl.kind).not.toContain('<mask');
      expect(html, hl.kind).toContain('#58c4dc');
    }
  });

  test('보완 규칙 3: 좁은 화면 비활성 하단 탭(tabOnly)은 청록 테두리만 그리고 위쪽 라벨 상자(<text>)를 생략한다', () => {
    const tabHtml = svgOf({ kind: 'box', rect: { x: 100, y: 310, w: 96, h: 40 }, tabOnly: true });
    expect(tabHtml).toContain('<rect');
    expect(tabHtml).not.toContain('<text');
  });

  test('map-point/view-point 원과 시야각 밖 좌/우 화살표를 그린다', () => {
    const circleHtml = svgOf({ kind: 'circle', cx: 420, cy: 620, r: 24, label: '계획 관측소' });
    expect(circleHtml).toContain('<circle');
    expect(circleHtml).toContain('cx="420"');
    expect(circleHtml).toContain('cy="620"');
    expect(circleHtml).toContain('계획 관측소');

    const leftArrow = svgOf({ kind: 'arrow', dir: 'left', canvasRect: { x: 20, y: 60, w: 800, h: 450 }, rect: { x: 32, y: 269, w: 148, h: 32 }, label: '◀ 표적은 왼쪽' });
    expect(leftArrow).toContain('◀ 표적은 왼쪽');
    expect(leftArrow).toContain('stroke-dasharray');

    const rightArrow = svgOf({ kind: 'arrow', dir: 'right', canvasRect: { x: 20, y: 60, w: 800, h: 450 }, rect: { x: 660, y: 269, w: 148, h: 32 }, label: '표적은 오른쪽 ▶' });
    expect(rightArrow).toContain('표적은 오른쪽 ▶');

    // 화살표는 표식이다: 시야 점선 테두리 말고는 상자(단추 모양)가 없고, 초점도 받지 않는다.
    for (const html of [leftArrow, rightArrow]) {
      expect(html.match(/<rect/g)).toHaveLength(1);
      expect(html).not.toMatch(/\srx=|tabindex|role="button"/i);
    }
  });
});

describe('data-tutorial 앵커와 읽기 전용 투영 ref (일반 판 무영향)', () => {
  const terrain = flatTerrain();
  const weather = {
    visibilityM: 24000,
    cloudPct: 15,
    windFromDeg: 0,
    windSpeedTenthMs: 0,
    tempTenthC: 150,
    precipTenthMmH: 0,
    pressureHpa: 1013,
    humidityPct: 50,
  };
  const names = { callsign: '갈매기', gridLetters: 'CH' };
  const prepState: PrepState = { phase: 'prep', op: BASE.scenario.plannedOp, picked: false, reportDue: false };

  test('튜토리얼 모드에서만 명시적 data-tutorial 앵커를 붙이고 일반 판 마크업은 바이트 동일하다', () => {
    const prepNormal = renderToStaticMarkup(
      <PrepPanel
        state={prepState}
        scenario={BASE.scenario}
        briefing={BASE.briefing}
        terrain={terrain}
        seed={24}
        seedKind="practice"
        weather={weather}
        send={() => {}}
        queued={[]}
        live={prepState}
        preset={null}
        onPreset={() => {}}
        scenarios={[]}
        mode="training"
        onMode={() => {}}
        gun="base"
        onGun={() => {}}
      />,
    );
    const prepTut = renderToStaticMarkup(
      <PrepPanel
        state={prepState}
        scenario={BASE.scenario}
        briefing={BASE.briefing}
        terrain={terrain}
        seed={24}
        seedKind="practice"
        weather={weather}
        send={() => {}}
        queued={[]}
        live={prepState}
        preset={null}
        onPreset={() => {}}
        scenarios={[]}
        mode="training"
        onMode={() => {}}
        gun="base"
        onGun={() => {}}
        tutorial
      />,
    );
    expect(prepNormal).not.toContain('data-tutorial');
    expect(prepTut).toContain('data-tutorial="start-btn"');

    const sim = started();
    const laserNormal = renderToStaticMarkup(<LaserButton state={sim.state} onLase={() => {}} />);
    const laserTut = renderToStaticMarkup(<LaserButton state={sim.state} onLase={() => {}} tutorial />);
    expect(laserNormal).not.toContain('data-tutorial');
    expect(laserTut).toContain('data-tutorial="lase-btn"');

    const tabsNormal = renderToStaticMarkup(<LowerTabs tab="input" onTab={() => {}} />);
    const tabsTut = renderToStaticMarkup(<LowerTabs tab="input" onTab={() => {}} tutorial />);
    expect(tabsNormal).not.toContain('data-tutorial');
    for (const t of ['tab-input', 'tab-map', 'tab-targets', 'tab-log']) expect(tabsTut).toContain(`data-tutorial="${t}"`);

    const posNormal = renderToStaticMarkup(<PositionForm op={{ x: 320, y: 320 }} grid={terrain.grid} names={names} mode="training" send={() => {}} />);
    const posTut = renderToStaticMarkup(<PositionForm op={{ x: 320, y: 320 }} grid={terrain.grid} names={names} mode="training" send={() => {}} tutorial />);
    expect(posNormal).not.toContain('data-tutorial');
    expect(posTut).toContain('data-tutorial="pos-report"');

    openRadio(sim);
    toReady(sim, desc(3, 'none', 'amc', 0, 'unknown'), CALL_ADJUST);
    const compNormal = renderToStaticMarkup(
      <Composer stage={sim.state.radio.stage} live platoons={sim.state.platoons} names={names} grid={terrain.grid} mode="training" send={() => {}} state={sim.state} />,
    );
    const compTut = renderToStaticMarkup(
      <Composer stage={sim.state.radio.stage} live platoons={sim.state.platoons} names={names} grid={terrain.grid} mode="training" send={() => {}} state={sim.state} tutorial />,
    );
    expect(compNormal).not.toContain('data-tutorial');
    expect(compTut).toContain('data-tutorial="composer"');
    expect(compTut).toContain('data-tutorial="fire-btn"');

    const viewRef: { current: MapView } = { current: { z: 4, x0: 10, y0: 10 } };
    const mapNormal = renderToStaticMarkup(
      <MapPanel
        terrain={terrain}
        scenario={BASE.scenario}
        state={sim.state}
        send={() => {}}
        onFrame={() => () => {}}
        weather={weather}
        colours={terrainColours(terrain, weather)}
        callsign="갈매기"
        pin={null}
        onPin={() => {}}
        mark={null}
        onTransfer={() => {}}
      />,
    );
    const mapTut = renderToStaticMarkup(
      <MapPanel
        terrain={terrain}
        scenario={BASE.scenario}
        state={sim.state}
        send={() => {}}
        onFrame={() => () => {}}
        weather={weather}
        colours={terrainColours(terrain, weather)}
        callsign="갈매기"
        pin={null}
        onPin={() => {}}
        mark={null}
        onTransfer={() => {}}
        viewRef={viewRef}
        tutorial
      />,
    );
    expect(mapNormal).not.toContain('data-tutorial');
    expect(mapTut).toContain('data-tutorial="full-map-btn"');
    expect(viewRef.current).toEqual(FULL_VIEW);
  });
});
