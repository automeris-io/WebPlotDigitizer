#!/bin/sh

set -e

# the scripts in load order come from javascript/scripts.json
echo "Combining Javascript Code..."
node scripts/scriptList.js | xargs cat > combined.js

echo "Writing tests/index.html..."
node scripts/scriptList.js --tests-html

# The catalogs are updated only when the strings changed (not just the
# extraction date), so a build leaves the translation files alone otherwise.
echo "Update translation files..."
pybabel extract -F templates/babel.config -o ./locale/messages.pot.new ./templates
if [ -f ./locale/messages.pot ] && diff -q -I '^"POT-Creation-Date' ./locale/messages.pot ./locale/messages.pot.new > /dev/null; then
    rm ./locale/messages.pot.new
else
    mv ./locale/messages.pot.new ./locale/messages.pot
    for lang in en_US fr_FR zh_CN de_DE ja ru; do
        pybabel update -l $lang -d ./locale/ -i ./locale/messages.pot
    done
fi

echo "Compiling translation files..."
pybabel compile -d ./locale/

echo "Rendering HTML Pages..."
python3 renderHTML.py

# projects/index.json lists the example/server projects for static web servers
# (server.js generates the list itself)
echo "Listing projects..."
node server.js --write-index

