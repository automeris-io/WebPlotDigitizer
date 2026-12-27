#!/bin/sh

# Formats the project's own files with js-beautify (CI checks the result:
# npm run format:check).
set -e

echo "Formatting..."

echo " - Javascript files"
find javascript tests scripts -name "*.js" -exec js-beautify -n -r {} \;
js-beautify -n -r server.js karma.conf.js playwright.config.js eslint.config.mjs

echo " - HTML templates"
find templates -name "*.html" -exec js-beautify -n -r {} \;

echo " - CSS styles"
find styles -name "*.css" -exec js-beautify -n -r {} \;

echo "Done!"
