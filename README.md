# WebPlotDigitizer

[![Tests](https://github.com/automeris-io/WebPlotDigitizer/actions/workflows/tests.yml/badge.svg?branch=master)](https://github.com/automeris-io/WebPlotDigitizer/actions/workflows/tests.yml?query=branch%3Amaster)

A large quantity of useful data is locked away in images of data visualizations. WebPlotDigitizer is a computer vision assisted software that helps extract numerical data from images of a variety of data visualizations.

WPD has been used by thousands in academia and industry since its creation in 2010 (Google Scholar Citations)

To use WPD, sign-up on https://automeris.io

![WPD Screenshot](images/wpd5.png "WebPlotDigitizer UI")

## Donate

Donatations help keeping WPD free for thousands of scientists and researchers across the world.

<a href='https://ko-fi.com/L4L010CWIY' target='_blank'><img height='36' style='border:0px;height:36px;' src='https://storage.ko-fi.com/cdn/kofi6.png?v=6' border='0' alt='Buy Me a Coffee at ko-fi.com' /></a>

## Documentation

Visit: https://automeris.io/docs/

## License

WPD frontend is distributed under GNU AGPL v3 license (this repository). 

Automeris cloud based systems are closed source and owned by Automeris LLC (owned by Ankit Rohatgi).

## Contact

Primary Author and Maintainer: Ankit Rohatgi

Email: plots@automeris.io

## Contributions

WPD does not have an official roadmap. Please consult before submitting contributions.


## Local build (for development)

With Docker:
```
docker compose up --build               # install depedencies, build and host
docker compose run wpd npm run build    # rebuild
docker compose run wpd npm run format   # autoformat code
http://localhost:8080/tests             # run tests
```

Without Docker:
```
npm install     # install dependencies
npm run build   # build artifacts
npm start       # host locally (http://localhost:8080)
npm run format  # autoformat code
npm run test    # run tests
```

## Self-hosting

You can run your own copy of WPD, on your laptop or on a server, instead of using
automeris.io. Everything runs in the browser; the server only hosts the files and the
projects folder. It needs Node.js, plus Python 3 with `jinja2` and `babel`
for the build:

```
git clone https://github.com/automeris-io/WebPlotDigitizer.git
cd WebPlotDigitizer
npm install
npm run build
npm start                     # http://localhost:8080
```

With Docker, `docker compose up --build` does the same. The server listens only on
this computer by default; give it `--host 0.0.0.0` (the Docker image does) to serve
other machines. `node server.js --help` lists all options.

### Projects folder

WPD can open project files from the `projects` folder next to the app:
`index.html?project=example_line_chart.tar.gz` opens
`projects/example_line_chart.tar.gz`, and **File > Load Project From Server**
lists the projects in the folder. The folder comes with a few example projects.

To use your own projects, copy WPD project files (`.tar.gz`, `.tar` or `.json`,
saved with **File > Save Project To Disk**) into `projects/`. Files you add there are
ignored by git.

```
npm start                     # read-only
npm run start:writable        # also lets WPD save projects into projects/
```

With **project writes** turned on, the Save dialog gets a **Save to Server**
button that saves the project into the folder (it asks before replacing a
different project with the same name). It is off by default; turn it on with
`--allow-project-writes` or the environment variable
`WPD_ALLOW_PROJECT_WRITES=1` (with Docker, in `compose.yaml`). With writes on,
anyone who can reach the server can save and replace projects, so keep it on
this computer or a network you trust.

Any other web server (nginx, Apache, GitHub Pages...) serves the folder
read-only. There, the project list comes from `projects/index.json`, which
`npm run build` writes; run `node server.js --write-index` after adding projects.

### Digitizing with an AI agent (`digitize` skill)

The repository includes an agent skill that digitizes charts for you and saves each
one as a WPD project in `projects/`. You then review it in your self-hosted WPD, where
every extracted point is shown on the original image, and fix anything that's off.
Checking an agent's numbers is otherwise hard; here you can see them.

> **Note:** this skill has so far only been tested with Claude Opus 5.5 in
> [Claude Code](https://claude.com/claude-code). Other agents and models may do worse,
> so review the results in WPD before you use them.

With the self-hosted setup above (`npm install` and `npm run build`), start your agent
in the repository folder and give it your figures:

```
claude
> /digitize path/to/figures/        # images, PDFs or a folder of them
```

The agent asks which extra outputs you want (CSV, Excel, MATLAB, Python, JSON), then for
each figure:

1. finds the exact pixel positions of the axes and ticks
2. calibrates the axes, checking every other labelled tick against the calibration
3. extracts the data with WPD's own algorithms, or by hand where they can't separate the series
4. checks overlays of the extracted points and fixes what is off

It saves the projects in `projects/` and gives you links such as
`http://localhost:8080/?project=<name>.tar.gz` (it starts `node server.js` if needed),
with notes on anything it was unsure of. The work files (specs, overlays and exports)
are in `digitized/`, which git ignores.

The skill is in `.agents/skills/digitize/` (`SKILL.md` is the workflow, `reference.md`
the tool and spec format). `.claude/skills/digitize` links to it for Claude Code. Agents
that read `.agents/skills/` can use it as is; with others, point the agent at `SKILL.md`.
The agent needs to run commands and view images. Its tool,
`scripts/digitize/cli.js`, runs WPD's own code in headless Chromium and needs only
`npm install`.
