-- Keep delayed, verified Paystack webhooks eligible when payment was made inside the
-- voting window. The verifier validates Paystack's paid_at timestamp before calling this RPC.
-- Paused/disputed/draft contests remain blocked, and payout/audit locks still take precedence.
CREATE OR REPLACE FUNCTION public.confirm_paystack_vote(
    p_reference text,
    p_paystack_reference text,
    p_contest_id uuid,
    p_nominee_id uuid,
    p_vote_count integer,
    p_amount_ghs numeric,
    p_fee_ghs numeric,
    p_phone text,
    p_momo_network momo_network
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_commission_rate NUMERIC;
    v_organizer_revenue NUMERIC;
    v_rss_commission NUMERIC;
    v_receipt_code TEXT;
    v_phone_hash TEXT;
    v_phone_encrypted BYTEA;
    v_transaction_id UUID;
    v_contest public.contests%ROWTYPE;
    v_nominee public.nominees%ROWTYPE;
BEGIN
    IF p_reference IS NULL OR length(trim(p_reference)) = 0
       OR p_paystack_reference IS NULL OR length(trim(p_paystack_reference)) = 0
       OR p_contest_id IS NULL OR p_nominee_id IS NULL
       OR p_vote_count IS NULL OR p_vote_count < 1 OR p_vote_count > 100000
       OR p_amount_ghs IS NULL OR p_amount_ghs <= 0
       OR p_fee_ghs IS NULL OR p_fee_ghs < 0
       OR p_phone IS NULL OR length(regexp_replace(p_phone, '\D', '', 'g')) < 9
       OR p_momo_network IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid payment credit parameters');
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.transactions
        WHERE reference = p_reference OR paystack_reference = p_paystack_reference
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Transaction already recorded');
    END IF;

    SELECT * INTO v_contest
    FROM public.contests
    WHERE id = p_contest_id
    FOR UPDATE;

    IF NOT FOUND OR v_contest.contest_type::text <> 'paid'
       OR lower(v_contest.status::text) NOT IN ('active', 'ended', 'settled') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Contest is not eligible for paid vote crediting');
    END IF;

    IF COALESCE(v_contest.is_locked_for_audit, false)
       OR COALESCE(v_contest.admin_frozen, false)
       OR COALESCE(v_contest.escrow_released, false)
       OR lower(COALESCE(v_contest.payout_status::text, 'pending')) IN ('processing', 'paid', 'held') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Contest is locked or payout processing has started');
    END IF;

    IF EXISTS (SELECT 1 FROM public.payout_requests WHERE contest_id = p_contest_id) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Contest has a payout request under review');
    END IF;

    SELECT * INTO v_nominee
    FROM public.nominees
    WHERE id = p_nominee_id AND contest_id = p_contest_id
    FOR UPDATE;

    IF NOT FOUND OR (
        v_nominee.status IS NOT NULL
        AND lower(v_nominee.status::text) NOT IN ('approved', 'active')
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Nominee is not eligible for this contest');
    END IF;

    SELECT (value#>>'{}')::NUMERIC INTO v_commission_rate
    FROM public.platform_settings WHERE key = 'default_commission_rate';

    IF v_commission_rate IS NULL OR v_commission_rate < 0 OR v_commission_rate > 1 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Platform commission settings are invalid');
    END IF;

    v_rss_commission := ROUND(p_amount_ghs * v_commission_rate, 2);
    v_organizer_revenue := p_amount_ghs - v_rss_commission;
    v_receipt_code := 'RCT-' || UPPER(SUBSTRING(MD5(p_reference || NOW()::TEXT), 1, 8));
    v_phone_hash := public.hash_phone(p_phone);
    v_phone_encrypted := public.encrypt_phone(p_phone);

    INSERT INTO public.transactions (
        reference, contest_id, nominee_id, vote_count, amount_ghs, fee_ghs,
        total_charged_ghs, organizer_revenue_ghs, rss_commission_ghs,
        voter_phone_hash, voter_phone_encrypted, momo_network, status,
        receipt_code, paystack_reference
    ) VALUES (
        p_reference, p_contest_id, p_nominee_id, p_vote_count, p_amount_ghs, p_fee_ghs,
        p_amount_ghs + p_fee_ghs, v_organizer_revenue, v_rss_commission,
        v_phone_hash, v_phone_encrypted, p_momo_network, 'success',
        v_receipt_code, p_paystack_reference
    ) RETURNING id INTO v_transaction_id;

    UPDATE public.nominees
    SET vote_count = vote_count + p_vote_count,
        paid_vote_count = paid_vote_count + p_vote_count,
        total_amount_ghs = total_amount_ghs + p_amount_ghs
    WHERE id = p_nominee_id AND contest_id = p_contest_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nominee disappeared during vote crediting';
    END IF;

    RETURN jsonb_build_object('success', true, 'transaction_id', v_transaction_id, 'receipt_code', v_receipt_code);
END;
$function$;
