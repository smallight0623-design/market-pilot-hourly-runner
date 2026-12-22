"""Verify the cached interpreter and the exact existing pinned runtime."""
import importlib.metadata as metadata
import os
from pathlib import Path
import re
import subprocess
import sys

def pinned_requirements(path):
    expected = {"torch": "2.15.0+cpu", "torchvision": "0.29.2+cpu"}
    for raw in Path(path).read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        match = re.fullmatch(r"([A-Za-z0-9_.-]+)==([^\s;]+)", line)
        if not match:
            raise ValueError("recognition_runtime_requirement_not_pinned")
        expected[match[1]] = match[2]
    return expected

def main():
    root = Path(os.environ["GITHUB_WORKSPACE"]).resolve()
    assert Path(sys.prefix).resolve() == root / ".recognition-venv", "recognition_runtime_prefix"
    assert sys.version.split()[0] == os.environ["EXPECTED_PYTHON_VERSION"], "recognition_runtime_python"
    expected = pinned_requirements(root / "app/recognition/requirements-linux.txt")
    for name, version in expected.items():
        assert metadata.version(name) == version, "recognition_runtime_version_" + name
    subprocess.run([sys.executable, "-m", "pip", "check"], check=True, stdout=subprocess.DEVNULL)
    print("Verified original pinned CPU recognition runtime:", len(expected), "packages")

if __name__ == "__main__":
    main()
