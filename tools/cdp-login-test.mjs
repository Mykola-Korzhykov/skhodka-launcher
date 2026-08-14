const wsUrl = process.argv[2];
const ws = new WebSocket(wsUrl);
const script = `(async () => {
  const setVal = (el, value) => {
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    desc.set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const inputs = [...document.querySelectorAll("input")].filter(i => i.type !== "checkbox");
  setVal(inputs[0], "testplayer");
  setVal(inputs[1], "testpass123");
  document.querySelector("button.primary").click();
  await new Promise(r => setTimeout(r, 3000));
  return {
    hasLoginShell: !!document.querySelector(".login-shell"),
    hasAppShell: !!document.querySelector(".app-shell"),
    error: document.querySelector(".error")?.textContent ?? null,
    nickname: document.querySelector(".profile b")?.textContent ?? null
  };
})()`;

ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id === 2 && msg.result) {
    console.log(JSON.stringify(msg.result.result.value ?? msg.result.result, null, 2));
    ws.close();
    process.exit(0);
  }
  if (msg.error) {
    console.error(msg.error);
    process.exit(1);
  }
});

ws.addEventListener("open", () => {
  ws.send(JSON.stringify({ id: 1, method: "Runtime.enable" }));
  ws.send(JSON.stringify({ id: 2, method: "Runtime.evaluate", params: { expression: script, awaitPromise: true, returnByValue: true } }));
});

ws.addEventListener("error", (e) => { console.error(e.message ?? e); process.exit(1); });
setTimeout(() => { console.error("timeout"); process.exit(1); }, 20000);
