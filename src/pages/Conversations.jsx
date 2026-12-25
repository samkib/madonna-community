import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import Loader from '../components/Loader'

export default function Conversations() {
  const navigate = useNavigate()
  const { user, role, isStaff } = useAuth()

  const [loading, setLoading] = useState(true)
  const [conversations, setConversations] = useState([])
  const [search, setSearch] = useState('')

  async function loadConversations() {
    if (!user?.id) return

    setLoading(true)

    let query = supabase
      .from('conversations')
      .select(`
        *,
        profiles:resident_id (
          full_name
        ),
        units (
          unit_number
        ),
        messages (
          id,
          message,
          message_type,
          amount,
          transaction_code,
          created_at,
          is_read
        )
      `)

    // Residents can only access their own conversations.
    if (!isStaff) {
      query = query.eq('resident_id', user.id)
    }

    const { data, error } = await query

    if (error) {
      console.error('Error loading conversations:', error)
      setLoading(false)
      return
    }

    const formatted = (data || [])
      .map((conversation) => {
        const latestMessage = [...(conversation.messages || [])]
          .sort(
            (a, b) =>
              new Date(b.created_at) -
              new Date(a.created_at)
          )[0]

        const unreadCount =
          conversation.messages?.filter(
            (m) => !m.is_read && m.sender_id !== user.id
          ).length || 0

        return {
          ...conversation,
          latestMessage,
          unreadCount,
        }
      })
      .sort(
        (a, b) =>
          new Date(
            b.latestMessage?.created_at || b.created_at
          ) -
          new Date(
            a.latestMessage?.created_at || a.created_at
          )
      )

    setConversations(formatted)
    setLoading(false)
  }

  useEffect(() => {
    if (user?.id) {
      loadConversations()
    }
  }, [user?.id, role, isStaff])

  // Search is applied only to staff conversations.
  const filtered = isStaff
    ? conversations.filter((conversation) => {
        const resident =
          conversation.profiles?.full_name?.toLowerCase() || ''

        const unit =
          conversation.units?.unit_number?.toLowerCase() || ''

        const searchTerm = search.toLowerCase().trim()

        return (
          resident.includes(searchTerm) ||
          unit.includes(searchTerm)
        )
      })
    : conversations

  if (loading) return <Loader />

  return (
    <div className="space-y-6 animate-fade-up">
      <h1 className="font-display text-3xl">
        Discussions
      </h1>

      {/* Search is visible to staff only */}
      {isStaff && (
        <input
          className="input-field"
          placeholder="Search by resident or unit..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}

      {filtered.length === 0 ? (
        <div className="estate-card p-5 text-center text-ink-soft">
          No conversations found.
        </div>
      ) : (
        filtered.map((conversation) => (
          <div
            key={conversation.id}
            className="estate-card p-5"
          >
            <div className="flex justify-between items-center">
              <div>
                <p className="font-medium">
                  {conversation.profiles?.full_name || 'Resident'}
                </p>

                <p className="text-ink-soft">
                  Unit: {conversation.units?.unit_number || 'N/A'}
                </p>
              </div>

              {conversation.unreadCount > 0 && (
                <span className="bg-red-500 text-white text-xs px-2 py-1 rounded-full">
                  {conversation.unreadCount}
                </span>
              )}
            </div>

            {conversation.latestMessage && (
              <div className="mt-3">
                <p className="text-sm text-gray-500">
                  {conversation.latestMessage.message_type === 'payment'
                    ? `💰 KES ${conversation.latestMessage.amount || ''}`
                    : conversation.latestMessage.message}
                </p>
              </div>
            )}

            <button
              className="btn-primary mt-4"
              onClick={() =>
                navigate(`/messages/${conversation.id}`)
              }
            >
              Open conversation
            </button>
          </div>
        ))
      )}
    </div>
  )
}