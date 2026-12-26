import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSmsTransaction } from '@/remote/parsers/smsTransactionParser';

type SmsInboxRow = {
  id: string;
  sender: string;
  dateMs: number;
  body: string;
};

type ReplayStatusCounts = Record<'parsed' | 'ambiguous' | 'failed', number>;

type ReplayReport = {
  generatedAt: string;
  source: {
    adbBin: string;
    sampleSize: number;
    rowsFetched: number;
  };
  parseStatusCounts: ReplayStatusCounts;
  parseErrorCounts: Record<string, number>;
  topMerchantLabels: { merchant: string; count: number }[];
  samplePotentialNoiseRows: {
    id: string;
    sender: string;
    status: string;
    parseError: string | null;
    merchant: string;
  }[];
  baseline?: {
    parseStatusCounts?: Partial<ReplayStatusCounts>;
    deltaVsBaseline?: Partial<ReplayStatusCounts>;
  };
};

function toInt(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseSmsInboxRows(raw: string): SmsInboxRow[] {
  const lines = raw.split(/\r?\n/);
  const rows: SmsInboxRow[] = [];
  let current: SmsInboxRow | null = null;

  const rowPrefix =
    /^Row:\s+\d+\s+_id=([^,]*),\s+address=([^,]*),\s+date=([^,]*),\s+body=(.*)$/;

  const flushCurrent = () => {
    if (!current) return;
    rows.push(current);
    current = null;
  };

  for (const line of lines) {
    const match = line.match(rowPrefix);
    if (match) {
      flushCurrent();
      current = {
        id: match[1].trim(),
        sender: match[2].trim(),
        dateMs: toInt(match[3].trim()),
        body: match[4] ?? '',
      };
      continue;
    }
    if (current) {
      current.body = `${current.body}\n${line}`.trim();
    }
  }

  flushCurrent();
  return rows;
}

function increment(map: Record<string, number>, key: string) {
  map[key] = (map[key] ?? 0) + 1;
}

function readBaselineCounts(markdownPath: string): Partial<ReplayStatusCounts> | undefined {
  try {
    const markdown = readFileSync(markdownPath, 'utf-8');
    const parsed = markdown.match(/- parsed:\s+(\d+)/i);
    const ambiguous = markdown.match(/- ambiguous:\s+(\d+)/i);
    const failed = markdown.match(/- failed:\s+(\d+)/i);
    if (!parsed && !ambiguous && !failed) return undefined;
    return {
      parsed: parsed ? Number(parsed[1]) : undefined,
      ambiguous: ambiguous ? Number(ambiguous[1]) : undefined,
      failed: failed ? Number(failed[1]) : undefined,
    };
  } catch {
    return undefined;
  }
}

function buildMarkdown(report: ReplayReport): string {
  const lines: string[] = [];
  lines.push(`# SMS Inbox Parser Replay (Sample ${report.source.sampleSize} rows) — ${report.generatedAt.slice(0, 10)}`);
  lines.push('');
  lines.push(`Rows fetched: ${report.source.rowsFetched}`);
  lines.push('');
  lines.push('## Parse status counts');
  lines.push(`- parsed: ${report.parseStatusCounts.parsed}`);
  lines.push(`- ambiguous: ${report.parseStatusCounts.ambiguous}`);
  lines.push(`- failed: ${report.parseStatusCounts.failed}`);
  lines.push('');
  if (report.baseline?.parseStatusCounts) {
    lines.push('## Delta vs baseline (2026-03-01 artifact)');
    lines.push(`- parsed: ${report.parseStatusCounts.parsed} (delta ${report.baseline.deltaVsBaseline?.parsed ?? 0})`);
    lines.push(
      `- ambiguous: ${report.parseStatusCounts.ambiguous} (delta ${report.baseline.deltaVsBaseline?.ambiguous ?? 0})`
    );
    lines.push(`- failed: ${report.parseStatusCounts.failed} (delta ${report.baseline.deltaVsBaseline?.failed ?? 0})`);
    lines.push('');
  }
  lines.push('## Parse error counts');
  for (const [key, count] of Object.entries(report.parseErrorCounts).sort((a, b) => b[1] - a[1])) {
    lines.push(`- ${key}: ${count}`);
  }
  lines.push('');
  lines.push('## Top merchant labels');
  for (const item of report.topMerchantLabels) {
    lines.push(`- ${item.merchant}: ${item.count}`);
  }
  lines.push('');
  lines.push('## Sample potential noise rows');
  for (const row of report.samplePotentialNoiseRows) {
    lines.push(
      `- id=${row.id} sender=${row.sender} status=${row.status} err=${row.parseError ?? '(null)'} merchant=${row.merchant}`
    );
  }
  lines.push('');
  lines.push('## Source');
  lines.push(`- adb: ${report.source.adbBin}`);
  lines.push(`- query: content://sms/inbox (_id,address,date,body)`);
  return `${lines.join('\n')}\n`;
}

function main() {
  const repoRoot = process.cwd();
  const adbBin = process.env.ADB_BIN ?? `${process.env.HOME}/Library/Android/sdk/platform-tools/adb`;
  const sampleSize = Number(process.env.SMS_REPLAY_SAMPLE_SIZE ?? 240);
  const outDir =
    process.env.OUT_DIR ??
    join(repoRoot, 'docs', `device-intake-runtime-qa-${new Date().toISOString().slice(0, 10)}`, 'validation');
  const baselinePath =
    process.env.BASELINE_REPORT_PATH ??
    join(
      repoRoot,
      'docs',
      'device-intake-runtime-qa-2026-03-01',
      'validation',
      'sms-parser-replay-inbox-sample-2026-03-01.md'
    );

  const rawOutput = execSync(
    `${adbBin} shell content query --uri content://sms/inbox --projection _id:address:date:body`,
    {
      encoding: 'utf-8',
      maxBuffer: 16 * 1024 * 1024,
    }
  );

  const rows = parseSmsInboxRows(rawOutput)
    .sort((a, b) => b.dateMs - a.dateMs)
    .slice(0, sampleSize);

  const parseStatusCounts: ReplayStatusCounts = { parsed: 0, ambiguous: 0, failed: 0 };
  const parseErrorCounts: Record<string, number> = {};
  const merchantCounts: Record<string, number> = {};
  const samplePotentialNoiseRows: ReplayReport['samplePotentialNoiseRows'] = [];

  for (const row of rows) {
    const parsed = parseSmsTransaction({ body: row.body, sender: row.sender });
    parseStatusCounts[parsed.parseStatus] += 1;
    increment(parseErrorCounts, parsed.parseError ?? '(null)');
    increment(merchantCounts, parsed.merchantLabel || 'Unknown Merchant');

    const looksNoisy =
      (parsed.parseStatus === 'parsed' || parsed.parseStatus === 'ambiguous') &&
      (parsed.merchantLabel === 'Unknown Merchant' || parsed.parseError === 'merchant_missing');
    if (looksNoisy && samplePotentialNoiseRows.length < 15) {
      samplePotentialNoiseRows.push({
        id: row.id,
        sender: row.sender,
        status: parsed.parseStatus,
        parseError: parsed.parseError,
        merchant: parsed.merchantLabel,
      });
    }
  }

  const baselineCounts = readBaselineCounts(baselinePath);
  const baseline =
    baselineCounts
      ? {
          parseStatusCounts: baselineCounts,
          deltaVsBaseline: {
            parsed: parseStatusCounts.parsed - (baselineCounts.parsed ?? 0),
            ambiguous: parseStatusCounts.ambiguous - (baselineCounts.ambiguous ?? 0),
            failed: parseStatusCounts.failed - (baselineCounts.failed ?? 0),
          },
        }
      : undefined;

  const report: ReplayReport = {
    generatedAt: new Date().toISOString(),
    source: {
      adbBin,
      sampleSize,
      rowsFetched: rows.length,
    },
    parseStatusCounts,
    parseErrorCounts,
    topMerchantLabels: Object.entries(merchantCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([merchant, count]) => ({ merchant, count })),
    samplePotentialNoiseRows,
    baseline,
  };

  mkdirSync(outDir, { recursive: true });
  const dateStamp = report.generatedAt.slice(0, 10);
  const jsonPath = join(outDir, `sms-parser-replay-inbox-sample-${dateStamp}.json`);
  const mdPath = join(outDir, `sms-parser-replay-inbox-sample-${dateStamp}.md`);

  writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  writeFileSync(mdPath, buildMarkdown(report));

  console.log(`Wrote ${jsonPath}`);
  console.log(`Wrote ${mdPath}`);
  console.log(
    `Status counts => parsed=${report.parseStatusCounts.parsed} ambiguous=${report.parseStatusCounts.ambiguous} failed=${report.parseStatusCounts.failed}`
  );
}

main();
