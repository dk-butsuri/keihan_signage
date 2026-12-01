"""画面パッケージ（templates/screens/）を配る。

画面1つ = フォルダ1つ（manifest.json と、その画面が自前で持つ HTML・JS・CSS）。キーの意味は docs/program-plan.md の3.2。
controller は /api/status の screens から一覧を読み、端末の器（display.html）はそれだけを頼りに画面を切り替える。
"""
import json
import re
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

SCREENS_DIR = Path(__file__).parent / "templates" / "screens"
_TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
          ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg"}
_HEADERS = {"Cache-Control": "no-store"}
_ID = re.compile(r"[a-z0-9-]+")
_BOOLS = ("item", "selectable", "leave", "transit")

router = APIRouter()


def screen_ids() -> list[str]:
    return sorted(p.name for p in SCREENS_DIR.iterdir() if p.is_dir() and _ID.fullmatch(p.name) and (p / "manifest.json").is_file())


def read_manifest(screen: str) -> dict:
    data = json.loads((SCREENS_DIR / screen / "manifest.json").read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"{screen}/manifest.json must be an object")
    if not (isinstance(data.get("label"), str) and data["label"]):
        raise ValueError(f"{screen}: label must be a non-empty string")
    if not (isinstance(data.get("entry"), str) and data["entry"].startswith("/") and data["entry"].endswith("/")):
        raise ValueError(f"{screen}: entry must be a path ending with /")
    for key in _BOOLS:
        if not isinstance(data.get(key), bool):
            raise ValueError(f"{screen}: {key} must be a boolean")
    if data.get("enter") not in ("hold", "none"):
        raise ValueError(f"{screen}: enter must be hold or none")
    if data.get("features") not in ("reload", "refresh", "ignore"):
        raise ValueError(f"{screen}: features must be reload, refresh or ignore")
    special = data.get("special")
    if not (isinstance(special, dict) and all(isinstance(k, str) and isinstance(v, str) and v for k, v in special.items())):
        raise ValueError(f"{screen}: special must map screen ids to names")
    outros = data.get("outros")
    if not (isinstance(outros, list) and all(isinstance(v, str) and v for v in outros)):
        raise ValueError(f"{screen}: outros must be a list of names")
    keys = ("label", "entry", "item", "selectable", "enter", "leave", "special", "outros", "features", "transit")
    manifest = {"id": screen, **{key: data[key] for key in keys}}
    thumb = data.get("thumb")
    if thumb is not None:
        if not (isinstance(thumb, str) and re.fullmatch(r"[\w.-]+\.jpg", thumb) and (SCREENS_DIR / screen / thumb).is_file()):
            raise ValueError(f"{screen}: thumb must be the name of a .jpg in the folder")
        manifest["thumb"] = thumb
    return manifest


def catalog() -> list[dict]:
    """画面の一覧（id 順）。manifest.json が無い・壊れているフォルダは載せない"""
    items = []
    for screen in screen_ids():
        try:
            items.append(read_manifest(screen))
        except (OSError, ValueError):
            pass
    return items


@router.api_route("/screens/{screen}/{name}", methods=["GET", "HEAD"])
async def screen_file(screen: str, name: str):
    # 実在するフォルダとファイルの名前に一致したものだけを返す（パスを組み立てて外へ出られないように）
    if screen not in screen_ids():
        raise HTTPException(404, "Not Found")
    files = {p.name: p for p in (SCREENS_DIR / screen).iterdir() if p.is_file() and p.suffix in _TYPES}
    if name not in files:
        raise HTTPException(404, "Not Found")
    return FileResponse(files[name], media_type=_TYPES[files[name].suffix], headers=_HEADERS)
