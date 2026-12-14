#!/bin/sh
# テストの道具を入れ、pre-commit と pre-push のフックをつなぐ。
# 手元の clone に .git/hooks-local/pre-push（公開しない pre-push）があれば、core.hooksPath を
# .git/hooks-local の絶対パスにする。どのブランチを checkout しても、worktree からでも、その pre-push が効く。
# そのとき .git/hooks-local/pre-commit がなければ、.githooks/pre-commit を呼ぶだけのものを書く（あれば触らない）。
# なければ、これまでどおり .githooks にする（.githooks/pre-push は、あとから置いた .git/hooks-local/pre-push を呼ぶ）。
# clone の置き場を動かしたら、もう一度これを回す（絶対パスが古くなり、フックが動かなくなるため）。
# iCloud に node_modules を同期させないため、npm は iCloud の外の一時ディレクトリで動かし、
# できたものを node_modules.nosync（.nosync で終わる名前は iCloud が同期しない）に移して、node_modules をそこへのリンクにする。
set -e
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
cp package.json package-lock.json "$tmp/"
(cd "$tmp" && npm ci --no-audit --no-fund)
rm -rf node_modules node_modules.nosync
mv "$tmp/node_modules" node_modules.nosync
rm -rf "$tmp"
ln -s node_modules.nosync node_modules
npx playwright install chromium
common=$(git rev-parse --path-format=absolute --git-common-dir)
if [ -x "$common/hooks-local/pre-push" ]; then
  if [ ! -e "$common/hooks-local/pre-commit" ] && [ ! -L "$common/hooks-local/pre-commit" ]; then
    cat > "$common/hooks-local/pre-commit" <<'EOF'
#!/bin/sh
# scripts/setup.sh が書いた。リポジトリの pre-commit（.githooks/pre-commit）を呼ぶ。
# checkout しているブランチに .githooks/pre-commit がなければ何もしない。
hook="$(git rev-parse --show-toplevel)/.githooks/pre-commit"
[ -x "$hook" ] || exit 0
exec "$hook" "$@"
EOF
    chmod +x "$common/hooks-local/pre-commit"
    echo "setup: $common/hooks-local/pre-commit を書いた"
  fi
  git config core.hooksPath "$common/hooks-local"
else
  git config core.hooksPath .githooks
fi
echo "setup: core.hooksPath = $(git config core.hooksPath)"
