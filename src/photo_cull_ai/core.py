"""
Core culling engine for photo-cull-ai:
- #8 (v0.1 metrics): Multi-scale Laplacian variance and edge-frequency sharpness scoring
- #2 (v0.2): Duplicate and burst grouping using perceptual dHash + timestamp window
- #3 / #9 (v0.2-v0.3 faces): Eye openness (EAR) & expression/face-quality evaluator + optional ONNX session
- #1 / #10 (v0.3 ranking): Genre-specific composite ranking (street, landscape, events, portrait)
- #11 (v0.4 export): Adobe Lightroom XMP sidecar generator (picks/rejects, stars, color labels)
- #4 (v0.4 UI): Desktop review controller & genre preset manager (never alters source RAW/JPEG)
"""

from __future__ import annotations

import math
import os
import xml.etree.ElementTree as ET
from dataclasses import asdict, dataclass
from typing import Callable, Dict, List, Optional, Sequence, Tuple


GENRE_WEIGHT_PRESETS: Dict[str, Dict[str, float]] = {
    "events": {"sharpness": 0.35, "exposure": 0.20, "eyes_open": 0.30, "expression": 0.15},
    "portrait": {"sharpness": 0.35, "exposure": 0.20, "eyes_open": 0.30, "expression": 0.15},
    "street": {"sharpness": 0.50, "exposure": 0.30, "eyes_open": 0.10, "expression": 0.10},
    "landscape": {"sharpness": 0.60, "exposure": 0.40, "eyes_open": 0.00, "expression": 0.00},
}


@dataclass(frozen=True)
class FaceLandmarks:
    """Six-point eye landmarks + smile mouth corners for EAR and expression estimation."""

    left_eye_6pt: Tuple[Tuple[float, float], ...]
    right_eye_6pt: Tuple[Tuple[float, float], ...]
    mouth_width: float = 0.4
    mouth_smile_lift: float = 0.05


@dataclass(frozen=True)
class PhotoCandidate:
    """Read-only frame metadata and pixel luminance matrix extracted from embedded preview."""

    photo_id: str
    filename: str
    timestamp_sec: float
    luma_grid: Tuple[Tuple[float, ...], ...]  # Normalized 0.0..1.0 luminance 2D array
    faces: Tuple[FaceLandmarks, ...] = ()


@dataclass(frozen=True)
class ScoredPhoto:
    """Full transparent breakdown of frame quality and burst decision."""

    photo_id: str
    filename: str
    burst_id: str
    sharpness_score: float  # 0..100
    exposure_score: float  # 0..100
    eyes_open_score: float  # 0..100
    expression_score: float  # 0..100
    composite_score: float  # 0..100
    decision: str  # "pick" | "reject" | "hold"
    rating: int  # 0..5 Lightroom stars
    color_label: str  # "Green" | "Red" | "Yellow"


class MultiScaleSharpnessScorer:
    """
    #8 (v0.1 metrics): Evaluates micro-contrast across full-scale and 2x downsampled grids
    via discrete 2D Laplacian variance + high-frequency Sobel edge energy.
    """

    @staticmethod
    def _laplacian_variance(grid: Sequence[Sequence[float]]) -> float:
        h = len(grid)
        w = len(grid[0]) if h > 0 else 0
        if h < 3 or w < 3:
            raise ValueError("Luminance grid must be at least 3x3.")
        responses: List[float] = []
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                lap = (
                    grid[y - 1][x]
                    + grid[y + 1][x]
                    + grid[y][x - 1]
                    + grid[y][x + 1]
                    - 4.0 * grid[y][x]
                )
                responses.append(lap)
        mean = sum(responses) / len(responses)
        var = sum((r - mean) ** 2 for r in responses) / len(responses)
        return var

    @staticmethod
    def _edge_frequency_energy(grid: Sequence[Sequence[float]]) -> float:
        h = len(grid)
        w = len(grid[0])
        energy = 0.0
        count = 0
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                gx = abs(grid[y][x + 1] - grid[y][x - 1])
                gy = abs(grid[y + 1][x] - grid[y - 1][x])
                energy += math.hypot(gx, gy)
                count += 1
        return energy / max(1, count)

    @staticmethod
    def _downsample_2x(grid: Sequence[Sequence[float]]) -> List[List[float]]:
        h = len(grid)
        w = len(grid[0])
        out: List[List[float]] = []
        for y in range(0, h - 1, 2):
            row: List[float] = []
            for x in range(0, w - 1, 2):
                avg = 0.25 * (
                    grid[y][x] + grid[y][x + 1] + grid[y + 1][x] + grid[y + 1][x + 1]
                )
                row.append(avg)
            if row:
                out.append(row)
        return out

    @classmethod
    def score_sharpness(cls, grid: Sequence[Sequence[float]]) -> float:
        """Returns normalized 0..100 multi-scale sharpness score."""
        combined = cls.raw_sharpness(grid)
        # Smooth saturating curve calibrated for normalized [0,1] luma patches
        normalized = 100.0 * (1.0 - math.exp(-combined * 18.0))
        return round(max(0.0, min(100.0, normalized)), 2)

    # Calibration for whole photos downscaled to ~512 px on the long side.
    # Measured on sample photos: sharp frames give a raw metric of ~0.006-0.015,
    # 1 px Gaussian blur ~0.001-0.003, 2 px ~0.0004, 4 px < 0.0002.
    PHOTO_RAW_FLOOR = 0.0002
    PHOTO_RAW_CEIL = 0.008

    @classmethod
    def raw_sharpness(cls, grid: Sequence[Sequence[float]]) -> float:
        """Unnormalized multi-scale sharpness metric shared by both scoring curves."""
        var_s1 = cls._laplacian_variance(grid)
        edge_s1 = cls._edge_frequency_energy(grid)
        down = cls._downsample_2x(grid)
        var_s2 = cls._laplacian_variance(down) if len(down) >= 3 and len(down[0]) >= 3 else var_s1
        return (0.55 * var_s1) + (0.25 * var_s2) + (0.20 * edge_s1 * edge_s1)

    @classmethod
    def score_sharpness_photo(cls, grid: Sequence[Sequence[float]]) -> float:
        """
        0..100 sharpness for a whole photo resized to ~512 px on its long side.
        Uses a log scale between PHOTO_RAW_FLOOR and PHOTO_RAW_CEIL, because the
        patch curve in `score_sharpness` saturates near zero on full frames.
        """
        raw = max(cls.raw_sharpness(grid), 1e-12)
        lo = math.log10(cls.PHOTO_RAW_FLOOR)
        hi = math.log10(cls.PHOTO_RAW_CEIL)
        normalized = 100.0 * (math.log10(raw) - lo) / (hi - lo)
        return round(max(0.0, min(100.0, normalized)), 2)

    @staticmethod
    def score_exposure(grid: Sequence[Sequence[float]]) -> float:
        """Penalizes highlight clipping (>0.96) and shadow crushing (<0.04)."""
        flat = [px for row in grid for px in row]
        if not flat:
            raise ValueError("Empty luminance grid.")
        n = len(flat)
        mean_luma = sum(flat) / n
        clipped_hi = sum(1 for px in flat if px >= 0.96) / n
        crushed_lo = sum(1 for px in flat if px <= 0.04) / n
        center_penalty = abs(mean_luma - 0.48) * 90.0
        clip_penalty = (clipped_hi + crushed_lo) * 140.0
        return round(max(0.0, min(100.0, 100.0 - center_penalty - clip_penalty)), 2)


class BurstGrouper:
    """
    #2 (v0.2): Computes 64-bit difference perceptual hash (dHash) from luminance
    grids and groups duplicate/burst frames within Hamming distance & time thresholds.
    """

    @staticmethod
    def compute_dhash(grid: Sequence[Sequence[float]]) -> int:
        h = len(grid)
        w = len(grid[0]) if h > 0 else 0
        if h == 0 or w == 0:
            raise ValueError("Grid cannot be empty.")
        bits = 0
        for row_idx in range(8):
            sy = min(h - 1, int(row_idx * h / 8))
            for col_idx in range(8):
                sx0 = min(w - 1, int(col_idx * w / 9))
                sx1 = min(w - 1, int((col_idx + 1) * w / 9))
                if grid[sy][sx0] > grid[sy][sx1]:
                    bits = (bits << 1) | 1
                else:
                    bits = bits << 1
        return bits

    @staticmethod
    def hamming_distance(h1: int, h2: int) -> int:
        return (h1 ^ h2).bit_count()

    @classmethod
    def group_bursts(
        cls,
        photos: Sequence[PhotoCandidate],
        max_time_gap_sec: float = 2.0,
        max_hamming_dist: int = 12,
    ) -> List[List[PhotoCandidate]]:
        if not photos:
            return []
        ordered = sorted(photos, key=lambda p: p.timestamp_sec)
        hashes = {p.photo_id: cls.compute_dhash(p.luma_grid) for p in ordered}

        groups: List[List[PhotoCandidate]] = [[ordered[0]]]
        for candidate in ordered[1:]:
            anchor = groups[-1][-1]
            dt = candidate.timestamp_sec - anchor.timestamp_sec
            dist = cls.hamming_distance(hashes[candidate.photo_id], hashes[anchor.photo_id])
            if dt <= max_time_gap_sec and dist <= max_hamming_dist:
                groups[-1].append(candidate)
            else:
                groups.append([candidate])
        return groups


class FaceQualityEvaluator:
    """
    #3 & #9 (v0.2-v0.3): Evaluates eye openness via Eye Aspect Ratio (EAR) and expression
    naturalness, supporting optional injected lightweight ONNX scoring callback.
    """

    def __init__(
        self, onnx_scorer: Optional[Callable[[FaceLandmarks], Tuple[float, float]]] = None
    ) -> None:
        self.onnx_scorer = onnx_scorer

    @staticmethod
    def _dist(a: Tuple[float, float], b: Tuple[float, float]) -> float:
        return math.hypot(a[0] - b[0], a[1] - b[1])

    @classmethod
    def eye_aspect_ratio(cls, eye_6pt: Sequence[Tuple[float, float]]) -> float:
        if len(eye_6pt) != 6:
            raise ValueError("Eye landmarks must contain exactly 6 points (p1..p6).")
        v1 = cls._dist(eye_6pt[1], eye_6pt[5])
        v2 = cls._dist(eye_6pt[2], eye_6pt[4])
        horiz = max(1e-6, cls._dist(eye_6pt[0], eye_6pt[3]))
        return (v1 + v2) / (2.0 * horiz)

    def evaluate_faces(self, faces: Sequence[FaceLandmarks]) -> Tuple[float, float]:
        """Returns `(eyes_open_score_0_100, expression_score_0_100)`."""
        if not faces:
            return 100.0, 75.0  # Neutral default when no faces in frame (e.g., landscape)

        eye_scores: List[float] = []
        expr_scores: List[float] = []
        for face in faces:
            if self.onnx_scorer is not None:
                e_sc, x_sc = self.onnx_scorer(face)
                eye_scores.append(max(0.0, min(100.0, e_sc)))
                expr_scores.append(max(0.0, min(100.0, x_sc)))
                continue

            ear_l = self.eye_aspect_ratio(face.left_eye_6pt)
            ear_r = self.eye_aspect_ratio(face.right_eye_6pt)
            min_ear = min(ear_l, ear_r)
            # Closed blink typically < 0.16; wide open >= 0.28
            e_norm = max(0.0, min(1.0, (min_ear - 0.14) / (0.30 - 0.14)))
            eye_scores.append(e_norm * 100.0)

            smile_ratio = max(0.0, min(1.0, face.mouth_smile_lift / max(0.05, face.mouth_width)))
            expr_scores.append(55.0 + 45.0 * min(1.0, smile_ratio * 4.5))

        return (
            round(min(eye_scores), 2),  # Weakest subject's closed eyes penalize group shot
            round(sum(expr_scores) / len(expr_scores), 2),
        )


class PhotoCullEngine:
    """#1 & #10: Composite genre-aware ranking auto-selecting best shot per burst."""

    def __init__(
        self, face_evaluator: Optional[FaceQualityEvaluator] = None
    ) -> None:
        self.face_evaluator = face_evaluator or FaceQualityEvaluator()

    def cull_shoot(
        self,
        photos: Sequence[PhotoCandidate],
        genre: str = "events",
        max_burst_gap_sec: float = 2.0,
    ) -> List[ScoredPhoto]:
        if genre not in GENRE_WEIGHT_PRESETS:
            raise ValueError(f"Unsupported genre preset: {genre}")
        weights = GENRE_WEIGHT_PRESETS[genre]
        bursts = BurstGrouper.group_bursts(photos, max_time_gap_sec=max_burst_gap_sec)

        results: List[ScoredPhoto] = []
        for b_idx, burst in enumerate(bursts, start=1):
            burst_id = f"burst-{b_idx:03d}"
            raw_scored: List[Tuple[PhotoCandidate, float, float, float, float, float]] = []
            for p in burst:
                sharp = MultiScaleSharpnessScorer.score_sharpness(p.luma_grid)
                expo = MultiScaleSharpnessScorer.score_exposure(p.luma_grid)
                eyes, expr = self.face_evaluator.evaluate_faces(p.faces)
                comp = round(
                    weights["sharpness"] * sharp
                    + weights["exposure"] * expo
                    + weights["eyes_open"] * eyes
                    + weights["expression"] * expr,
                    2,
                )
                raw_scored.append((p, sharp, expo, eyes, expr, comp))

            best_id = max(raw_scored, key=lambda x: x[5])[0].photo_id
            for p, sharp, expo, eyes, expr, comp in raw_scored:
                if p.photo_id == best_id and comp >= 45.0:
                    decision, rating, label = "pick", 5 if comp >= 75.0 else 4, "Green"
                elif comp < 40.0 or (p.faces and eyes < 25.0):
                    decision, rating, label = "reject", 1, "Red"
                else:
                    decision, rating, label = "hold", 3, "Yellow"

                results.append(
                    ScoredPhoto(
                        photo_id=p.photo_id,
                        filename=p.filename,
                        burst_id=burst_id,
                        sharpness_score=sharp,
                        exposure_score=expo,
                        eyes_open_score=eyes,
                        expression_score=expr,
                        composite_score=comp,
                        decision=decision,
                        rating=rating,
                        color_label=label,
                    )
                )
        return results


class XMPSidecarExporter:
    """
    #1 & #11 (v0.4 export): Writes Adobe Lightroom compatible `.xmp` sidecar metadata
    files (Picks/Rejects, `xmp:Rating`, `xmp:Label`) without touching source photos.
    """

    @staticmethod
    def build_xmp_xml(scored: ScoredPhoto) -> str:
        pick_val = {"pick": "1", "reject": "-1", "hold": "0"}[scored.decision]
        xmpmeta = ET.Element("x:xmpmeta", {"xmlns:x": "adobe:ns:meta/"})
        rdf = ET.SubElement(
            xmpmeta,
            "rdf:RDF",
            {"xmlns:rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#"},
        )
        ET.SubElement(
            rdf,
            "rdf:Description",
            {
                "rdf:about": scored.filename,
                "xmlns:xmp": "http://ns.adobe.com/xap/1.0/",
                "xmlns:photoshop": "http://ns.adobe.com/photoshop/1.0/",
                "xmp:Rating": str(scored.rating),
                "xmp:Label": scored.color_label,
                "photoshop:Urgency": pick_val,
            },
        )
        return ET.tostring(xmpmeta, encoding="unicode")

    @classmethod
    def write_sidecars(cls, scored_photos: Sequence[ScoredPhoto], output_dir: str) -> List[str]:
        os.makedirs(output_dir, exist_ok=True)
        written: List[str] = []
        for sp in scored_photos:
            stem = os.path.splitext(os.path.basename(sp.filename))[0]
            out_path = os.path.join(output_dir, f"{stem}.xmp")
            with open(out_path, "w", encoding="utf-8") as fh:
                fh.write(cls.build_xmp_xml(sp))
            written.append(out_path)
        return written


class CullStudioController:
    """#4 (v0.4 UI): Desktop review workflow coordinator with genre preset switching."""

    def __init__(self, engine: Optional[PhotoCullEngine] = None) -> None:
        self.engine = engine or PhotoCullEngine()
        self.active_genre: str = "events"

    def review(self, photos: Sequence[PhotoCandidate], genre: str) -> Dict[str, object]:
        if genre not in GENRE_WEIGHT_PRESETS:
            raise ValueError(f"Unknown genre preset: {genre}")
        self.active_genre = genre
        scored = self.engine.cull_shoot(photos, genre=genre)
        picks = [s for s in scored if s.decision == "pick"]
        rejects = [s for s in scored if s.decision == "reject"]
        return {
            "genre": genre,
            "total": len(scored),
            "picks_count": len(picks),
            "rejects_count": len(rejects),
            "results": [asdict(s) for s in scored],
        }
