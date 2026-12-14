"""Export only trained coefficients to the POS browser. Never serve a raw CSV."""
import argparse
import json
import math
from pathlib import Path

from model import FEATURES


def export_model(source, output):
    source, output = Path(source), Path(output)
    model = json.loads(source.read_text(encoding="utf-8-sig"))
    if (model.get("schema") != 1 or tuple(model.get("features", [])) != FEATURES
            or model.get("target") != "pickup_to_delivery_minutes"
            or len(model.get("coefficients", [])) != len(FEATURES)
            or model.get("source") not in ("synthetic", "user_csv")
            or not all(type(x) in (int, float) and math.isfinite(x)
                       for x in [model.get("intercept"), *model["coefficients"]])):
        raise ValueError("Unsupported or invalid delivery model")
    artifact = {key: model[key] for key in
                ("schema", "source", "target", "features", "intercept", "coefficients")}
    output.write_text(
        "/* Generated from delivery_eta/model.py. See delivery_eta/export_web.py. */\n"
        "((root)=>{\n  const artifact=Object.freeze(" + json.dumps(artifact, indent=2)
        + ");\n  if(typeof module===\"object\")module.exports=artifact;else root.ETAArtifact=artifact;\n})(globalThis);\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("--out", type=Path, default=Path("web/dist/eta-model.js"))
    args = parser.parse_args()
    export_model(args.model, args.out)
