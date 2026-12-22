import importlib.util
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("runtime_verify", Path(__file__).with_name("recognition-runtime-verify.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class RequirementsTests(unittest.TestCase):
    def parse(self, text):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "requirements.txt"
            path.write_text(text, encoding="utf-8")
            return module.pinned_requirements(path)

    def test_preserves_cpu_build_and_all_original_pins(self):
        result = self.parse("# original pins\nnumpy==2.5.4\nPillow==13.0.0\n")
        self.assertEqual(result, {"torch":"2.15.0+cpu", "torchvision":"0.29.2+cpu", "numpy":"2.5.4", "Pillow":"13.0.0"})

    def test_unpinned_or_injected_requirements_are_rejected(self):
        for value in ["numpy>=2", "numpy", "--extra-index-url https://example.invalid/", "numpy==2; python_version > '3'"]:
            with self.assertRaises(ValueError):
                self.parse(value)

if __name__ == "__main__":
    unittest.main()
