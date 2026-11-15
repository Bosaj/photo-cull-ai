"""
photo-cull-ai: Local privacy-preserving photography culling engine.
Multi-scale Laplacian sharpness, exposure analyzer, burst duplicate grouping,
Eye Aspect Ratio (EAR) & face-quality scoring, genre-tuned composite ranking,
and non-destructive Adobe Lightroom XMP sidecar exporter.
"""

from .core import (
    GENRE_WEIGHT_PRESETS,
    BurstGrouper,
    CullStudioController,
    FaceLandmarks,
    FaceQualityEvaluator,
    MultiScaleSharpnessScorer,
    PhotoCandidate,
    PhotoCullEngine,
    XMPSidecarExporter,
)

__all__ = [
    "GENRE_WEIGHT_PRESETS",
    "FaceLandmarks",
    "PhotoCandidate",
    "MultiScaleSharpnessScorer",
    "BurstGrouper",
    "FaceQualityEvaluator",
    "PhotoCullEngine",
    "XMPSidecarExporter",
    "CullStudioController",
]

__version__ = "0.4.0"
