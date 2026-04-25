const USERS_KEY = "osmini_users_v1";
const SESSION_KEY = "osmini_session_v1";
const SEED_USERS = [
  {
    name: "Demo Admin",
    email: "demo@kernelpulse.dev",
    password: "Demo@123"
  },
  {
    name: "Lab Tester",
    email: "tester@kernelpulse.dev",
    password: "Test@123"
  }
];

const signupTab = document.getElementById("tab-signup");
const loginTab = document.getElementById("tab-login");
const signupForm = document.getElementById("signup-form");
const loginForm = document.getElementById("login-form");
const authMessage = document.getElementById("auth-message");

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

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

function writeUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function setAuthMessage(message, type = "info") {
  authMessage.textContent = message;
  authMessage.className = "inline-message";
  if (type) {
    authMessage.classList.add(type);
  }
}

function showSignup() {
  signupTab.classList.add("active");
  signupTab.setAttribute("aria-selected", "true");
  loginTab.classList.remove("active");
  loginTab.setAttribute("aria-selected", "false");

  signupForm.hidden = false;
  loginForm.hidden = true;
  setAuthMessage(
    "Create an account, or switch to Login and use seed credentials for instant access."
  );
}

function showLogin() {
  loginTab.classList.add("active");
  loginTab.setAttribute("aria-selected", "true");
  signupTab.classList.remove("active");
  signupTab.setAttribute("aria-selected", "false");

  loginForm.hidden = false;
  signupForm.hidden = true;
  setAuthMessage("Welcome back. Use your account or seeded credentials to continue.");
}

async function ensureSeedUsers() {
  const users = readUsers();
  let changed = false;

  for (const seedUser of SEED_USERS) {
    const normalizedEmail = normalizeEmail(seedUser.email);
    const exists = users.some((user) => user.email === normalizedEmail);

    if (exists) {
      continue;
    }

    const passwordHash = await hashPassword(seedUser.password);
    users.push({
      name: seedUser.name,
      email: normalizedEmail,
      passwordHash,
      createdAt: Date.now(),
      seeded: true
    });
    changed = true;
  }

  if (changed) {
    writeUsers(users);
  }

  return changed;
}

async function hashPassword(password) {
  if (window.crypto && window.crypto.subtle) {
    const bytes = new TextEncoder().encode(password);
    const digest = await window.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  // Fallback for very old browsers.
  return btoa(password);
}

function saveSession(email) {
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      email,
      loginAt: Date.now()
    })
  );
}

function getSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function validateExistingSession() {
  const session = getSession();
  if (!session || !session.email) {
    return false;
  }

  const users = readUsers();
  return users.some((user) => user.email === session.email);
}

function redirectToDashboard() {
  window.location.href = "./app.html";
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

signupTab.addEventListener("click", showSignup);
loginTab.addEventListener("click", showLogin);

signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const nameInput = document.getElementById("signup-name");
  const emailInput = document.getElementById("signup-email");
  const passwordInput = document.getElementById("signup-password");
  const confirmInput = document.getElementById("signup-confirm");

  const name = String(nameInput.value || "").trim();
  const email = normalizeEmail(emailInput.value);
  const password = String(passwordInput.value || "");
  const confirmPassword = String(confirmInput.value || "");

  if (name.length < 2) {
    setAuthMessage("Name should contain at least 2 characters.", "error");
    return;
  }

  if (!isValidEmail(email)) {
    setAuthMessage("Please enter a valid email address.", "error");
    return;
  }

  if (password.length < 6) {
    setAuthMessage("Password must be at least 6 characters long.", "error");
    return;
  }

  if (password !== confirmPassword) {
    setAuthMessage("Password and confirmation do not match.", "error");
    return;
  }

  const users = readUsers();
  if (users.some((user) => user.email === email)) {
    setAuthMessage("An account with this email already exists.", "error");
    return;
  }

  const passwordHash = await hashPassword(password);
  users.push({
    name,
    email,
    passwordHash,
    createdAt: Date.now()
  });
  writeUsers(users);
  saveSession(email);

  setAuthMessage("Signup successful. Opening your dashboard...", "success");
  signupForm.reset();

  window.setTimeout(redirectToDashboard, 550);
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const emailInput = document.getElementById("login-email");
  const passwordInput = document.getElementById("login-password");

  const email = normalizeEmail(emailInput.value);
  const password = String(passwordInput.value || "");

  if (!isValidEmail(email)) {
    setAuthMessage("Please enter a valid email address.", "error");
    return;
  }

  const users = readUsers();
  const matchedUser = users.find((user) => user.email === email);
  if (!matchedUser) {
    setAuthMessage("No user found for this email.", "error");
    return;
  }

  const passwordHash = await hashPassword(password);
  if (matchedUser.passwordHash !== passwordHash) {
    setAuthMessage("Incorrect password. Please try again.", "error");
    return;
  }

  saveSession(email);
  setAuthMessage("Login successful. Redirecting to dashboard...", "success");
  loginForm.reset();

  window.setTimeout(redirectToDashboard, 450);
});

async function bootAuthPage() {
  await ensureSeedUsers();

  if (validateExistingSession()) {
    redirectToDashboard();
    return;
  }

  showSignup();
}

bootAuthPage();
