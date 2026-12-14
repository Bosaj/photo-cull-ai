"""
Automated Verification, Unit & Integration Test Suite for photo-cull-ai
Covers:
- #1 (v0.1): Sharpness + exposure scores with XMP export
- #2 (v0.2): Duplicate and burst grouping
- #3 / #9 (v0.2-v0.3): Eye openness (EAR / ONNX callback) and face-quality scoring
- #8 (v0.1): Multi-scale Laplacian variance & edge frequency sharpness scoring
- #10 (v0.3): Composite genre ranking auto-selecting top candidate per burst
- #11 (v0.4): Adobe Lightroom XMP sidecar metadata generator (picks & rejects)
- #4 (v0.4): Desktop review UI with genre presets
Author: @Bosaj
"""

import os
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC_PATH = os.path.join(PROJECT_ROOT, "src")
if SRC_PATH not in sys.path:
    sys.path.insert(0, SRC_PATH)

from photo_cull_ai import (  # noqa: E402
    BurstGrouper,
    CullStudioController,
    FaceLandmarks,
    FaceQualityEvaluator,
    MultiScaleSharpnessScorer,
    PhotoCandidate,
    PhotoCullEngine,
    XMPSidecarExporter,
)


def _checker_grid(contrast: float = 0.8, base: float = 0.5, size: int = 16):
    half = contrast / 2.0
    return tuple(
        tuple(
            max(0.0, min(1.0, base + (half if (r + c) % 2 == 0 else -half)))
            for c in range(size)
        )
        for r in range(size)
    )


def _flat_grid(val: float = 0.5, size: int = 16):
    return tuple(tuple(val for _ in range(size)) for _ in range(size))


class TestRepositoryIntegrity(unittest.TestCase):
    """Validates repository structure, documentation, and review UI."""

    def test_project_root_exists(self):
        self.assertTrue(os.path.isdir(PROJECT_ROOT))

    def test_readme_and_web_ui_present(self):
        self.assertTrue(os.path.isfile(os.path.join(PROJECT_ROOT, "README.md")))
        self.assertTrue(os.path.isfile(os.path.join(PROJECT_ROOT, "web", "index.html")))


class TestSharpnessBurstAndFaceQuality(unittest.TestCase):
    """Tests #2, #3, #8, #9: Multi-scale Laplacian sharpness, burst dHash, and EAR eye openness."""

    def test_multi_scale_sharpness_and_exposure(self):
        sharp_img = _checker_grid(contrast=0.75, base=0.5)
        blurry_img = _flat_grid(0.5)
        overexposed = _flat_grid(0.99)

        s_sharp = MultiScaleSharpnessScorer.score_sharpness(sharp_img)
        s_blur = MultiScaleSharpnessScorer.score_sharpness(blurry_img)
        self.assertGreater(s_sharp, 85.0)
        self.assertEqual(s_blur, 0.0)

        self.assertGreater(
            MultiScaleSharpnessScorer.score_exposure(sharp_img),
            MultiScaleSharpnessScorer.score_exposure(overexposed),
        )

    def test_burst_grouping_by_time_and_dhash(self):
        g = _checker_grid(0.7, 0.5)
        p1 = PhotoCandidate("p1", "IMG_001.CR3", 100.0, g)
        p2 = PhotoCandidate("p2", "IMG_002.CR3", 100.4, g)
        p3 = PhotoCandidate("p3", "IMG_003.CR3", 112.0, g)  # New scene 12s later
        bursts = BurstGrouper.group_bursts([p3, p1, p2], max_time_gap_sec=2.0)
        self.assertEqual(len(bursts), 2)
        self.assertEqual([p.photo_id for p in bursts[0]], ["p1", "p2"])

    def test_eye_aspect_ratio_open_vs_blinking_and_onnx_hook(self):
        open_eye = ((0.0, 0.0), (0.3, 0.28), (0.7, 0.28), (1.0, 0.0), (0.7, -0.28), (0.3, -0.28))
        closed_eye = ((0.0, 0.0), (0.3, 0.03), (0.7, 0.03), (1.0, 0.0), (0.7, -0.03), (0.3, -0.03))
        ev = FaceQualityEvaluator()
        eyes_open, expr_open = ev.evaluate_faces([FaceLandmarks(open_eye, open_eye, 0.4, 0.08)])
        eyes_shut, _ = ev.evaluate_faces([FaceLandmarks(closed_eye, open_eye, 0.4, 0.01)])
        self.assertGreater(eyes_open, 90.0)
        self.assertLess(eyes_shut, 10.0)
        self.assertGreater(expr_open, 70.0)

        custom = FaceQualityEvaluator(onnx_scorer=lambda _f: (92.5, 88.0))
        self.assertEqual(custom.evaluate_faces([FaceLandmarks(open_eye, open_eye)]), (92.5, 88.0))


class TestPhotoScaleSharpness(unittest.TestCase):
    """Whole-photo sharpness curve used by the browser studio (web/engine.js)."""

    def test_photo_curve_orders_sharp_above_soft_and_flat(self):
        sharp = _checker_grid(contrast=0.8, size=32)
        soft = tuple(
            tuple(0.5 + 0.02 * ((x // 4 + y // 4) % 2) for x in range(32)) for y in range(32)
        )
        flat = tuple(tuple(0.5 for _ in range(32)) for _ in range(32))
        s_sharp = MultiScaleSharpnessScorer.score_sharpness_photo(sharp)
        s_soft = MultiScaleSharpnessScorer.score_sharpness_photo(soft)
        s_flat = MultiScaleSharpnessScorer.score_sharpness_photo(flat)
        self.assertEqual(s_sharp, 100.0)
        self.assertGreater(s_sharp, s_soft)
        self.assertGreaterEqual(s_soft, s_flat)
        self.assertEqual(s_flat, 0.0)


class TestCompositeRankingXmpAndStudio(unittest.TestCase):
    """Tests #1, #4, #10, #11: Burst top-pick ranking, genre presets, and Lightroom XMP export."""

    def test_burst_ranking_and_xmp_sidecar_export(self):
        open_eye = ((0.0, 0.0), (0.3, 0.28), (0.7, 0.28), (1.0, 0.0), (0.7, -0.28), (0.3, -0.28))
        closed_eye = ((0.0, 0.0), (0.3, 0.02), (0.7, 0.02), (1.0, 0.0), (0.7, -0.02), (0.3, -0.02))

        winner = PhotoCandidate(
            "w1",
            "DSC_101.NEF",
            10.0,
            _checker_grid(0.75, 0.5),
            faces=(FaceLandmarks(open_eye, open_eye, 0.4, 0.09),),
        )
        blink = PhotoCandidate(
            "b1",
            "DSC_102.NEF",
            10.3,
            _flat_grid(0.99),  # Overexposed + blurry + blink
            faces=(FaceLandmarks(closed_eye, closed_eye, 0.4, 0.0),),
        )
        studio = CullStudioController(PhotoCullEngine())
        summary = studio.review([winner, blink], genre="events")
        self.assertEqual(summary["picks_count"], 1)
        self.assertEqual(summary["rejects_count"], 1)

        scored = studio.engine.cull_shoot([winner, blink], genre="portrait")
        with tempfile.TemporaryDirectory() as tmp:
            paths = XMPSidecarExporter.write_sidecars(scored, tmp)
            self.assertEqual(len(paths), 2)
            with open(paths[0], "r", encoding="utf-8") as f:
                xml_txt = f.read()
            ET.fromstring(xml_txt)
            self.assertIn('xmp:Label="Green"', xml_txt)
            self.assertIn('xmp:Rating="5"', xml_txt)


if __name__ == "__main__":
    unittest.main()
