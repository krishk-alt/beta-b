import { serve } from 'https://deno.land/std@0.208.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const DEDUPE_SCHEMA = {
  type: 'object',
  properties: {
    is_duplicate: { type: 'boolean' },
    confidence: { type: 'number' },
    canonical_merchant: { type: 'string' },
    reason: { type: 'string' },
  },
  required: ['is_duplicate', 'confidence', 'canonical_merchant', 'reason'],
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { householdId, candidate } = await req.json();
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    // Stage 1: Deterministic SQL candidate search (+-4 days, +-0.05 CAD)
    const txDate = new Date(candidate.tx_date);
    const startDate = new Date(txDate.getTime() - 4 * 86400000).toISOString().slice(0, 10);
    const endDate = new Date(txDate.getTime() + 4 * 86400000).toISOString().slice(0, 10);

    const { data: matches } = await supabase
      .from('beta_b_transactions')
      .select('*')
      .eq('household_id', householdId)
      .gte('tx_date', startDate)
      .lte('tx_date', endDate)
      .gte('amount', Number(candidate.amount) - 0.05)
      .lte('amount', Number(candidate.amount) + 0.05);

    if (!matches || matches.length === 0) {
      return new Response(
        JSON.stringify({ status: 'unique', merged: false, needs_duplicate_review: false }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const apiKey = Deno.env.get('GEMINI_API_KEY');
    const existing = matches[0];

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Compare two financial records and determine if they represent the exact same purchase.\nExisting: ${JSON.stringify(existing)}\nIncoming: ${JSON.stringify(candidate)}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: DEDUPE_SCHEMA,
            temperature: 0.1,
          },
        }),
      }
    );

    const payload = await geminiRes.json();
    const verdict = JSON.parse(payload?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}');

    if (verdict.is_duplicate && verdict.confidence >= 0.85) {
      await supabase
        .from('beta_b_transactions')
        .update({
          merchant_clean: verdict.canonical_merchant,
          line_items: candidate.line_items ?? existing.line_items,
          tax_amount: candidate.tax_amount ?? existing.tax_amount,
          receipt_doc_id: candidate.receipt_doc_id ?? existing.receipt_doc_id,
        })
        .eq('id', existing.id);

      return new Response(
        JSON.stringify({ status: 'merged', mergedId: existing.id, verdict }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const needsReview = verdict.is_duplicate && verdict.confidence >= 0.5 && verdict.confidence < 0.85;
    return new Response(
      JSON.stringify({ status: needsReview ? 'ambiguous' : 'unique', needs_duplicate_review: needsReview, verdict }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
