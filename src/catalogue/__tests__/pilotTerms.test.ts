import { estimatePilotReward, PILOT_TERMS, PILOT_UNRESOLVED, type PilotSpend } from '../pilotTerms';

// Expected values are worked out by hand from the issuer text, not from the code.
type Case = [name: string, spend: PilotSpend, points: number | 'excluded' | 'unknown'];

const CASES: Record<string, Case[]> = {
  'hsbc-premier': [
    ['ordinary: issuer example, 130 earns 3', { amount: 130, group: 'retail' }, 3],
    ['carry: written rule, 270 plus 30 earns 9 (issuer table shows 6)', { amount: 270, carriedIn: 30, group: 'retail' }, 9],
    ['eligible: 10,000 at a restaurant', { amount: 10000, mcc: '5812', group: 'retail' }, 300],
    ['no accelerated route outside the portal', { amount: 10000, group: 'retail', route: 'airline_direct' }, 300],
    ['exclusion: fuel MCC', { amount: 5000, mcc: '5541' }, 'excluded'],
    ['cap crossing: 90,000 used, 20,000 insurance earns on 10,000', { amount: 20000, mcc: '6300', groupUsed: 90000 }, 300],
    ['reset: same spend in a new month', { amount: 20000, mcc: '6300', groupUsed: 0 }, 600],
    ['carry does not use the cap twice', { amount: 99870, carriedIn: 30, mcc: '6300', groupUsed: 130 }, 2997],
  ],
  'hsbc-travelone': [
    ['ordinary: 1,000 earns 20', { amount: 1000, group: 'retail' }, 20],
    ['eligible: issuer example, 130 at an airline earns 4', { amount: 130, group: 'retail', route: 'airline_direct' }, 4],
    ['wrong channel: hotel direct is base only', { amount: 1000, group: 'retail', route: 'hotel_direct' }, 20],
    ['exclusion: utilities MCC', { amount: 5000, mcc: '4900' }, 'excluded'],
    ['cap crossing: 49,900 used leaves 100 bonus points', { amount: 10000, group: 'retail', route: 'airline_direct', acceleratedUsed: 49900 }, 300],
    ['reset: same spend in a new month', { amount: 10000, group: 'retail', route: 'airline_direct', acceleratedUsed: 0 }, 400],
  ],
  'axis-atlas': [
    ['ordinary: 1,000 earns 20', { amount: 1000, group: 'retail' }, 20],
    ['eligible: 10,000 direct airline earns 500', { amount: 10000, group: 'retail', route: 'airline_direct' }, 500],
    ['wrong channel: online travel agent is base only', { amount: 10000, group: 'retail', route: 'travel_agent' }, 200],
    ['exclusion: telecom', { amount: 1000, group: 'telecom' }, 'excluded'],
    ['cap crossing: 1,90,000 used, 20,000 more', { amount: 20000, group: 'retail', route: 'hotel_direct', acceleratedUsed: 190000 }, 700],
    ['reset: same spend in a new month', { amount: 20000, group: 'retail', route: 'hotel_direct', acceleratedUsed: 0 }, 1000],
    ['a block straddling the cap still earns base', { amount: 100, group: 'retail', route: 'airline_direct', acceleratedUsed: 199950 }, 2],
    ['tax is not settled by the issuer text', { amount: 1000, group: 'tax' }, 'unknown'],
  ],
  'icici-emeralde-private-metal': [
    ['ordinary: 1,000 earns 30', { amount: 1000, group: 'retail' }, 30],
    ['eligible: 10,000 grocery earns 300', { amount: 10000, group: 'grocery' }, 300],
    ['no accelerated route in the terms held', { amount: 10000, group: 'retail', route: 'airline_direct' }, 300],
    ['exclusion: rent MCC', { amount: 50000, mcc: '6513' }, 'excluded'],
    ['cap crossing: 900 of 1,000 utility points used', { amount: 10000, group: 'utilities', groupUsed: 900 }, 100],
    ['reset: same spend in a new cycle', { amount: 10000, group: 'utilities', groupUsed: 0 }, 300],
    ['grocery MCC is capped even when labelled retail', { amount: 100000, mcc: '5411', group: 'retail' }, 1000],
    ['exclusion: cash MCC', { amount: 10000, mcc: '6051', group: 'retail' }, 'excluded'],
  ],
};

for (const terms of PILOT_TERMS) {
  describe(terms.id, () => {
    it.each(CASES[terms.id])('%s', (_name, spend, expected) => {
      const result = estimatePilotReward(terms, spend);
      expect(result.status === 'earned' ? result.points : result.status).toBe(expected);
    });

    it('claims nothing when the kind of spend is unknown', () => {
      expect(estimatePilotReward(terms, { amount: 1000 }).status).toBe('unknown');
      expect(estimatePilotReward(terms, { amount: 1000, mcc: '0000' }).status).toBe('unknown');
    });

    it('earns nothing below one block or on zero spend', () => {
      expect(estimatePilotReward(terms, { amount: terms.base.per - 1, group: 'retail' })).toMatchObject({ points: 0 });
      expect(estimatePilotReward(terms, { amount: 0, group: 'retail' })).toMatchObject({ points: 0 });
    });

    it('cites the issuer', () => {
      expect(terms.sources.length).toBeGreaterThan(0);
      for (const { url } of terms.sources) expect(url).toMatch(/^https:\/\/www\.(hsbc|axis|icici)\.bank\.in\//);
    });
  });
}

it('keeps HDFC Infinia unresolved until issuer terms are in hand', () => {
  expect(PILOT_UNRESOLVED.map((card) => card.cardName)).toEqual(['Infinia Metal Edition']);
});
