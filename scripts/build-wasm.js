const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const projectRoot = path.resolve(__dirname, "..");
const sourceFile = path.join(projectRoot, "src", "io_emulator.c");
const outDir = path.join(projectRoot, "wasm");
const outFile = path.join(outDir, "io_emulator.wasm");

function canExecute(command, args) {
  const check = spawnSync(command, args, {
    cwd: projectRoot,
    encoding: "utf8"
  });
  return check.status === 0;
}

function resolveZig() {
  const candidates = [
    process.env.ZIG_EXE,
    path.join(projectRoot, "tools", "zig-windows-x86_64-0.12.0", "zig.exe"),
    path.join(projectRoot, "tools", "zig.exe"),
    "zig"
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (candidate !== "zig" && !fs.existsSync(candidate)) {
      continue;
    }

    if (canExecute(candidate, ["version"])) {
      return candidate;
    }
  }

  throw new Error(
    "Unable to find a usable Zig compiler. Set ZIG_EXE or place zig.exe in tools/."
  );
}

function ensureOutputDir() {
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }
}

function build() {
  const zig = resolveZig();
  ensureOutputDir();

  const args = [
    "cc",
    sourceFile,
    "-target",
    "wasm32-freestanding",
    "-std=c11",
    "-O2",
    "-ffreestanding",
    "-fno-builtin",
    "-nostdlib",
    "-Wl,--no-entry",
    "-Wl,--export=os_init",
    "-Wl,--export=register_device",
    "-Wl,--export=unregister_device",
    "-Wl,--export=submit_io_request",
    "-Wl,--export=advance_clock",
    "-Wl,--export=handle_next_interrupt",
    "-Wl,--export=get_clock",
    "-Wl,--export=get_pending_interrupts",
    "-Wl,--export=get_ready_interrupts",
    "-Wl,--export=get_total_interrupts_handled",
    "-Wl,--export=get_max_devices",
    "-Wl,--export=get_device_id_at",
    "-Wl,--export=get_device_metric",
    "-Wl,--export=get_last_interrupt_field",
    "-Wl,--export=get_last_error",
    "-Wl,--strip-all",
    "-o",
    outFile
  ];

  const result = spawnSync(zig, args, {
    cwd: projectRoot,
    encoding: "utf8"
  });

  if (result.status !== 0) {
    const details = [result.stdout, result.stderr].filter(Boolean).join("\n");
    throw new Error(`WASM build failed.\n${details}`);
  }

  const stats = fs.statSync(outFile);
  console.log(`WASM build complete: ${path.relative(projectRoot, outFile)} (${stats.size} bytes)`);
}

try {
  build();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
