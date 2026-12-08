import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBusinessActionPrompt } from './businessActionPrompts.js';

const business = {
  'Company Name': 'Amaya Hills Kandy',
  Industry: 'Hospitality',
  Size: 'Medium',
  Location: 'Kandy',
  'Customer Rating': '4.6',
  Website: 'https://example.com',
  'Contact Number': '+94 11 123 4567'
};

test('builds task-specific prompts and includes available business context', () => {
  const researchPrompt = buildBusinessActionPrompt('research', business);
  const meetingPrompt = buildBusinessActionPrompt('meeting', business);
  const productPrompt = buildBusinessActionPrompt('product', business);

  assert.match(researchPrompt, /Research "Amaya Hills Kandy"/);
  assert.match(meetingPrompt, /sales meeting brief/);
  assert.match(productPrompt, /Recommend relevant SLT-Mobitel products/);
  assert.match(researchPrompt, /Industry: Hospitality/);
  assert.match(meetingPrompt, /Location: Kandy/);
  assert.doesNotMatch(productPrompt, /Contact Number/);
  assert.notEqual(researchPrompt, meetingPrompt);
  assert.notEqual(meetingPrompt, productPrompt);
});

test('rejects unknown business actions', () => {
  assert.throws(() => buildBusinessActionPrompt('unknown', business), /Unsupported business action/);
});
