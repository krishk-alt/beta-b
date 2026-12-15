import { serve } from 'https://deno.land/std@0.208.0/http/server.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const PARSE_DOCUMENT_SCHEMA = {
  type: 'object',
  properties: {
    document_type: {
      type: 'string',
      enum: ['receipt_photo', 'gmail_receipt', 'bank_statement', 'cc_statement'],
    },
    institution_or_merchant: { type: 'string' },
    account_last4: { type: 'string' },
    currency: { type: 'string' },
    transactions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          tx_date: { type: 'string', description: 'YYYY-MM-DD' },
          merchant_raw: { type: 'string' },
          merchant_clean: { type: 'string' },
          tx_type: {
            type: 'string',
            enum: ['income', 'expense', 'transfer', 'savings_contribution'],
          },
          category: {
            type: 'string',
            enum: [
              'Groceries',
              'Kids & School',
              'Utilities',
              'Housing',
              'Dining',
              'Auto & Transit',
              'Healthcare',
              'Shopping & Tech',
              'Income',
              'Internal Transfer',
              'Savings Contribution',
            ],
          },
          savings_bucket: {
            type: 'string',
            enum: ['TFSA', 'RRSP', 'RESP', 'Investments', 'Checking', 'Savings', 'NONE'],
          },
          amount: { type: 'number' },
          tax_amount: { type: 'number' },
          line_items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                price: { type: 'number' },
              },
              required: ['name', 'price'],
            },
          },
        },
        required: ['tx_date', 'merchant_clean', 'tx_type', 'category', 'amount'],
      },
    },
  },
  required: ['document_type', 'transactions'],
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { docType, mimeType, base64Data, rawText } = await req.json();
    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) {
      return new Response(JSON.stringify({ error: 'Missing GEMINI_API_KEY' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const parts: Array<Record<string, unknown>> = [
      {
        text: `You are BETA-B's Canadian financial document parser. Extract structured transactions in CAD with HST/GST tax_amount when present. Classify internal credit card payments or account transfers as tx_type='transfer' and category='Internal Transfer'. Document type hint: ${docType ?? 'receipt_photo'}.`,
      },
    ];

    if (base64Data && mimeType) {
      parts.push({ inlineData: { mimeType, data: base64Data } });
    }
    if (rawText) {
      parts.push({ text: `Document text:\n${rawText}` });
    }

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: PARSE_DOCUMENT_SCHEMA,
            temperature: 0.1,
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
