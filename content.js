(() => {
  // 再注入時の二重リスナー登録を防ぐ
  if (window.__prLensLoaded) return;
  window.__prLensLoaded = true;
  console.debug("[pr-lens] loaded");

  const parsePrUrl = () => {
    const m = location.pathname.match(/^\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
    if (!m) return null;
    return { owner: m[1], repo: m[2], number: m[3] };
  };

  const getTitle = () => {
    const el =
      document.querySelector("bdi.js-issue-title") ||
      document.querySelector('[data-testid="issue-title"]') ||
      document.querySelector(".gh-header-title .js-issue-title");
    if (el) return el.textContent.trim();
    // DOMセレクタが新UIで外れた場合、"<title> by <user> · Pull Request #N · o/r" 形式の document.title から復元する
    const m = document.title.match(/^(.*?)(?:\s+by\s+\S+)?\s+·\s+Pull Request #\d+/);
    return m?.[1].trim() ?? null;
  };

  // fetchはCSPを受けないbackgroundに委譲し、Cookie付きでprivateリポジトリにも対応する
  const getDiffStatsFromDiffFile = async ({ owner, repo, number }, isIgnored) => {
    const url = `https://github.com/${owner}/${repo}/pull/${number}.diff`;
    const { text, error } = await chrome.runtime.sendMessage({ type: "fetch-diff", url });
    if (error) throw new Error(`diff取得失敗: ${error}`);
    if (!text) return null;
    const stats = { additions: 0, deletions: 0, ignoredAdditions: 0, ignoredDeletions: 0 };
    let skip = false;
    let inHunk = false;
    for (const line of text.split("\n")) {
      // "diff --git a/x b/x" を境界とし、新パス (b/) が除外対象ならそのファイル分は ignored 側に積む
      const header = line.match(/^diff --git a\/.* b\/(.+)$/);
      if (header) {
        skip = isIgnored(header[1]);
        inHunk = false;
        continue;
      }
      // "---"/"+++" はファイルヘッダに限らず、削除・追加された "--"/"++" 始まりの本文行 (Markdown の水平線等) でもあるため、hunk 内かで判定する
      if (line.startsWith("@@")) inHunk = true;
      if (!inHunk) continue;
      if (line.startsWith("+")) stats[skip ? "ignoredAdditions" : "additions"]++;
      else if (line.startsWith("-")) stats[skip ? "ignoredDeletions" : "deletions"]++;
    }
    return stats;
  };

  const formatCopyText = ({ additions, deletions, title, url }) => {
    return `[+${additions} -${deletions}] [${title}](${url})`;
  };

  // navigator.clipboardはArcやfocus状態で失敗するため、execCommandへフォールバックする
  const writeClipboard = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;opacity:0;";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      if (!ok) throw new Error("クリップボードへの書き込みに失敗");
    }
  };

  const showToast = (message) => {
    const toast = document.createElement("div");
    toast.textContent = message;
    toast.style.cssText =
      "position:fixed;bottom:24px;right:24px;z-index:99999;padding:8px 16px;" +
      "background:#1f2328;color:#fff;border-radius:6px;font-size:13px;opacity:0.95;";
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2000);
  };

  const copyPrLink = async () => {
    try {
      const pr = parsePrUrl();
      if (!pr) return;
      const title = getTitle();
      if (!title) {
        showToast("PRタイトルを取得できませんでした");
        return;
      }
      const isIgnored = makeIgnoreMatcher(await loadIgnorePatterns());
      const stats = await getDiffStatsFromDiffFile(pr, isIgnored);
      if (!stats) {
        showToast("diffstat を取得できませんでした");
        return;
      }
      const url = `https://github.com/${pr.owner}/${pr.repo}/pull/${pr.number}`;
      const text = formatCopyText({ ...stats, title, url });
      await writeClipboard(text);
      showToast(`コピーしました [+${stats.additions} -${stats.deletions}]`);
    } catch (e) {
      showToast(`コピーに失敗しました: ${e.message}`);
    }
  };

  // Arc は chrome.commands を拡張へ届けないため、keydown を直接捕捉する
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.metaKey && e.shiftKey && !e.altKey && !e.ctrlKey && e.code === "KeyL") {
        e.preventDefault();
        e.stopPropagation();
        copyPrLink();
      }
    },
    true
  );

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type !== "copy-pr-link") return;
    copyPrLink();
  });

  // ページ上の diffstat (+X / −Y) を除外後の値に書き換え、ホバーで元の値と除外分を示す
  let cachedStats = null;
  const getCachedStats = async (isIgnored) => {
    const pr = parsePrUrl();
    if (!pr) return null;
    const key = `${pr.owner}/${pr.repo}/${pr.number}`;
    if (cachedStats?.key !== key) cachedStats = { key, promise: getDiffStatsFromDiffFile(pr, isIgnored) };
    return cachedStats.promise;
  };
  const invalidateStats = () => (cachedStats = null);

  // ホバー表示は React の再描画で title が消える・表示遅延があるため、自前のツールチップで出す
  const tooltip = document.createElement("div");
  tooltip.style.cssText =
    "position:fixed;z-index:99999;padding:6px 10px;background:#1f2328;color:#fff;border-radius:6px;" +
    "font-size:12px;line-height:1.5;white-space:pre;pointer-events:none;display:none;";
  const attachTooltip = (el, text) => {
    if (el.dataset.prLensTooltip) return;
    el.dataset.prLensTooltip = "1";
    el.style.cursor = "help";
    el.addEventListener("mouseenter", () => {
      if (!tooltip.isConnected) document.body.appendChild(tooltip);
      tooltip.textContent = el.dataset.prLensTitle ?? text;
      const r = el.getBoundingClientRect();
      tooltip.style.display = "block";
      tooltip.style.left = `${Math.min(r.left, window.innerWidth - tooltip.offsetWidth - 8)}px`;
      tooltip.style.top = `${r.bottom + 6}px`;
    });
    el.addEventListener("mouseleave", () => (tooltip.style.display = "none"));
  };

  const patchDiffStatDisplay = (stats) => {
    if (!stats || (stats.ignoredAdditions === 0 && stats.ignoredDeletions === 0)) return;
    const total = {
      additions: stats.additions + stats.ignoredAdditions,
      deletions: stats.deletions + stats.ignoredDeletions,
    };
    const title =
      `元: +${total.additions} −${total.deletions}\n` +
      `除外: +${stats.ignoredAdditions} −${stats.ignoredDeletions}\n` +
      `表示: +${stats.additions} −${stats.deletions}`;
    // 旧UI (#diffstat) と新UI (React ヘッダ) でセレクタが異なり、新UIは "+" と数値が別テキストノードになるため、
    // 末端要素の textContent 全体で合計値と一致する "+N" / "−N" を探す
    const fmt = (n) => n.toLocaleString("en-US");
    const targets = [
      [new RegExp(`^\\+\\s*${fmt(total.additions)}$`), `+${fmt(stats.additions)}`],
      [new RegExp(`^[−\\-]\\s*${fmt(total.deletions)}$`), `−${fmt(stats.deletions)}`],
    ];
    let patched = 0;
    const matched = [];
    for (const el of document.querySelectorAll("span, strong, div, a")) {
      if (el.children.length > 0 || el.closest("script, style")) continue;
      // React が元の値に描き直した場合も再適用する
      if (el.dataset.prLensReplacement) {
        if (el.textContent !== el.dataset.prLensReplacement) el.textContent = el.dataset.prLensReplacement;
        continue;
      }
      const text = el.textContent.replace(/\u00a0/g, " ").trim();
      for (const [re, replacement] of targets) {
        if (!re.test(text)) continue;
        el.dataset.prLensReplacement = replacement;
        el.dataset.prLensTitle = title;
        el.textContent = replacement;
        matched.push(el);
        patched++;
      }
    }
    // "+N" と "−N" は別要素なので、両方を含む最も近い共通祖先 1 つにホバーを付けてズレを防ぐ
    if (matched.length) {
      let anchor = matched[0].parentElement;
      while (anchor && !matched.every((el) => anchor.contains(el))) anchor = anchor.parentElement;
      attachTooltip(anchor ?? matched[0], title);
    }
    if (patched) console.debug("[pr-lens] diffstat", { total, stats, patched });
  };

  // Files changed で除外対象ファイルの Viewed を自動で入れる。手動解除を上書きしないよう一度処理したパスは記録する
  const autoViewed = new Set();
  const lastClickedAt = new Map();
  const markIgnoredFilesViewed = (isIgnored) => {
    // 旧UI は /files、新UI (React) は /changes
    if (!/\/pull\/\d+\/(files|changes)/.test(location.pathname)) return;
    // 旧UI: .file-header[data-path] + input.js-reviewed-checkbox
    for (const header of document.querySelectorAll(".file-header[data-path]")) {
      const path = header.dataset.path;
      const checkbox = header.querySelector(".js-reviewed-checkbox");
      if (!checkbox || autoViewed.has(path) || !isIgnored(path)) continue;
      autoViewed.add(path);
      if (!checkbox.checked) checkbox.click();
    }
    // 新UI: Viewed ボタン (aria-pressed) からヘッダを辿り、code 要素のパスを読む
    // (button[data-file-path] は一部エントリにしか無い。パス前後の U+200E/U+200F は除去し、rename は "→" 右側を採用)
    const toggles = document.querySelectorAll('[class*="diff-file-header"] button[aria-pressed]');
    for (const toggle of toggles) {
      if (!/viewed/i.test(toggle.getAttribute("aria-label") ?? "")) continue;
      const header = toggle.closest('[class*="diff-file-header"]');
      const raw = header?.querySelector("code")?.textContent.replace(/[\u200e\u200f]/g, "").trim();
      if (!raw) continue;
      const path = raw.split("→").pop().trim();
      if (autoViewed.has(path) || !isIgnored(path)) continue;
      // hydration 前のクリックは無視されるため、押下を確認できてから処理済みにする
      if (toggle.getAttribute("aria-pressed") === "true") autoViewed.add(path);
      else if (Date.now() - (lastClickedAt.get(path) ?? 0) > 1000) {
        lastClickedAt.set(path, Date.now());
        toggle.click();
      }
    }
  };

  loadIgnorePatterns().then((patterns) => {
    let isIgnored = makeIgnoreMatcher(patterns);
    chrome.storage.onChanged.addListener((changes) => {
      if (!changes.ignorePatterns) return;
      loadIgnorePatterns().then((p) => {
        isIgnored = makeIgnoreMatcher(p);
        invalidateStats();
      });
    });
    const refresh = () => {
      markIgnoredFilesViewed(isIgnored);
      if (parsePrUrl())
        getCachedStats(isIgnored)
          .then(patchDiffStatDisplay)
          .catch((e) => console.warn("[pr-lens] diffstat取得失敗", e));
    };
    refresh();
    // ファイル一覧は遅延描画・SPA遷移で増減するため監視する
    let scheduled = false;
    new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        refresh();
      });
    }).observe(document.body, { childList: true, subtree: true });
  });
})();
