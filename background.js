// GitHubページのCSPを受けるcontent scriptの代わりに、host_permissions権限でCookie付き取得する
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== "fetch-diff") return;
  fetch(msg.url, { credentials: "include" })
    .then((res) => (res.ok ? res.text() : null))
    .then((text) => sendResponse({ text }))
    .catch((e) => sendResponse({ error: e.message }));
  return true;
});

chrome.commands.onCommand.addListener(async (command) => {
  console.log("[pr-link-copier] command:", command);
  if (command !== "copy-pr-link") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  console.log("[pr-link-copier] tab:", tab?.id, tab?.url);
  if (!tab?.id || !/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(tab.url ?? "")) {
    console.warn("[pr-link-copier] PRページではないため中断");
    return;
  }
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "copy-pr-link" });
  } catch (e) {
    // SPA遷移直後などcontent script不在の場合は注入してから再送する
    console.log("[pr-link-copier] sendMessage失敗、注入して再試行:", e.message);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
    await chrome.tabs.sendMessage(tab.id, { type: "copy-pr-link" });
  }
});
