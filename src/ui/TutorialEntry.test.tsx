import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test, vi } from 'vitest';
import { TutorialEntry, type TutorialEntryState } from './TutorialEntry';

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

const htmlOf = (state: TutorialEntryState) =>
  renderToStaticMarkup(<TutorialEntry state={state} onStart={() => {}} onDismiss={() => {}} />);

describe('TutorialEntry 비모달 3상태 진입 띠', () => {
  test('first-visit: 권유 문구와 튜토리얼 시작·닫기 단추만 보이고 각 콜백을 호출한다', () => {
    const html = htmlOf('first-visit');
    expect(html).toMatch(/^<section aria-label="튜토리얼"/);
    expect(html).not.toContain('<dialog');
    expect(html).toContain('관측소 고르기부터 임무끝까지');
    expect(html).not.toContain('튜토리얼 완료');
    expect(html).not.toContain('튜토리얼 다시 하기');

    const onStart = vi.fn();
    const onDismiss = vi.fn();
    const buttons = findButtons(TutorialEntry({ state: 'first-visit', onStart, onDismiss }));
    expect(buttons.map(buttonLabel)).toEqual(['튜토리얼 시작', '닫기']);
    buttons[0]!.props.onClick?.();
    buttons[1]!.props.onClick?.();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  test('dismissed: 권유 문구 없이 간결한 튜토리얼 단추 하나만 보인다', () => {
    const html = htmlOf('dismissed');
    expect(html).toMatch(/^<section aria-label="튜토리얼"/);
    expect(html).not.toContain('관측소 고르기부터 임무끝까지');
    expect(html).not.toContain('닫기');
    expect(html).not.toContain('튜토리얼 완료');

    const onStart = vi.fn();
    const onDismiss = vi.fn();
    const buttons = findButtons(TutorialEntry({ state: 'dismissed', onStart, onDismiss }));
    expect(buttons.map(buttonLabel)).toEqual(['튜토리얼']);
    buttons[0]!.props.onClick?.();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('completed: 튜토리얼 완료 표시와 튜토리얼 다시 하기 단추를 보인다', () => {
    const html = htmlOf('completed');
    expect(html).toContain('튜토리얼 완료');
    expect(html).not.toContain('닫기');
    expect(html).not.toContain('관측소 고르기부터 임무끝까지');

    const onStart = vi.fn();
    const onDismiss = vi.fn();
    const buttons = findButtons(TutorialEntry({ state: 'completed', onStart, onDismiss }));
    expect(buttons.map(buttonLabel)).toEqual(['튜토리얼 다시 하기']);
    buttons[0]!.props.onClick?.();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  test('모든 상태에서 모든 단추가 native button 역할·비어 있지 않은 이름을 갖고 무제어 output이 없다', () => {
    for (const state of ['first-visit', 'dismissed', 'completed'] as const) {
      const html = htmlOf(state);
      expect(html, state).not.toContain('<dialog');
      expect(html, state).not.toMatch(/<output(?![^>]*aria-live="off")/);
      const buttons = [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)];
      expect(buttons.length, state).toBeGreaterThan(0);
      for (const [, attrs, inner] of buttons) {
        expect(attrs, state).toContain('type="button"');
        expect(attrs, state).not.toMatch(/\brole=/);
        expect(inner!.replace(/<[^>]*>/g, '').trim(), state).not.toBe('');
      }
    }
  });
});
