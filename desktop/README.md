# WPD Offline Desktop App

Electron based offline desktop app (experimental)

Requires Node.js 22.13 or newer. To build, first build WPD in the parent folder (`npm run build`), then:

```
./fetch_wpd.sh      # copy the built WPD artifacts into this folder
npm install         # install dependencies
npm start           # start locally
npm run package     # make a desktop app (check the folder 'out' after this for the output)
npm run make        # make installers (zip on macOS, Squirrel on Windows, deb/rpm on Linux)
```

The page runs without Node.js access (context isolation and sandbox on). `preload.js` exposes
the few desktop features it needs as `window.wpdDesktop`.
