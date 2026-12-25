import { useEffect, useState, useCallback } from 'react'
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

  const [monthFilter, setMonthFilter] = useState(() => {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    return `${year}-${month}`
  })

  const [statusFilter, setStatusFilter] = useState('all')

  const [amountPaid, setAmountPaid] = useState('')
  const [mpesaMessage, setMpesaMessage] = useState('')

  const [payments, setPayments] = useState([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  // ==========================================
  // LOAD PAYMENTS
  // ==========================================

  const loadPayments = useCallback(async () => {
    if (!user?.id) {
      setLoading(false)
      return
    }

    setLoading(true)

    try {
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

      // Residents can only access their own payments.
      if (!isStaff) {
        query = query.eq('resident_id', user.id)
      }

      const { data, error } = await query

      if (error) {
        throw error
      }

      setPayments(data || [])
    } catch (error) {
      console.error('Failed to load payments:', error)
      setPayments([])
    } finally {
      setLoading(false)
    }
  }, [user?.id, isStaff])

  useEffect(() => {
    loadPayments()
  }, [loadPayments])

  // ==========================================
  // NOTIFICATION DEEP LINK
  // ==========================================

  useEffect(() => {
    if (!paymentId) return

    setStatusFilter('all')
    setSearchUnit('')
    setMonthFilter('')
  }, [paymentId])

  useEffect(() => {
    if (loading || !paymentId) return

    const payment = payments.find(
      (item) => item.id === paymentId
    )

    if (!payment) return

    const element = document.getElementById(
      `payment-${payment.id}`
    )

    element?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    })

    const timer = setTimeout(() => {
      navigate('/payments', { replace: true })
    }, 3000)

    return () => clearTimeout(timer)
  }, [loading, payments, paymentId, navigate])

  // ==========================================
  // PUSH NOTIFICATIONS
  // ==========================================

  async function sendPush(
    recipientId,
    title,
    body,
    url = '/payments'
  ) {
    try {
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
    } catch (error) {
      console.error('Push notification error:', error)
    }
  }

  // ==========================================
  // IN-APP NOTIFICATIONS
  // ==========================================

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
      console.error('Notification error:', error)
    }
  }

  // ==========================================
  // RESIDENT SUBMITS PAYMENT
  // ==========================================

  async function submitPayment(payment) {
    if (submitting) return

    if (!user?.id) {
      alert('Please sign in again.')
      return
    }

    const amount = Number(amountPaid)
    const remainingBalance = Number(payment.balance || 0)

    if (!amountPaid || !mpesaMessage.trim()) {
      alert('Please enter the amount and M-Pesa message.')
      return
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      alert('Please enter a valid payment amount.')
      return
    }

    if (amount > remainingBalance) {
      alert(
        `The amount cannot exceed the remaining balance of KES ${remainingBalance}.`
      )
      return
    }

    setSubmitting(true)

    try {
      const currentPaymentMessage = `${new Date().toLocaleString('en-KE')}

Amount: KES ${amount}

${mpesaMessage.trim()}`

      const paymentHistory = payment.mpesa_statement
        ? `${payment.mpesa_statement}

------------------------------------

${currentPaymentMessage}`
        : currentPaymentMessage

      const newAmountPaid =
        Number(payment.amount_paid || 0) + amount

      // Find existing resident conversation.
      const {
        data: conversationData,
        error: conversationError,
      } = await supabase
        .from('conversations')
        .select('id')
        .eq('resident_id', payment.resident_id)
        .maybeSingle()

      if (conversationError) {
        throw conversationError
      }

      let conversation = conversationData

      // Create conversation if it does not exist.
      if (!conversation) {
        const {
          data: newConversation,
          error: newConversationError,
        } = await supabase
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

      // Update payment record.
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
        .eq('resident_id', user.id)

      if (paymentError) {
        throw paymentError
      }

      // Extract M-Pesa transaction code.
      const transactionCode =
        mpesaMessage.match(/\b[A-Z0-9]{10}\b/)?.[0] || null

      // Add payment message to conversation.
      const { error: messageError } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversation.id,
          sender_id: user.id,
          message: currentPaymentMessage,
          message_type: 'payment',
          payment_id: payment.id,
          amount: amount,
          transaction_code: transactionCode,
        })

      if (messageError) {
        throw messageError
      }

      // Refresh payments.
      await loadPayments()

      setEditingPayment(null)
      setAmountPaid('')
      setMpesaMessage('')

      // Find staff members.
      const {
        data: staffMembers,
        error: staffError,
      } = await supabase
        .from('profiles')
        .select('id')
        .in('role', [
          'landlady',
          'chairperson',
          'caretaker',
        ])

      if (staffError) {
        console.error('Could not load staff:', staffError)
      }

      // Notify staff.
      const notificationBody =
        `${user.name || 'A resident'} submitted KES ${amount}.`

      for (const member of staffMembers || []) {
        await createNotification(
          member.id,
          'Payment submitted',
          notificationBody,
          'payment_received',
          payment.id
        )

        await sendPush(
          member.id,
          'Payment submitted',
          notificationBody,
          `/payments?payment=${payment.id}`
        )
      }

      alert('Payment submitted successfully.')
    } catch (error) {
      console.error('Payment submission error:', error)

      alert(
        error.message || 'Failed to submit payment.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  // ==========================================
  // STAFF APPROVES OR REJECTS PAYMENT
  // ==========================================

  async function updateStatus(paymentId, newStatus) {
    if (!isStaff) {
      alert('You are not authorized to update payments.')
      return
    }

    const allowedStatuses = [
      'pending',
      'paid',
      'partial',
      'rejected',
    ]

    if (!allowedStatuses.includes(newStatus)) {
      alert('Invalid payment status.')
      return
    }

    const payment = payments.find(
      (item) => item.id === paymentId
    )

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
      console.error('Payment update error:', error)
      alert(error.message)
      return
    }

    if (payment) {
      // PAYMENT APPROVED
      if (newStatus === 'paid') {
        const message =
          `Your payment for ${payment.month}/${payment.year} has been approved.`

        await createNotification(
          payment.resident_id,
          'Payment approved',
          message,
          'payment_approved',
          payment.id
        )

        await sendPush(
          payment.resident_id,
          'Payment approved',
          message
        )
      }

      // PARTIAL PAYMENT APPROVED
      if (newStatus === 'partial') {
        const message =
          `Your partial payment for ${payment.month}/${payment.year} has been approved. Remaining balance: KES ${payment.balance}.`

        await createNotification(
          payment.resident_id,
          'Partial payment approved',
          message,
          'payment_approved',
          payment.id
        )

        await sendPush(
          payment.resident_id,
          'Partial payment approved',
          message
        )
      }

      // PAYMENT REJECTED
      if (newStatus === 'rejected') {
        const message =
          `Your payment for ${payment.month}/${payment.year} was rejected.`

        await createNotification(
          payment.resident_id,
          'Payment rejected',
          message,
          'payment_rejected',
          payment.id
        )

        await sendPush(
          payment.resident_id,
          'Payment rejected',
          message
        )
      }
    }

    await loadPayments()
  }

  // ==========================================
  // LOADING SCREEN
  // ==========================================

  if (loading) {
    return <Loader />
  }

  // ==========================================
  // FILTER PAYMENTS
  // ==========================================

  const filteredPayments = payments.filter((payment) => {
    const unitMatch =
      !isStaff ||
      !searchUnit ||
      payment.units?.unit_number
        ?.toLowerCase()
        .includes(searchUnit.toLowerCase())

    const paymentMonth =
      `${payment.year}-${String(payment.month).padStart(2, '0')}`

    const monthMatch =
      !monthFilter || paymentMonth === monthFilter

    const statusMatch =
      statusFilter === 'all' ||
      payment.status === statusFilter

    return unitMatch && monthMatch && statusMatch
  })

  // ==========================================
  // PAGE DISPLAY
  // ==========================================

  return (
    <div className="space-y-6 animate-fade-up">

      {/* PAGE HEADER */}

      <div className="space-y-4">
        <h1 className="font-display text-3xl">
          Payments
        </h1>

        {/* FILTERS */}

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

          {/* STAFF-ONLY UNIT SEARCH */}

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

      {/* PAYMENT RECORDS */}

      {filteredPayments.length === 0 ? (
        <p>No payment records found.</p>
      ) : (

        filteredPayments.map((payment) => (

          <div
            id={`payment-${payment.id}`}
            key={payment.id}
            className={`estate-card p-5 transition-all duration-500 ${
              payment.id === paymentId
                ? 'ring-4 ring-green-500 shadow-2xl bg-green-50'
                : ''
            }`}
          >

            {/* RESIDENT NAME - STAFF ONLY */}

            {isStaff && (
              <p className="font-medium">
                Resident: {payment.profiles?.full_name || 'Unknown'}
              </p>
            )}

            <p>
              Unit: {payment.units?.unit_number || 'Unknown'}
            </p>

            <p>
              Month: {payment.month}/{payment.year}
            </p>

            <p>
              Rent: KES {payment.rent_amount}
            </p>

            <p>
              Paid: KES {payment.amount_paid}
            </p>

            <p>
              Balance: KES {payment.balance}
            </p>

            {/* M-PESA MESSAGE */}

            <div className="mt-4 p-3 rounded-lg bg-surface-alt">
              <p className="font-medium mb-2">
                M-Pesa message
              </p>

              <p className="text-sm whitespace-pre-wrap">
                {payment.mpesa_statement ||
                  'No payment submitted yet.'}
              </p>
            </div>

            {/* PAYMENT STATUS */}

            <div className="mt-3">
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

            {/* RESIDENT PAYMENT FORM */}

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
                    disabled={
                      payment.status === 'paid' ||
                      Number(payment.balance) <= 0
                    }
                  >
                    {payment.amount_paid > 0
                      ? 'Update payment'
                      : 'Pay rent'}
                  </button>

                ) : (

                  <>

                    <input
                      type="number"
                      min="1"
                      max={payment.balance}
                      placeholder="Amount paid"
                      value={amountPaid}
                      onChange={(e) =>
                        setAmountPaid(e.target.value)
                      }
                      className="input-field"
                    />

                    <textarea
                      placeholder="Paste M-Pesa message..."
                      value={mpesaMessage}
                      onChange={(e) =>
                        setMpesaMessage(e.target.value)
                      }
                      className="input-field min-h-32"
                    />

                    <button
                      onClick={() => submitPayment(payment)}
                      className="btn-primary w-full"
                      disabled={submitting}
                    >
                      {submitting
                        ? 'Submitting...'
                        : 'Submit payment'}
                    </button>

                    <button
                      onClick={() => {
                        setEditingPayment(null)
                        setAmountPaid('')
                        setMpesaMessage('')
                      }}
                      className="btn-secondary w-full"
                      disabled={submitting}
                    >
                      Cancel
                    </button>

                  </>

                )}

              </div>
            )}

            {/* STAFF PAYMENT MANAGEMENT */}

            {isStaff && (
              <div className="mt-4 flex flex-wrap gap-3 items-center">

                <button
                  onClick={() =>
                    updateStatus(payment.id, 'paid')
                  }
                  className="btn-primary"
                  disabled={payment.status === 'paid'}
                >
                  Mark as paid
                </button>

                <select
                  value={payment.status}
                  onChange={(e) =>
                    updateStatus(payment.id, e.target.value)
                  }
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