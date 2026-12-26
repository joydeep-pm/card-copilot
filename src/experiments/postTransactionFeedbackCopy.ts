export interface PostTransactionFeedbackCopyInput {
  variant: string | null | undefined;
  cardName?: string | null;
  estimatedCashValue?: number | null;
  hasNoCards?: boolean;
}

function toRoundedInr(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '0';
  return Math.round(value).toLocaleString('en-IN');
}

export function buildPostTransactionFeedbackSubtitle(input: PostTransactionFeedbackCopyInput): string {
  if (input.hasNoCards) {
    return 'Add a card to compare and capture this reward uplift.';
  }

  const cardName = input.cardName?.trim() || 'your best card';
  const uplift = toRoundedInr(input.estimatedCashValue);

  if (input.variant === 'delta_first') {
    return `Save ~₹${uplift} next time with ${cardName}.`;
  }

  return `Use ${cardName} next time · saves ~₹${uplift}`;
}
