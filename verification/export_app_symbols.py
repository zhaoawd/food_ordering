"""Export the build-time L2 declaration from a packaged verification app."""

import argparse
import hashlib
import json
import plistlib
import re
import zipfile


def export_manifest(ipa):
    with open(ipa, "rb") as stream:
        with zipfile.ZipFile(stream) as package:
            candidates = [
                entry for entry in package.infolist()
                if re.fullmatch(r"Payload/[^/]+\.app/Info\.plist", entry.filename)
            ]
            if len(candidates) != 1:
                raise ValueError("expected exactly one application Info.plist")
            info = plistlib.loads(package.read(candidates[0]))
        manifest = info.get("AutophoneAppSymbolsL2")
        if not isinstance(manifest, dict) or not manifest.get("controls"):
            raise ValueError("IPA has no embedded AutophoneAppSymbolsL2 controls")
        if info.get("CFBundleIdentifier") != "com.autophone.foodorderingdemo.v2":
            raise ValueError("unexpected food_ordering_v2 bundle identifier")
        stream.seek(0)
        digest = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return {**manifest, "bundle_id": info["CFBundleIdentifier"], "artifact_sha256": digest.hexdigest()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ipa")
    args = parser.parse_args()
    print(json.dumps(export_manifest(args.ipa), ensure_ascii=False, indent=2))
