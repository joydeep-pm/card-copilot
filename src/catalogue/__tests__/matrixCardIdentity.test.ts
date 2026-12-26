import fs from 'node:fs';
import path from 'node:path';
import { canonicalIssuerKey, resolveMatrixCard } from '../matrixCardIdentity';

const dataDir = path.join(__dirname, '../../../assets/data');
const cards = JSON.parse(fs.readFileSync(path.join(dataDir, 'cards.json'), 'utf8')).cards as {
  issuer: string;
  card_name: string;
}[];
const matrixRaw = JSON.parse(fs.readFileSync(path.join(dataDir, 'card-merchant-reward-matrix.json'), 'utf8'));
const matrix = (Array.isArray(matrixRaw) ? matrixRaw : Object.values(matrixRaw).find(Array.isArray)) as {
  issuer: string;
  card_name: string;
}[];

describe('matrix card identity resolution', () => {
  it('treats HDFC and HDFC Bank as one issuer but never merges different issuers', () => {
    expect(canonicalIssuerKey('HDFC Bank')).toBe(canonicalIssuerKey('HDFC'));
    expect(canonicalIssuerKey('Bank of Baroda')).not.toBe(canonicalIssuerKey('BOBCARD'));
  });

  it('keeps catalogue variants distinct and never fuzzy-merges', () => {
    const catalogue = [
      { issuer: 'HDFC Bank', card_name: 'Infinia' },
      { issuer: 'HDFC Bank', card_name: 'Infinia Metal Edition' },
    ];
    const exact = resolveMatrixCard({ issuer: 'HDFC', card_name: 'HDFC Infinia' }, catalogue);
    expect(exact).toMatchObject({ status: 'mapped', cardIndex: 0 });
    const variant = resolveMatrixCard({ issuer: 'HDFC', card_name: 'Infinia Metal Edition' }, catalogue);
    expect(variant).toMatchObject({ status: 'mapped', cardIndex: 1 });
    const none = resolveMatrixCard({ issuer: 'HDFC', card_name: 'HDFC Infinia Metal' }, catalogue);
    expect(none.status).toBe('unresolved');
  });

  it('reports ambiguity instead of guessing when two catalogue cards share a name', () => {
    const catalogue = [
      { issuer: 'HSBC', card_name: 'Premier' },
      { issuer: 'HSBC', card_name: 'Premier' },
    ];
    expect(resolveMatrixCard({ issuer: 'HSBC', card_name: 'Premier' }, catalogue)).toMatchObject({
      status: 'unresolved',
      reason: 'ambiguous_name_match',
    });
  });

  it('maps every one of the shipped matrix rows once or gives an explicit unresolved reason', () => {
    const counts = { mapped: 0, unresolved: 0 };
    for (const row of matrix) {
      const result = resolveMatrixCard(row, cards);
      if (result.status === 'mapped') {
        counts.mapped += 1;
        expect(result.cardIndex).toBeGreaterThanOrEqual(0);
      } else {
        counts.unresolved += 1;
        expect(['no_issuer_match', 'no_exact_name_match', 'ambiguous_name_match']).toContain(result.reason);
      }
    }
    expect(counts.mapped + counts.unresolved).toBe(matrix.length);
    expect(matrix).toHaveLength(321);
  });
});
