import test from 'node:test';import assert from 'node:assert/strict';import {parsePort} from '../src/port.mjs';
test('parsePort 80',()=>assert.equal(parsePort('80'),80));
