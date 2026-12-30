import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculatePaystackFee } from '../src/lib/paystackFees.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Paystack fee preview matches the current live calculation', () => {
  assert.equal(calculatePaystackFee(1), 0.20);
  assert.equal(calculatePaystackFee(100), 1.95);
});

test('paid checkout initialization and verification use the same fee formula', () => {
  const initialize = read('../supabase/functions/initialize-paystack-vote/index.ts');
  const verify = read('../supabase/functions/verify-paystack-vote/index.ts');
  assert.match(initialize, /Math\.max\(0\.20, Math\.round\(amount \* 0\.0195 \* 100\) \/ 100\)/);
  assert.match(verify, /Math\.max\(0\.20, Math\.round\(amount \* 0\.0195 \* 100\) \/ 100\)/);
});
