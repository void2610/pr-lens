// content.js と options.js で共有する除外パターンの読み込みと照合
const IGNORE_DEFAULT_PATTERNS = ["docs/", "test/", "tests/"];

// background が設定ファイルから取り込んだ値 (storage.local) を使い、未設定ならデフォルト
const loadIgnorePatterns = () =>
  new Promise((resolve) =>
    chrome.storage.local.get("ignorePatterns", (v) => resolve(v?.ignorePatterns ?? IGNORE_DEFAULT_PATTERNS))
  );

// glob → 正規表現 (gitignore 準拠)。末尾以外に "/" を含まないパターンは任意階層に一致、"**/" は任意階層、"*" はセグメント内
const ignorePatternToRegex = (pattern) => {
  const anchored = pattern.replace(/\/$/, "").includes("/");
  let src = anchored ? "" : "(?:.*/)?";
  if (pattern.startsWith("/")) pattern = pattern.slice(1);
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "*" && pattern[i + 1] === "*" && pattern[i + 2] === "/") {
      src += "(?:.*/)?";
      i += 2;
    } else if (c === "*") src += "[^/]*";
    else src += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${src}`);
};

const makeIgnoreMatcher = (patterns) => {
  const regexes = patterns.map(ignorePatternToRegex);
  return (path) => regexes.some((re) => re.test(path));
};
