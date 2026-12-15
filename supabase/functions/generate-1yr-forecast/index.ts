import { serve } from 'https://deno.land/std@0.208.0/http/server.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const FORECAST_SCHEMA = {
  type: 'object',
  properties: {
    recommended_budgets: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          category: { type: 'string' },
          monthly_limit: { type: 'number' },
          rationale: { type: 'string' },
        },
        required: ['category', 'monthly_limit', 'rationale'],
      },
    },
    bucket_projections_12m: {
      type: 'object',
      properties: {
        TFSA: { type: 'number' },
        RRSP: { type: 'number' },
        RESP: { type: 'number' },
        Investments: { type: 'number' },
        Checking: { type: 'number' },
        Savings: { type: 'number' },
      },
      required: ['TFSA', 'RRSP', 'RESP', 'Investments', 'Checking', 'Savings'],
    },
    cesg_grant_estimate: { type: 'number' },
    rrsp_tax_refund_estimate: { type: 'number' },
  },
  required: ['recommended_budgets', 'bucket_projections_12m'],
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { historySummary, currentBalances, dependentsCount } = await req.json();
    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) {
      return new Response(JSON.stringify({ error: 'Missing GEMINI_API_KEY' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Analyze 12 months of Canadian household cash flow and current bucket balances. Exclude internal transfers. Model 20% federal CESG grants on RESP (up to $500/yr per dependent, dependents=${dependentsCount ?? 1}) and estimate RRSP tax refund impact.\nHistory: ${JSON.stringify(historySummary)}\nCurrent Balances: ${JSON.stringify(currentBalances)}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: FORECAST_SCHEMA,
            temperature: 0.2,
          },
        }),
      }
    );

    const payload = await geminiRes.json();
    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    return new Response(text, {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
