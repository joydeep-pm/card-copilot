#!/usr/bin/env bash
set -euo pipefail

ADB_BIN="${ADB_BIN:-$HOME/Library/Android/sdk/platform-tools/adb}"
APP_ID="${APP_ID:-com.cardcopilot.app}"
MAIN_ACTIVITY="${MAIN_ACTIVITY:-$APP_ID/.MainActivity}"
OUT_DIR="${OUT_DIR:-/tmp/cardcopilot-runtime-qa}"
DEVICE_SERIAL="${DEVICE_SERIAL:-}"
CAPTURE_LOGCAT="${CAPTURE_LOGCAT:-1}"
LOGCAT_LINES="${LOGCAT_LINES:-120}"
CAPTURE_UI_DUMP="${CAPTURE_UI_DUMP:-1}"
CAPTURE_WINDOW_FOCUS="${CAPTURE_WINDOW_FOCUS:-1}"

adb_cmd() {
  if [[ -n "$DEVICE_SERIAL" ]]; then
    "$ADB_BIN" -s "$DEVICE_SERIAL" "$@"
  else
    "$ADB_BIN" "$@"
  fi
}

require_device() {
  local devices
  devices="$(adb_cmd devices | awk 'NR>1 && $2=="device" {print $1}')"
  if [[ -z "$devices" ]]; then
    echo "No authorized adb device found."
    exit 1
  fi
  if [[ -z "$DEVICE_SERIAL" ]]; then
    DEVICE_SERIAL="$(echo "$devices" | head -1)"
  fi
  echo "Using device: $DEVICE_SERIAL"
}

capture() {
  local name="$1"
  mkdir -p "$OUT_DIR"
  adb_cmd exec-out screencap -p > "$OUT_DIR/$name.png"
  echo "Captured: $OUT_DIR/$name.png"
}

capture_window_focus() {
  local name="$1"
  if [[ "$CAPTURE_WINDOW_FOCUS" != "1" ]]; then
    return 0
  fi
  mkdir -p "$OUT_DIR"
  adb_cmd shell dumpsys window windows | grep -E "mCurrentFocus|mFocusedApp" > "$OUT_DIR/$name-focus.txt" || true
  echo "Captured: $OUT_DIR/$name-focus.txt"
}

capture_ui_dump() {
  local name="$1"
  if [[ "$CAPTURE_UI_DUMP" != "1" ]]; then
    return 0
  fi
  mkdir -p "$OUT_DIR"
  adb_cmd shell uiautomator dump /sdcard/${name}.xml >/dev/null 2>&1 || true
  adb_cmd shell cat /sdcard/${name}.xml > "$OUT_DIR/$name-ui.xml" || true
  echo "Captured: $OUT_DIR/$name-ui.xml"
}

capture_logcat_errors() {
  if [[ "$CAPTURE_LOGCAT" != "1" ]]; then
    return 0
  fi
  mkdir -p "$OUT_DIR"
  adb_cmd logcat -d -s "AndroidRuntime:E" "ReactNativeJS:E" | tail -n "$LOGCAT_LINES" > "$OUT_DIR/logcat-errors.txt" || true
  echo "Captured: $OUT_DIR/logcat-errors.txt"
}

capture_step_artifacts() {
  local name="$1"
  capture "$name"
  capture_window_focus "$name"
  capture_ui_dump "$name"
}

tap() {
  adb_cmd shell input tap "$1" "$2"
  sleep "${3:-1}"
}

require_device

echo "Launching app..."
adb_cmd shell am start -n "$MAIN_ACTIVITY" >/dev/null
sleep 2
capture_step_artifacts "01-home"

echo "Tip: Export TAB coords for your device to extend this script deterministically."
echo "Example:"
echo "  TAB_SEARCH_X=370 TAB_Y=2490 ./scripts/runtime-qa-smoke.sh"

if [[ -n "${TAB_SEARCH_X:-}" && -n "${TAB_Y:-}" ]]; then
  tap "$TAB_SEARCH_X" "$TAB_Y"
  capture_step_artifacts "02-search"
fi
if [[ -n "${TAB_CARDS_X:-}" && -n "${TAB_Y:-}" ]]; then
  tap "$TAB_CARDS_X" "$TAB_Y"
  capture_step_artifacts "03-cards"
fi
if [[ -n "${TAB_MILESTONES_X:-}" && -n "${TAB_Y:-}" ]]; then
  tap "$TAB_MILESTONES_X" "$TAB_Y"
  capture_step_artifacts "04-milestones"
fi
if [[ -n "${TAB_SETTINGS_X:-}" && -n "${TAB_Y:-}" ]]; then
  tap "$TAB_SETTINGS_X" "$TAB_Y"
  capture_step_artifacts "05-settings"
fi

capture_logcat_errors

{
  echo "{"
  echo "  \"appId\": \"$APP_ID\","
  echo "  \"deviceSerial\": \"$DEVICE_SERIAL\","
  echo "  \"outDir\": \"$OUT_DIR\","
  echo "  \"capturedAt\": \"$(date -u +"%Y-%m-%dT%H:%M:%SZ")\","
  echo "  \"artifacts\": ["
  ls -1 "$OUT_DIR" 2>/dev/null | sed 's/^/    \"/; s/$/\",/' | sed '$ s/,$//' || true
  echo "  ]"
  echo "}"
} > "$OUT_DIR/report.json"
echo "Captured: $OUT_DIR/report.json"

echo "Runtime QA smoke complete."
