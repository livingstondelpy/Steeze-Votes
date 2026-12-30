import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculatePaystackFee } from '../src/lib/paystackFees.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Paystack fee markup grosses up the final amount instead of applying a misleading minimum fee', () => {
  assert.equal(calculatePaystackFee(1), 0.03);
  assert.equal(calculatePaystackFee(100), 2);
  assert.equal(calculatePaystackFee(0), 0);
  assert.equal(calculatePaystackFee(-10), 0);
});

test('paid checkout initialization and verification use the same fee formula', () => {
  const initialize = read('../supabase/functions/initialize-paystack-vote/index.ts');
  const verify = read('../supabase/functions/verify-paystack-vote/index.ts');
  assert.match(initialize, /baseAmount \/ \(1 - 0\.0195\) \+ 0\.01/);
  assert.match(verify, /baseAmount \/ \(1 - 0\.0195\) \+ 0\.01/);
  assert.doesNotMatch(initialize, /Math\.max\(0\.20/);
  assert.doesNotMatch(verify, /Math\.max\(0\.20/);
});
