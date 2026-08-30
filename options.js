const $ = (id) => document.getElementById(id);

const render = async () => {
  const { configUrl } = await chrome.storage.sync.get("configUrl");
  const { ignorePatterns, configLoadedAt, configError } = await chrome.storage.local.get([
    "ignorePatterns",
    "configLoadedAt",
    "configError",
  ]);
  $("url").value = configUrl ?? "";
  $("current").textContent =
    (configError ? `エラー: ${configError}\n` : "") +
    (configLoadedAt ? `最終読み込み: ${new Date(configLoadedAt).toLocaleString()}\n` : "") +
    `現在のパターン:\n${(ignorePatterns ?? []).map((p) => `  ${p}`).join("\n") || "  (デフォルト)"}`;
};

$("save").addEventListener("click", async () => {
  const configUrl = $("url").value.trim();
  // fetch には対象オリジンの権限が必要。ユーザー操作中でないと request できないためここで行う
  if (configUrl) {
    const origin = configUrl.startsWith("file:") ? "file:///*" : new URL(configUrl).origin + "/*";
    const granted = await chrome.permissions.request({ origins: [origin] });
    if (!granted) {
      $("status").textContent = "権限が許可されませんでした";
      return;
    }
  }
  await chrome.storage.sync.set({ configUrl });
  const res = await chrome.runtime.sendMessage({ type: "reload-config" });
  $("status").textContent = res.error ? `失敗: ${res.error}` : "読み込みました";
  render();
});

render();
