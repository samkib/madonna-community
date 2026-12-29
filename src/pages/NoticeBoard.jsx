import { useEffect, useState } from 'react'
import { Pin, Trash2, RotateCcw } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import Loader from '../components/Loader'
import EmptyState from '../components/EmptyState'
import { CategoryBadge, UrgentBadge } from '../components/StatusBadge'

export default function NoticeBoard() {
  const { user, isStaff } = useAuth()

  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState([])
  const [deletingId, setDeletingId] = useState(null)
  const [returningId, setReturningId] = useState(null)

  // Load notices
  async function load() {
    setLoading(true)

    const { data, error } = await supabase
      .from('notice_board')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Error loading Notice Board:', error.message)
      alert('Could not load Notice Board: ' + error.message)
      setItems([])
    } else {
      setItems(data || [])
    }

    setLoading(false)
  }

  // Return archived notice to Announcements
  async function returnToAnnouncements(notice) {
    if (returningId || deletingId) return

    // Only archived entries can be returned
    if (notice.notice_type !== 'archived') {
      return
    }

    if (!user?.id) {
      alert('You must be logged in to return an announcement.')
      return
    }

    const confirmed = window.confirm(
      'Return this archived announcement to Announcements?'
    )

    if (!confirmed) return

    setReturningId(notice.id)

    try {
      if (notice.announcement_id) {
        // Check whether original announcement still exists
        const { data: original, error: findError } = await supabase
          .from('announcements')
          .select('id')
          .eq('id', notice.announcement_id)
          .maybeSingle()

        if (findError) throw findError

        if (original) {
          // Restore original announcement
          const { error: updateError } = await supabase
            .from('announcements')
            .update({ archived: false })
            .eq('id', notice.announcement_id)

          if (updateError) throw updateError

        } else {
          // Original no longer exists: create replacement
          const { error: insertError } = await supabase
            .from('announcements')
            .insert({
              title: notice.title,
              message: notice.message,
              category: notice.category || 'Other',
              is_urgent: notice.is_urgent || false,
              archived: false,
              created_by: notice.created_by || user.id,
            })

          if (insertError) throw insertError
        }

      } else {
        // Older archived notice without an announcement link
        const { error: insertError } = await supabase
          .from('announcements')
          .insert({
            title: notice.title,
            message: notice.message,
            category: notice.category || 'Other',
            is_urgent: notice.is_urgent || false,
            archived: false,
            created_by: notice.created_by || user.id,
          })

        if (insertError) throw insertError
      }

      // Remove Notice Board entry after successful restoration
      const { error: deleteError } = await supabase
        .from('notice_board')
        .delete()
        .eq('id', notice.id)

      if (deleteError) throw deleteError

      setItems((previousItems) =>
        previousItems.filter((item) => item.id !== notice.id)
      )

      alert('Announcement successfully returned.')

    } catch (err) {
      console.error('Return announcement error:', err.message)

      alert(
        'Could not return announcement: ' + err.message
      )

      await load()

    } finally {
      setReturningId(null)
    }
  }

  // Delete notice
  async function deleteNotice(id) {
    if (deletingId || returningId) return

    const confirmed = window.confirm(
      'Are you sure you want to delete this notice from the Notice Board?'
    )

    if (!confirmed) return

    setDeletingId(id)

    const { error } = await supabase
      .from('notice_board')
      .delete()
      .eq('id', id)

    if (error) {
      alert('Could not delete notice: ' + error.message)
      setDeletingId(null)
      return
    }

    setItems((previousItems) =>
      previousItems.filter((item) => item.id !== id)
    )

    setDeletingId(null)
  }

  useEffect(() => {
    load()
  }, [])

  return (
    <div className="space-y-6 animate-fade-up">

      {/* Header */}
      <div>
        <p className="text-sm text-ink-soft max-w-md">
          Pinned notices and archived announcements for the estate.
        </p>
      </div>

      {/* Content */}
      {loading ? (
        <Loader />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Pin}
          title="Notice board is empty."
          hint="Pinned notices and archived announcements will appear here."
        />
      ) : (
        <div className="columns-1 sm:columns-2 gap-4 space-y-4">

          {items.map((n) => (
            <div
              key={n.id}
              className="estate-card p-5 break-inside-avoid relative"
            >

              {/* Pin icon */}
              <Pin
                size={14}
                className="absolute -top-2 left-5 text-accent rotate-12"
              />

              {/* Staff actions */}
              {isStaff ? (
                <div className="absolute top-4 right-4 flex items-center gap-2">

                  {/* Return - archived notices only */}
                  {n.notice_type === 'archived' ? (
                    <button
                      onClick={() => returnToAnnouncements(n)}
                      disabled={returningId === n.id || deletingId === n.id}
                      className="btn-ghost text-xs disabled:opacity-50"
                      title="Return to Announcements"
                    >
                      <RotateCcw size={13} />

                      {returningId === n.id ? 'Returning...' : 'Return'}
                    </button>
                  ) : null}

                  {/* Delete */}
                  <button
                    onClick={() => deleteNotice(n.id)}
                    disabled={deletingId === n.id || returningId === n.id}
                    className="btn-ghost text-xs disabled:opacity-50"
                    title="Remove notice"
                  >
                    <Trash2 size={13} />

                    {deletingId === n.id ? 'Deleting...' : 'Delete'}
                  </button>

                </div>
              ) : null}

              {/* Notice title */}
              <h3 className="font-display text-base text-ink mb-2 pr-32">
                {n.title}
              </h3>

              {/* Urgent badge */}
              {n.is_urgent ? (
                <div className="mb-2">
                  <UrgentBadge />
                </div>
              ) : null}

              {/* Category */}
              <div className="mb-3">
                <CategoryBadge category={n.category || 'Other'} />
              </div>

              {/* Notice message */}
              <p className="text-sm text-ink-soft leading-relaxed">
                {n.message}
              </p>

              {/* Notice type */}
              <p className="text-xs text-ink-soft/70 mt-3">
                {n.notice_type === 'archived'
                  ? 'Archived announcement'
                  : 'Pinned notice'}
              </p>

              {/* Date */}
              <p className="text-xs text-ink-soft/70 mt-1">
                {new Date(n.created_at).toLocaleDateString('en-KE', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </p>

            </div>
          ))}

        </div>
      )}

    </div>
  )
}