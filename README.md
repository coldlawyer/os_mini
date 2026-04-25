# KernelPulse: I/O System Emulator

KernelPulse is an Operating Systems mini project website that simulates:

- Device driver registration and removal
- I/O request submission and queueing
- Interrupt generation and priority-based handling
- Runtime telemetry (clock, pending IRQs, throughput, failures)

The simulator core is implemented in **C** and compiled to **WebAssembly**. The frontend is a static multi-page website with signup/login, so it is easy to host on **GitHub Pages**.

## Tech Stack

- C (core emulator logic)
- WebAssembly (browser runtime for C core)
- HTML, CSS, Vanilla JavaScript (UI + auth + dashboard)
- Zig (local compiler for C to wasm)

## Project Structure

- `index.html` - signup/login landing page
- `app.html` - protected simulation dashboard
- `assets/styles.css` - complete UI design system and responsive styles
- `assets/auth.js` - signup/login logic with localStorage auth session
- `assets/app.js` - dashboard behavior and wasm integration
- `src/io_emulator.c` - core I/O + interrupt simulation in C
- `scripts/build-wasm.js` - build script for wasm artifact
- `wasm/io_emulator.wasm` - compiled wasm module used by the site

## Build the C Core

1. Ensure Zig is available.
   - This project supports a local Zig binary at `tools/zig-windows-x86_64-0.12.0/zig.exe`.
   - Or set `ZIG_EXE` to your Zig executable path.

2. Build WebAssembly:

```bash
npm run build
```

This compiles `src/io_emulator.c` into `wasm/io_emulator.wasm`.

## Run Locally

Use a static HTTP server (do not open via `file://` because fetch + wasm may fail):

```bash
npx --yes http-server -c-1 .
```

Then open the URL printed by `http-server` (typically `http://127.0.0.1:8080`).

## GitHub Pages Deployment

1. Build wasm locally:

```bash
npm run build
```

2. Commit all project files (including `wasm/io_emulator.wasm`) to your GitHub repo.
3. Open repo **Settings -> Pages**.
4. Set:
   - Source: **Deploy from a branch**
   - Branch: `main`
   - Folder: `/ (root)`
5. Save and wait for deployment.

Because the project uses relative paths, it is directly hostable on GitHub Pages.

## Authentication Model

- Signup/login is implemented with `localStorage` for demo purposes.
- Passwords are hashed with SHA-256 (Web Crypto API) before storage.
- Session state is stored in `localStorage` and checked before entering `app.html`.

### Seed Login Credentials

- Email: `demo@kernelpulse.dev`
   Password: `Demo@123`
- Email: `tester@kernelpulse.dev`
   Password: `Test@123`

These users are auto-seeded on the auth page to simplify evaluator testing.

### Functionality Seed Data

- On dashboard boot, default drivers are registered automatically.
- A startup sample workload is queued so pending interrupts and metrics are visible immediately.
- Use the **Run Functional Check** button in Scheduler Controls to perform an end-to-end request+interrupt sanity check.

## Notes

- This is an academic simulator, not production security/auth.
- The wasm core uses deterministic pseudo-random behavior for realistic interrupt fault patterns.
