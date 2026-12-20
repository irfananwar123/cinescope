#!/usr/bin/env python3
"""Upload the built frontend to InfinityFree over explicit FTPS.

This replaces the Node-based FTP action because the InfinityFree data socket
keeps resetting for that client. Python's ftplib already works against this
host, and this script adds per-file retries, a reconnect on failure, and a
safe upload order: every asset is uploaded first, and ``index.html`` is
uploaded last so a failed asset can never point the live site at a missing
bundle.

Required environment variables:
  FTP_SERVER, FTP_USERNAME, FTP_PASSWORD, FTP_SERVER_DIR

Usage:
  python scripts/deploy_ftps.py --dry-run
  python scripts/deploy_ftps.py --live
"""

from __future__ import annotations

import argparse
import ftplib
import io
import os
import posixpath
import ssl
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

LOCAL_DIR = Path("frontend/dist")
FORBIDDEN_NAMES = {".env", "package.json", "package-lock.json"}
FORBIDDEN_SUFFIXES = {".ts", ".tsx", ".py"}
MAX_ATTEMPTS = 3


def log(message: str) -> None:
    print(message, flush=True)


def error(message: str) -> None:
    print(f"::error::{message}", file=sys.stderr, flush=True)


@dataclass(frozen=True)
class Config:
    server: str
    username: str
    password: str = field(repr=False)
    root: str = ""


def load_config() -> Config:
    server = (os.environ.get("FTP_SERVER") or "").strip()
    username = (os.environ.get("FTP_USERNAME") or "").strip()
    password = os.environ.get("FTP_PASSWORD") or ""
    root = (os.environ.get("FTP_SERVER_DIR") or "").strip().rstrip("/")
    missing = [
        name
        for name, value in (
            ("FTP_SERVER", server),
            ("FTP_USERNAME", username),
            ("FTP_PASSWORD", password),
            ("FTP_SERVER_DIR", root),
        )
        if not value
    ]
    if missing:
        raise SystemExit(f"Missing required environment variables: {', '.join(missing)}")
    return Config(server=server, username=username, password=password, root=root)


def connect(config: Config) -> ftplib.FTP_TLS:
    last_error: Exception | None = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        ftp: ftplib.FTP_TLS | None = None
        try:
            ftp = ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=90)
            ftp.connect(config.server, 21, timeout=90)
            ftp.auth()
            ftp.login(config.username, config.password)
            ftp.prot_p()
            ftp.set_pasv(True)
            # Some shared hosts sit behind NAT and return a private address in
            # the passive-mode reply. Trust the address of the control socket.
            ftp.trust_server_pasv_ipv4_address = True
            ftp.voidcmd("TYPE I")
            if config.root:
                ftp.cwd(config.root)
            log(f"Connected to the FTPS server (attempt {attempt}).")
            return ftp
        except ftplib.all_errors as exc:
            last_error = exc
            log(f"FTP connection attempt {attempt} failed: {exc}")
            if ftp is not None:
                try:
                    ftp.close()
                except Exception:
                    pass
            if attempt < MAX_ATTEMPTS:
                time.sleep(3 * attempt)
    raise RuntimeError(f"Could not connect to the FTPS server: {last_error}")


class Session:
    """One FTPS session that reconnects and retries individual transfers."""

    def __init__(self, config: Config) -> None:
        self.config = config
        self.ftp: ftplib.FTP_TLS | None = None
        self.base = ""
        self.current_dir: str | None = None

    def open(self) -> None:
        self.close()
        ftp = connect(self.config)
        self.ftp = ftp
        self.base = ftp.pwd()
        self.current_dir = ""

    def close(self) -> None:
        if self.ftp is not None:
            try:
                self.ftp.quit()
            except Exception:
                try:
                    self.ftp.close()
                except Exception:
                    pass
        self.ftp = None
        self.current_dir = None

    def _goto(self, relative_dir: str) -> None:
        if self.ftp is None:
            raise RuntimeError("FTP session is not connected")
        if relative_dir == self.current_dir:
            return
        self.ftp.cwd(self.base)
        for part in [item for item in relative_dir.split("/") if item]:
            try:
                self.ftp.cwd(part)
            except ftplib.error_perm:
                self.ftp.mkd(part)
                self.ftp.cwd(part)
        self.current_dir = relative_dir

    def remote_size(self, relative_path: str) -> int | None:
        if self.ftp is None:
            return None
        try:
            self._goto(posixpath.dirname(relative_path))
            return self.ftp.size(posixpath.basename(relative_path))
        except ftplib.all_errors:
            return None

    def download(self, relative_path: str) -> bytes | None:
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                if self.ftp is None:
                    self.open()
                assert self.ftp is not None
                self._goto(posixpath.dirname(relative_path))
                buffer = io.BytesIO()
                self.ftp.retrbinary(f"RETR {posixpath.basename(relative_path)}", buffer.write)
                return buffer.getvalue()
            except ftplib.error_perm as exc:
                if str(exc).startswith("550"):
                    return None
                log(f"Download of {relative_path} failed (attempt {attempt}): {exc}")
                self.close()
                if attempt == MAX_ATTEMPTS:
                    return None
                time.sleep(2 * attempt)
            except ftplib.all_errors as exc:
                log(f"Download of {relative_path} failed (attempt {attempt}): {exc}")
                self.close()
                if attempt == MAX_ATTEMPTS:
                    return None
                time.sleep(2 * attempt)
        return None

    def upload(self, relative_path: str, source: Path | bytes) -> None:
        last_error: Exception | None = None
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                if self.ftp is None:
                    self.open()
                assert self.ftp is not None
                self._goto(posixpath.dirname(relative_path))
                name = posixpath.basename(relative_path)
                if isinstance(source, bytes):
                    self.ftp.storbinary(f"STOR {name}", io.BytesIO(source), blocksize=8192)
                else:
                    with source.open("rb") as handle:
                        self.ftp.storbinary(f"STOR {name}", handle, blocksize=8192)
                return
            except ftplib.all_errors as exc:
                last_error = exc
                log(f"Upload of {relative_path} failed (attempt {attempt}): {exc}")
                self.close()
                if attempt < MAX_ATTEMPTS:
                    time.sleep(2 * attempt)
        raise RuntimeError(f"Upload of {relative_path} failed after {MAX_ATTEMPTS} attempts: {last_error}")


def collect_files(local_dir: Path) -> list[tuple[str, Path]]:
    if not local_dir.is_dir():
        raise SystemExit(f"Build directory not found: {local_dir}")
    files: list[tuple[str, Path]] = []
    for path in sorted(local_dir.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(local_dir).as_posix()
        name = path.name
        if name in FORBIDDEN_NAMES or name.startswith(".env") or path.suffix in FORBIDDEN_SUFFIXES:
            raise SystemExit(f"Refusing to upload forbidden file: {relative}")
        files.append((relative, path))
    if not files or not (local_dir / "index.html").is_file():
        raise SystemExit("Build output is empty or index.html is missing")
    # index.html goes last so it never points at assets that were not uploaded.
    files.sort(key=lambda item: (item[0] == "index.html", item[0]))
    return files


def needs_upload(relative: str, local_size: int, remote_size: int | None) -> bool:
    if relative == "index.html":
        return True
    if remote_size is None:
        return True
    if relative.startswith("assets/"):
        return remote_size != local_size
    return True


def run_dry(config: Config, files: list[tuple[str, Path]]) -> None:
    session = Session(config)
    session.open()
    try:
        for relative, path in files:
            remote = session.remote_size(relative)
            action = "UPLOAD" if needs_upload(relative, path.stat().st_size, remote) else "SKIP  "
            log(f"WOULD {action} {relative} ({path.stat().st_size} bytes)")
        log("Dry run complete. No files were changed.")
    finally:
        session.close()


def run_live(config: Config, files: list[tuple[str, Path]]) -> None:
    session = Session(config)
    session.open()
    try:
        for relative, path in files:
            if relative == "index.html":
                continue
            remote = session.remote_size(relative)
            if not needs_upload(relative, path.stat().st_size, remote):
                log(f"SKIP   {relative} (unchanged)")
                continue
            session.upload(relative, path)
            log(f"UPLOAD {relative}")

        index = next(path for relative, path in files if relative == "index.html")
        previous_index = session.download("index.html")
        try:
            session.upload("index.html", index)
        except Exception:
            if previous_index is not None:
                try:
                    session.upload("index.html", previous_index)
                    log("Restored the previous index.html after the failed upload.")
                except Exception as restore_error:
                    log(f"Could not restore the previous index.html: {restore_error}")
            raise
        log("UPLOAD index.html (last)")
    finally:
        session.close()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="Connect and list planned changes without writing")
    mode.add_argument("--live", action="store_true", help="Upload the build output")
    parser.add_argument("--local-dir", type=Path, default=LOCAL_DIR)
    args = parser.parse_args()

    try:
        config = load_config()
        files = collect_files(args.local_dir)
        if args.dry_run:
            run_dry(config, files)
        else:
            run_live(config, files)
    except (SystemExit, KeyboardInterrupt):
        raise
    except Exception as exc:
        error(f"FTPS deployment failed: {exc}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
