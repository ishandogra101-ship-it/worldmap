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

# People and events. The records come from Wikidata through .github/workflows/wikidata.yml,
# which leaves them as artifacts: unpack found-* into .cache/wikidata/found and read-* and linked
# into .cache/wikidata/read first. Then the hundred random checks and the report.
if [ -f .cache/wikidata/read/linked.jsonl ]; then
  node scripts/wikidata/renamed.mjs
  node scripts/wikidata/kinds.mjs
  .cache/venv/bin/python -W ignore scripts/wikidata/publish.py > /dev/null
  node scripts/facts/check-people.mjs
  node scripts/wikidata/prove.mjs
  .cache/venv/bin/python -W ignore scripts/pipeline/prove.py
fi
