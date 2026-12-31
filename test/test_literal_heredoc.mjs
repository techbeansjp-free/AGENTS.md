/**
 * #2817: a here-document whose delimiter is quoted (<<'EOF') goes to its command as written, so its body sets no
 * variable: the values that the rest of the text fixes (S=/abs; … > $S/a.md) are read as with no here-document there
 * (src/literal-vars.mjs, blankQuotedHeredocs). A here-document whose delimiter is not quoted is expanded and keeps the
 * text unread, as before; a << inside quotes is no here-document.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {literalVariants,blankQuotedHeredocs} from '../src/literal-vars.mjs';
import {lex} from '../src/bash-writes.mjs';
import {commands} from '../src/external-change-guard.mjs';
import {toolDecision} from '../src/edit-context.mjs';
import {mergeCalls} from '../src/merge-guard.mjs';
import {passedEvidence} from './helpers/merge-evidence.mjs';

const H='0123456789abcdef0123456789abcdef01234567';
const EVIDENCE=passedEvidence([[12,H]]);
const tool=c=>toolDecision({session_id:'t2817',cwd:'/r/repo',tool_name:'Bash',tool_input:{command:c}},{env:{HOME:'/home/user'},platform:'linux',evidenceDir:EVIDENCE})?.decision??'pass';
// the words of every variant of every command (the values put in)
const words=(code,o={chain:true,targets:true})=>{const v=literalVariants(code,o),n=commands(lex(code)).length,out=[];for(let i=0;i<n;i++)for(const c of v.variantsOf(i))out.push([...(c.words??[]).map(w=>w.v),...(c.redirs??[]).map(r=>r.target?.v??'')].join(' '));return out.join('\n');};

test('#2817 blankQuotedHeredocs blanks only the quoted here-documents, keeping every offset',()=>{
 const t="S=/a; cat <<'EOF' > $S/r.md\nopen(p) $(x) ((1))\nEOF\ngrep x $S/a.md";
 const b=blankQuotedHeredocs(t);
 assert.equal(b.length,t.length);
 assert.equal(b.split('\n').length,t.split('\n').length);
 assert.ok(!b.includes('open(p)')&&!b.includes("'EOF'")&&b.includes('> $S/r.md')&&b.includes('grep x $S/a.md'));
 for(const c of ['S=/a; cat <<EOF > $S/r.md\n$(x)\nEOF\n','S=/a; echo "<<\'E\'"\nS=$(x)\nE\n','S=/a; cat <<\'EOF\'\nno end'])assert.equal(blankQuotedHeredocs(c),c,c);
 // review 2817-001 M1: a delimiter with a $ is read otherwise by zsh: nothing is read
 for(const c of ['cat <<$"E"\n$E\nE\n','cat <<$\'\\x45\'\nx\nE\n','cat <<"$E"\nx\n$E\n'])assert.equal(blankQuotedHeredocs(c),null,c);
 for(const c of ['cat <<"EOF"\n(x)\nEOF\n','cat <<\\EOF\n(x)\nEOF\n','\tcat <<-\'EOF\'\n\t(x)\n\tEOF\n'])assert.ok(!blankQuotedHeredocs(c).includes('(x)'),c);
});

test('#2817 the values are read outside a quoted here-document, never inside it',()=>{
 const a=words("S=/abs/dir; cat <<'EOF' > $S/req.md\nopen(p).read() $S\nEOF\ngrep x $S/a.md");
 assert.match(a,/grep x \/abs\/dir\/a\.md/);
 assert.match(a,/\/abs\/dir\/req\.md/);
 // an unquoted delimiter: the body is expanded and read as before (arithmetic there may set S: nothing is fixed)
 assert.doesNotMatch(words('S=/abs/dir; cat <<EOF > $S/req.md\n$((S=1))\nEOF\ngrep x $S/a.md'),/grep x \/abs\/dir/);
 assert.match(words("S=/abs/dir; cat <<'EOF' > $S/req.md\n$((S=1))\nEOF\ngrep x $S/a.md"),/grep x \/abs\/dir\/a\.md/);
 // << inside double quotes is no operator: the lines after it are commands that set S again (nothing fixed)
 assert.doesNotMatch(words("S=/abs/dir; echo \"<<'E'\"\nS=$(pwd)\nE\ngrep x $S/a.md"),/grep x \/abs\/dir/);
 // an assignment written in the body is no assignment
 assert.match(words("S=/abs/dir; cat <<'EOF'\nS=/other\nEOF\ngrep x $S/a.md"),/grep x \/abs\/dir\/a\.md/);
});

// Given a command with a quoted here-document, then it is decided as the same command without that here-document
test('#2817 a quoted here-document does not change the decision of the rest of the command',()=>{
 const pairs=[
  ["S=/abs/dir; gh issue view 1 > $S/a.md; { cat <<'EOF'\nreview (read only)\nEOF\n} > $S/req.md; grep x $S/a.md","S=/abs/dir; gh issue view 1 > $S/a.md; { cat; } > $S/req.md; grep x $S/a.md"],
  ["X=/abs/repo; cd \"$X\" && python3 - <<'EOF'\np='a.md'; print(open(p).read())\nEOF","X=/abs/repo; cd \"$X\" && python3 -"],
 ];
 for(const [c,plain] of pairs)assert.equal(tool(c),tool(plain),c);
 // the value written in place of the variable: the same decision
 const code="<<'EOF'\nimport sys\np=sys.argv[1]; s=open(p).read()\nprint(s)\nEOF";
 assert.equal(tool(`S=/abs/s; python3 - $S/pr.md ${code}`),tool(`python3 - /abs/s/pr.md ${code}`));
 assert.equal(tool(`S=/abs/s; python3 - $S/pr.md ${code}`),'pass');
});

test('#2817 merges and deletions keep their decision with a quoted here-document',()=>{
 // review 2817-001 M1: zsh ends <<$"E" at the line $E, then runs D=/: D is not fixed, as before
 assert.doesNotMatch(words('D=/tmp/x; cat <<$"E"\n$E\nD=/\nE\nrm -rf $D'),/rm -rf \/tmp\/x/);
 assert.doesNotMatch(words("D=/tmp/x; cat <<$'\\x45'\nE\nD=/\nE\nrm -rf $D"),/rm -rf \/tmp\/x/);
 const note="cat <<'EOF' > /tmp/n.md\nnote (x) $(y)\nEOF\n";
 // the value of H outside the here-document is read: the merge is judged as with the SHA written in it
 assert.equal(tool(`H=${H}; ${note}gh pr merge 12 --merge --match-head-commit $H`),tool(`${note}gh pr merge 12 --merge --match-head-commit ${H}`));
 // << in quotes: H is set again on the next line, so it is not fixed; #2826 (simplified): a HEAD the text does not fix is
 // compared by its PR (EVIDENCE holds a pass of PR 12), and of another PR refused
 assert.deepEqual(mergeCalls(`H=${H}; echo "<<'E'"\nH=$(git rev-parse HEAD)\nE\ngh pr merge 12 --merge --match-head-commit $H`,0,{detail:true}).map(c=>c.sha),[null]);
 assert.equal(tool(`H=${H}; echo "<<'E'"\nH=$(git rev-parse HEAD)\nE\ngh pr merge 13 --merge --match-head-commit $H`),'deny');
 // an empty H is not read as a SHA either (compared by its PR)
 assert.deepEqual(mergeCalls(`H=; ${note}gh pr merge 12 --merge --match-head-commit "$H"`,0,{detail:true}).map(c=>c.sha),[null]);
 assert.equal(tool(`H=; ${note}gh pr merge 13 --merge --match-head-commit "$H"`),'deny');
 assert.equal(tool(`D=/System/AscNoSuchDir; ${note}rm -rf $D`),tool('D=/System/AscNoSuchDir; rm -rf $D'));
 assert.equal(tool(`D=/; ${note}rm -rf "$D"`),'deny');
});
