import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modelLabel, resolveModel } from '../../shared/runner';

test('model: ticket override > agent setting > role default', () => {
  assert.deepEqual(resolveModel('qa', '', null), { model: 'sonnet', source: 'role' }, 'QA defaults to Sonnet');
  assert.deepEqual(resolveModel('dev', '', null), { model: 'opus', source: 'role' }, 'Dev defaults to Opus (builds, Figma)');
  assert.deepEqual(resolveModel('coo', '', null), { model: 'sonnet', source: 'role' }, 'other roles default to Sonnet');
  assert.deepEqual(resolveModel('qa', 'opus', null), { model: 'opus', source: 'agent' });
  assert.deepEqual(resolveModel('qa', 'opus', 'haiku'), { model: 'haiku', source: 'ticket' });
});

test('model labels come from the agency list', () => {
  const list = [{ value: 'sonnet', displayName: 'Sonnet 5.5', description: '' }];
  assert.equal(modelLabel('sonnet', list), 'Sonnet 5.5');
  assert.equal(modelLabel('claude-opus-4-8', list), 'claude-opus-4-8');
});
