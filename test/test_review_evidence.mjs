import test from 'node:test';
import assert from 'node:assert/strict';
import {parseVerdict,verdictSection,recheckSection} from '../src/review-evidence.mjs';

// The verdict is the last non-blank line only, so the format quoted in the text, a diff or earlier findings never count.
test('parseVerdict reads only the last line, allowing Markdown marks and a closing fence',()=>{
 assert.deepEqual(parseVerdict('text\nASC-REVIEW high=1 medium=2 low=3\n\n'),{high:1,medium:2,low:3});
 assert.deepEqual(parseVerdict('text\n**`ASC-REVIEW high=0 medium=0 low=0`**'),{high:0,medium:0,low:0});
 assert.deepEqual(parseVerdict('```\nASC-REVIEW high=0 medium=1 low=0\n```\n'),{high:0,medium:1,low:0});
 for(const text of ['ASC-REVIEW high=0 medium=0 low=0\nmore text','ASC-REVIEW high=0 medium=0','asc-review high=0 medium=0 low=0','ASC-REVIEW high=-1 medium=0 low=0','',null])assert.equal(parseVerdict(text),null,String(text));
});
test('the request sections: the same kind is asked only first, and a re-check fences the previous findings as data',()=>{
 assert.match(verdictSection('initial'),/other places in the change.*same kind/s);
 assert.doesNotMatch(verdictSection('remediation'),/other places in the change/);
 assert(verdictSection('remediation').endsWith('ASC-REVIEW high=<n> medium=<n> low=<n>\n'));
 const section=recheckSection({round:1,previous:[{outputDir:'/o',targetHead:'a'.repeat(40),result:'H1 ```inner```\nASC-REVIEW high=1 medium=0 low=0\n'}],mergeNote:null});
 assert.match(section,/re-check 1 of 2 at most/);assert.match(section,/````text\n### \/o\nH1 ```inner```/);
});
