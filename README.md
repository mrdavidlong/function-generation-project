# LangChain OpenAI Function Project

This project is a small browser-based project that uses LangChain with OpenAI to generate a JavaScript function, show the generated code in the UI, and let you execute that function with JSON inputs.

![Function Generation Project UI](./function-generation-project.png)

## What This Project Does

- Renders a simple HTML UI in `index.html`
- Uses browser-side code in `app.js`
- Bundles the LangChain/OpenAI dependencies with Webpack using `webpack.config.js`
- Lets you paste an OpenAI API key into the page at runtime
- Logs UI actions, function execution, and OpenAI request details in the debug console at the bottom of the page

## Current Architecture

There is no backend service in this repository.

The OpenAI request is made directly from the browser through LangChain using `dangerouslyAllowBrowser: true`. That is acceptable for this project, but it is not appropriate for production because the API key is exposed to the browser.

## Requirements

- Node.js
- npm
- A simple static file server

## Clone The Project

Run this once to download the project locally:

```bash
git clone https://github.com/mrdavidlong/function-generation-project
cd function-generation-project
```

## One-Time Setup

Run this once after cloning the project, or again only if `package.json` changes:

```bash
npm install
```

Copy the example environment file .env.example to .env, then replace the placeholder value YOUR_REAL_OPENAI_API_KEY with your real OpenAI API key:

```bash
cp .env.example .env
```

Then edit `.env` and update:

```text
OPENAI_API_KEY=YOUR_REAL_OPENAI_API_KEY
```

## Build The Frontend

Run this once after setup, and run it again any time you change `app.js` or the build configuration.

Create the browser bundle:

```bash
npm run build
```

This produces:

- `dist/bundle.js`

## Start The Project

Each time you want to start the web application, run:

```bash
npm run serve
```

Then open:

```text
http://localhost:8000/
```

## When To Run Each Command

Use these rules:

- `npm install`
Run once after cloning, or whenever dependencies change.

- `npm run build`
Run after setup, and again whenever you change `app.js` or `webpack.config.js`.

- `npm run serve`
Run every time you want to launch the app locally.

This uses the locally installed `http-server` package under the hood. After `npm install`, `npm run serve` reuses that local copy instead of downloading one with `npx` each time. You only need some way to serve the files over `http://localhost`, because opening `index.html` with `file://` will not reliably load the bundled assets the way this project expects.

## Backend Service

There is no backend service to launch.

If you want a backend later, the right shape would be a small Node or Python API that accepts UI requests, calls OpenAI server-side, and keeps the API key out of the browser.

This project root serves `index.html` by default, so `http://localhost:8000/index.html` also works.

## Stop The Server

If you started the server in your terminal with `npm run serve`, stop it by pressing:

```bash
Ctrl+C
```

The same `Ctrl+C` approach also stops most other terminal-based local static servers.

## How To Use The UI

1. Open the page in your browser.
2. Enter a prompt asking for a JavaScript function.
3. Click `Generate Function`.
4. Review or edit the generated code.
5. Enter JSON arguments in the test runner.
6. Click `Run Function`.

## Sample prompts
```
Write a JavaScript function named getBaseballPlayerStats, and pass in an array of baseball players with names and stats (find the top 5 stats), and output the best player for each stats
```

```
Write a JavaScript function to do insertion sort
```

## Useful Commands

Build once or rebuild after code changes:

```bash
npm run build
```

Watch and rebuild on file changes:

```bash
npm run dev
```

Serve the project locally:

```bash
npm run serve
```

Stop the server with `Ctrl+C`.

All of these should be run from the project root. If you use a port other than `8000`, open the matching URL in your browser.

## Project Files

- `index.html`: UI shell
- `app.js`: main browser logic
- `webpack.config.js`: bundling configuration
- `package.json`: scripts and dependencies
- `dist/bundle.js`: generated frontend bundle

## Notes

- Do not open the HTML page with a `file://` URL.
- Run the static server from the project root so `/dist/bundle.js` resolves correctly.
- If you change `app.js`, rebuild before reloading the page unless you are running `npm run dev`.
- Python is just a convenient way to start a static server. Any equivalent static file server is fine.
