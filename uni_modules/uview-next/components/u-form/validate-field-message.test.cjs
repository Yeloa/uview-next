/**
 * Regression for multi-rule validateField message handling (#8):
 * a later passing rule must not clear an earlier failing rule's message.
 */
'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

let Schema;
async function loadSchema() {
  if (Schema) return Schema;
  const mod = await import('../../libs/util/async-validator.js');
  Schema = mod.default;
  return Schema;
}

function isArray(val) {
  return Array.isArray(val);
}

async function validateOne(propertyName, propertyVal, ruleItem) {
  const S = await loadSchema();
  return new Promise((resolve) => {
    const validator = new S({ [propertyName]: ruleItem });
    validator.validate({ [propertyName]: propertyVal }, (errors) => {
      resolve({ errors });
    });
  });
}

/** Buggy loop: clears message whenever a later rule passes. */
async function resolveMessageBuggy(rules, propertyName, propertyVal) {
  const child = { prop: propertyName, message: null };
  const childErrors = [];
  for (const ruleItem of rules) {
    const { errors } = await validateOne(propertyName, propertyVal, ruleItem);
    if (isArray(errors)) {
      errors.forEach((item) => {
        item.prop = child.prop;
        childErrors.push(item);
      });
      child.message = Object.prototype.hasOwnProperty.call(childErrors[0], 'message')
        ? childErrors[0].message
        : null;
    } else {
      child.message = null;
    }
  }
  return { message: child.message, childErrors };
}

/** Fixed loop: assign message once after all rules. */
async function resolveMessageFixed(rules, propertyName, propertyVal) {
  const child = { prop: propertyName, message: null };
  const childErrors = [];
  for (const ruleItem of rules) {
    const { errors } = await validateOne(propertyName, propertyVal, ruleItem);
    if (isArray(errors)) {
      errors.forEach((item) => {
        item.prop = child.prop;
        childErrors.push(item);
      });
    }
  }
  child.message =
    childErrors.length && Object.prototype.hasOwnProperty.call(childErrors[0], 'message')
      ? childErrors[0].message
      : null;
  return { message: child.message, childErrors };
}

// First rule fails for "123"; second rule passes — this is the overwrite case.
const multiRules = [
  { min: 8, message: '密码最少8位' },
  { pattern: /^\d+$/, message: '需为数字' },
];

test('buggy validateField clears early failure when a later rule passes', async () => {
  const { message, childErrors } = await resolveMessageBuggy(multiRules, 'password', '123');
  assert.ok(childErrors.length >= 1, 'min rule should fail');
  assert.equal(message, null, 'bug: later passing rule clears the min-length message');
});

test('fixed validateField keeps the first failing rule message', async () => {
  const { message, childErrors } = await resolveMessageFixed(multiRules, 'password', '123');
  assert.ok(childErrors.length >= 1);
  assert.equal(message, '密码最少8位');
});

test('fixed validateField clears message when all rules pass', async () => {
  const { message, childErrors } = await resolveMessageFixed(multiRules, 'password', '12345678');
  assert.equal(childErrors.length, 0);
  assert.equal(message, null);
});

test('u-form.vue applies message only after the rules loop', () => {
  const src = fs.readFileSync(path.join(__dirname, 'u-form.vue'), 'utf8');
  const method = src.slice(src.indexOf('async validateField'));
  const loop = method.slice(
    method.indexOf('对rules数组进行校验'),
    method.indexOf('resolve(childErrors)'),
  );
  assert.match(
    loop,
    /child\.message = childErrors\.length && childErrors\[0\]\.hasOwnProperty\('message'\)/,
  );
  assert.doesNotMatch(loop, /\}else\{\s*child\.message = null;\s*\}/);
});
