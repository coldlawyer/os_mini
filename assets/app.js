const USERS_KEY = "osmini_users_v1";
const SESSION_KEY = "osmini_session_v1";

const DEVICE_NAMES = {
  1: "Disk Controller",
  2: "Keyboard Interface",
  3: "Printer Port",
  4: "Network Adapter",
  5: "Sensor Bus",
  6: "USB Host"
};

const OP_NAMES = {
  1: "READ",
  2: "WRITE",
  3: "OPEN",
  4: "CLOSE",
  5: "FLUSH"
};

const state = {
  exports: null,
  autoTimer: null,
  toastTimer: null
};

const appMessage = document.getElementById("app-message");
const sessionUser = document.getElementById("session-user");
const logList = document.getElementById("interrupt-log");
const queueState = document.getElementById("queue-state");

function readUsers() {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function notify(message, type = "info") {
  if (!appMessage) {
    return;
  }

  appMessage.textContent = message;
  appMessage.className = `floating-message ${type} show`;

  if (state.toastTimer) {
    clearTimeout(state.toastTimer);
  }

  state.toastTimer = window.setTimeout(() => {
    appMessage.classList.remove("show");
  }, 2600);
}

function addLog(message, type = "info") {
  const item = document.createElement("li");
  item.className = `log-item ${type}`;
  item.textContent = message;

  logList.prepend(item);

  while (logList.children.length > 90) {
    logList.removeChild(logList.lastElementChild);
  }
}

function resolveAuthenticatedUser() {
  const session = readSession();
  if (!session || !session.email) {
    window.location.href = "./index.html";
    return null;
  }

  const users = readUsers();
  const user = users.find((entry) => entry.email === session.email);

  if (!user) {
    localStorage.removeItem(SESSION_KEY);
    window.location.href = "./index.html";
    return null;
  }

  return user;
}

function parseIntOr(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function cErrorToText(code) {
  const map = {
    10: "Invalid device ID.",
    11: "Invalid driver type.",
    12: "Latency must be within range.",
    13: "Device ID already registered.",
    14: "Driver table is full.",
    20: "Device is not registered.",
    30: "Payload must be greater than zero.",
    31: "Operation code is invalid.",
    32: "Target device is not registered.",
    33: "Interrupt queue is full.",
    40: "No pending interrupts in queue.",
    41: "Interrupt scheduler could not pick an event."
  };

  return map[code] || `Unknown kernel error (${code}).`;
}

function getRegisteredDeviceIds() {
  const ids = [];
  const maxDevices = state.exports.get_max_devices();

  for (let i = 0; i < maxDevices; i += 1) {
    const id = state.exports.get_device_id_at(i);
    if (id > 0) {
      ids.push(id);
    }
  }

  return ids;
}

function getLastInterrupt() {
  const valid = state.exports.get_last_interrupt_field(0);
  if (valid !== 1) {
    return null;
  }

  return {
    seq: state.exports.get_last_interrupt_field(1),
    readyAt: state.exports.get_last_interrupt_field(2),
    irq: state.exports.get_last_interrupt_field(3),
    deviceId: state.exports.get_last_interrupt_field(4),
    operation: state.exports.get_last_interrupt_field(5),
    bytes: state.exports.get_last_interrupt_field(6),
    priority: state.exports.get_last_interrupt_field(7),
    status: state.exports.get_last_interrupt_field(8)
  };
}

function updateMetrics() {
  document.getElementById("metric-clock").textContent = String(state.exports.get_clock());
  document.getElementById("metric-pending").textContent = String(state.exports.get_pending_interrupts());
  document.getElementById("metric-ready").textContent = String(state.exports.get_ready_interrupts());
  document.getElementById("metric-handled").textContent = String(
    state.exports.get_total_interrupts_handled()
  );

  const pending = state.exports.get_pending_interrupts();
  const ready = state.exports.get_ready_interrupts();
  queueState.textContent = pending === 0 ? "Queue Stable" : `${ready}/${pending} Ready`;
}

function renderDeviceTable() {
  const tbody = document.getElementById("device-table-body");
  tbody.innerHTML = "";

  const ids = getRegisteredDeviceIds().sort((a, b) => a - b);
  if (ids.length === 0) {
    const row = document.createElement("tr");
    row.className = "empty-row";
    row.innerHTML = `<td colspan="8">No drivers registered yet. Add one from the left panel.</td>`;
    tbody.appendChild(row);
    return;
  }

  ids.forEach((id) => {
    const kind = state.exports.get_device_metric(id, 1);
    const latency = state.exports.get_device_metric(id, 2);
    const busy = state.exports.get_device_metric(id, 0);
    const total = state.exports.get_device_metric(id, 3);
    const completed = state.exports.get_device_metric(id, 4);
    const failed = state.exports.get_device_metric(id, 5);
    const interrupts = state.exports.get_device_metric(id, 6);

    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${id}</td>
      <td>${DEVICE_NAMES[kind] || `Type ${kind}`}</td>
      <td>${latency}</td>
      <td><span class="status-pill ${busy === 1 ? "busy" : "idle"}">${
      busy === 1 ? "Busy" : "Idle"
    }</span></td>
      <td>${total}</td>
      <td>${completed}</td>
      <td>${failed}</td>
      <td>${interrupts}</td>
    `;
    tbody.appendChild(row);
  });
}

function refreshDashboard() {
  updateMetrics();
  renderDeviceTable();
}

function handleInterruptOnce(silentIfEmpty = false) {
  const result = state.exports.handle_next_interrupt();

  if (result < 0) {
    if (!silentIfEmpty) {
      const code = state.exports.get_last_error();
      notify(cErrorToText(code), "info");
    }
    refreshDashboard();
    return false;
  }

  const event = getLastInterrupt();
  if (!event) {
    refreshDashboard();
    return false;
  }

  const statusText = event.status === 0 ? "COMPLETED" : "FAULT";
  const eventType = event.status === 0 ? "success" : "error";

  addLog(
    `[IRQ ${event.irq}] D${event.deviceId} ${OP_NAMES[event.operation] || "OP"} ${event.bytes}B | prio ${
      event.priority
    } | ${statusText} @ tick ${state.exports.get_clock()}`,
    eventType
  );

  refreshDashboard();
  return true;
}

function injectIoBurst() {
  const ids = getRegisteredDeviceIds();
  if (ids.length === 0) {
    notify("Register at least one driver before injecting burst traffic.", "error");
    return;
  }

  const burstSize = 3 + Math.floor(Math.random() * 5);
  let accepted = 0;

  for (let i = 0; i < burstSize; i += 1) {
    const id = ids[Math.floor(Math.random() * ids.length)];
    const op = 1 + Math.floor(Math.random() * 5);
    const bytes = 256 * (1 + Math.floor(Math.random() * 12));
    const priority = 2 + Math.floor(Math.random() * 8);
    const seq = state.exports.submit_io_request(id, op, bytes, priority);
    if (seq > 0) {
      accepted += 1;
    }
  }

  const delta = 1 + Math.floor(Math.random() * 2);
  state.exports.advance_clock(delta);

  addLog(`Burst injected: ${accepted}/${burstSize} requests queued.`, accepted === burstSize ? "info" : "warning");
  refreshDashboard();
}

function runFunctionalCheck() {
  const ids = getRegisteredDeviceIds().sort((a, b) => a - b);
  if (ids.length === 0) {
    notify("Functional check aborted: no drivers are registered.", "error");
    return;
  }

  const targetId = ids[0];
  const handledBefore = state.exports.get_total_interrupts_handled();
  const pendingBefore = state.exports.get_pending_interrupts();

  const sequence = state.exports.submit_io_request(targetId, 1, 1536, 8);
  if (sequence <= 0) {
    const code = state.exports.get_last_error();
    notify(`Functional check failed on enqueue: ${cErrorToText(code)}`, "error");
    return;
  }

  state.exports.advance_clock(12);
  const handleResult = state.exports.handle_next_interrupt();
  const handledAfter = state.exports.get_total_interrupts_handled();
  const pendingAfter = state.exports.get_pending_interrupts();

  const interruptResultIsValid = handleResult === 1 || handleResult === 2;
  const handledCountIncremented = handledAfter === handledBefore + 1;
  const passed = interruptResultIsValid && handledCountIncremented;

  addLog(
    `Functional check -> seq=${sequence}, irqResult=${handleResult}, handled ${handledBefore}->${handledAfter}, pending ${pendingBefore}->${pendingAfter}.`,
    passed ? "success" : "warning"
  );

  notify(
    passed
      ? "Functional check passed: request lifecycle and interrupt handling are working."
      : "Functional check finished with warnings. Inspect timeline logs for details.",
    passed ? "success" : "info"
  );

  refreshDashboard();
}

function bindActions() {
  const logoutButton = document.getElementById("logout-btn");
  logoutButton.addEventListener("click", () => {
    localStorage.removeItem(SESSION_KEY);
    window.location.href = "./index.html";
  });

  const registerForm = document.getElementById("register-form");
  registerForm.addEventListener("submit", (event) => {
    event.preventDefault();

    const id = parseIntOr(document.getElementById("device-id").value, -1);
    const kind = parseIntOr(document.getElementById("device-kind").value, -1);
    const latency = parseIntOr(document.getElementById("device-latency").value, -1);

    const result = state.exports.register_device(id, kind, latency);
    if (result === 0) {
      addLog(`Driver D${id} (${DEVICE_NAMES[kind] || "Unknown"}) registered with latency ${latency}.`, "success");
      notify(`Driver D${id} registered.`, "success");
      registerForm.reset();
      document.getElementById("device-kind").value = "1";
      document.getElementById("device-latency").value = "4";
    } else {
      const code = state.exports.get_last_error();
      notify(cErrorToText(code), "error");
    }

    refreshDashboard();
  });

  const removeForm = document.getElementById("remove-form");
  removeForm.addEventListener("submit", (event) => {
    event.preventDefault();

    const id = parseIntOr(document.getElementById("remove-device-id").value, -1);
    const result = state.exports.unregister_device(id);

    if (result === 0) {
      addLog(`Driver D${id} unloaded and pending events cleared.`, "warning");
      notify(`Driver D${id} unloaded.`, "success");
      removeForm.reset();
    } else {
      const code = state.exports.get_last_error();
      notify(cErrorToText(code), "error");
    }

    refreshDashboard();
  });

  const ioForm = document.getElementById("io-form");
  ioForm.addEventListener("submit", (event) => {
    event.preventDefault();

    const deviceId = parseIntOr(document.getElementById("io-device-id").value, -1);
    const operation = parseIntOr(document.getElementById("io-operation").value, -1);
    const bytes = parseIntOr(document.getElementById("io-bytes").value, -1);
    const priority = parseIntOr(document.getElementById("io-priority").value, -1);

    const seq = state.exports.submit_io_request(deviceId, operation, bytes, priority);

    if (seq > 0) {
      addLog(
        `REQ #${seq} queued -> D${deviceId} ${OP_NAMES[operation] || "OP"} ${bytes}B (priority ${priority}).`,
        "info"
      );
      notify(`Request #${seq} queued.`, "success");
      ioForm.reset();
      document.getElementById("io-operation").value = "1";
      document.getElementById("io-bytes").value = "1024";
      document.getElementById("io-priority").value = "5";
    } else {
      const code = state.exports.get_last_error();
      notify(cErrorToText(code), "error");
    }

    refreshDashboard();
  });

  const clockForm = document.getElementById("clock-form");
  clockForm.addEventListener("submit", (event) => {
    event.preventDefault();

    const ticks = parseIntOr(document.getElementById("clock-ticks").value, 1);
    const updated = state.exports.advance_clock(Math.max(1, ticks));

    addLog(`Clock advanced by ${Math.max(1, ticks)} tick(s). Current clock: ${updated}.`, "info");
    refreshDashboard();
  });

  document.getElementById("handle-one-btn").addEventListener("click", () => {
    handleInterruptOnce(false);
  });

  document.getElementById("handle-ready-btn").addEventListener("click", () => {
    let handled = 0;
    while (state.exports.get_ready_interrupts() > 0) {
      const ok = handleInterruptOnce(true);
      if (!ok) {
        break;
      }
      handled += 1;
      if (handled > 200) {
        break;
      }
    }

    if (handled === 0) {
      notify("No ready interrupts to drain.", "info");
    } else {
      notify(`Handled ${handled} ready interrupt(s).`, "success");
    }

    refreshDashboard();
  });

  document.getElementById("burst-btn").addEventListener("click", () => {
    injectIoBurst();
  });

  document.getElementById("verify-flow-btn").addEventListener("click", () => {
    runFunctionalCheck();
  });

  const autoRunToggle = document.getElementById("auto-run-toggle");
  autoRunToggle.addEventListener("change", () => {
    if (state.autoTimer) {
      clearInterval(state.autoTimer);
      state.autoTimer = null;
    }

    if (!autoRunToggle.checked) {
      addLog("Auto-run loop paused.", "warning");
      return;
    }

    addLog("Auto-run loop enabled.", "info");
    state.autoTimer = window.setInterval(() => {
      state.exports.advance_clock(1);
      if (state.exports.get_ready_interrupts() > 0) {
        handleInterruptOnce(true);
      } else {
        refreshDashboard();
      }
    }, 850);
  });

  window.addEventListener("beforeunload", () => {
    if (state.autoTimer) {
      clearInterval(state.autoTimer);
    }
  });
}

async function loadWasmExports() {
  const wasmUrl = new URL("./wasm/io_emulator.wasm", window.location.href);
  const response = await fetch(wasmUrl);

  if (!response.ok) {
    throw new Error(`Failed to fetch WASM module (${response.status}).`);
  }

  const bytes = await response.arrayBuffer();
  const wasm = await WebAssembly.instantiate(bytes, {});
  return wasm.instance.exports;
}

function seedDefaultDrivers() {
  if (getRegisteredDeviceIds().length > 0) {
    return;
  }

  const defaults = [
    { id: 101, kind: 1, latency: 4 },
    { id: 202, kind: 4, latency: 3 },
    { id: 303, kind: 5, latency: 6 }
  ];

  defaults.forEach((device) => {
    const result = state.exports.register_device(device.id, device.kind, device.latency);
    if (result === 0) {
      addLog(
        `Boot driver D${device.id} online (${DEVICE_NAMES[device.kind]} @ ${device.latency} ticks).`,
        "info"
      );
    }
  });
}

function seedDemoWorkload() {
  const ids = getRegisteredDeviceIds().sort((a, b) => a - b);
  if (ids.length === 0) {
    return;
  }

  const second = ids[Math.min(1, ids.length - 1)];
  const third = ids[Math.min(2, ids.length - 1)];

  const sampleRequests = [
    { deviceId: ids[0], operation: 1, bytes: 2048, priority: 6 },
    { deviceId: second, operation: 2, bytes: 1024, priority: 4 },
    { deviceId: third, operation: 5, bytes: 512, priority: 7 }
  ];

  let accepted = 0;
  sampleRequests.forEach((request) => {
    const sequence = state.exports.submit_io_request(
      request.deviceId,
      request.operation,
      request.bytes,
      request.priority
    );

    if (sequence > 0) {
      accepted += 1;
      addLog(
        `Seed REQ #${sequence} -> D${request.deviceId} ${OP_NAMES[request.operation]} ${request.bytes}B (prio ${request.priority}).`,
        "info"
      );
    }
  });

  if (accepted > 0) {
    state.exports.advance_clock(3);
    addLog(`Seed data loaded: ${accepted} startup request(s) queued.`, "success");
  }
}

async function init() {
  const user = resolveAuthenticatedUser();
  if (!user) {
    return;
  }

  sessionUser.textContent = `${user.name} | ${user.email}`;

  try {
    state.exports = await loadWasmExports();
  } catch (error) {
    notify(
      "WASM kernel failed to load. Serve this project over HTTP and run npm run build first.",
      "error"
    );
    addLog(`Kernel load failure: ${error.message}`, "error");
    return;
  }

  state.exports.os_init(Date.now() & 0x7fffffff);
  seedDefaultDrivers();
  seedDemoWorkload();
  bindActions();
  refreshDashboard();

  addLog("Kernel initialized. Simulation ready.", "success");
  notify("KernelPulse dashboard is online.", "success");
}

init();
