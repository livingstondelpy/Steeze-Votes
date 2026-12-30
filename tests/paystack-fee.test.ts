import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculatePaystackFee } from '../src/lib/paystackFees.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('service charge uses 3% of vote subtotal with a GHS 0.30 minimum', () => {
  assert.equal(calculatePaystackFee(1), 0.30);
  assert.equal(calculatePaystackFee(10), 0.30);
  assert.equal(calculatePaystackFee(20), 0.60);
  assert.equal(calculatePaystackFee(100), 3.00);
});

test('paid checkout initialization and verification use the same service-charge formula', () => {
  const initialize = read('../supabase/functions/initialize-paystack-vote/index.ts');
  const verify = read('../supabase/functions/verify-paystack-vote/index.ts');
  assert.match(initialize, /Math\.max\(0\.30, Math\.round\(amount \* 0\.03 \* 100\) \/ 100\)/);
  assert.match(verify, /Math\.max\(0\.30, Math\.round\(amount \* 0\.03 \* 100\) \/ 100\)/);
});
