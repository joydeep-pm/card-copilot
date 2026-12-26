import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/ui/design-system/ThemeProvider';
import { CardYearRow } from '../CardYearRow';

const mockMutate = jest.fn();
jest.mock('@/hooks/useCardYear', () => ({ useSetCardAnniversary: () => ({ mutate: mockMutate, isPending: false }) }));

const show = (anniversary: string | null | undefined) =>
  render(
    <ThemeProvider>
      <CardYearRow userCardId={1} cardName="Atlas" anniversary={anniversary} />
    </ThemeProvider>
  );

beforeEach(() => mockMutate.mockReset());

describe('CardYearRow', () => {
  it('shows nothing for a card that counts by calendar year', () => {
    show(undefined);
    expect(screen.queryByText('When was this card issued?')).toBeNull();
  });

  it('formats the digits and saves the date', () => {
    show(null);
    fireEvent.changeText(screen.getByPlaceholderText('DD/MM'), '1503');
    expect(screen.getByDisplayValue('15/03')).toBeTruthy();
    fireEvent.press(screen.getByText('Save date'));
    expect(mockMutate).toHaveBeenCalledWith({ userCardId: 1, anniversary: '03-15' }, expect.anything());
  });

  it('explains a date that does not exist instead of saving it', () => {
    show(null);
    fireEvent.changeText(screen.getByPlaceholderText('DD/MM'), '3102');
    fireEvent.press(screen.getByText('Save date'));
    expect(screen.getByText('Enter a day and month, like 15/03.')).toBeTruthy();
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it('can change a saved date', () => {
    show('03-15');
    expect(screen.getByText(/^Card year: 15 Mar/)).toBeTruthy();
    fireEvent.press(screen.getByText('Change'));
    expect(screen.getByPlaceholderText('DD/MM')).toBeTruthy();
  });
});
