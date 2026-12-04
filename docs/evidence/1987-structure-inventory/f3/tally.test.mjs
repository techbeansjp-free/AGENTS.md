import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from './tally.mjs';

const c = (command) => classify('Bash', { command });

test('二重引用符の中のコマンド置換も分類に入る', () => {
  assert.equal(c('echo "$(git push origin x)"'), 'push');
  assert.equal(c('echo "`gh pr merge 1`"'), 'merge-release');
  assert.equal(c('echo "a $(echo $(git push))"'), 'push');
});
test('単一引用符の中は実行されないので数えない', () => {
  assert.equal(c("echo '$(git push)'"), 'local-read');
});
test('引用符の外の置換も数える', () => {
  assert.equal(c('echo $(gh pr create)'), 'pr-write');
});
test('引用符の中の区切り文字では分けない', () => {
  assert.equal(c('grep "a; git push" f'), 'local-read');
});
test('単独の & で分ける', () => {
  assert.equal(c('sleep 1 & git push'), 'push');
});
test('2>&1・&> のリダイレクトの & では分けない', () => {
  assert.equal(c('git status 2>&1'), 'local-read');
  assert.equal(c('echo x &> f'), 'file-edit');
  assert.equal(c('git log >&2'), 'local-read');
});
test('従来の分類は変わらない', () => {
  assert.equal(c('gh pr view 1 && git push'), 'push');
  assert.equal(c('ls | wc -l'), 'local-read');
  assert.equal(c('foo --bar'), 'other-exec');
  assert.equal(classify('Write', {}), 'file-edit');
});
test('算術展開・$(< file)・置換内のheredocはcommandやfile書込みに数えない', () => {
  assert.equal(c('echo $((n+1))'), 'local-read');
  assert.equal(c('echo $(< f)'), 'local-read');
  assert.equal(c("git commit -m \"$(cat <<'EOF'\nmsg\nEOF\n)\""), 'git-local');
});
test('エスケープした$(は実行されない・閉じていない置換でも止まる', () => {
  assert.equal(c('echo "\\$(git push)"'), 'local-read');
  assert.equal(c('echo "$(git push'), 'push');
});
