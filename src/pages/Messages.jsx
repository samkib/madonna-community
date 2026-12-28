import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import Loader from '../components/Loader'

export default function Messages() {
  const { conversationId } = useParams()
  const { user, role } = useAuth()

  const [loading, setLoading] = useState(true)
  const [messages, setMessages] = useState([])
  const [newMessage, setNewMessage] = useState('')
  const [tab, setTab] = useState('all')
  const [sending, setSending] = useState(false)

  async function loadMessages() {
    if (!conversationId) return

    setLoading(true)

    const { data, error } = await supabase
      .from('messages')
      .select(`
        *,
        profiles:sender_id (
          full_name
        )
      `)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })

    if (error) {
      console.error('Error loading messages:', error)
      setLoading(false)
      return
    }

    setMessages(data || [])
    setLoading(false)
  }

  async function sendMessage() {
    if (!newMessage.trim() || !user?.id || sending) return

    setSending(true)

    const messageText = newMessage.trim()

    const { error } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        sender_id: user.id,
        message: messageText,
        message_type: 'chat',
      })

    if (error) {
      alert(error.message)
      setSending(false)
      return
    }

    const { data: conversation, error: conversationError } =
      await supabase
        .from('conversations')
        .select('resident_id')
        .eq('id', conversationId)
        .maybeSingle()

    if (conversationError) {
      console.error(conversationError)
    }

    let recipients = []

    if (role === 'resident') {
      const { data, error: recipientError } = await supabase
        .from('profiles')
        .select('id')
        .in('role', ['landlady', 'caretaker', 'chairperson'])

      if (recipientError) {
        console.error(recipientError)
      }

      recipients = data || []
    } else if (conversation?.resident_id) {
      recipients = [
        {
          id: conversation.resident_id,
        },
      ]
    }

    if (recipients.length > 0) {
      const { error: notificationError } = await supabase
        .from('notifications')
        .insert(
          recipients.map((person) => ({
            recipient_id: person.id,
            title: 'New message',
            body:
              messageText.length > 80
                ? `${user.name}: ${messageText.slice(0, 80)}...`
                : `${user.name}: ${messageText}`,
            type: 'new_message',
            reference_id: conversationId,
          }))
        )

      if (notificationError) {
        console.error('Notification error:', notificationError)
      }
    }

    setNewMessage('')
    setSending(false)
    loadMessages()
  }

  useEffect(() => {
    if (!conversationId || !user?.id) return

    async function markAsRead() {
 
      await supabase
        .from('messages')
        .update({ is_read: true })
        .eq('conversation_id', conversationId)
        .neq('sender_id', user.id)
    }

    loadMessages()
    markAsRead()

    const channel = supabase
      .channel(`messages-${conversationId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`,
        },
        () => {
          loadMessages()
          markAsRead()
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [conversationId, user?.id])

  if (loading) return <Loader />

  const filteredMessages = messages.filter((msg) => {
    if (tab === 'all') return true

    return msg.message_type === tab
  })

  return (
    <div className="space-y-6 animate-fade-up">

      <h1 className="font-display text-3xl">
        Conversation
      </h1>

      {/* Message filters */}
      <div className="flex gap-2 flex-wrap">

        <button
          className={`btn-secondary ${
            tab === 'all' ? 'ring-2 ring-primary' : ''
          }`}
          onClick={() => setTab('all')}
        >
          All
        </button>

        <button
          className={`btn-secondary ${
            tab === 'chat' ? 'ring-2 ring-primary' : ''
          }`}
          onClick={() => setTab('chat')}
        >
          Chats
        </button>

        <button
          className={`btn-secondary ${
            tab === 'payment' ? 'ring-2 ring-primary' : ''
          }`}
          onClick={() => setTab('payment')}
        >
          Payments
        </button>

      </div>

      {/* Messages */}
      <div className="estate-card p-5 space-y-4">

        {filteredMessages.length === 0 ? (
          <p className="text-ink-soft">
            No messages yet.
          </p>
        ) : (
          filteredMessages.map((msg) => (

            <div
              key={msg.id}
              className="border-b border-gray-200 dark:border-gray-700 pb-4"
            >

              <p className="font-medium text-gray-900 dark:text-gray-100">
                {msg.profiles?.full_name || 'User'}
              </p>

              {/* Payment message */}
              {msg.message_type === 'payment' ? (

                <div className="mt-2 rounded-xl bg-green-50 dark:bg-green-950/40 border border-green-200 dark:border-green-800 p-4">

                  <p className="font-semibold text-green-700 dark:text-green-300">
                    💰 Payment Submitted
                  </p>

                  <p className="text-sm mt-2 text-gray-800 dark:text-gray-200">
                    Amount: KES {msg.amount}
                  </p>

                  {msg.transaction_code && (
                    <p className="text-sm text-gray-800 dark:text-gray-200">
                      Transaction: {msg.transaction_code}
                    </p>
                  )}

                  <div className="mt-3 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 p-3 text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap break-words">
                    {msg.message}
                  </div>

                  <p className="text-xs mt-3 text-gray-500 dark:text-gray-400">
                    {new Date(msg.created_at).toLocaleString()}
                  </p>

                </div>

              ) : (

                /* Normal chat message */
                <div className="mt-2 rounded-lg bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 p-3">

                  <p className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap break-words">
                    {msg.message}
                  </p>

                  <p className="text-xs mt-2 text-gray-500 dark:text-gray-400">
                    {new Date(msg.created_at).toLocaleString()}
                  </p>

                </div>

              )}

            </div>

          ))
        )}

      </div>

      {/* Send message */}
      <div className="estate-card p-5 space-y-3">

        <textarea
          className="input-field min-h-32"
          placeholder="Write a message..."
          value={newMessage}
          onChange={(e) => setNewMessage(e.target.value)}
        />

        <button
          onClick={sendMessage}
          disabled={!newMessage.trim() || sending}
          className="btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {sending ? 'Sending...' : 'Send'}
        </button>

      </div>

    </div>
  )
}