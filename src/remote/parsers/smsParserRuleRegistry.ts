export interface SmsParserRulePack {
  id: string;
  senderPatterns: RegExp[];
  promoPatterns?: RegExp[];
  transactionPatterns?: RegExp[];
  strongContextPatterns?: RegExp[];
}

const RULE_PACKS: SmsParserRulePack[] = [
  {
    id: 'telecom_india',
    senderPatterns: [
      /(?:^|[-\s])(AIR|AIRTEL|JIO|VI|VODA|IDEA|620016|JIOINF|AIRINF)(?:$|[-\s])/i,
      /AIRTEL/i,
      /JIO/i,
    ],
    promoPatterns: [
      /\bplan\s+(?:expir(?:e|es|ing|y)|ending|renew(?:al)?(?:\s+due)?)\b/i,
      /ಪ್ಲಾನ್[\s\S]{0,24}(?:ಮುಕ್ತಾಯ|ಅಂತ್ಯ)/i,
      /प्लान[\s\S]{0,24}(?:समाप्त|खत्म)/i,
      /\b(?:congratulations|unlock(?:ed|ing)?|you['’]ve\s+unlocked)\b[\s\S]{0,80}\bcashback\b/i,
    ],
    transactionPatterns: [
      /\b(?:recharge|payment)\b[\s\S]{0,40}\b(?:successful|successfully|processed|completed)\b/i,
      /\b(?:paid|debited|spent)\b[\s\S]{0,40}\b(?:recharge|top[\s-]?up)\b/i,
    ],
    strongContextPatterns: [
      /\b(?:recharge|payment)\b[\s\S]{0,40}\b(?:successful|successfully|processed|completed)\b/i,
    ],
  },
  {
    id: 'hsbc_india',
    senderPatterns: [/\bHSBCIN\b/i, /\bHSBC\b/i],
    transactionPatterns: [
      /\bINR\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s+is\s+paid\s+from\b/i,
      /\bwith\s+ref\b/i,
    ],
    strongContextPatterns: [/\baccount\b/i, /\bref\b/i],
  },
  {
    id: 'hdfc_india',
    senderPatterns: [/\bHDFCBK\b/i, /\bHDFC\b/i],
    transactionPatterns: [
      /\bspent\s+rs\.?\s*[0-9]/i,
      /\bonline\s+payment\s+of\s+rs\.?\s*[0-9]/i,
      /\btxn\s+of\s+(?:rs\.?|inr|₹)\s*[0-9]/i,
    ],
    strongContextPatterns: [/\bcard\b/i, /\bref\b/i, /\botp\b/i],
  },
  {
    id: 'sbi_india',
    senderPatterns: [/\bSBIINB\b/i, /\bSBIUPI\b/i, /\bSBI\b/i],
    transactionPatterns: [
      /\bthx\s+for\s+inb\s+txn\b/i,
      /\bfrom\s+a\/c\b/i,
      /\bdebited\s+by\b/i,
    ],
    strongContextPatterns: [/\ba\/c\b/i, /\bref\b/i, /\binb\b/i],
  },
  {
    id: 'icici_india',
    senderPatterns: [/\bICICIT\b/i, /\bICICI\b/i],
    transactionPatterns: [/\b(?:debited|credited|spent|txn)\b/i],
    strongContextPatterns: [/\b(?:card|a\/c|ref|txn)\b/i],
  },
  {
    id: 'axis_india',
    senderPatterns: [/\bAXIS\b/i, /\bAXISBK\b/i, /\bAX-\b/i, /\bVM-AXIS\b/i],
    transactionPatterns: [/\b(?:debited|credited|spent|paid)\b/i, /\b(?:card|a\/c|ref)\b/i],
    strongContextPatterns: [/\b(?:card|a\/c|ref|utr|upi)\b/i],
  },
  {
    id: 'bank_india_shortcode',
    senderPatterns: [
      /(?:^|[-\s])(HDFC|ICICI|SBI|KOTAK|HSBC|AXIS|PNB|BOI|IDFC|INDUS|CBSSBI|SBIUPI)(?:$|[-\s])/i,
      /\b(?:HDFCBK|ICICIT|HSBCIN|KOTAKB|SBIUPI)\b/i,
    ],
    transactionPatterns: [
      /\b(?:a\/c|account)\s+(?:credit(?:ed)?|debit(?:ed)?)\b/i,
      /\b(?:upi|txn)\s*(?:ref|id)?\b/i,
    ],
    strongContextPatterns: [/\b(?:a\/c|account|card|upi|utr|txn|ref)\b/i],
  },
];

function normalizeSender(sender?: string): string {
  return (sender ?? '').trim();
}

export function resolveSmsParserRulePack(sender?: string): SmsParserRulePack | null {
  const normalized = normalizeSender(sender);
  if (!normalized) return null;
  return RULE_PACKS.find((pack) => pack.senderPatterns.some((pattern) => pattern.test(normalized))) ?? null;
}

export function matchesRulePackPatterns(
  text: string,
  patterns: RegExp[] | undefined
): boolean {
  if (!patterns?.length) return false;
  return patterns.some((pattern) => pattern.test(text));
}
