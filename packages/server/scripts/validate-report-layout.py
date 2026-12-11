"""Check rendered report frames, printable text, footers, and continued result context."""
# 報告書の PDF の全ページを描画し、文字の紙面外へのはみ出し、最小文字サイズ、フッターの重複、
# 左右の罫線の欠落と濃さ、上下の罫線を検査する。
#
# 実行: python packages/server/scripts/validate-report-layout.py <PDF>
#   --context 'RESULT_[0-9]+=https://app.example.com/account/0/'
#       正規表現に一致する結果の識別子があるページに、対象の URL もあることを検査する
#   --require-text <文字列>
#       PDF にその文字列があることを検査する
# どちらも繰り返し指定できる。問題があれば終了コードは 1 になる。
# pdfplumber、pypdf、pillow と Poppler の pdftoppm が必要。開発の検査だけで使い、Worker の実行には使わない。
# この検査のテスト: python packages/server/scripts/test_validate_report_layout.py
import argparse
import json
import re
import subprocess
import tempfile
from pathlib import Path

import pdfplumber
from PIL import Image
from pypdf import PdfReader

DPI = 144
SCALE = DPI / 72
MARGIN = 19 * 72 / 25.4


def gray_ink(image, x, y):
    box = (round((x - 2) * SCALE), round((y - 2) * SCALE),
           round((x + 2) * SCALE), round((y + 2) * SCALE))
    return sum(255 - r for r, g, b in image.crop(box).convert("RGB").get_flattened_data()
               if max(r, g, b) - min(r, g, b) < 8 and 70 <= r < 220)


def is_gray_rule(rect):
    fill = rect.get("non_stroking_color")
    return (isinstance(fill, (tuple, list)) and len(fill) == 3
            and max(fill) - min(fill) < 0.01 and 0.4 <= fill[0] <= 0.8)


def _side_frame_samples(rules, width, height, image):
    left = [r for r in rules if 0 < r["width"] < 1.6 and r["height"] > 10
            and MARGIN - 1 < r["x0"] < MARGIN + 4]
    right = [r for r in rules if 0 < r["width"] < 1.6 and r["height"] > 10
             and width - MARGIN - 4 < r["x1"] < width - MARGIN + 3]
    ratios, errors, samples = [], [], set()
    for name, candidates, opposite in [("right", left, right), ("left", right, left)]:
        for rule in candidates:
            y = (rule["top"] + rule["bottom"]) / 2
            if not 90 <= y <= height - 54 or round(y, 1) in samples:
                continue
            matches = [other for other in opposite if other["top"] - 1 <= y <= other["bottom"] + 1]
            if not matches:
                errors.append(f"missing {name} frame at {y:.1f}pt")
                continue
            samples.add(round(y, 1))
            first, last = (rule, matches[0]) if name == "right" else (matches[0], rule)
            first_ink = gray_ink(image, (first["x0"] + first["x1"]) / 2, y)
            last_ink = gray_ink(image, (last["x0"] + last["x1"]) / 2, y)
            ratio = last_ink / first_ink if first_ink else 0
            ratios.append(ratio)
            if first_ink < 80 or last_ink < 80 or not 0.55 <= ratio <= 1.8:
                errors.append(f"uneven side frame at {y:.1f}pt (ratio {ratio:.2f})")
    return ratios, errors


def validate(path, contexts, required):
    errors = []
    ratios = []
    horizontal_samples = 0
    texts = []
    minimum_font = float("inf")
    with tempfile.TemporaryDirectory(prefix="riskarm-layout-") as temporary:
        prefix = Path(temporary) / "page"
        subprocess.run(["pdftoppm", "-r", str(DPI), "-png", str(path), str(prefix)], check=True,
                       stdout=subprocess.DEVNULL)
        images = sorted(Path(temporary).glob("page-*.png"),
                        key=lambda item: int(item.stem.rsplit("-", 1)[1]))
        with pdfplumber.open(path) as pdf:
            for number, (page, image_path) in enumerate(zip(pdf.pages, images, strict=True), 1):
                text = page.extract_text() or ""
                compact = re.sub(r"\s+", "", text)
                texts.append(compact)
                if text.count("Riskarm / 脆弱性診断結果") != 1:
                    errors.append(f"page {number}: missing or duplicate footer")
                for char in page.chars:
                    minimum_font = min(minimum_font, char["size"])
                    if (char["x0"] < -0.5 or char["x1"] > page.width + 0.5
                            or char["top"] < -0.5 or char["bottom"] > page.height + 0.5):
                        errors.append(f"page {number}: text outside paper")
                        break
                for pattern, url in contexts:
                    if re.search(pattern, text) and re.sub(r"\s+", "", url) not in compact:
                        errors.append(f"page {number}: result context missing for {pattern}")
                rules = [shape for shape in page.rects + page.curves if is_gray_rule(shape)]
                with Image.open(image_path) as image:
                    page_ratios, frame_errors = _side_frame_samples(rules, page.width, page.height, image)
                    ratios.extend(page_ratios)
                    errors.extend(f"page {number}: {error}" for error in frame_errors)
                    for rule in rules:
                        if rule["width"] < (page.width - 2 * MARGIN) * 0.9 or not 0 < rule["height"] < 1.6:
                            continue
                        y = (rule["top"] + rule["bottom"]) / 2
                        if 90 <= y <= page.height - 54:
                            horizontal_samples += 1
                            if gray_ink(image, (rule["x0"] + rule["x1"]) / 2, y) < 80:
                                errors.append(f"page {number}: horizontal frame missing at {y:.1f}pt")
    joined = "".join(texts)
    for value in required:
        if re.sub(r"\s+", "", value) not in joined:
            errors.append(f"missing text: {value}")
    if minimum_font < 11.45:
        errors.append(f"font below minimum: {minimum_font:.3f}pt")
    result = {"file": str(path), "pages": len(texts), "minimumFontPt": round(minimum_font, 3),
              "verticalFrameSamples": len(ratios), "horizontalFrameSamples": horizontal_samples,
              "sideInkRatioRange": [round(min(ratios), 3), round(max(ratios), 3)] if ratios else [],
              "namedDestinations": len(PdfReader(path).named_destinations), "errors": errors}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--context", action="append", default=[], metavar="REGEX=URL")
    parser.add_argument("--require-text", action="append", default=[])
    args = parser.parse_args()
    contexts = []
    for value in args.context:
        pattern, separator, url = value.partition("=")
        if not separator:
            parser.error("--context requires REGEX=URL")
        re.compile(pattern)
        contexts.append((pattern, url))
    result = validate(args.pdf, contexts, args.require_text)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    raise SystemExit(bool(result["errors"]))


if __name__ == "__main__":
    main()
