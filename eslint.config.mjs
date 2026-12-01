import js from "@eslint/js";
import globals from "globals";

export default [
    { ignores: ["static/js/third-party/**"] },
    {
        files: ["static/js/**/*.{js,jsx}"],
        languageOptions: {
            sourceType: "script",
            parserOptions: { ecmaFeatures: { jsx: true } },
            globals: {
                ...globals.browser,
                React: "readonly",
            },
        },
        rules: {
            ...js.configs.recommended.rules,
            // Classic scripts share top-level declarations through index.html.
            "no-unused-vars": ["error", { vars: "local", caughtErrorsIgnorePattern: "^_" }],
        },
    },
    {
        files: ["static/js/{app,canvas,dock}.jsx"],
        languageOptions: {
            globals: {
                clampCoord: "readonly",
            },
        },
    },
    {
        files: ["static/js/canvas.jsx"],
        languageOptions: {
            globals: {
                fabric: "readonly",
                distance: "readonly",
                areaFillColor: "readonly",
                biomeFillColors: "readonly",
                defaultAreaFill: "readonly",
            },
        },
    },
    {
        files: ["static/js/{canvas,controls,list}.jsx"],
        languageOptions: {
            globals: {
                biomeColor: "readonly",
            },
        },
    },
    {
        files: ["static/js/controls.jsx"],
        languageOptions: {
            globals: {
                biomeOptions: "readonly",
            },
        },
    },
    {
        files: ["static/js/{controls,list}.jsx"],
        languageOptions: {
            globals: {
                biomeLabel: "readonly",
            },
        },
    },
    {
        files: ["static/js/list.jsx"],
        languageOptions: {
            globals: {
                BiomeIcon: "readonly",
            },
        },
    },
    {
        files: ["static/js/{list,dock}.jsx"],
        languageOptions: {
            globals: {
                KindIcon: "readonly",
                polySummary: "readonly",
            },
        },
    },
    {
        files: ["static/js/dock.jsx"],
        languageOptions: {
            globals: {
                BiomePalette: "readonly",
            },
        },
    },
    {
        files: ["static/js/app.jsx"],
        languageOptions: {
            globals: {
                Cartograph: "readonly",
                PolyList: "readonly",
                Sidebar: "readonly",
                DrawDock: "readonly",
                Compass: "readonly",
            },
        },
    },
];
