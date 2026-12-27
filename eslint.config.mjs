/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

import js from '@eslint/js';
import globals from 'globals';

// Custom rule: disallow `var` everywhere except the top-level namespace
// declarations needed by concatenated browser script files
// (`var wpd = wpd || {};`, `var wpdtest = {};`, `var wpdRegression = ...`).
const ALLOWED_TOP_LEVEL_VARS = new Set(['wpd', 'wpdtest', 'wpdRegression']);

const wpdPlugin = {
    rules: {
        'no-var-except-namespace': {
            meta: {
                type: 'suggestion',
                docs: {
                    description: 'Require let or const instead of var (except top-level wpd namespace declarations)'
                },
                messages: {
                    unexpectedVar: 'Unexpected var, use let or const instead.'
                },
                schema: []
            },
            create(context) {
                return {
                    VariableDeclaration(node) {
                        if (node.kind !== 'var') {
                            return;
                        }
                        const isTopLevel = node.parent && node.parent.type === 'Program';
                        const isAllowedNamespace = isTopLevel &&
                            node.declarations.length === 1 &&
                            node.declarations[0].id.type === 'Identifier' &&
                            ALLOWED_TOP_LEVEL_VARS.has(node.declarations[0].id.name);
                        if (!isAllowedNamespace) {
                            context.report({
                                node,
                                messageId: 'unexpectedVar'
                            });
                        }
                    }
                };
            }
        }
    }
};

// Shared rules for modern ES6+, naming, formatting, and code quality.
// Formatting rules complement js-beautify (format.sh / npm run format:check)
// without conflicting with its indentation or line-wrapping choices.
const baseRules = {
    // Modern ES6+
    'no-var': 'off',
    'wpd/no-var-except-namespace': 'error',
    'prefer-const': ['error', {
        destructuring: 'all'
    }],
    'no-redeclare': ['error', {
        builtinGlobals: false
    }],

    // Naming conventions
    'camelcase': ['error', {
        properties: 'never',
        ignoreDestructuring: false,
        ignoreImports: false,
        ignoreGlobals: true
    }],
    'new-cap': ['error', {
        newIsCap: true,
        capIsNew: false,
        properties: false
    }],

    // Formatting (complements js-beautify -n)
    'semi': ['error', 'always'],
    'no-extra-semi': 'error',
    'eol-last': ['error', 'always'],
    'no-trailing-spaces': 'error',
    'no-tabs': 'error',
    'linebreak-style': ['error', 'unix'],

    // Correctness & hygiene
    'no-debugger': 'error',
    'no-eval': 'error',
    'no-implied-eval': 'error',
    'no-self-compare': 'error',
    'no-throw-literal': 'error',
    'no-unused-vars': ['error', {
        args: 'none',
        caughtErrors: 'none',
        varsIgnorePattern: '^_'
    }],
    'no-empty': ['error', {
        allowEmptyCatch: true
    }]
};

export default [{
        ignores: [
            'node_modules/**',
            '.claude/**',
            '.agents/**',
            'desktop/**',
            'combined.js',
            'wpd.min.js',
            'digitized/**',
            'research/**',
            'playwright-report/**',
            'test-results/**',
            'projects/**'
        ]
    },
    js.configs.recommended,
    {
        plugins: {
            wpd: wpdPlugin
        },
        rules: baseRules
    },

    // Main browser application scripts (concatenated into combined.js;
    // each file declares `var wpd = wpd || {};` at top level)
    {
        files: ['javascript/**/*.js'],
        ignores: ['javascript/core/point_detection/templateMatcherWorker.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.browser,
                pdfjsLib: 'readonly',
                tarball: 'readonly'
            }
        }
    },

    // Web Worker script (functions are also loaded directly in Karma tests)
    {
        files: ['javascript/core/point_detection/templateMatcherWorker.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.worker,
                wpd: 'writable'
            }
        },
        rules: {
            // Top-level worker helpers are called by tests and the digitize script
            'no-unused-vars': ['error', {
                args: 'none',
                caughtErrors: 'none',
                varsIgnorePattern: '^(_|filterMatches|matchTemplate|refineMatches)$'
            }]
        }
    },

    // Unit tests (QUnit + Sinon in Karma / browser)
    {
        files: ['tests/**/*.js'],
        ignores: ['tests/e2e/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.browser,
                ...globals.qunit,
                sinon: 'readonly',
                wpd: 'writable',
                wpdtest: 'writable',
                wpdRegression: 'writable',
                pdfjsLib: 'readonly',
                tarball: 'readonly',
                // Shared helpers from templateMatcherWorker.js and plot_frame_tests.js
                filterMatches: 'readonly',
                matchTemplate: 'readonly',
                refineMatches: 'readonly',
                frameImage: 'readonly',
                ticksAndLabels: 'readonly'
            }
        },
        rules: {
            'no-redeclare': 'off',
            'no-regex-spaces': 'off',
            // Top-level test helpers exported across QUnit files in Karma
            'no-unused-vars': ['error', {
                args: 'none',
                caughtErrors: 'none',
                varsIgnorePattern: '^(_|wpdtest|wpdRegression|frameImage|ticksAndLabels)$'
            }]
        }
    },

    // End-to-end tests (Playwright in Node, with page.evaluate browser callbacks)
    {
        files: ['tests/e2e/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: {
                ...globals.node,
                ...globals.browser,
                wpd: 'readonly'
            }
        },
        rules: {
            'no-regex-spaces': 'off'
        }
    },

    // Browser-injected digitize helper (runs inside Playwright page context)
    {
        files: ['scripts/digitize/page.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.browser,
                wpd: 'writable',
                tarball: 'readonly',
                matchTemplate: 'readonly',
                refineMatches: 'readonly'
            }
        }
    },

    // Node scripts and root config files (some evaluate callbacks in Playwright)
    {
        files: [
            'scripts/**/*.js',
            'server.js',
            'karma.conf.js',
            'playwright.config.js'
        ],
        ignores: ['scripts/digitize/page.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: {
                ...globals.node,
                ...globals.browser,
                wpd: 'readonly',
                wpdRegression: 'readonly'
            }
        },
        rules: {
            'no-regex-spaces': 'off'
        }
    },

    // ESLint config itself (ESM)
    {
        files: ['eslint.config.mjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: {
                ...globals.node
            }
        }
    }
];
