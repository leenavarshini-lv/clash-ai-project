"""OpenCV-based Computer Vision pipeline for screenshot analysis, ROI extraction, template matching, and overlay rendering."""

from __future__ import annotations

import base64
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np

from .card_db import CardDatabase
from .models import (
    CalibrationConfig,
    CardSlotState,
    InputSource,
    NormalizedRect,
    VisionAnalysisResult,
    VisionSlotDetection,
    utc_now_iso,
)


class VisionPipeline:
    """Real OpenCV screenshot processing pipeline with honest confidence and calibration checks."""

    TEMPLATE_MATCH_THRESHOLD = 0.68

    def __init__(
        self,
        templates_dir: str | Path,
        card_db: CardDatabase,
    ) -> None:
        self.templates_dir = Path(templates_dir)
        self.templates_dir.mkdir(parents=True, exist_ok=True)
        self.card_db = card_db
        self._templates: Dict[str, np.ndarray] = {}
        self.load_templates()

    def load_templates(self) -> List[str]:
        self._templates.clear()
        for path in sorted(self.templates_dir.glob("*.png")):
            img = cv2.imread(str(path), cv2.IMREAD_COLOR)
            if img is not None:
                self._templates[path.stem] = img
        return list(self._templates.keys())

    def list_templates(self) -> List[str]:
        return sorted(self._templates.keys())

    def _crop_normalized(self, image: np.ndarray, rect: NormalizedRect) -> Tuple[np.ndarray, Tuple[int, int, int, int]]:
        h, w = image.shape[:2]
        x1 = int(np.clip(rect.x * w, 0, w - 1))
        y1 = int(np.clip(rect.y * h, 0, h - 1))
        x2 = int(np.clip((rect.x + rect.w) * w, x1 + 1, w))
        y2 = int(np.clip((rect.y + rect.h) * h, y1 + 1, h))
        return image[y1:y2, x1:x2], (x1, y1, x2, y2)

    def _estimate_elixir_from_roi(self, roi_bgr: np.ndarray) -> Tuple[Optional[float], float, float]:
        """Measure purple/magenta elixir fill ratio across horizontal ROI columns."""
        if roi_bgr.size == 0 or roi_bgr.shape[1] < 10:
            return None, 0.0, 0.0

        blurred = cv2.GaussianBlur(roi_bgr, (3, 3), 0)
        hsv = cv2.cvtColor(blurred, cv2.COLOR_BGR2HSV)

        # OpenCV Hue range is 0..179; purple/magenta elixir sits around 125..168
        lower_purple = np.array([122, 65, 65], dtype=np.uint8)
        upper_purple = np.array([170, 255, 255], dtype=np.uint8)
        mask = cv2.inRange(hsv, lower_purple, upper_purple)

        # Column-wise ratio of purple pixels
        col_density = np.mean(mask > 0, axis=0)
        active_cols = col_density > 0.25
        active_count = int(np.sum(active_cols))
        total_cols = len(col_density)

        if active_count == 0:
            return None, 0.12, 0.0

        # Estimate fill from leftmost active column to rightmost active column or total ratio
        active_indices = np.where(active_cols)[0]
        rightmost_ratio = float(active_indices[-1] + 1) / float(total_cols)
        density_ratio = float(active_count) / float(total_cols)
        fill_ratio = round(float(np.clip(0.5 * rightmost_ratio + 0.5 * density_ratio, 0.0, 1.0)), 3)

        # Confidence scales with saturation consistency inside active columns
        mean_active_density = float(np.mean(col_density[active_cols]))
        confidence = round(float(np.clip(mean_active_density * 0.95, 0.15, 0.96)), 3)
        elixir_est = round(fill_ratio * 10.0, 2)
        return elixir_est, confidence, fill_ratio

    def _match_card_slot(self, slot_roi: np.ndarray) -> Tuple[str, float, bool]:
        """Run OpenCV normalized cross-correlation against registered card templates."""
        if not self._templates or slot_roi.size == 0:
            return "Unknown", 0.0, False

        roi_gray = cv2.cvtColor(slot_roi, cv2.COLOR_BGR2GRAY)
        rh, rw = roi_gray.shape[:2]
        if rh < 8 or rw < 8:
            return "Unknown", 0.0, False

        best_name = "Unknown"
        best_score = 0.0

        for card_name, tpl_bgr in self._templates.items():
            tpl_resized = cv2.resize(tpl_bgr, (rw, rh), interpolation=cv2.INTER_AREA)
            tpl_gray = cv2.cvtColor(tpl_resized, cv2.COLOR_BGR2GRAY)
            result = cv2.matchTemplate(roi_gray, tpl_gray, cv2.TM_CCOEFF_NORMED)
            _, max_val, _, _ = cv2.minMaxLoc(result)
            score = float(max(0.0, min(1.0, max_val)))
            if score > best_score:
                best_score = score
                best_name = card_name

        if best_score >= self.TEMPLATE_MATCH_THRESHOLD:
            return best_name, round(best_score, 3), True
        return "Unknown", round(best_score, 3), False

    def register_template_from_slot(
        self,
        image_bytes: bytes,
        slot_index: int,
        card_name: str,
        calibration: CalibrationConfig,
    ) -> Dict[str, object]:
        """Crop a card slot from a screenshot and save it as a reference template for CV matching."""
        card = self.card_db.get(card_name)
        canonical_name = card.name if card else card_name.strip()

        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Unable to decode image file.")
        if not (1 <= slot_index <= 4):
            raise ValueError("Slot index must be between 1 and 4.")

        roi_rect = calibration.card_slot_rois[slot_index - 1]
        crop, _ = self._crop_normalized(img, roi_rect)
        if crop.size == 0:
            raise ValueError("Cropped card slot region is empty.")

        out_path = self.templates_dir / f"{canonical_name}.png"
        cv2.imwrite(str(out_path), crop)
        self.load_templates()
        return {
            "saved": True,
            "card_name": canonical_name,
            "slot": slot_index,
            "template_path": str(out_path),
            "total_templates": len(self._templates),
        }

    def _compute_landmarks(self, arena_rect: NormalizedRect) -> Dict[str, Dict[str, float]]:
        def map_pt(nx: float, ny: float) -> Dict[str, float]:
            return {
                "x": round(arena_rect.x + nx * arena_rect.w, 4),
                "y": round(arena_rect.y + ny * arena_rect.h, 4),
            }

        return {
            "left_bridge": map_pt(0.25, 0.50),
            "right_bridge": map_pt(0.75, 0.50),
            "center": map_pt(0.50, 0.58),
            "friendly_king_tower": map_pt(0.50, 0.86),
            "friendly_left_tower": map_pt(0.25, 0.76),
            "friendly_right_tower": map_pt(0.75, 0.76),
            "enemy_king_tower": map_pt(0.50, 0.14),
            "enemy_left_tower": map_pt(0.25, 0.24),
            "enemy_right_tower": map_pt(0.75, 0.24),
        }

    def _draw_overlay(
        self,
        image: np.ndarray,
        calibration: CalibrationConfig,
        slots: List[VisionSlotDetection],
        elixir_est: Optional[float],
        elixir_conf: float,
        landmarks: Dict[str, Dict[str, float]],
    ) -> str:
        overlay = image.copy()
        h, w = overlay.shape[:2]

        # Arena boundary
        ab = calibration.arena_bounds
        ax1, ay1 = int(ab.x * w), int(ab.y * h)
        ax2, ay2 = int((ab.x + ab.w) * w), int((ab.y + ab.h) * h)
        cv2.rectangle(overlay, (ax1, ay1), (ax2, ay2), (245, 165, 66), 2)
        cv2.putText(
            overlay,
            "ARENA BOUNDS",
            (ax1 + 6, max(18, ay1 + 20)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.55,
            (245, 165, 66),
            2,
        )

        # Landmarks (bridges + towers)
        for name, pt in landmarks.items():
            px = int(pt["x"] * w)
            py = int(pt["y"] * h)
            color = (255, 180, 50) if "bridge" in name else (180, 120, 255)
            cv2.circle(overlay, (px, py), 7, color, -1)
            cv2.circle(overlay, (px, py), 10, (255, 255, 255), 1)

        # Card slot ROIs
        for slot in slots:
            r = slot.roi
            sx1, sy1 = int(r.x * w), int(r.y * h)
            sx2, sy2 = int((r.x + r.w) * w), int((r.y + r.h) * h)
            box_color = (80, 220, 120) if slot.matched else (90, 140, 255)
            cv2.rectangle(overlay, (sx1, sy1), (sx2, sy2), box_color, 2)
            label = f"S{slot.slot}: {slot.card_name} ({int(slot.confidence * 100)}%)"
            cv2.putText(
                overlay,
                label,
                (sx1, max(16, sy1 - 6)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.42,
                box_color,
                1,
            )

        # Elixir ROI
        er = calibration.elixir_roi
        ex1, ey1 = int(er.x * w), int(er.y * h)
        ex2, ey2 = int((er.x + er.w) * w), int((er.y + er.h) * h)
        cv2.rectangle(overlay, (ex1, ey1), (ex2, ey2), (220, 90, 255), 2)
        el_text = (
            f"ELIXIR: {elixir_est:.1f}/10 ({int(elixir_conf * 100)}%)"
            if elixir_est is not None
            else "ELIXIR: Not detected"
        )
        cv2.putText(
            overlay,
            el_text,
            (ex1, max(16, ey1 - 6)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.48,
            (220, 90, 255),
            2,
        )

        ok, buf = cv2.imencode(".png", overlay)
        if not ok:
            return ""
        return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode("ascii")

    def analyze_image(
        self,
        image_bytes: bytes,
        calibration: CalibrationConfig,
        source: InputSource = InputSource.UPLOADED_SCREENSHOT,
    ) -> Tuple[VisionAnalysisResult, List[CardSlotState]]:
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        image = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Invalid or unsupported image file.")

        h, w = image.shape[:2]
        notes: List[str] = []

        if not calibration.calibrated:
            notes.append("Calibration required: arena and ROI regions are currently uncalibrated.")
            landmarks = self._compute_landmarks(calibration.arena_bounds)
            slot_detections = [
                VisionSlotDetection(
                    slot=i + 1,
                    card_name="Calibration required",
                    confidence=0.0,
                    matched=False,
                    roi=roi,
                )
                for i, roi in enumerate(calibration.card_slot_rois)
            ]
            card_states = [
                CardSlotState(
                    slot=i + 1,
                    name="Unknown",
                    cost=None,
                    card_type=None,
                    confidence=0.0,
                    available=False,
                )
                for i in range(4)
            ]
            overlay_b64 = self._draw_overlay(
                image, calibration, slot_detections, None, 0.0, landmarks
            )
            return (
                VisionAnalysisResult(
                    source=source.value,
                    timestamp=utc_now_iso(),
                    image_width=w,
                    image_height=h,
                    calibrated=False,
                    calibration_status="Calibration required",
                    elixir_estimate=None,
                    elixir_confidence=0.0,
                    elixir_fill_ratio=0.0,
                    slots=slot_detections,
                    arena_bounds=calibration.arena_bounds,
                    elixir_roi=calibration.elixir_roi,
                    landmarks=landmarks,
                    overlay_image_base64=overlay_b64,
                    notes=notes,
                ),
                card_states,
            )

        # Elixir ROI processing
        elixir_crop, _ = self._crop_normalized(image, calibration.elixir_roi)
        elixir_est, elixir_conf, elixir_fill = self._estimate_elixir_from_roi(elixir_crop)
        if elixir_est is None:
            notes.append(
                "Purple elixir bar fill was not detected inside calibrated elixir ROI."
            )

        # Card slot processing & template matching
        slot_detections: List[VisionSlotDetection] = []
        card_states: List[CardSlotState] = []

        if not self._templates:
            notes.append(
                "No reference card templates registered yet; card slots report 'Unknown'. "
                "Register templates from a screenshot or load test-harness templates."
            )

        for idx, roi in enumerate(calibration.card_slot_rois[:4], start=1):
            slot_crop, _ = self._crop_normalized(image, roi)
            card_name, conf, matched = self._match_card_slot(slot_crop)
            slot_detections.append(
                VisionSlotDetection(
                    slot=idx,
                    card_name=card_name,
                    confidence=conf,
                    matched=matched,
                    roi=roi,
                )
            )
            card_def = self.card_db.get(card_name) if matched else None
            card_states.append(
                CardSlotState(
                    slot=idx,
                    name=card_def.name if card_def else card_name,
                    cost=card_def.cost if card_def else None,
                    card_type=card_def.card_type if card_def else None,
                    confidence=conf,
                    available=matched and card_def is not None,
                )
            )

        landmarks = self._compute_landmarks(calibration.arena_bounds)
        overlay_b64 = self._draw_overlay(
            image, calibration, slot_detections, elixir_est, elixir_conf, landmarks
        )

        return (
            VisionAnalysisResult(
                source=source.value,
                timestamp=utc_now_iso(),
                image_width=w,
                image_height=h,
                calibrated=True,
                calibration_status=calibration.calibration_mode,
                elixir_estimate=elixir_est,
                elixir_confidence=elixir_conf,
                elixir_fill_ratio=elixir_fill,
                slots=slot_detections,
                arena_bounds=calibration.arena_bounds,
                elixir_roi=calibration.elixir_roi,
                landmarks=landmarks,
                overlay_image_base64=overlay_b64,
                notes=notes,
            ),
            card_states,
        )

    def render_synthetic_test_frame(
        self,
        calibration: CalibrationConfig,
        card_names: List[str],
        elixir: float,
        register_test_templates: bool = False,
    ) -> bytes:
        """Render a synthetic calibrated test frame for testing OpenCV ROI + template + HSV elixir pipelines."""
        w, h = 540, 960
        img = np.zeros((h, w, 3), dtype=np.uint8)
        # Arena grass gradient
        ab = calibration.arena_bounds
        ax1, ay1 = int(ab.x * w), int(ab.y * h)
        ax2, ay2 = int((ab.x + ab.w) * w), int((ab.y + ab.h) * h)
        img[:, :] = (24, 28, 42)
        cv2.rectangle(img, (ax1, ay1), (ax2, ay2), (54, 128, 68), -1)

        # Checkerboard tiles inside arena
        tile = 28
        for y in range(ay1, ay2, tile):
            for x in range(ax1, ax2, tile):
                if ((x // tile) + (y // tile)) % 2 == 0:
                    cv2.rectangle(
                        img,
                        (x, y),
                        (min(x + tile, ax2), min(y + tile, ay2)),
                        (62, 138, 76),
                        -1,
                    )

        # River
        ry = int(ay1 + 0.50 * (ay2 - ay1))
        cv2.rectangle(img, (ax1, ry - 18), (ax2, ry + 18), (190, 120, 45), -1)
        # Bridges
        lbx = int(ax1 + 0.25 * (ax2 - ax1))
        rbx = int(ax1 + 0.75 * (ax2 - ax1))
        cv2.rectangle(img, (lbx - 26, ry - 22), (lbx + 26, ry + 22), (92, 132, 168), -1)
        cv2.rectangle(img, (rbx - 26, ry - 22), (rbx + 26, ry + 22), (92, 132, 168), -1)

        # Towers
        for tx, ty, col in [
            (0.50, 0.14, (65, 70, 210)),
            (0.25, 0.24, (75, 80, 200)),
            (0.75, 0.24, (75, 80, 200)),
            (0.50, 0.86, (215, 135, 55)),
            (0.25, 0.76, (205, 125, 55)),
            (0.75, 0.76, (205, 125, 55)),
        ]:
            px = int(ax1 + tx * (ax2 - ax1))
            py = int(ay1 + ty * (ay2 - ay1))
            cv2.rectangle(img, (px - 22, py - 22), (px + 22, py + 22), col, -1)
            cv2.rectangle(img, (px - 22, py - 22), (px + 22, py + 22), (240, 240, 240), 2)

        # Card slots with distinct visual patterns per card
        for idx, roi in enumerate(calibration.card_slot_rois[:4]):
            card_name = card_names[idx] if idx < len(card_names) else "Unknown"
            sx1, sy1 = int(roi.x * w), int(roi.y * h)
            sx2, sy2 = int((roi.x + roi.w) * w), int((roi.y + roi.h) * h)
            # Deterministic color signature from card name
            seed = sum(ord(ch) * (i + 1) for i, ch in enumerate(card_name))
            c1 = ((seed * 37) % 180 + 50, (seed * 73) % 180 + 50, (seed * 19) % 180 + 50)
            c2 = ((seed * 97) % 180 + 60, (seed * 29) % 180 + 60, (seed * 53) % 180 + 60)
            cv2.rectangle(img, (sx1, sy1), (sx2, sy2), (45, 52, 74), -1)
            cv2.rectangle(img, (sx1 + 4, sy1 + 4), (sx2 - 4, sy2 - 4), c1, -1)
            cx, cy = (sx1 + sx2) // 2, (sy1 + sy2) // 2
            cv2.circle(img, (cx, cy - 8), 18, c2, -1)
            short = card_name[:6].upper()
            cv2.putText(
                img,
                short,
                (sx1 + 8, sy2 - 12),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.42,
                (255, 255, 255),
                1,
            )

            if register_test_templates and card_name != "Unknown":
                crop = img[sy1:sy2, sx1:sx2]
                cv2.imwrite(str(self.templates_dir / f"{card_name}.png"), crop)

        if register_test_templates:
            self.load_templates()

        # Elixir bar (purple HSV range)
        er = calibration.elixir_roi
        ex1, ey1 = int(er.x * w), int(er.y * h)
        ex2, ey2 = int((er.x + er.w) * w), int((er.y + er.h) * h)
        cv2.rectangle(img, (ex1, ey1), (ex2, ey2), (35, 30, 45), -1)
        fill_w = int((ex2 - ex1) * np.clip(elixir / 10.0, 0.0, 1.0))
        if fill_w > 0:
            # BGR purple/magenta (high B and R, low G -> HSV hue ~145)
            cv2.rectangle(img, (ex1, ey1 + 2), (ex1 + fill_w, ey2 - 2), (225, 45, 210), -1)
        cv2.rectangle(img, (ex1, ey1), (ex2, ey2), (200, 200, 220), 2)

        ok, buf = cv2.imencode(".png", img)
        if not ok:
            raise RuntimeError("Failed to encode synthetic test frame.")
        return buf.tobytes()
