"""Entry point for Vercel's Python runtime (see ``[tool.vercel]`` in pyproject.toml).

The package lives under ``src/``; this keeps the import working whether or not the host
installs the project itself.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))

from derez_api.main import app

__all__ = ["app"]
