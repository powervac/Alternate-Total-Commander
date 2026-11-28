'use strict';
// The throttle of the progress messages: not more often than every N ms, and the last numbers are never lost.
const test = require('node:test');
const assert = require('node:assert');
const { throttle } = require('../src/main/progress');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a small file: the bar reaches 100 % while the program waits for the server', async () => {
  let done = 0;
  const seen = [];
  const tick = throttle(() => seen.push(done), 60);
  done = 10; tick(); // the first piece is sent at once
  done = 50; tick();
  done = 100; tick(); // the rest of the file comes right after it
  assert.deepStrictEqual(seen, [10]);
  await wait(150); // no more bytes: the server is working on the file
  assert.deepStrictEqual(seen, [10, 100]);
});

test('many updates in a short time make few messages', async () => {
  let done = 0;
  const seen = [];
  const tick = throttle(() => seen.push(done), 60);
  for (let i = 1; i <= 200; i++) { done = i; tick(); }
  await wait(150);
  assert.deepStrictEqual(seen, [1, 200]);
});

test('a forced message is sent at once and nothing old follows it', async () => {
  let done = 0;
  const seen = [];
  const tick = throttle(() => seen.push(done), 60);
  done = 1; tick();
  done = 2; tick(); // waits for its turn ...
  done = 3; tick(true); // ... but the job ends first
  assert.deepStrictEqual(seen, [1, 3]);
  await wait(150);
  assert.deepStrictEqual(seen, [1, 3]);
});

test('after a quiet time the next update is sent at once', async () => {
  const seen = [];
  let done = 1;
  const tick = throttle(() => seen.push(done), 40);
  tick();
  await wait(90);
  done = 2; tick();
  assert.deepStrictEqual(seen, [1, 2]);
});
