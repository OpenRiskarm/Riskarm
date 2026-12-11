import importlib.util
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

spec = importlib.util.spec_from_file_location("report_layout", Path(__file__).with_name("validate-report-layout.py"))
layout = importlib.util.module_from_spec(spec)
spec.loader.exec_module(layout)

WIDTH, HEIGHT = 595.28, 841.89
LEFT, RIGHT = 54.75, WIDTH - layout.MARGIN - 1


def frame(x, top=100, bottom=200):
    return {"x0": x, "x1": x + 0.75, "width": 0.75, "top": top, "bottom": bottom, "height": bottom - top}


def painted(rules):
    image = Image.new("RGB", (round(WIDTH * layout.SCALE), round(HEIGHT * layout.SCALE)), "white")
    draw = ImageDraw.Draw(image)
    for rule in rules:
        draw.rectangle(tuple(round(value * layout.SCALE) for value in (rule["x0"], rule["top"], rule["x1"], rule["bottom"])), fill=(146, 146, 146))
    return image


class FrameValidationTest(unittest.TestCase):
    def test_missing_side_geometry_is_an_error(self):
        rules = [frame(LEFT)]
        _, errors = layout._side_frame_samples(rules, WIDTH, HEIGHT, painted(rules))
        self.assertTrue(errors)

    def test_missing_paint_is_an_error(self):
        rules = [frame(LEFT), frame(RIGHT)]
        _, errors = layout._side_frame_samples(rules, WIDTH, HEIGHT, painted(rules[:1]))
        self.assertTrue(errors)

    def test_differently_segmented_sides_remain_valid(self):
        rules = [frame(LEFT), frame(RIGHT, 100, 150), frame(RIGHT, 150, 200)]
        ratios, errors = layout._side_frame_samples(rules, WIDTH, HEIGHT, painted(rules))
        self.assertTrue(ratios)
        self.assertFalse(errors)


if __name__ == "__main__":
    unittest.main()
