// GitHubページのCSPを受けるcontent scriptの代わりに、host_permissions権限でCookie付き取得する
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "fetch-diff") {
    fetch(msg.url, { credentials: "include" })
      .then((res) => (res.ok ? res.text() : null))
      .then((text) => sendResponse({ text }))
      .catch((e) => sendResponse({ error: e.message }));
    return true;
  }
  if (msg.type === "reload-config") {
    reloadConfig().then(sendResponse);
    return true;
  }
});

// Surfingkeys と同様に、dotfiles 等に置いた設定ファイル (file:// / https://) を URL 指定で取り込む
const reloadConfig = async () => {
  const { configUrl } = await chrome.storage.sync.get("configUrl");
  if (!configUrl) return { error: "設定ファイルURLが未設定" };
  try {
    const res = await fetch(configUrl, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!Array.isArray(json.ignorePatterns)) throw new Error("ignorePatterns が配列ではない");
    const ignorePatterns = json.ignorePatterns.map(String);
    await chrome.storage.local.set({ ignorePatterns, configLoadedAt: Date.now(), configError: null });
    return { ignorePatterns };
  } catch (e) {
    // file:// は「ファイルのURLへのアクセスを許可する」が無いと失敗する
    await chrome.storage.local.set({ configError: e.message });
    return { error: e.message };
  }
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("reload-config", { periodInMinutes: 5 });
  reloadConfig();
});
chrome.runtime.onStartup.addListener(reloadConfig);
chrome.alarms.onAlarm.addListener((a) => a.name === "reload-config" && reloadConfig());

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
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["ignore.js", "content.js"] });
    await chrome.tabs.sendMessage(tab.id, { type: "copy-pr-link" });
  }
});
