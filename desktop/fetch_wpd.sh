#!/bin/bash
# Copy the built WPD web app (run `npm run build` in the parent folder first)
set -e
cd "$(dirname "$0")"

if [ ! -f ../wpd.min.js ] || [ ! -f ../offline.html ]; then
    echo "WPD build not found: run 'npm run build' in the parent folder first" >&2
    exit 1
fi

cp ../wpd.min.js .
cp ../offline*.html .
cp ../favicon.ico .
cp ../start.png .
rm -rf images styles
cp -r ../images .
# electron-packager looks for <icon>.icns on macOS and <icon>.ico on Windows
cp images/icon/icon.ico images/icon/wpd.ico
cp -r ../styles .
mkdir -p javascript/core/point_detection
cp ../javascript/core/point_detection/templateMatcherWorker.js javascript/core/point_detection/templateMatcherWorker.js
