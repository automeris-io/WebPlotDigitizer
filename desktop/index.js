const { app, BrowserWindow, dialog, ipcMain, shell, screen } = require('electron');
const path = require('node:path');

// Handle Windows (Squirrel) install/uninstall events: create or remove
// shortcuts and quit immediately.
if (require('electron-squirrel-startup')) {
    app.quit();
}

const isExternalUrl = (url) => /^(https?|mailto):/i.test(url);

const createWindow = () => {
    const screenSize = screen.getPrimaryDisplay().workAreaSize;

    const win = new BrowserWindow({
        title: "WebPlotDigitizer",
        width: Math.round(screenSize.width * 0.75),
        height: Math.round(screenSize.height * 0.75),
        icon: path.join(__dirname, 'images', 'icon', 'icon.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });

    // Open links in the user's browser instead of new app windows.
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (isExternalUrl(url)) {
            shell.openExternal(url);
        }
        return { action: 'deny' };
    });

    // Keep the app window on local pages (e.g. switching language loads
    // another offline.*.html); send web links to the browser.
    win.webContents.on('will-navigate', (event, url) => {
        if (!url.startsWith('file:')) {
            event.preventDefault();
            if (isExternalUrl(url)) {
                shell.openExternal(url);
            }
        }
    });

    win.loadFile('offline.html');

    // The page asks before unloading (closing the window, quitting, or
    // switching language) so unsaved work is not lost; Electron does not show
    // a prompt for that by itself.
    win.webContents.on('will-prevent-unload', (event) => {
        const choice = dialog.showMessageBoxSync(win, {
            type: 'question',
            buttons: ['Leave', 'Stay'],
            defaultId: 1,
            cancelId: 1,
            title: 'WebPlotDigitizer',
            message: 'Leave this page?',
            detail: 'Changes that you made may not be saved.',
        });
        if (choice === 0) {
            event.preventDefault(); // ignore the page's beforeunload and continue
        }
    });
};

// Only one copy of the app at a time; focus the existing window instead.
if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        const [win] = BrowserWindow.getAllWindows();
        if (win) {
            if (win.isMinimized()) {
                win.restore();
            }
            win.focus();
        }
    });

    app.on('window-all-closed', () => {
        app.quit();
    });

    app.whenReady().then(() => {
        createWindow();

        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) {
                createWindow();
            }
        });
    });

    ipcMain.on('app_exit', (event) => {
        // the Quit menu item goes through the same confirmation as closing the window
        BrowserWindow.fromWebContents(event.sender)?.close();
    });
}
