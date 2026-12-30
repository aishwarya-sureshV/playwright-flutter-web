#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
flutter pub get
build() {
  local target=$1 dir=$2
  shift 2
  flutter build web --release --no-pub --no-web-resources-cdn --no-wasm-dry-run \
    -t "lib/$target.dart" -o "build/$dir" "$@"
}
if [[ $# -eq 0 ]]; then set -- qa checks disabled production; fi
for mode in "$@"; do
  case "$mode" in
    qa|semantics)
      enabled=false
      if [[ $mode == qa ]]; then enabled=true; fi
      for layout in false true; do
        build "main_$mode" "$mode-$layout" "--dart-define=REFACTOR=$layout" "--dart-define=FLUTTER_PLAYWRIGHT_BRIDGE_ENABLED=$enabled"
      done ;;
    disabled|production)
      if [[ $mode == disabled ]]; then target=main_qa; else target=main; fi
      build "$target" "$mode"
      if grep -q '__flutterPlaywrightBridge' "build/$mode/main.dart.js"; then
        echo "Bridge symbol leaked into $mode" >&2
        exit 1
      fi ;;
    checks) build main_checks checks --dart-define=FLUTTER_PLAYWRIGHT_BRIDGE_ENABLED=true ;;
    wasm) build main_qa wasm --dart-define=FLUTTER_PLAYWRIGHT_BRIDGE_ENABLED=true --wasm ;;
    *) echo "Unknown build: $mode" >&2; exit 2 ;;
  esac
done
