// #2344: assertLinear keeps telling a quadratic form while it measures again (test/helpers/linear-time.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {assertLinear} from './helpers/linear-time.mjs';

// Each step scans the whole input from its end: n/16 scans of n characters.
const quadratic=s=>{let x=0;for(let i=0;i<s.length;i+=16)x+=s.lastIndexOf('\0',s.length-1)+s.indexOf('\0',i);return x;};
// One pass over the input.
const linear=s=>{let x=0;for(let i=0;i<s.length;i++)x+=s.charCodeAt(i)&1;return x;};
const make=n=>'ab '.repeat(n);

test('#2344: a quadratic form fails assertLinear, after all its rounds',()=>{
 assert.throws(()=>assertLinear(quadratic,make,'quadratic',8000),/8000 words took .* 32000 words/);
});

test('#2344: a linear form passes assertLinear',()=>{
 assertLinear(linear,make,'linear');
});
