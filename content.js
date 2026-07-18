(() => {
  // 再注入時の二重リスナー登録を防ぐ
  if (window.__prLinkCopierLoaded) return;
  window.__prLinkCopierLoaded = true;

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

  const getDiffStatsFromDom = () => {
    // Files changed タブにのみ存在する旧UIの diffstat
    const add = document.querySelector("#diffstat .color-fg-success")?.textContent;
    const del = document.querySelector("#diffstat .color-fg-danger")?.textContent;
    if (add && del) {
      return {
        additions: parseInt(add.replace(/[+,]/g, ""), 10),
        deletions: parseInt(del.replace(/[−\-,]/g, ""), 10),
      };
    }
    return null;
  };

  // fetchはCSPを受けないbackgroundに委譲し、Cookie付きでprivateリポジトリにも対応する
  const getDiffStatsFromDiffFile = async ({ owner, repo, number }) => {
    const url = `https://github.com/${owner}/${repo}/pull/${number}.diff`;
    const { text, error } = await chrome.runtime.sendMessage({ type: "fetch-diff", url });
    if (error) throw new Error(`diff取得失敗: ${error}`);
    if (!text) return null;
    let additions = 0;
    let deletions = 0;
    for (const line of text.split("\n")) {
      if (line.startsWith("+") && !line.startsWith("+++")) additions++;
      else if (line.startsWith("-") && !line.startsWith("---")) deletions++;
    }
    return { additions, deletions };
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
      const stats = getDiffStatsFromDom() ?? (await getDiffStatsFromDiffFile(pr));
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
})();
