import React from 'react';
import { Text } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { RecommendationErrorBoundary } from '../RecommendationErrorBoundary';

jest.mock('@/analytics/events', () => ({
  trackRuntimeError: jest.fn(),
}));

const { trackRuntimeError } = jest.requireMock('@/analytics/events');

/** Throws on first render, then succeeds once `shouldThrow` flips. */
function Boom({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error('scoring failed');
  return <Text>recovered content</Text>;
}

describe('RecommendationErrorBoundary', () => {
  // The boundary logs via console.error by design; keep test output readable.
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('renders children when nothing throws', () => {
    render(
      <RecommendationErrorBoundary resetKey="a">
        <Text>healthy content</Text>
      </RecommendationErrorBoundary>
    );

    expect(screen.getByText('healthy content')).toBeTruthy();
  });

  it('renders fallback UI instead of crashing when a child throws', () => {
    render(
      <RecommendationErrorBoundary resetKey="a">
        <Boom shouldThrow />
      </RecommendationErrorBoundary>
    );

    expect(screen.getByText('Could not load this recommendation')).toBeTruthy();
    expect(screen.queryByText('recovered content')).toBeNull();
  });

  it('reports the error to runtime telemetry exactly once', () => {
    render(
      <RecommendationErrorBoundary resetKey="a">
        <Boom shouldThrow />
      </RecommendationErrorBoundary>
    );

    expect(trackRuntimeError).toHaveBeenCalledTimes(1);
    expect(trackRuntimeError).toHaveBeenCalledWith(
      'recommendation_error_boundary',
      expect.objectContaining({ message: 'scoring failed' }),
      { boundary: 'recommendation' }
    );
  });

  it('recovers when Retry is pressed and the child no longer throws', () => {
    const { rerender } = render(
      <RecommendationErrorBoundary resetKey="a">
        <Boom shouldThrow />
      </RecommendationErrorBoundary>
    );

    expect(screen.getByText('Could not load this recommendation')).toBeTruthy();

    // Child is repaired, then the user retries.
    rerender(
      <RecommendationErrorBoundary resetKey="a">
        <Boom shouldThrow={false} />
      </RecommendationErrorBoundary>
    );
    fireEvent.press(screen.getByLabelText('Retry recommendation section'));

    expect(screen.getByText('recovered content')).toBeTruthy();
  });

  it('auto-clears the error when resetKey changes (new query)', () => {
    const { rerender } = render(
      <RecommendationErrorBoundary resetKey="merchant-1">
        <Boom shouldThrow />
      </RecommendationErrorBoundary>
    );

    expect(screen.getByText('Could not load this recommendation')).toBeTruthy();

    // A new search should clear the previous failure without user action.
    rerender(
      <RecommendationErrorBoundary resetKey="merchant-2">
        <Boom shouldThrow={false} />
      </RecommendationErrorBoundary>
    );

    expect(screen.getByText('recovered content')).toBeTruthy();
    expect(screen.queryByText('Could not load this recommendation')).toBeNull();
  });

  it('stays in the fallback state when resetKey is unchanged', () => {
    const { rerender } = render(
      <RecommendationErrorBoundary resetKey="same">
        <Boom shouldThrow />
      </RecommendationErrorBoundary>
    );

    rerender(
      <RecommendationErrorBoundary resetKey="same">
        <Boom shouldThrow={false} />
      </RecommendationErrorBoundary>
    );

    expect(screen.getByText('Could not load this recommendation')).toBeTruthy();
  });
});
