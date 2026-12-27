# Contributing

Issues and pull requests are welcome. The project is small and pure
client-side, so the contribution loop is short.

## 1. Fork & clone

```bash
# On GitHub: click "Fork" on https://github.com/mertcookimg/Open_Duck_Mini_Viewer
git clone https://github.com/<your-user>/Open_Duck_Mini_Viewer.git
cd Open_Duck_Mini_Viewer
```

## 2. Set up & run locally

See [Quick start](README.md#quick-start) in the README. In short:

```bash
./scripts/start-all.sh         # Linux / macOS / WSL
# or
.\scripts\start-all.ps1        # Windows PowerShell
```

This installs dependencies and opens the dev server on
http://localhost:5173 with hot reload.

## 3. Make your change

- Branch off `main`: `git checkout -b feat/my-thing` (or `fix/...`,
  `docs/...`).
- Keep edits focused — one logical change per PR.
- See the [Want to extend it?](README.md#want-to-extend-it) table in the
  README for common edits.
- Read [Architecture](docs/architecture.md) before changing command handling,
  controller transitions, or the renderer's coordinate transforms.

## 4. Verify before pushing

```bash
npm run format:check  # repository formatting
npm run typecheck     # app, Playwright tests and build configuration
npm test              # control, gait, and coordinate regression tests
npm run licenses:check # bundled dependency licenses and notices
npm run build         # production build
npm run licenses:check:dist # notices in the built site
python -B tests/test_gait_commands.py # dependency-free exporter contract (Python 3.12+)
```

Browser suites run manually when relevant to a change; they are not part of the
regular CI or deployment requirements:

```bash
npm run test:browser  # browser interactions and native policy parity
npm run test:pages    # production build and static Pages subpath checks
npm run test:compat   # production Firefox and WebKit smoke tests
```

The Chromium suites use installed Google Chrome on Windows and Playwright Chromium
elsewhere. Run `npx playwright install chromium` if Chromium is missing. On Linux,
use `npx playwright install --with-deps chromium` for system dependencies too.
For `npm run test:compat`, install the additional engines first:

```bash
npx playwright install firefox webkit
```

On Linux without a GPU, use a virtual display and software rendering for the
compatibility suite. Install its system dependencies with
`npx playwright install --with-deps firefox webkit`, then run:

```bash
LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a npm run test:compat -- --headed
```

CI runs formatting, type checks, unit tests, the exporter command contract, model
asset hashes, license checks, and the production build on Ubuntu. Pages deployment
requires the build job to pass. PowerShell startup checks remain available through
`npm test` on Windows. Manual WebKit coverage checks the browser engine; it does
not replace testing on physical iPhones or Safari on macOS.

For worker assertions, call [`observeSimulation`](tests/support/observeSimulation.ts)
before navigation. Prefer waiting for a reported state or position over sleeping
for a fixed duration. Use [the control loop tests](tests/control-loop.test.mjs)
for deterministic timing and command ordering.

Run browser suites sequentially because they share `test-results/`. Finish source
edits before running against Vite since hot reload can interrupt a test.
`npm run test:browser` starts its own development server on port 5176.
Set `PLAYWRIGHT_DEV_PORT` to an available port if 5176 is busy.

`npm run test:pages` and `npm run test:compat` build `dist/` before serving it at the
same project subpath as GitHub Pages. Both use port 4175 by default. Set
`PLAYWRIGHT_PREVIEW_PORT` to an available port if 4175 is busy. The preview
server fails immediately on a port conflict so Playwright cannot wait for
a different URL. `npm run build` is also available as a standalone build check.

If your change is visual or interactive, exercise it in the browser
(joystick, motions, pose editor, Look, paint, viewer modes) in both robot modes.
Include a regression test for a reproducible bug. Changes to the learned control
pipeline should keep the native/browser parity check passing; update fixtures
only when an intentional model or contract change explains the difference.

The optional Python reference and gait exporter are documented in the README's
[native reference section](README.md#native-references-and-gait-data). Python is not needed
for the app or browser tests. The exporter command-contract test uses only the
Python standard library and does not run physics or regenerate assets.
When replacing model assets, keep their source revision, hashes, and notices
with them. `npm test` verifies every bundled runtime asset against the manifest's
SHA-256 records and checks the recorded gait's command scale and policy identity.

When updating runtime dependencies, update their original license documents and
source metadata in `third_party/`, including notices for dependencies bundled
inside WASM. Run `npm run licenses:generate` and `npm run licenses:check` to keep
`public/licenses/THIRD-PARTY-NOTICES.txt` synchronized. The build generates this
file before copying it into `dist/`. Keep the viewer's Apache-2.0 license separate
from third-party terms, preserve upstream attribution, and record changes to
redistributed files in those files as well as their notices.

Do not commit generated reports,
`node_modules/`, `dist/`, or local environment files.

## 5. Open a Pull Request

- Target the `main` branch.
- In the PR description, explain **what** changed and **why**, and
  attach a screenshot or short clip for any UI change.
- Reference the related issue (`Closes #123`) if there is one.
- The GitHub Pages workflow deploys the tested build after checks pass on
  `main`; PR builds do not deploy.

## Reporting bugs / requesting features

Open an [issue](https://github.com/mertcookimg/Open_Duck_Mini_Viewer/issues)
with:

- Browser & OS
- Steps to reproduce (or a brief description for a feature request)
- Console errors / screenshots if applicable

## Licensing of contributions

By submitting a contribution you agree to license it under the project's
[Apache-2.0](LICENSE) terms (the standard inbound = outbound model — no
separate CLA required).
