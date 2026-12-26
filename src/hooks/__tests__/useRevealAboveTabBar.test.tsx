import { getRevealDistance } from '../useRevealAboveTabBar';

describe('getRevealDistance', () => {
  const viewport = { top: 200, height: 800 }; // ends at 1000; a 100px tab bar leaves 872 visible

  it('does not scroll when the panel is already clear of the tab bar', () => {
    expect(getRevealDistance({ top: 600, height: 200 }, viewport, 100)).toBe(0);
  });

  it('scrolls by exactly the hidden part', () => {
    expect(getRevealDistance({ top: 700, height: 250 }, viewport, 100)).toBe(78);
  });

  it('keeps the top of a tall panel in view', () => {
    expect(getRevealDistance({ top: 700, height: 2000 }, viewport, 100)).toBe(492);
  });
});
