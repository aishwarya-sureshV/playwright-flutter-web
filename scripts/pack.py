"""Prepare the local alpha from a fixed set of first-party files."""
import gzip
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import zipfile


ROOT = Path(__file__).resolve().parents[1]
SDK = Path("packages/flutter_playwright_bridge")
CLIENT = Path("packages/playwright-flutter-web")
VERSION = json.loads((ROOT / CLIENT / "package.json").read_text())["version"]
FILES = {
    ".": """.gitignore LICENSE README.md CONTRIBUTING.md SECURITY.md package.json
        package-lock.json tsconfig.json playwright.config.ts scripts/pack.py
        docs/flutterflow-setup.md docs/validation.md""",
    SDK: """.pubignore LICENSE README.md CHANGELOG.md pubspec.yaml lib/flutter_playwright_bridge.dart
        lib/protocol.dart lib/src/tree.dart lib/src/hitbox.dart lib/src/web.dart
        lib/src/stub.dart test/peer.dart test/tree_test.dart""",
    CLIENT: """LICENSE README.md package.json build-package.mjs tsconfig.build.json channel.ts""",
    "packages/protocol": "README.md package.json v1.ts v1.schema.json",
    "examples/demo_app": """build.sh pubspec.yaml web/index.html lib/main.dart
        lib/main_qa.dart lib/main_semantics.dart lib/main_checks.dart""",
    "test": """alpha.spec.ts benchmark.ts booking-results.jsonl contract.ts guards.ts npm-pack.mjs
        responsive.ts schema.ts""",
}


def sources():
    files = {}
    for base, names in FILES.items():
        for name in names.split():
            path = Path(base) / name
            source = ROOT / path
            if source != source.resolve() or not source.is_file():
                raise ValueError(f"Missing or linked release input: {path}")
            files[path] = source.read_bytes()
    for path in (SDK / "pubspec.yaml", SDK / "lib/flutter_playwright_bridge.dart",
                 SDK / "test/peer.dart", Path("test/alpha.spec.ts")):
        if VERSION.encode() not in files[path]:
            raise ValueError(f"Check release version in {path}")
    for base in (SDK, CLIENT):
        if files[base / "LICENSE"] != files[Path("LICENSE")]:
            raise ValueError(f"License mismatch in {base}")
    return files


def pack():
    files = sources()
    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dist) as folder:
        out = Path(folder)
        subprocess.run(["npm", "run", "test:npm-pack", "--", folder], cwd=ROOT, check=True)
        src = f"playwright-flutter-web-{VERSION}"
        dart = f"flutter_playwright_bridge-{VERSION}"
        with zipfile.ZipFile(out / f"{src}.zip", "w") as archive:
            for path, data in files.items():
                item = zipfile.ZipInfo(f"{src}/{path.as_posix()}")
                item.external_attr = (0o100755 if path.suffix == ".sh" else 0o100644) << 16
                archive.writestr(item, data, compress_type=zipfile.ZIP_DEFLATED)
        with gzip.GzipFile(out / f"{dart}.tar.gz", "wb", mtime=0) as stream:
            with tarfile.open(fileobj=stream, mode="w") as archive:
                for path, data in files.items():
                    if SDK in path.parents:
                        item = tarfile.TarInfo(f"{dart}/{path.relative_to(SDK).as_posix()}")
                        item.size = len(data)
                        archive.addfile(item, io.BytesIO(data))
        artifacts = sorted(out.iterdir())
        checksums = "".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n"
                            for p in artifacts)
        (out / "SHA256SUMS").write_text(checksums)
        for artifact in [*artifacts, out / "SHA256SUMS"]:
            artifact.replace(dist / artifact.name)
        print(checksums, end="")


if __name__ == "__main__":
    pack()
