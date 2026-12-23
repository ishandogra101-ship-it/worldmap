#!/bin/sh
# Rebuilds every border from the sources. Downloads are kept, and a stopped run
# picks up where it left off. The laying-over step takes over an hour on four cores.
set -e
cd "$(dirname "$0")/../.."
[ -d .cache/venv ] || python3 -m venv .cache/venv
.cache/venv/bin/pip install -q -r scripts/pipeline/requirements.txt
for step in fetch wikidata sources rules coast compose publish report \
            sites cities peoples_names peoples arrivals peoples_report; do
  echo "== $step"
  .cache/venv/bin/python -W ignore -u "scripts/pipeline/$step.py"
done
