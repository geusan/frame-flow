from __future__ import annotations

import os
from pathlib import Path
import sqlite3
import subprocess
import sys


def test_alembic_upgrade_head_supports_the_default_sqlite_installation(tmp_path):
    database_path = tmp_path / "migration.db"
    environment = os.environ.copy()
    environment["DATABASE_URL"] = f"sqlite:///{database_path}"
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=Path(__file__).parents[1],
        env=environment,
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert result.returncode == 0, f"{result.stdout}\n{result.stderr}"
    with sqlite3.connect(database_path) as connection:
        tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        version = connection.execute("SELECT version_num FROM alembic_version").fetchone()[0]
        canvas_node_columns = {row[1] for row in connection.execute("PRAGMA table_info(canvas_node_runs)")}
        font_columns = {row[1] for row in connection.execute("PRAGMA table_info(fonts)")}
        character_columns = {row[1] for row in connection.execute("PRAGMA table_info(character_library)")}
    assert {"skill_definitions", "skill_versions", "skill_installations", "workflow_versions", "fonts"} <= tables
    assert "logs" in canvas_node_columns
    assert {"provider_costs", "provider_cost_observations"} <= tables
    assert {"tags_json", "catalog_sources_json", "language_support_json"} <= font_columns
    assert {"model_catalog", "model_catalog_seeds"} <= tables
    assert "character_library" in tables
    assert {"asset_library", "asset_library_tags", "asset_library_stacks", "asset_library_collections", "asset_library_collection_members"} <= tables
    assert {"profile", "look_description"} <= character_columns
    assert "youtube_sessions" in tables
    assert {"director_projects", "director_jobs"} <= tables
    assert version == "0022"


def test_youtube_account_migration_keeps_single_channel_sessions(tmp_path):
    path = tmp_path / "old-youtube.db"
    with sqlite3.connect(path) as db:
        db.executescript("""
            CREATE TABLE alembic_version (version_num VARCHAR(32) PRIMARY KEY);
            INSERT INTO alembic_version VALUES ('0020');
            CREATE TABLE youtube_sessions (id VARCHAR(64) PRIMARY KEY, created_at DATETIME NOT NULL,
                                           encrypted_credentials TEXT NOT NULL);
            INSERT INTO youtube_sessions VALUES ('original', '2026-01-01', 'sealed');
        """)
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"], cwd=Path(__file__).parents[1],
        env={**os.environ, "DATABASE_URL": f"sqlite:///{path}"}, check=True, timeout=30,
    )
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT browser_id, selected_at, encrypted_credentials FROM youtube_sessions").fetchall() == [
            ("original", "2026-01-01", "sealed")
        ]
