#!/usr/bin/env python3
"""Download 2K PBR texture sets for island terrain layers from Poly Haven (CC0).

Stdlib only. Repeatable: files that already exist with the expected Poly Haven
md5 are not downloaded again. Writes/updates assets/textures/terrain/MANIFEST.json.

Usage:
    python3 assets/blender/scripts/download_terrain_textures.py [--force] [--layer sand ...]
"""
from __future__ import annotations

import argparse
import datetime as _dt
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TERRAIN_DIR = ROOT / "assets" / "textures" / "terrain"
SOURCE_DIR = TERRAIN_DIR / "source"
MANIFEST_PATH = TERRAIN_DIR / "MANIFEST.json"

USER_AGENT = "CursedSeasAssetPipeline/1.0 (local dev; blender-3d-artist)"
API_BASE = "https://api.polyhaven.com"
RES = "2k"

# runtime layer -> Poly Haven asset id
LAYERS = {
    "sand": "coast_sand_02",
    "wet_sand": "damp_beach_sand_02",
    "grass": "rocky_terrain_02",
    "dirt": "dirt_aerial_03",
    "rock": "cliff_side",
    "moss": "aerial_grass_rock",
    "gravel": "clean_pebbles",
    "palm_bark": "palm_bark",
    "bark": "bark_brown_02",
}

# source map name in Poly Haven API -> local map key / filename suffix
MAPS = {
    "Diffuse": ("albedo", "jpg"),
    "nor_gl": ("normal", "jpg"),
    "Rough": ("roughness", "jpg"),
    "AO": ("ao", "jpg"),
    "Displacement": ("height", "jpg"),
    "arm": ("arm", "jpg"),
}
REQUIRED_MAPS = ("albedo", "normal", "roughness", "ao", "height")


def request_bytes(url: str, retries: int = 4) -> bytes:
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=120) as resp:
                return resp.read()
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:  # noqa: PERF203
            last = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"failed to fetch {url}: {last}")


def request_json(url: str) -> dict:
    return json.loads(request_bytes(url).decode("utf-8"))


def md5_file(path: Path) -> str:
    h = hashlib.md5()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_manifest() -> dict:
    if MANIFEST_PATH.exists():
        try:
            return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            pass
    return {}


def save_manifest(manifest: dict) -> None:
    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = MANIFEST_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, MANIFEST_PATH)


def download_layer(layer: str, asset_id: str, force: bool) -> dict:
    files = request_json(f"{API_BASE}/files/{asset_id}")
    info = request_json(f"{API_BASE}/info/{asset_id}")
    layer_dir = SOURCE_DIR / layer
    layer_dir.mkdir(parents=True, exist_ok=True)

    maps = {}
    for api_name, (key, ext) in MAPS.items():
        if api_name not in files or RES not in files[api_name]:
            if key in REQUIRED_MAPS:
                raise RuntimeError(f"{asset_id}: map {api_name} missing at {RES}")
            continue
        entry = files[api_name][RES].get(ext)
        if not entry:
            if key in REQUIRED_MAPS:
                raise RuntimeError(f"{asset_id}: map {api_name} has no {ext} at {RES}")
            continue
        url = entry["url"]
        expected_md5 = entry.get("md5")
        expected_size = entry.get("size")
        out_path = layer_dir / f"{layer}_{key}.{ext}"

        need_download = force or not out_path.exists()
        if not need_download:
            if expected_md5 and md5_file(out_path) != expected_md5:
                need_download = True
            elif expected_size and out_path.stat().st_size != expected_size:
                need_download = True

        if need_download:
            print(f"  [{layer}] GET {url}")
            data = request_bytes(url)
            if expected_md5 and hashlib.md5(data).hexdigest() != expected_md5:
                raise RuntimeError(f"{layer}/{key}: md5 mismatch for {url}")
            if expected_size and len(data) != expected_size:
                raise RuntimeError(f"{layer}/{key}: size mismatch for {url}")
            tmp = out_path.with_suffix(out_path.suffix + ".part")
            tmp.write_bytes(data)
            os.replace(tmp, out_path)
        else:
            print(f"  [{layer}] up to date {out_path.name}")

        maps[key] = {
            "source_map": api_name,
            "url": url,
            "path": f"source/{layer}/{out_path.name}",
            "resolution": 2048,
            "size": out_path.stat().st_size,
            "sha256": sha256_file(out_path),
            "polyhaven_md5": expected_md5,
        }

    missing = [m for m in REQUIRED_MAPS if m not in maps]
    if missing:
        raise RuntimeError(f"{layer}: missing maps {missing}")

    authors = info.get("authors") or {}
    entry = {
        "polyhaven_id": asset_id,
        "name": info.get("name", asset_id),
        "page": f"https://polyhaven.com/a/{asset_id}",
        "license": "CC0-1.0",
        "authors": authors,
        "description": info.get("description", ""),
        "source_resolution": 2048,
        "downloaded": _dt.date.today().isoformat(),
        "maps": maps,
    }
    print(f"[{layer}] {asset_id}: {', '.join(maps)}; total {sum(m['size'] for m in maps.values()) / 1e6:.1f} MB")
    return entry


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--force", action="store_true", help="re-download every map")
    ap.add_argument("--layer", action="append", choices=sorted(LAYERS), help="only these layers")
    args = ap.parse_args()

    manifest = load_manifest()
    manifest.update(
        {
            "title": "Island terrain PBR texture sets (Poly Haven, CC0)",
            "manifest_version": 1,
            "source": "Poly Haven (https://polyhaven.com) — CC0 1.0 Universal",
            "source_resolution": 2048,
            "source_format": "JPEG (Poly Haven 2k JPG maps, unmodified)",
            "updated": _dt.date.today().isoformat(),
            "layers": manifest.get("layers", {}),
        }
    )

    selected = args.layer or list(LAYERS)
    for layer in selected:
        asset_id = LAYERS[layer]
        print(f"== {layer} <- {asset_id}")
        prev = manifest["layers"].get(layer, {})
        entry = download_layer(layer, asset_id, args.force)
        if "runtime" in prev:
            entry["runtime"] = prev["runtime"]  # keep runtime pack info across re-downloads
        manifest["layers"][layer] = entry

    manifest["layers"] = {k: manifest["layers"][k] for k in LAYERS if k in manifest["layers"]}
    save_manifest(manifest)
    print(f"Manifest saved: {MANIFEST_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
