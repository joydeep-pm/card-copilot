import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView, type View } from 'react-native';

/** The tab bar floats up to 12px above the screen edge; leave a little space above it too. */
const CLEARANCE = 28;

/** How far to scroll so a panel clears the tab bar or keyboard, without pushing its top out of view. */
export function getRevealDistance(
  panel: { top: number; height: number },
  viewport: { top: number; height: number },
  coveredHeight: number
): number {
  const visibleBottom = viewport.top + viewport.height - coveredHeight - CLEARANCE;
  const hidden = panel.top + panel.height - visibleBottom;
  return Math.max(0, Math.min(hidden, panel.top - viewport.top - 8));
}

/**
 * For panels that open inside a scroll view under the floating tab bar.
 * Spread `scrollProps` on the ScrollView and call `reveal` with the panel once it has a layout.
 * Call `revealForTyping` when a field in the panel gains focus, and pad the content by `coveredHeight`,
 * because the keyboard covers the edge-to-edge screen instead of resizing it.
 */
export function useRevealAboveTabBar(tabBarHeight: number) {
  const scrollRef = useRef<ScrollView>(null);
  const offset = useRef(0);
  const typingPanel = useRef<View | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const coveredHeight = Math.max(tabBarHeight, keyboardHeight);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = event.nativeEvent.contentOffset.y;
  }, []);

  const reveal = useCallback(
    (panel: View | null) => {
      const scroll = scrollRef.current;
      const viewport = scroll?.getNativeScrollRef?.() as unknown as View | null | undefined;
      if (!panel || !scroll || !viewport) return;
      viewport.measureInWindow((_vx, viewportTop, _vw, viewportHeight) => {
        panel.measureInWindow((_x, top, _w, height) => {
          const distance = getRevealDistance(
            { top, height },
            { top: viewportTop, height: viewportHeight },
            coveredHeight
          );
          if (distance > 0) scroll.scrollTo({ y: offset.current + distance, animated: true });
        });
      });
    },
    [coveredHeight]
  );

  const revealForTyping = useCallback(
    (panel: View | null) => {
      typingPanel.current = panel;
      if (keyboardHeight > 0) reveal(panel);
    },
    [keyboardHeight, reveal]
  );

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (event) => setKeyboardHeight(event.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      typingPanel.current = null;
      setKeyboardHeight(0);
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  // Wait a frame, so the extra padding is there to scroll into.
  useEffect(() => {
    if (keyboardHeight === 0 || !typingPanel.current) return;
    const frame = requestAnimationFrame(() => reveal(typingPanel.current));
    return () => cancelAnimationFrame(frame);
  }, [keyboardHeight, reveal]);

  return {
    reveal,
    revealForTyping,
    coveredHeight,
    // "handled" lets a Save button work on the first tap while the keyboard is open.
    scrollProps: { ref: scrollRef, onScroll, scrollEventThrottle: 16, keyboardShouldPersistTaps: 'handled' as const },
  };
}
