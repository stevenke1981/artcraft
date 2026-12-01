import { setTimeout as delay } from "node:timers/promises";

const port = Number(process.argv[2]);
const baseline = process.argv[3] === "artcraft-v0.42.1";
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("Pass the loopback WebView2 debugging port.");
}

async function poll(read, description, timeout = 15_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const current = await read();
    if (current) return current;
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

let previousTargets;
const target = await poll(async () => {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(1500),
    });
    const targets = await response.json();
    const description = JSON.stringify(targets.map(({ type, url }) => [type, url.split(/[?#]/, 1)[0]]));
    if (description !== previousTargets) {
      previousTargets = description;
      console.log(`Local CDP targets: ${description}`);
    }
    return targets.find(({ type, url }) =>
      type === "page" && /^(https?:\/\/tauri\.localhost|tauri:\/\/localhost)\//.test(url)
    );
  } catch {
    return null;
  }
}, "the packaged Tauri main WebView", 60_000);
console.log(`Packaged WebView URL: ${target.url.split(/[?#]/, 1)[0]}`);

const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", () => reject(new Error("Could not attach to WebView2")), { once: true });
});

let sequence = 0;
function cdp(method, params) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.removeEventListener("message", onMessage);
      reject(new Error(`WebView2 command timed out: ${method}`));
    }, 5_000);
    function onMessage(event) {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    }
    socket.addEventListener("message", onMessage);
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(fn, ...args) {
  const response = await cdp("Runtime.evaluate", {
    expression: `(${fn})(...${JSON.stringify(args)})`,
    returnByValue: true,
  });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
  return response.result.value;
}

async function click(label) {
  const point = await poll(() => evaluate((label) => {
    const button = [...document.querySelectorAll("button")].find((node) =>
      !node.disabled && (node.getAttribute("aria-label") === label || node.textContent.trim() === label)
    );
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    return button.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
  }, label), `a visible, unblocked ${label} button`);
  await cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
  await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
}

try {
  await poll(() => evaluate(() =>
    document.readyState === "complete" &&
    !!document.querySelector("button[aria-label='Settings']")
  ), "the workspace Settings button");
  if (baseline) {
    await poll(() => evaluate(() => {
      const heading = [...document.querySelectorAll("h1")].find(el =>
        el.textContent.trim() === "Create your account" && el.getClientRects().length);
      const button = document.querySelector("button[aria-label='Settings']");
      if (!heading || !button) return false;
      const rect = button.getBoundingClientRect();
      return !button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    }), "the 0.42.1 startup sign-up gate blocking Settings");
    console.log("Reproduced old startup gate on Windows with actual WebView2 and native guest session.");
    socket.close();
    process.exit(0);
  }
  // Observe a settled startup so a delayed authentication overlay cannot pass a single early sample.
  for (let sample = 0; sample < 32; sample++) {
    const open = await evaluate(() =>
      [...document.querySelectorAll('[role="dialog"]')].some((dialog) => {
        const text = (dialog.getAttribute("aria-label") ?? "") + " " + dialog.textContent;
        return !!dialog.getClientRects().length &&
          /ArtCraft account|Create an account|Sign in|Log in|Register/i.test(text);
      })
    );
    if (open) throw new Error("Startup opened the ArtCraft account overlay.");
    await delay(250);
  }
  await click("Settings");
  await click("OpenAI API");
  await poll(() => evaluate(() => {
    const label = [...document.querySelectorAll("label")].find((node) =>
      node.textContent.trim() === "OpenAI API key"
    );
    return label?.control?.type === "password" &&
      !label.control.disabled &&
      document.body.innerText.includes("No API key saved.");
  }), "the usable OpenAI API pane and fresh native credential status");
  console.log("Passed: no startup account overlay, Settings and OpenAI API accepted pointer input, and native key status reported no key.");
} finally {
  socket.close();
}
