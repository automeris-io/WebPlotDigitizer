#!/bin/sh

set -e

# the scripts in load order come from javascript/scripts.json
echo "Combining Javascript Code..."
node scripts/scriptList.js | xargs cat > combined.js

echo "Writing tests/index.html..."
node scripts/scriptList.js --tests-html

echo "Update translation files..."
pybabel -v extract -F templates/babel.config -o ./locale/messages.pot ./templates
pybabel update -l en_US -d ./locale/ -i ./locale/messages.pot
pybabel update -l fr_FR -d ./locale/ -i ./locale/messages.pot
pybabel update -l zh_CN -d ./locale/ -i ./locale/messages.pot
pybabel update -l de_DE -d ./locale/ -i ./locale/messages.pot
pybabel update -l ja -d ./locale/ -i ./locale/messages.pot
pybabel update -l ru -d ./locale/ -i ./locale/messages.pot

echo "Compiling translation files..."
pybabel compile -d ./locale/

echo "Rendering HTML Pages..."
python3 renderHTML.py

# projects/index.json lists the example/server projects for static web servers
# (server.js generates the list itself)
echo "Listing projects..."
node server.js --write-index

