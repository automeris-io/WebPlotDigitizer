# Render HTML pages for WebPlotDigitizer
# NOTE: This requires Python 3

import sys

from jinja2 import Environment, FileSystemLoader, Template
import gettext
import json
import os
import codecs
import subprocess
from pathlib import Path


class WPDTranslation:
    def __init__(self, locale):
        self.language = gettext.translation("messages", "locale/", [locale])
        self.language.install()

    def gettext(self, x):
        return self.language.gettext(x)

    def ugettext(self, x):
        return self.language.gettext(x)

    def ungettext(self, x):
        return self.language.ungettext(x)

env = Environment(loader=FileSystemLoader('templates'), extensions=['jinja2.ext.i18n'])


def git(*args):
    try:
        return subprocess.run(['git'] + list(args), capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return ''


# The commit the app is built from, shown in the About popup: from git, or
# from WPD_COMMIT where there is no repository (e.g. Docker builds).
# "modified" marks builds with uncommitted changes to the app's sources.
def commitInfo():
    full = os.environ.get('WPD_COMMIT', '').strip()
    date = os.environ.get('WPD_COMMIT_DATE', '').strip()
    modified = False
    if not full:
        out = git('log', '-1', '--format=%H %cs').split()
        if len(out) == 2:
            full, date = out
            modified = git('status', '--porcelain', '--', 'javascript', 'templates', 'styles') != ''
    return {
        'hash': full[:7],
        'full': full,
        'date': date,
        'modified': modified
    }


env.globals['wpdCommit'] = commitInfo()


# The app's scripts in load order (javascript/scripts.json), loaded one by
# one by dev.html. As scripts/scriptList.js: "dir/*.js" is the folder's files by name.
def appScripts():
    with open('javascript/scripts.json') as f:
        manifest = json.load(f)
    out = []
    for pattern in manifest['app']:
        if pattern.endswith('/*.js'):
            d = pattern[:-len('/*.js')]
            files = [d + '/' + n for n in sorted(os.listdir(d)) if n.endswith('.js')]
        else:
            files = [pattern]
        out += [f for f in files if f not in out]
    return out


env.globals['appScripts'] = appScripts()

languages = ["en_US", "zh_CN", "fr_FR", "de_DE", "ru", "ja"]

def renderPage(filename):
    print("Rendering " + filename)
    pageTemplate = env.get_template(filename)
    for lang in languages:
        print(("\tLanguage " + lang))
        translation = WPDTranslation(lang)
        env.install_gettext_translations(translation)
        page = pageTemplate.render()
        
        filename=Path(filename)
        if lang == "en_US":
            outfile = filename
        else:
            outfile = filename.parent / (filename.stem + "." + lang + ".html")
        with outfile.open('wt', encoding='utf-8') as pageFile:
            pageFile.write(page)

renderPage("dev.html")
renderPage("index.html")
renderPage("offline.html")
renderPage("cloud.html")
