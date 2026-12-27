# Coding Rules & Contributor Guide (AGENTS.md)

This file defines the coding style, naming, formatting, and engineering rules for both AI agents and human contributors working on WebPlotDigitizer. For the full architecture and module reference, see [CLAUDE.md](./CLAUDE.md).

## Modern JavaScript (ES6+)
- **Prefer `const`, use `let` when reassigned, never use `var`** — the only exception is the top-level global namespace declaration `var wpd = wpd || {};` required by concatenated browser scripts (enforced by ESLint `wpd/no-var-except-namespace` and `prefer-const`).
- **Use ES6 `class` syntax** (with `extends`, `super`, methods, getters/setters) instead of constructor functions and `.prototype` assignments.
- **Use modern idioms**: arrow functions for callbacks, template literals where clearer, default parameters, optional chaining (`?.`), nullish coalescing (`??`), `for...of`, `Object.hasOwn(obj, key)` instead of `obj.hasOwnProperty(key)`.
- **Throw `Error` instances** (`throw new Error(...)`), never string literals.
- **No unused variables or dead assignments** (prefix intentionally unused local variables with `_`).

## Naming Conventions
- **JavaScript variables, parameters, functions, and methods**: `camelCase` (enforced by ESLint `camelcase`).
- **Classes and constructors**: `PascalCase` (enforced by ESLint `new-cap`).
- **Shared constants**: `UPPER_SNAKE_CASE`.
- **DOM element references**: prefix with `$` (e.g., `$canvasDiv`, `$button`).
- **HTML element IDs and CSS classes/selectors** (`templates/*.html`, `styles/*.css`): `kebab-case` (enforced by `npm run lint:naming`).
- **Global namespace**: attach all application modules/classes to `wpd` (`var wpd = wpd || {};`).
- **Saved project JSON keys**: never rename existing serialized project keys without a migration in `javascript/core/projectMigrations.js`.

## Formatting
- **4-space indentation, LF line endings, UTF-8, single trailing newline, no trailing whitespace, no tabs** (`.editorconfig`).
- **Always end statements with semicolons** (ESLint `semi`).
- Run `npm run format` (`js-beautify` via `format.sh`) before committing. CI enforces `npm run format:check`.

## Architecture & Safety Guardrails
- **Keep `javascript/core/` DOM-free** so algorithms work identically in unit tests, workers, and the headless digitize CLI.
- **Mutate project objects through `wpd.appData`** so the current file/page state stays in sync.
- **Bound all iterative/vision algorithms**: guard against zero/negative steps, NaN/Infinity inputs, and non-shrinking convergence loops, and downsample or cap work on very large images so the UI thread never hangs.
- **Localization**: wrap user-facing strings in `templates/` with `{{ _("...") }}` and register JS `wpd.gettext('key')` keys in `templates/_strings.html` (verified by `npm run lint:i18n`).
- **Save/resume compatibility**: any new axes type, calibration option, or dataset metadata must serialize cleanly in `toJSON`/`serialize`, restore in `deserialize`, and preserve backward compatibility with older project files.

## Required Checks Before Opening a PR
```bash
npm run format        # Auto-format JS, HTML templates, and CSS
npm run lint          # ESLint + HTML/CSS kebab-case naming check
npm run lint:i18n     # Verify i18n keys and translations
npm run build         # Rebuild combined.js, wpd.min.js, and localized HTML
npm test              # Karma/QUnit unit tests
npm run test:e2e      # Playwright end-to-end tests
```
