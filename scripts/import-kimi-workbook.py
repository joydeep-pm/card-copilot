#!/usr/bin/env python3
import json
import os
import re
import zipfile
from collections import defaultdict
from datetime import date
from io import BytesIO
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_WORKBOOK_ZIP = Path('card-merchant-data.zip')
WORKBOOK_ZIP = Path(os.environ.get('KIMI_WORKBOOK_ZIP', str(DEFAULT_WORKBOOK_ZIP)))
CARDS_JSON_PATH = ROOT / 'assets/data/cards.json'
MERCHANTS_JSON_PATH = ROOT / 'assets/data/merchants.json'
OVERRIDES_PATH = ROOT / 'assets/data/reward-overrides-screenshots.json'
MATRIX_OUT = ROOT / 'assets/data/card-merchant-reward-matrix.json'
REPORT_OUT = ROOT / 'assets/data/import-report-kimi.json'


NS = {
    'm': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
    'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
}
REL_NS = {'p': 'http://schemas.openxmlformats.org/package/2006/relationships'}


SUMMARY_PREFIXES = (
    'spend category',
    'transactions',
    'type of spend',
    'card variant',
    'card',
    'milestone',
    'cumulative',
    'redemption option',
    'e voucher',
)

NO_REWARD_MARKERS = (
    'no rewards',
    'no cashback',
    'zero',
    '0%',
)


def normalize_key(value: str) -> str:
    value = value.lower().replace('&', ' and ')
    value = re.sub(r'[^a-z0-9]+', ' ', value)
    return re.sub(r'\s+', ' ', value).strip()


def parse_first_number(value: str):
    m = re.search(r'(\d+(?:\.\d+)?)', value.replace(',', ''))
    if not m:
        return None
    return float(m.group(1))


def parse_fee(value: str) -> int:
    normalized = value.lower()
    if 'ltf' in normalized and not re.search(r'\d', normalized):
        return 0
    amount = parse_first_number(value)
    if amount is None:
        return 0
    return int(round(amount))


def parse_percent_decimal(value: str):
    numbers = re.findall(r'(\d+(?:\.\d+)?)\s*%', value)
    if len(numbers) != 1:
        return None
    return float(numbers[0]) / 100.0


def parse_point_value_from_cap(cap_text: str):
    m = re.search(r'(\d+(?:\.\d+)?)\s*p\b', cap_text.lower())
    if not m:
        return 1.0
    return float(m.group(1)) / 100.0


def detect_channel(label: str) -> str:
    normalized = normalize_key(label)
    if 'upi' in normalized:
        return 'upi'
    if 'offline' in normalized or 'pos' in normalized:
        return 'offline'
    if 'online' in normalized:
        return 'online'
    if 'app' in normalized:
        return 'app'
    return 'any'


def parse_earn_rate(earn_rate: str, cap_text: str):
    text = earn_rate.strip()
    lowered = text.lower()

    if not text:
        return {
            'parse_status': 'ambiguous',
            'is_scoreable': False,
            'rate': None,
            'point_value': 1.0,
            'reason': 'empty',
        }

    if any(marker in lowered for marker in NO_REWARD_MARKERS):
        return {
            'parse_status': 'no_reward',
            'is_scoreable': True,
            'rate': 0.0,
            'point_value': 1.0,
            'reason': 'explicit_no_reward',
        }

    percents = re.findall(r'(\d+(?:\.\d+)?)\s*%', lowered)
    if len(percents) == 1:
        return {
            'parse_status': 'parsed',
            'is_scoreable': True,
            'rate': float(percents[0]) / 100.0,
            'point_value': 1.0,
            'reason': 'single_percent',
        }

    # Parse forms like: "5 MR points per ₹50"
    m = re.search(
        r'(\d+(?:\.\d+)?)\s*(?:mr\s*)?(?:points?|rp|miles?)\s*(?:per|/)\s*(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)',
        lowered,
    )
    if m:
        points = float(m.group(1))
        amount = float(m.group(2))
        if amount > 0:
            point_value = parse_point_value_from_cap(cap_text)
            rate = (points / amount) * point_value
            return {
                'parse_status': 'parsed',
                'is_scoreable': True,
                'rate': rate,
                'point_value': point_value,
                'reason': 'points_per_amount',
            }

    # Cases like ₹ 6000, Value, and summary labels are intentionally ambiguous.
    return {
        'parse_status': 'ambiguous',
        'is_scoreable': False,
        'rate': None,
        'point_value': 1.0,
        'reason': 'non_rate_or_multi_value',
    }


def col_to_idx(ref: str) -> int:
    letters = ''.join(ch for ch in ref if ch.isalpha())
    out = 0
    for ch in letters:
        out = out * 26 + (ord(ch) - 64)
    return out - 1


def read_sheet_rows(xlsx_bytes: bytes, sheet_name: str):
    with zipfile.ZipFile(BytesIO(xlsx_bytes)) as z:
        shared = []
        if 'xl/sharedStrings.xml' in z.namelist():
            root = ET.fromstring(z.read('xl/sharedStrings.xml'))
            for si in root.findall('m:si', NS):
                shared.append(''.join((t.text or '') for t in si.findall('.//m:t', NS)))

        wb = ET.fromstring(z.read('xl/workbook.xml'))
        rel = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
        rid_to_target = {r.attrib['Id']: r.attrib['Target'] for r in rel.findall('p:Relationship', REL_NS)}

        target = None
        for s in wb.findall('m:sheets/m:sheet', NS):
            if s.attrib['name'] == sheet_name:
                rid = s.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']
                target = rid_to_target[rid]
                break

        if not target:
            raise RuntimeError(f'Sheet not found: {sheet_name}')

        if not target.startswith('xl/'):
            target = 'xl/' + target

        root = ET.fromstring(z.read(target))
        rows = []
        for row in root.findall('m:sheetData/m:row', NS):
            values = {}
            for c in row.findall('m:c', NS):
                idx = col_to_idx(c.attrib.get('r', 'A1'))
                ctype = c.attrib.get('t')
                v = c.find('m:v', NS)
                is_node = c.find('m:is', NS)
                if ctype == 's' and v is not None and v.text is not None:
                    val = shared[int(v.text)]
                elif ctype == 'inlineStr' and is_node is not None:
                    val = ''.join((n.text or '') for n in is_node.findall('.//m:t', NS))
                elif v is not None:
                    val = v.text or ''
                else:
                    val = ''
                values[idx] = val.strip()
            if values:
                mx = max(values.keys())
                rows.append([values.get(i, '') for i in range(mx + 1)])
        return rows


def first_non_empty(*vals):
    for val in vals:
        if val and str(val).strip():
            return str(val).strip()
    return ''


def main():
    if not WORKBOOK_ZIP.exists():
        raise FileNotFoundError(
            f'Missing workbook input: {WORKBOOK_ZIP}. Set KIMI_WORKBOOK_ZIP to the workbook zip/xlsx path.'
        )

    if WORKBOOK_ZIP.suffix.lower() == '.xlsx':
        xlsx_bytes = WORKBOOK_ZIP.read_bytes()
    else:
        with zipfile.ZipFile(WORKBOOK_ZIP) as outer:
            xlsx_names = [name for name in outer.namelist() if name.lower().endswith('.xlsx')]
            if not xlsx_names:
                raise RuntimeError('No .xlsx found in zip')
            xlsx_bytes = outer.read(xlsx_names[0])

    cards_rows = read_sheet_rows(xlsx_bytes, 'Cards')
    merchant_rows = read_sheet_rows(xlsx_bytes, 'Merchant Earn Rates')

    cards_header = cards_rows[0]
    merchant_header = merchant_rows[0]
    cards_data = cards_rows[1:]
    merchant_data = merchant_rows[1:]

    cards_idx = {k: i for i, k in enumerate(cards_header)}
    merchant_idx = {k: i for i, k in enumerate(merchant_header)}

    with open(CARDS_JSON_PATH, 'r', encoding='utf-8') as f:
        cards_json = json.load(f)
    with open(MERCHANTS_JSON_PATH, 'r', encoding='utf-8') as f:
        merchants_json = json.load(f)

    merchant_alias_to_name = {}
    for merchant in merchants_json.get('merchants', []):
        canonical = normalize_key(merchant['name'])
        merchant_alias_to_name[canonical] = canonical
        for alias in merchant.get('search_aliases', []):
            merchant_alias_to_name[normalize_key(alias)] = canonical
    merchant_aliases = sorted(
        [alias for alias in merchant_alias_to_name.keys() if len(alias) >= 3],
        key=len,
        reverse=True,
    )

    existing_cards = cards_json.get('cards', [])
    existing_map = {
        (normalize_key(card.get('issuer', '')), normalize_key(card.get('card_name', ''))): card
        for card in existing_cards
    }

    refreshed_cards = []
    touched_keys = set()

    for card in existing_cards:
        # Cutover: remove pre-cutover reward mappings.
        card['reward_rules'] = []
        refreshed_cards.append(card)

    refreshed_map = {
        (normalize_key(card.get('issuer', '')), normalize_key(card.get('card_name', ''))): card
        for card in refreshed_cards
    }

    cards_sheet_count = 0
    cards_sheet_matched = 0
    cards_sheet_inserted = 0

    for row in cards_data:
        issuer = first_non_empty(row[cards_idx.get('Issuer', 1)] if len(row) > cards_idx.get('Issuer', 1) else '')
        card_name = first_non_empty(row[cards_idx.get('Card Name', 2)] if len(row) > cards_idx.get('Card Name', 2) else '')
        if not issuer or not card_name:
            continue

        cards_sheet_count += 1
        key = (normalize_key(issuer), normalize_key(card_name))
        touched_keys.add(key)

        annual_fee_raw = first_non_empty(row[cards_idx.get('Annual Fee', 4)] if len(row) > cards_idx.get('Annual Fee', 4) else '')
        network_raw = first_non_empty(row[cards_idx.get('Network', 8)] if len(row) > cards_idx.get('Network', 8) else '')
        reward_min_raw = first_non_empty(row[cards_idx.get('Reward Rate Min', 5)] if len(row) > cards_idx.get('Reward Rate Min', 5) else '')
        reward_max_raw = first_non_empty(row[cards_idx.get('Reward Rate Max', 6)] if len(row) > cards_idx.get('Reward Rate Max', 6) else '')

        card = refreshed_map.get(key)
        if not card:
            card = {
                'issuer': issuer,
                'card_name': card_name,
                'card_type': 'Credit',
                'network': (network_raw.split(',')[0].strip() if network_raw else 'Visa') or 'Visa',
                'annual_fee': parse_fee(annual_fee_raw),
                'reward_rules': [],
                'milestone_bonuses': [],
                'metadata': {},
            }
            refreshed_cards.append(card)
            refreshed_map[key] = card
            cards_sheet_inserted += 1
        else:
            cards_sheet_matched += 1
            card['network'] = (network_raw.split(',')[0].strip() if network_raw else card.get('network', 'Visa')) or card.get('network', 'Visa')
            card['annual_fee'] = parse_fee(annual_fee_raw)

        metadata = card.get('metadata') if isinstance(card.get('metadata'), dict) else {}
        metadata.update({
            'source': 'kimi_workbook',
            'source_last_updated': str(date.today()),
            'joining_fee_raw': first_non_empty(row[cards_idx.get('Joining Fee', 3)] if len(row) > cards_idx.get('Joining Fee', 3) else ''),
            'annual_fee_raw': annual_fee_raw,
            'reward_rate_min_raw': reward_min_raw,
            'reward_rate_max_raw': reward_max_raw,
            'benefits_raw': first_non_empty(row[cards_idx.get('Benefits', 7)] if len(row) > cards_idx.get('Benefits', 7) else ''),
            'caps_raw': first_non_empty(row[cards_idx.get('Caps', 11)] if len(row) > cards_idx.get('Caps', 11) else ''),
            'exclusions_raw': first_non_empty(row[cards_idx.get('Exclusions', 12)] if len(row) > cards_idx.get('Exclusions', 12) else ''),
            'lounge_access_raw': first_non_empty(row[cards_idx.get('Lounge Access', 13)] if len(row) > cards_idx.get('Lounge Access', 13) else ''),
            'milestones_raw': first_non_empty(row[cards_idx.get('Milestones', 14)] if len(row) > cards_idx.get('Milestones', 14) else ''),
            'workbook_card_url': first_non_empty(row[cards_idx.get('Card Maven URL', 9)] if len(row) > cards_idx.get('Card Maven URL', 9) else ''),
        })
        card['metadata'] = metadata

        min_rate = parse_percent_decimal(reward_min_raw)
        if min_rate is not None:
            card['reward_rules'] = [
                {
                    'category': 'all',
                    'channels': ['online', 'offline', 'app', 'upi', 'pos'],
                    'rate': min_rate,
                    'point_value': 1,
                    'cap_type': None,
                    'cap_amount': None,
                    'priority': 1,
                    'exclusions': None,
                }
            ]

    matrix_rows = []
    carry_issuer = ''
    carry_card = ''

    dedupe = set()
    parse_stats = defaultdict(int)

    for row in merchant_data:
        issuer = first_non_empty(row[merchant_idx.get('Issuer', 1)] if len(row) > merchant_idx.get('Issuer', 1) else '', carry_issuer)
        card_name = first_non_empty(row[merchant_idx.get('Card Name', 2)] if len(row) > merchant_idx.get('Card Name', 2) else '', carry_card)
        merchant_label = first_non_empty(row[merchant_idx.get('Category/Merchant', 3)] if len(row) > merchant_idx.get('Category/Merchant', 3) else '')
        earn_rate = first_non_empty(row[merchant_idx.get('Earn Rate', 4)] if len(row) > merchant_idx.get('Earn Rate', 4) else '')
        cap_text = first_non_empty(row[merchant_idx.get('Cap/Exclusions', 5)] if len(row) > merchant_idx.get('Cap/Exclusions', 5) else '')

        if issuer:
            carry_issuer = issuer
        if card_name:
            carry_card = card_name

        if not issuer or not card_name or not merchant_label:
            continue

        merchant_label_norm = normalize_key(merchant_label)

        parse_status = 'summary'
        is_scoreable = False
        parsed = {'rate': None, 'point_value': 1.0, 'reason': 'summary', 'parse_status': 'summary'}

        if not any(merchant_label_norm.startswith(prefix) for prefix in SUMMARY_PREFIXES):
            parsed = parse_earn_rate(earn_rate, cap_text)
            parse_status = parsed['parse_status']
            is_scoreable = parsed['is_scoreable']
        else:
            parse_status = 'summary'

        merchant_key = None
        # Prefer known merchant aliases.
        for alias in merchant_aliases:
            if alias in merchant_label_norm:
                merchant_key = merchant_alias_to_name[alias]
                break
        if not merchant_key:
            merchant_key = merchant_label_norm

        channel = detect_channel(merchant_label)

        entry = {
            'source': 'kimi_workbook',
            'issuer': issuer,
            'card_name': card_name,
            'merchant_key': merchant_key,
            'merchant_label': merchant_label,
            'channel': channel,
            'rate': parsed.get('rate'),
            'point_value': parsed.get('point_value', 1.0),
            'cap_text': cap_text,
            'raw_earn_rate': earn_rate,
            'parse_status': parse_status,
            'is_scoreable': bool(is_scoreable),
            'priority': 110,
            'metadata': {
                'reason': parsed.get('reason'),
                'raw_row': {
                    'issuer': issuer,
                    'card_name': card_name,
                    'merchant_label': merchant_label,
                    'earn_rate': earn_rate,
                    'cap_text': cap_text,
                },
            },
        }

        dedupe_key = (
            normalize_key(issuer),
            normalize_key(card_name),
            merchant_key,
            channel,
            str(entry['rate']),
            entry['raw_earn_rate'],
            entry['parse_status'],
        )
        if dedupe_key in dedupe:
            continue
        dedupe.add(dedupe_key)

        matrix_rows.append(entry)
        parse_stats[parse_status] += 1

    screenshot_overrides = []
    if OVERRIDES_PATH.exists():
        with open(OVERRIDES_PATH, 'r', encoding='utf-8') as f:
            payload = json.load(f)
            screenshot_overrides = payload.get('overrides', [])

    for override in screenshot_overrides:
        entry = {
            'source': 'screenshot_override',
            'issuer': override['issuer'],
            'card_name': override['card_name'],
            'merchant_key': normalize_key(override['merchant']),
            'merchant_label': override['merchant'],
            'channel': override.get('channel', 'any'),
            'rate': override['rate'],
            'point_value': override.get('point_value', 1.0),
            'cap_text': override.get('cap_text', ''),
            'raw_earn_rate': override.get('raw_earn_rate', f"{override['rate'] * 100:.2f}%"),
            'parse_status': 'parsed',
            # Unsourced: kept for reference, never scored.
            'is_scoreable': False,
            'priority': override.get('priority', 200),
            'metadata': {
                'reason': 'unsourced_screenshot',
                'source_note': override.get('source_note', ''),
            },
        }
        matrix_rows.append(entry)

    matrix_payload = {
        'version': '2026-12-25-unsourced-screenshots-off',
        'generated_at': str(date.today()),
        'rows': matrix_rows,
    }

    cards_json['version'] = '2026-02-18-kimi-cutover-v1'
    cards_json['cards'] = refreshed_cards

    report = {
        'version': cards_json['version'],
        'workbook_source': str(WORKBOOK_ZIP),
        'cards_sheet_rows': cards_sheet_count,
        'cards_matched_existing': cards_sheet_matched,
        'cards_inserted_from_sheet': cards_sheet_inserted,
        'total_cards_after_refresh': len(refreshed_cards),
        'matrix_rows_total': len(matrix_rows),
        'matrix_rows_by_status': dict(parse_stats),
        'screenshot_overrides_applied': len(screenshot_overrides),
        'notes': [
            'All pre-cutover reward_rules were cleared and rebuilt from workbook card min rates.',
            'Merchant matrix stores all raw rows; ambiguous rows are persisted but excluded from scoring.',
            'Manual fallback is expected for merchant/card combinations without scoreable mapping.',
        ],
    }

    with open(CARDS_JSON_PATH, 'w', encoding='utf-8') as f:
        json.dump(cards_json, f, indent=2, ensure_ascii=False)
        f.write('\n')

    with open(MATRIX_OUT, 'w', encoding='utf-8') as f:
        json.dump(matrix_payload, f, indent=2, ensure_ascii=False)
        f.write('\n')

    with open(REPORT_OUT, 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=2, ensure_ascii=False)
        f.write('\n')

    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
