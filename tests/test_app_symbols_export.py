import hashlib
import json
import plistlib
import tempfile
import unittest
import zipfile
from pathlib import Path

from verification.export_app_symbols import export_manifest


class ExportTests(unittest.TestCase):
    def test_export_uses_the_packaged_declaration_and_exact_ipa_bytes(self):
        config = json.loads((Path(__file__).parents[1] / "app.json").read_bytes())["expo"]["ios"]
        info = {**config["infoPlist"], "CFBundleIdentifier": config["bundleIdentifier"]}
        with tempfile.TemporaryDirectory() as temp:
            ipa = Path(temp) / "food.ipa"
            def package():
                with zipfile.ZipFile(ipa, "w") as archive:
                    archive.writestr("Payload/Food.app/Info.plist", plistlib.dumps(info))
            package()
            first = export_manifest(ipa)
            self.assertEqual(first["artifact_sha256"], hashlib.sha256(ipa.read_bytes()).hexdigest())
            locator = info["AutophoneAppSymbolsL2"]["controls"]["ctrl.home.cart"]["locator"]
            locator["identifier"] = "pilot.changed"
            package()
            changed = export_manifest(ipa)
            self.assertEqual(changed["controls"]["ctrl.home.cart"]["locator"]["identifier"], "pilot.changed")
            self.assertNotEqual(changed["artifact_sha256"], first["artifact_sha256"])
            del info["AutophoneAppSymbolsL2"]
            package()
            with self.assertRaisesRegex(ValueError, "no embedded"):
                export_manifest(ipa)
