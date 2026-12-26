import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/ui/design-system/ThemeProvider';
import { MilestoneProgressBar } from '../MilestoneProgressBar';

jest.mock('react-native-progress', () => {
  const { View } = require('react-native');
  return { Circle: View };
});

function renderBar(props: React.ComponentProps<typeof MilestoneProgressBar>) {
  return render(
    <ThemeProvider>
      <MilestoneProgressBar {...props} />
    </ThemeProvider>
  );
}

const base = { current: 0, threshold: 100000, label: 'Annual fee waiver' };

describe('MilestoneProgressBar', () => {
  it('renders the label and formats amounts as INR', () => {
    renderBar({ ...base, current: 25000 });

    expect(screen.getByText('Annual fee waiver')).toBeTruthy();
    expect(screen.getByText('₹25,000')).toBeTruthy();
    expect(screen.getByText('₹1,00,000')).toBeTruthy();
  });

  it('computes the percentage from current vs threshold', () => {
    renderBar({ ...base, current: 25000 });
    expect(screen.getByText('25%')).toBeTruthy();
  });

  it('shows the remaining amount left to spend', () => {
    renderBar({ ...base, current: 40000 });
    expect(screen.getByText('₹60,000 left')).toBeTruthy();
  });

  it('caps progress at 100% when overshooting the threshold', () => {
    renderBar({ ...base, current: 250000 });

    expect(screen.getByText('100%')).toBeTruthy();
    expect(screen.getByText('Achieved')).toBeTruthy();
  });

  it('does not divide by zero when no threshold is set', () => {
    renderBar({ ...base, current: 5000, threshold: 0 });

    expect(screen.getByText('0%')).toBeTruthy();
    expect(screen.getByText('Set goal')).toBeTruthy();
    // Goal renders as an em dash rather than ₹0.
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('clamps negative and non-finite inputs to zero instead of rendering NaN', () => {
    renderBar({ ...base, current: -500 });
    expect(screen.getByText('0%')).toBeTruthy();
    expect(screen.queryByText(/NaN/)).toBeNull();

    screen.unmount();

    renderBar({ ...base, current: Number.NaN });
    expect(screen.getByText('0%')).toBeTruthy();
    expect(screen.queryByText(/NaN/)).toBeNull();
  });

  it('labels an expired period', () => {
    const yesterday = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    renderBar({ ...base, current: 10000, periodEnd: yesterday });

    expect(screen.getByText('Expired')).toBeTruthy();
  });

  it('labels the final day distinctly from remaining days', () => {
    // A few hours out still falls on day zero.
    const laterToday = new Date(Date.now() + 6 * 60 * 60 * 1000);
    renderBar({ ...base, current: 10000, periodEnd: laterToday });

    expect(screen.getByText('Last day')).toBeTruthy();
  });

  it('shows a day countdown for future periods', () => {
    const inFiveDays = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000 + 60 * 1000);
    renderBar({ ...base, current: 10000, periodEnd: inFiveDays });

    expect(screen.getByText('5d left')).toBeTruthy();
  });

  it('omits the period badge entirely when no periodEnd is given', () => {
    renderBar({ ...base, current: 10000 });

    expect(screen.queryByText(/left$/)).toBeTruthy(); // "₹90,000 left" still present
    expect(screen.queryByText('Expired')).toBeNull();
    expect(screen.queryByText('Last day')).toBeNull();
  });

  it.each([0, 11000, 60000, 90000])('gives the remaining badge a valid background at %i', (current) => {
    renderBar({ ...base, current });
    const badge = screen.getByText(/ left$/).parent?.parent;
    const colour = StyleSheet.flatten(badge?.props.style).backgroundColor;
    expect(colour).toMatch(/^#([0-9A-F]{6}|[0-9A-F]{8})$/i);
  });
});
