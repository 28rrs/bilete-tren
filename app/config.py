from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from zoneinfo import ZoneInfo


ROOT_DIR = Path(__file__).resolve().parent.parent
APP_DIR = Path(__file__).resolve().parent
STATIC_DIR = APP_DIR / "static"
STATIONS_FILE = APP_DIR / "data" / "stations.json"
BUCHAREST_TZ = ZoneInfo("Europe/Bucharest")


@dataclass(frozen=True)
class Settings:
    root_dir: Path = ROOT_DIR
    data_dir: Path = ROOT_DIR / "data"
    beneficiaries_file: Path = ROOT_DIR / "cfr.txt"
    login_file: Path = ROOT_DIR / "login.txt"
    regio_file: Path = ROOT_DIR / "regio.txt"
    transferoviar_file: Path = ROOT_DIR / "transferoviar.txt"
    stations_file: Path = STATIONS_FILE
    static_dir: Path = STATIC_DIR
    api_host: str = "127.0.0.1"
    api_port: int = 8000
    cfr_origin: str = "https://bilete.cfrcalatori.ro"

    @property
    def bridge_token_file(self) -> Path:
        return self.data_dir / "bridge_token.txt"

    @property
    def secret_file(self) -> Path:
        return self.data_dir / "app_secret.txt"

    @property
    def timetable_db_file(self) -> Path:
        return self.data_dir / "timetable.sqlite3"

    @property
    def screenshots_dir(self) -> Path:
        return self.data_dir / "screenshots"
