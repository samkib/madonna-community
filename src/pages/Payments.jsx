import { useEffect, useState } from 'react'
import {
  useSearchParams,
  useNavigate,
} from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import Loader from '../components/Loader'

export default function Payments() {


  const { user, isStaff } = useAuth()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  const paymentId = searchParams.get('payment')

  const [editingPayment, setEditingPayment] = useState(null)


  const [searchUnit, setSearchUnit] = useState('')

  const [monthFilter, setMonthFilter] = useState(
    new Date().toISOString().slice(0, 7)
  )
  const [statusFilter, setStatusFilter] = useState('all')

  const [amountPaid, setAmountPaid] = useState('')
  const [mpesaMessage, setMpesaMessage] = useState('')

  // editingPayment removed: residents don't edit individual payments in this flow







  const [payments, setPayments] = useState([])
  const [loading, setLoading] = useState(true)

  async function loadPayments() {
    setLoading(true)

    let query = supabase
      .from('payments')
      .select(`
        *,
        units (
          unit_number
        ),
        profiles:resident_id (
          full_name
        )
      `)
      .order('submitted_at', {
        ascending: false,
        nullsFirst: false,
      })


    if (!isStaff) {
      query = query.eq('resident_id', user.id)
    }

    const { data, error } = await query

    if (error) {
      console.error(error)
      setPayments([])
    } else {
      setPayments(data || [])
    }

    setLoading(false)

  }


  useEffect(() => {
    if (user) {
      loadPayments()
    }
  }, [user, isStaff])

  // When arriving via a notification deep-link, clear any active filters
  // so the target payment isn't hidden from the list before we try to find it.
  useEffect(() => {
    if (!paymentId) return

    setStatusFilter('all')
    setSearchUnit('')
    setMonthFilter('')
  }, [paymentId])

  useEffect(() => {
    if (loading || !paymentId) return

    const payment = payments.find((p) => p.id === paymentId)

    if (!payment) return

    const element = document.getElementById(`payment-${payment.id}`)

    element?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    })

    const timer = setTimeout(() => {
      navigate('/payments', { replace: true })
    }, 3000)

    return () => clearTimeout(timer)
  }, [loading, payments, paymentId, navigate])


  async function sendPush(recipientId, title, body, url = '/payments') {
    const { data, error } = await supabase.functions.invoke(
      'send-payment-push',
      {
        body: {
          recipientId,
          title,
          body,
          url,
        },
      }
    )

    if (error) {
      console.error('Push notification failed:', error)
    } else {
      console.log('Push result:', data)
    }
  }

  async function createNotification(
    recipientId,
    title,
    body,
    type,
    referenceId = null
  ) {
    const { error } = await supabase
      .from('notifications')
      .insert({
        recipient_id: recipientId,
        title,
        body,
        type,
        reference_id: referenceId,
      })

    if (error) {
      console.error(error)
    }
  }

  async function submitPayment(payment) {

    if (!amountPaid || !mpesaMessage.trim()) {
      alert('Please enter the amount and M-Pesa message.')
      return
    }

    try {
      const currentPaymentMessage = `${new Date().toLocaleString('en-KE')}

Amount: KES ${amountPaid}

${mpesaMessage}`

      const paymentHistory =
        payment.mpesa_statement
          ? `${payment.mpesa_statement}

------------------------------------

${currentPaymentMessage}`
          : currentPaymentMessage

      const newAmountPaid =
        Number(payment.amount_paid || 0) + Number(amountPaid)

      // Find the resident's conversation, creating one if it doesn't exist yet
      const { data: conversationData, error: conversationError } =
        await supabase
          .from('conversations')
          .select('id')
          .eq('resident_id', payment.resident_id)
          .maybeSingle()

      let conversation = conversationData

      if (conversationError) {
        throw conversationError
      }

      if (!conversation) {
        const { data: newConversation, error: newConversationError } =
          await supabase
            .from('conversations')
            .insert({
              resident_id: payment.resident_id,
              unit_id: payment.unit_id,
            })
            .select()
            .single()

        if (newConversationError) {
          throw newConversationError
        }

        conversation = newConversation
      }

      // Update payment and link it to the conversation
      const { error: paymentError } = await supabase
        .from('payments')
        .update({
          amount_paid: newAmountPaid,
          mpesa_statement: paymentHistory,
          status: 'pending',
          submitted_at: new Date().toISOString(),
          conversation_id: conversation.id,
        })
        .eq('id', payment.id)

      if (paymentError) {
        throw paymentError
      }

      // Extract transaction code from the M-Pesa message
      const transactionCode =
        mpesaMessage.match(/\b[A-Z0-9]{10}\b/)?.[0] || null

      // Insert payment into the conversation
      const { error: messageError } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversation.id,
          sender_id: user.id,
          message: currentPaymentMessage,
          message_type: 'payment',
          payment_id: payment.id,
          amount: Number(amountPaid),
          transaction_code: transactionCode,
        })

      if (messageError) {
        throw messageError
      }

      await loadPayments()

      setEditingPayment(null)
      setAmountPaid('')
      setMpesaMessage('')

      const { data: staffMembers } = await supabase
        .from('profiles')
        .select('id')
        .in('role', ['landlady', 'chairperson', 'caretaker'])

      for (const member of staffMembers || []) {
        await createNotification(
          member.id,
          'Payment submitted',
          `${user.name} submitted KES ${amountPaid}.`,
          'payment_received',
          payment.id
        )

        await sendPush(
          member.id,
          'Payment submitted',
          `${user.name} submitted KES ${amountPaid}.`,
          `/payments?payment=${payment.id}`
        )
      }
    } catch (error) {
      alert(error.message)
    }
  }

  async function updateStatus(paymentId, newStatus) {
    const { error } = await supabase
      .from('payments')
      .update({
        status: newStatus,
        verified_by: newStatus === 'pending' ? null : user.id,
        verified_at:
          newStatus === 'pending'
            ? null
            : new Date().toISOString(),
      })
      .eq('id', paymentId)

    if (error) {
      console.error(error)
      alert(error.message)
      return
    }

    const payment = payments.find((p) => p.id === paymentId)

    if (payment) {
      if (newStatus === 'paid') {
        await createNotification(
          payment.resident_id,
          'Payment approved',
          `Your payment for ${payment.month}/${payment.year} has been approved.`,
          'payment_approved',
          payment.id
        )

        await sendPush(
          payment.resident_id,
          'Payment approved',
          `Your payment for ${payment.month}/${payment.year} has been approved.`
        )
      }

      if (newStatus === 'partial') {
        await createNotification(
          payment.resident_id,
          'Partial payment approved',
          `Your partial payment for ${payment.month}/${payment.year} has been approved. Remaining balance: KES ${payment.balance}.`,
          'payment_partial',
          payment.id
        )

        await sendPush(
          payment.resident_id,
          'Partial payment approved',
          `Your partial payment for ${payment.month}/${payment.year} has been approved. Remaining balance: KES ${payment.balance}.`
        )
      }

      if (newStatus === 'rejected') {
        await createNotification(
          payment.resident_id,
          'Payment rejected',
          `Your payment for ${payment.month}/${payment.year} was rejected.`,
          'payment_rejected',
          payment.id
        )

        await sendPush(
          payment.resident_id,
          'Payment rejected',
          `Your payment for ${payment.month}/${payment.year} was rejected.`
        )
      }
    }

    await loadPayments()
  }



  if (loading) return <Loader />

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="space-y-4">
        <h1 className="font-display text-3xl">Payments</h1>

        <div className="flex gap-3 flex-wrap">
          <input
            type="month"
            className="input-field"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
          />

          <select
            className="input-field"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All</option>
            <option value="paid">Paid</option>
            <option value="partial">Partial</option>
            <option value="pending">Pending</option>
            <option value="rejected">Rejected</option>
          </select>

          {isStaff && (
            <input
              className="input-field"
              placeholder="Search unit"
              value={searchUnit}
              onChange={(e) => setSearchUnit(e.target.value)}
            />
          )}
        </div>
      </div>



      {payments.length === 0 ? (
        <p>No payment records found.</p>
      ) : (
        payments
          .filter((payment) => {
            const unitMatch =
              !searchUnit ||
              payment.units?.unit_number
                ?.toLowerCase()
                .includes(searchUnit.toLowerCase())

            const paymentMonth = `${payment.year}-${String(payment.month).padStart(2, '0')}`

            const monthMatch =
              !monthFilter || paymentMonth === monthFilter

            const statusMatch =
              statusFilter === 'all' || payment.status === statusFilter

            return unitMatch && monthMatch && statusMatch
          })

          .map((payment) => (
            <div
              id={`payment-${payment.id}`}
              key={payment.id}
              className={`estate-card p-5 transition-all duration-500 ${
                payment.id === paymentId
                  ? 'ring-4 ring-green-500 shadow-2xl bg-green-50'
                  : ''
              }`}
            >
              {isStaff && (
                <p className="font-medium">
                  Resident: {payment.profiles?.full_name}
                </p>
              )}

            <p>Unit: {payment.units?.unit_number}</p>

            <p>
              Month: {payment.month}/{payment.year}
            </p>

            <p>Rent: KES {payment.rent_amount}</p>

            <p>Paid: KES {payment.amount_paid}</p>

            <p>Balance: KES {payment.balance}</p>

            <div className="mt-4 p-3 rounded-lg bg-surface-alt">
              <p className="font-medium mb-2">M-Pesa message</p>

              <p className="text-sm whitespace-pre-wrap">
                {payment.mpesa_statement || 'No payment submitted yet.'}
              </p>
            </div>

            <div className="mt-2">

              <span
                className={`px-3 py-1 rounded-full text-xs font-medium ${
                  payment.status === 'paid'
                    ? 'bg-green-100 text-green-700'
                    : payment.status === 'partial'
                    ? 'bg-yellow-100 text-yellow-700'
                    : payment.status === 'rejected'
                    ? 'bg-red-100 text-red-700'
                    : 'bg-gray-100 text-gray-700'
                }`}
              >
                {payment.status}
              </span>
            </div>

            {!isStaff && (
              <div className="mt-4 space-y-3">
                {editingPayment !== payment.id ? (
                  <button
                    onClick={() => {
                      setEditingPayment(payment.id)
                      setAmountPaid('')
                      setMpesaMessage('')
                    }}
                    className="btn-primary w-full"
                  >
                    {payment.amount_paid > 0
                      ? 'Update payment'
                      : 'Pay rent'}
                  </button>
                ) : (
                  <>
                    <input
                      type="number"
                      placeholder="Amount paid"
                      value={amountPaid}
                      onChange={(e) => setAmountPaid(e.target.value)}
                      className="input-field"
                    />

                    <textarea
                      placeholder="Paste M-Pesa message..."
                      value={mpesaMessage}
                      onChange={(e) => setMpesaMessage(e.target.value)}
                      className="input-field min-h-32"
                    />

                    <button
                      onClick={() => submitPayment(payment)}
                      className="btn-primary w-full"
                    >
                      Submit payment
                    </button>

                    <button
                      onClick={() => {
                        setEditingPayment(null)
                        setAmountPaid('')
                        setMpesaMessage('')
                      }}
                      className="btn-secondary w-full"
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            )}

            {isStaff && (
              <div className="mt-4 flex flex-wrap gap-3 items-center">
                <button
                  onClick={() => updateStatus(payment.id, 'paid')}
                  className="btn-primary"
                >
                  Mark as paid
                </button>

                <select
                  value={payment.status}
                  onChange={(e) => updateStatus(payment.id, e.target.value)}
                  className="input-field"
                >
                  <option value="pending">Pending</option>
                  <option value="paid">Paid</option>
                  <option value="partial">Partial</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>
            )}

          </div>
        ))
      )}


    </div>
  )
}