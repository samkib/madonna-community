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

  const isLandlady = user?.role === 'landlady'

  const [editingPayment, setEditingPayment] = useState(null)
  const [searchUnit, setSearchUnit] = useState('')

  const [monthFilter, setMonthFilter] = useState(() => {
    const now = new Date()

    return `${now.getFullYear()}-${String(
      now.getMonth() + 1
    ).padStart(2, '0')}`
  })

  const [statusFilter, setStatusFilter] = useState('all')

  const [amountPaid, setAmountPaid] = useState('')
  const [mpesaMessage, setMpesaMessage] = useState('')

  const [payments, setPayments] = useState([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [updatingPayment, setUpdatingPayment] = useState(null)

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

      if (!isStaff) {
        query = query.eq('resident_id', user.id)
      }

      const { data, error } = await query

      if (error) throw error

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
      item => item.id === paymentId
    )

    if (!payment) return

    document
      .getElementById(`payment-${payment.id}`)
      ?.scrollIntoView({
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
      const { error } = await supabase.functions.invoke(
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

    if (payment.status === 'paid') {
      alert('This rent has already been fully paid.')
      return
    }

    if (Number(payment.amount_submitted || 0) > 0) {
      alert('Your previous submission is awaiting verification.')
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

    if (remainingBalance <= 0) {
      alert('There is no outstanding rent balance.')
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

Amount submitted: KES ${amount}

${mpesaMessage.trim()}`

      const paymentHistory = payment.mpesa_statement
        ? `${payment.mpesa_statement}

------------------------------------

${currentPaymentMessage}`
        : currentPaymentMessage

      // Find the resident's existing conversation.
      const {
        data: conversationData,
        error: conversationError,
      } = await supabase
        .from('conversations')
        .select('id')
        .eq('resident_id', payment.resident_id)
        .maybeSingle()

      if (conversationError) throw conversationError

      let conversation = conversationData

      // Create a conversation if necessary.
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

      // Only record the submitted amount.
      // Approved amount changes only after management approval.
      const { data: updatedPayment, error: paymentError } =
        await supabase
          .from('payments')
          .update({
            amount_submitted: amount,
            mpesa_statement: paymentHistory,
            status: 'pending',
            submitted_at: new Date().toISOString(),
            conversation_id: conversation.id,
            verified_by: null,
            verified_at: null,
          })
          .eq('id', payment.id)
          .eq('resident_id', user.id)
          .eq('amount_submitted', 0)
          .neq('status', 'paid')
          .select('id')
          .maybeSingle()

      if (paymentError) throw paymentError

      if (!updatedPayment) {
        throw new Error(
          'Payment was not updated. Refresh the page and check whether another submission is awaiting verification.'
        )
      }

      // Extract M-Pesa transaction code.
      const transactionCode =
        mpesaMessage.match(/\b[A-Z0-9]{10}\b/)?.[0] || null

      // Save individual payment submission in conversation.
      const { error: messageError } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversation.id,
          sender_id: user.id,
          message: currentPaymentMessage,
          message_type: 'payment',
          payment_id: payment.id,
          amount,
          transaction_code: transactionCode,
        })

      if (messageError) throw messageError

      setEditingPayment(null)
      setAmountPaid('')
      setMpesaMessage('')

      await loadPayments()

      // Notify management.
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

      const notificationBody =
        `${user.name || 'A resident'} submitted KES ${amount} for unit ${payment.units?.unit_number || 'Unknown'}.`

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

      alert('Payment submitted successfully. Awaiting verification.')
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
  // MANAGEMENT REVIEWS RESIDENT SUBMISSION
  // ==========================================

  async function updateStatus(paymentId, newStatus) {
    if (!isStaff) {
      alert('You are not authorized to update payments.')
      return
    }

    if (!['paid', 'partial', 'rejected'].includes(newStatus)) {
      alert('Invalid payment status.')
      return
    }

    const payment = payments.find(
      item => item.id === paymentId
    )

    if (!payment) {
      alert('Payment record not found.')
      return
    }

    const submittedAmount = Number(
      payment.amount_submitted || 0
    )

    const approvedAmount = Number(
      payment.amount_paid || 0
    )

    const rentAmount = Number(
      payment.rent_amount || 0
    )

    if (payment.status !== 'pending' || submittedAmount <= 0) {
      alert('There is no pending payment submission to review.')
      return
    }

    const newApprovedAmount =
      newStatus === 'rejected'
        ? approvedAmount
        : approvedAmount + submittedAmount

    if (
      newStatus === 'paid' &&
      newApprovedAmount < rentAmount
    ) {
      alert(
        `This submission does not clear the full rent. Remaining balance would be KES ${rentAmount - newApprovedAmount}. Approve it as Partial instead.`
      )
      return
    }

    if (
      newStatus === 'partial' &&
      newApprovedAmount >= rentAmount
    ) {
      alert(
        'This payment clears the full rent. Please mark it as Paid instead.'
      )
      return
    }

    setUpdatingPayment(paymentId)

    try {
      const updateValues = {
        amount_paid: newApprovedAmount,
        amount_submitted: 0,
        status: newStatus,
        verified_by: user.id,
        verified_at: new Date().toISOString(),
      }

      const { data, error } = await supabase
        .from('payments')
        .update(updateValues)
        .eq('id', paymentId)
        .eq('status', 'pending')
        .eq('amount_submitted', submittedAmount)
        .select('id')
        .maybeSingle()

      if (error) throw error

      if (!data) {
        throw new Error(
          'The payment was not updated. It may have already been reviewed. Refresh and try again.'
        )
      }

      const remainingBalance = Math.max(
        0,
        rentAmount - newApprovedAmount
      )

      let notificationTitle = ''
      let notificationBody = ''

      if (newStatus === 'paid') {
        notificationTitle = 'Payment approved'
        notificationBody =
          `Your payment for ${payment.month}/${payment.year} has been approved. Your rent is fully paid.`
      }

      if (newStatus === 'partial') {
        notificationTitle = 'Partial payment approved'
        notificationBody =
          `Your partial payment of KES ${submittedAmount} for ${payment.month}/${payment.year} has been approved. Remaining balance: KES ${remainingBalance}.`
      }

      if (newStatus === 'rejected') {
        notificationTitle = 'Payment rejected'
        notificationBody =
          `Your payment submission of KES ${submittedAmount} for ${payment.month}/${payment.year} was rejected. You may submit another payment.`
      }

      const notificationType =
        newStatus === 'rejected'
          ? 'payment_rejected'
          : 'payment_approved'

      await createNotification(
        payment.resident_id,
        notificationTitle,
        notificationBody,
        notificationType,
        payment.id
      )

      await sendPush(
        payment.resident_id,
        notificationTitle,
        notificationBody,
        `/payments?payment=${payment.id}`
      )

      await loadPayments()

      alert(
        newStatus === 'rejected'
          ? 'Payment rejected. The resident can submit again.'
          : newStatus === 'partial'
          ? 'Partial payment approved successfully.'
          : 'Full payment approved successfully.'
      )
    } catch (error) {
      console.error('Payment status update error:', error)

      alert(
        error.message || 'Failed to update payment status.'
      )
    } finally {
      setUpdatingPayment(null)
    }
  }

  // ==========================================
  // LANDLADY MANUALLY CHANGES PAYMENT STATUS
  // ==========================================

  async function setManagementStatus(payment, newStatus) {
    if (!isLandlady) {
      alert('Only the landlady can manually change payment status.')
      return
    }

    const rentAmount = Number(payment.rent_amount || 0)

    const approvedAmount = Number(payment.amount_paid || 0)

    let updateValues = {}

    // ----------------------------------------
    // RESET TO PENDING
    // ----------------------------------------

    if (newStatus === 'pending') {
      const confirmed = window.confirm(
        'Reset this payment to Pending?\n\nThe approved amount and unverified submitted amount will both be reset to KES 0. The resident will be able to submit the full rent again. Previous M-Pesa statements will remain in the history.'
      )

      if (!confirmed) return

      updateValues = {
        status: 'pending',
        amount_paid: 0,
        amount_submitted: 0,
        verified_by: null,
        verified_at: null,
      }
    }

    // ----------------------------------------
    // SET TO PAID
    // ----------------------------------------

    else if (newStatus === 'paid') {
      const confirmed = window.confirm(
        `Mark this month's rent as fully Paid?\n\nThe approved amount will become KES ${rentAmount}.`
      )

      if (!confirmed) return

      updateValues = {
        status: 'paid',
        amount_paid: rentAmount,
        amount_submitted: 0,
        verified_by: user.id,
        verified_at: new Date().toISOString(),
      }
    }

    // ----------------------------------------
    // SET TO REJECTED
    // ----------------------------------------

    else if (newStatus === 'rejected') {
      const confirmed = window.confirm(
        'Mark this payment as Rejected?\n\nAny unverified submission will be cleared. Previously approved payments will be preserved.'
      )

      if (!confirmed) return

      updateValues = {
        status: 'rejected',
        amount_submitted: 0,
        verified_by: user.id,
        verified_at: new Date().toISOString(),
      }
    }

    // ----------------------------------------
    // SET TO PARTIAL
    // ----------------------------------------

    else if (newStatus === 'partial') {
      const enteredAmount = window.prompt(
        `Enter the TOTAL approved amount paid so far.\n\nRent amount: KES ${rentAmount}\nCurrent approved amount: KES ${approvedAmount}`,
        String(approvedAmount || '')
      )

      if (enteredAmount === null) return

      const partialAmount = Number(enteredAmount)

      if (
        !Number.isFinite(partialAmount) ||
        partialAmount <= 0 ||
        partialAmount >= rentAmount
      ) {
        alert(
          `Enter an amount greater than KES 0 and less than the full rent of KES ${rentAmount}.`
        )
        return
      }

      updateValues = {
        status: 'partial',
        amount_paid: partialAmount,
        amount_submitted: 0,
        verified_by: user.id,
        verified_at: new Date().toISOString(),
      }
    } else {
      alert('Invalid payment status.')
      return
    }

    setUpdatingPayment(payment.id)

    try {
      const { data, error } = await supabase
        .from('payments')
        .update(updateValues)
        .eq('id', payment.id)
        .select('id')
        .maybeSingle()

      if (error) throw error

      if (!data) {
        throw new Error(
          'No payment record was updated. Check your database permissions and try again.'
        )
      }

      await loadPayments()

      alert(
        newStatus === 'pending'
          ? 'Payment reset successfully. Approved amount is now KES 0. The resident can pay the full rent again.'
          : newStatus === 'paid'
          ? 'Payment marked as fully paid.'
          : newStatus === 'partial'
          ? 'Payment updated to Partial.'
          : 'Payment marked as Rejected. The resident can submit again.'
      )
    } catch (error) {
      console.error('Manual payment status update error:', error)

      alert(
        error.message || 'Failed to change payment status.'
      )
    } finally {
      setUpdatingPayment(null)
    }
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

  const filteredPayments = payments.filter(payment => {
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
            onChange={e => setMonthFilter(e.target.value)}
          />

          <select
            className="input-field"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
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
              onChange={e => setSearchUnit(e.target.value)}
            />
          )}

        </div>

      </div>

      {/* PAYMENT RECORDS */}

      {filteredPayments.length === 0 ? (

        <p>No payment records found.</p>

      ) : (

        filteredPayments.map(payment => {

          const approvedAmount = Number(
            payment.amount_paid || 0
          )

          const submittedAmount = Number(
            payment.amount_submitted || 0
          )

          const balance = Number(payment.balance || 0)

          const hasPendingSubmission =
            payment.status === 'pending' &&
            submittedAmount > 0

          const canSubmit =
            payment.status !== 'paid' &&
            balance > 0 &&
            !hasPendingSubmission

          return (

            <div
              id={`payment-${payment.id}`}
              key={payment.id}
              className={`estate-card p-5 transition-all duration-500 ${
                payment.id === paymentId
                  ? 'ring-4 ring-green-500 shadow-2xl bg-green-50'
                  : ''
              }`}
            >

              {/* RESIDENT DETAILS */}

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
                Approved amount: KES {approvedAmount}
              </p>

              <p>
                Awaiting verification: KES {submittedAmount}
              </p>

              <p className="font-semibold">
                Remaining balance: KES {balance}
              </p>

              {/* PAYMENT HISTORY */}

              <div className="mt-4 p-3 rounded-lg bg-surface-alt">

                <p className="font-medium mb-2">
                  M-Pesa submission history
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

                  {hasPendingSubmission && (
                    <p className="text-sm text-yellow-700">
                      Your payment of KES {submittedAmount} is awaiting management verification.
                    </p>
                  )}

                  {payment.status === 'rejected' && (
                    <p className="text-sm text-red-600">
                      Your previous submission was rejected. You can submit another payment.
                    </p>
                  )}

                  {payment.status === 'partial' && (
                    <p className="text-sm text-yellow-700">
                      Your partial payment was approved. You can pay the remaining balance.
                    </p>
                  )}

                  {payment.status === 'paid' && (
                    <p className="text-sm text-green-700">
                      This month's rent is fully paid.
                    </p>
                  )}

                  {!canSubmit && editingPayment !== payment.id ? null : (

                    editingPayment !== payment.id ? (

                      <button
                        onClick={() => {
                          setEditingPayment(payment.id)
                          setAmountPaid('')
                          setMpesaMessage('')
                        }}
                        className="btn-primary w-full"
                        disabled={!canSubmit}
                      >
                        {approvedAmount > 0
                          ? 'Pay remaining balance'
                          : 'Pay rent'}
                      </button>

                    ) : (

                      <>

                        <p className="text-sm">
                          Maximum payable amount: KES {balance}
                        </p>

                        <input
                          type="number"
                          min="1"
                          max={balance}
                          placeholder="Amount paid"
                          value={amountPaid}
                          onChange={e =>
                            setAmountPaid(e.target.value)
                          }
                          className="input-field"
                        />

                        <textarea
                          placeholder="Paste M-Pesa message..."
                          value={mpesaMessage}
                          onChange={e =>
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

                    )

                  )}

                </div>

              )}

              {/* STAFF PAYMENT MANAGEMENT */}

              {isStaff && (

                <div className="mt-4 space-y-3">

                  {/* VERIFY RESIDENT SUBMISSION */}

                  {hasPendingSubmission ? (

                    <>

                      <p className="font-medium">
                        Submission awaiting verification: KES {submittedAmount}
                      </p>

                      <div className="flex flex-wrap gap-3">

                        <button
                          onClick={() =>
                            updateStatus(payment.id, 'partial')
                          }
                          className="btn-secondary"
                          disabled={updatingPayment === payment.id}
                        >
                          Approve as Partial
                        </button>

                        <button
                          onClick={() =>
                            updateStatus(payment.id, 'paid')
                          }
                          className="btn-primary"
                          disabled={
                            updatingPayment === payment.id ||
                            approvedAmount + submittedAmount <
                              Number(payment.rent_amount)
                          }
                        >
                          Approve as Paid
                        </button>

                        <button
                          onClick={() =>
                            updateStatus(payment.id, 'rejected')
                          }
                          className="btn-secondary"
                          disabled={updatingPayment === payment.id}
                        >
                          Reject
                        </button>

                      </div>

                    </>

                  ) : (

                    <p className="text-sm text-gray-500">
                      No payment submission awaiting verification.
                    </p>

                  )}

                  {/* LANDLADY MANUAL STATUS CONTROL */}

                  {isLandlady && (

                    <div className="mt-4 border-t pt-4 space-y-2">

                      <p className="font-medium">
                        Manual payment status control
                      </p>

                      <p className="text-sm text-gray-500">
                        Changing the status to Pending resets the approved amount to zero.
                      </p>

                      <select
                        className="input-field w-full"
                        value=""
                        disabled={updatingPayment === payment.id}
                        onChange={e => {
                          const newStatus = e.target.value

                          if (newStatus) {
                            setManagementStatus(
                              payment,
                              newStatus
                            )
                          }
                        }}
                      >

                        <option value="">
                          Change payment status...
                        </option>

                        <option value="pending">
                          Set to Pending (Reset amount)
                        </option>

                        <option value="partial">
                          Set to Partial
                        </option>

                        <option value="paid">
                          Set to Paid
                        </option>

                        <option value="rejected">
                          Set to Rejected
                        </option>

                      </select>

                    </div>

                  )}

                  {updatingPayment === payment.id && (
                    <p className="text-sm">
                      Updating payment...
                    </p>
                  )}

                </div>

              )}

            </div>

          )
        })

      )}

    </div>
  )
}