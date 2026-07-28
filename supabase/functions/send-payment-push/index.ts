// Supabase Edge Function: send-payment-push
//
// Called manually from Payments.jsx after staff approves, partially
// approves, or rejects a payment.
//
// Unlike send-announcement-push (which broadcasts to ALL subscribers),
// this function targets a single recipientId so only the resident
// whose payment was updated receives a real browser push notification.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { recipientId, title, body, url } = await req.json()

    console.log('Sending payment push to:', recipientId)
    console.log('Title:', title)

    if (!recipientId || !title || !body) {
      return new Response(
        JSON.stringify({
          error: 'Missing required fields: recipientId, title, body.',
        }),
        {
          status: 400,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
          },
        }
      )
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')
    const vapidSubject =
      Deno.env.get('VAPID_SUBJECT') || 'mailto:sophie@madonna.com'

    if (
      !supabaseUrl ||
      !serviceRoleKey ||
      !vapidPublicKey ||
      !vapidPrivateKey
    ) {
      return new Response(
        JSON.stringify({
          error: 'Missing environment variables.',
        }),
        {
          status: 500,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
          },
        }
      )
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)

    const adminClient = createClient(supabaseUrl, serviceRoleKey)

    // Only fetch subscriptions belonging to the targeted recipient
    const { data: subscriptions, error } = await adminClient
      .from('push_subscriptions')
      .select('id, subscription')
      .eq('profile_id', recipientId)

    if (error) {
      return new Response(
        JSON.stringify({ error: error.message }),
        {
          status: 500,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
          },
        }
      )
    }

    if (!subscriptions || subscriptions.length === 0) {
      return new Response(
        JSON.stringify({
          sent: 0,
          failed: 0,
          info: 'No push subscriptions found for this recipient.',
        }),
        {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
          },
        }
      )
    }

    const notificationPayload = JSON.stringify({
      title,
      body,
      url: url || '/payments',
    })

    const results = await Promise.allSettled(
      (subscriptions || []).map(async (row) => {
        try {
          await webpush.sendNotification(
            row.subscription,
            notificationPayload
          )
        } catch (err: any) {
          // Browser cleared data or unsubscribed — clean up stale row
          if (err?.statusCode === 410 || err?.statusCode === 404) {
            await adminClient
              .from('push_subscriptions')
              .delete()
              .eq('id', row.id)
          }
          throw err
        }
      })
    )

    const sent = results.filter((r) => r.status === 'fulfilled').length
    const failed = results.length - sent

    console.log({ sent, failed })

    return new Response(
      JSON.stringify({ sent, failed }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      }
    )
  } catch (err) {
    return new Response(
      JSON.stringify({
        error:
          err instanceof Error ? err.message : 'Unexpected error.',
      }),
      {
        status: 500,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      }
    )
  }
})

