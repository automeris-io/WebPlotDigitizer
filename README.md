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

## Projects folder (self-hosting)

WPD can open project files from the `projects` folder next to the app:
`index.html?project=example_line_chart.tar.gz` opens
`projects/example_line_chart.tar.gz`, and **File > Load Project From Server**
lists the projects in the folder. The folder comes with a few example projects.

To use your own projects, copy WPD project files (`.tar.gz`, `.tar` or `.json`,
saved with **File > Save Project To Disk**) into `projects/` and run WPD with its
own server, which needs only Node.js:

```
npm start                     # read-only
npm run start:writable        # also lets WPD save projects into projects/
node server.js --help         # all options (port, host, projects folder...)
```

With **project writes** turned on, the Save dialog gets a **Save to Server**
button that saves the project into the folder (it asks before replacing a
different project with the same name). It is off by default; turn it on with
`--allow-project-writes` or the environment variable
`WPD_ALLOW_PROJECT_WRITES=1` (with Docker, in `compose.yaml`). The server listens
only on this computer unless you give it `--host 0.0.0.0`, and with writes on,
anyone who can reach it can save and replace projects.

Any other web server (nginx, Apache, GitHub Pages...) serves the folder
read-only. There, the project list comes from `projects/index.json`, which
`npm run build` writes; run `node server.js --write-index` after adding projects.
