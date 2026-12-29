import { useEffect, useState } from 'react'
import { Megaphone, Plus, Archive } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import Loader from '../components/Loader'
import EmptyState from '../components/EmptyState'
import Modal from '../components/Modal'
import { UrgentBadge, CategoryBadge } from '../components/StatusBadge'

const CATEGORIES = [
  'Meetings',
  'Maintenance Alerts',
  'Reminders',
  'Lost & Found',
  'Community Events',
  'Security / Emergency Notices',
  'Policy & Rule Changes',
  'Motivational / Engagement',
  'Other',
]

export default function Announcements() {
  const { user, isStaff } = useAuth()

  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState([])
  const [modalOpen, setModalOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [archivingId, setArchivingId] = useState(null)
  const [pinningId, setPinningId] = useState(null)

  const [form, setForm] = useState({
    title: '',
    message: '',
    category: CATEGORIES[0],
    is_urgent: false,
  })

  const [error, setError] = useState('')

  // Load active announcements
  async function load() {
    setLoading(true)

    const { data, error } = await supabase
      .from('announcements')
      .select('*')
      .eq('archived', false)
      .order('is_urgent', { ascending: false })
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Error loading announcements:', error.message)
      setItems([])
    } else {
      setItems(data || [])
    }

    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  // Create a new announcement
  async function handleCreate(e) {
    e.preventDefault()

    if (!user?.id) {
      setError('You must be logged in to post an announcement.')
      return
    }

    setError('')
    setSubmitting(true)

    const { error } = await supabase
      .from('announcements')
      .insert({
        title: form.title.trim(),
        message: form.message.trim(),
        category: form.category,
        is_urgent: form.is_urgent,
        archived: false,
        created_by: user.id,
      })

    setSubmitting(false)

    if (error) {
      setError(error.message)
      return
    }

    setForm({
      title: '',
      message: '',
      category: CATEGORIES[0],
      is_urgent: false,
    })

    setModalOpen(false)
    await load()
  }

  // Archive announcement to Notice Board
  async function handleArchive(item) {
    if (archivingId || pinningId) return

    if (!user?.id) {
      alert('You must be logged in to archive an announcement.')
      return
    }

    const confirmed = window.confirm(
      'Archive this announcement to the Notice Board?'
    )

    if (!confirmed) return

    setArchivingId(item.id)

    try {
      // Check whether this announcement already exists on Notice Board
      const { data: existingNotice, error: checkError } = await supabase
        .from('notice_board')
        .select('id')
        .eq('announcement_id', item.id)
        .maybeSingle()

      if (checkError) throw checkError

      if (existingNotice) {
        // Convert existing pinned notice into an archived announcement
        const { error: updateNoticeError } = await supabase
          .from('notice_board')
          .update({
            title: item.title,
            message: item.message,
            category: item.category || 'Other',
            is_urgent: item.is_urgent || false,
            notice_type: 'archived',
          })
          .eq('id', existingNotice.id)

        if (updateNoticeError) throw updateNoticeError

      } else {
        // Create a new archived notice
        const { error: noticeError } = await supabase
          .from('notice_board')
          .insert({
            title: item.title,
            message: item.message,
            category: item.category || 'Other',
            created_at: item.created_at,
            created_by: item.created_by || user.id,
            announcement_id: item.id,
            is_urgent: item.is_urgent || false,
            notice_type: 'archived',
          })

        if (noticeError) throw noticeError
      }

      // Archive the original announcement
      const { error: archiveError } = await supabase
        .from('announcements')
        .update({ archived: true })
        .eq('id', item.id)

      if (archiveError) throw archiveError

      alert('Announcement successfully archived to the Notice Board.')

      await load()

    } catch (err) {
      console.error('Archive error:', err.message)
      alert('Could not archive announcement: ' + err.message)
      await load()
    } finally {
      setArchivingId(null)
    }
  }

  // Pin announcement to Notice Board without archiving it
  async function postToNoticeBoard(announcement) {
    if (archivingId || pinningId) return

    if (!user?.id) {
      alert('You must be logged in to post to the Notice Board.')
      return
    }

    const confirmed = window.confirm(
      'Add this announcement to the Notice Board?'
    )

    if (!confirmed) return

    setPinningId(announcement.id)

    try {
      // Check whether this announcement already exists on Notice Board
      const { data: existingNotice, error: checkError } = await supabase
        .from('notice_board')
        .select('id')
        .eq('announcement_id', announcement.id)
        .maybeSingle()

      if (checkError) throw checkError

      if (existingNotice) {
        // Update existing entry instead of creating a duplicate
        const { error: updateError } = await supabase
          .from('notice_board')
          .update({
            title: announcement.title,
            message: announcement.message,
            category: announcement.category || 'Other',
            is_urgent: announcement.is_urgent || false,
            notice_type: 'pinned',
          })
          .eq('id', existingNotice.id)

        if (updateError) throw updateError

      } else {
        // Create a new pinned notice
        const { error: insertError } = await supabase
          .from('notice_board')
          .insert({
            title: announcement.title,
            message: announcement.message,
            category: announcement.category || 'Other',
            created_by: announcement.created_by || user.id,
            announcement_id: announcement.id,
            is_urgent: announcement.is_urgent || false,
            notice_type: 'pinned',
          })

        if (insertError) throw insertError
      }

      alert('Added to Notice Board successfully.')

    } catch (err) {
      console.error('Pin notice error:', err.message)
      alert('Could not add to Notice Board: ' + err.message)
    } finally {
      setPinningId(null)
    }
  }

  return (
    <div className="space-y-6 animate-fade-up">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <p className="text-sm text-ink-soft max-w-md">
          Estate-wide notices from the caretaker, chairperson, and landlady.
        </p>

        {isStaff ? (
          <button
            onClick={() => setModalOpen(true)}
            className="btn-primary"
          >
            <Plus size={16} />
            New announcement
          </button>
        ) : null}
      </div>

      {/* Announcements list */}
      {loading ? (
        <Loader />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No announcements available."
          hint="Check back soon for estate updates."
        />
      ) : (
        <div className="grid gap-4">
          {items.map((a) => (
            <div key={a.id} className="estate-card p-5">

              <div className="flex items-start justify-between gap-3 flex-wrap">

                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-display text-lg text-ink">
                    {a.title}
                  </h3>

                  {a.is_urgent ? <UrgentBadge /> : null}
                </div>

                {isStaff ? (
                  <div className="flex items-center gap-2 flex-wrap">

                    {/* Archive */}
                    <button
                      onClick={() => handleArchive(a)}
                      disabled={archivingId === a.id || pinningId === a.id}
                      className="btn-ghost !px-2.5 !py-1.5 text-xs disabled:opacity-50"
                      title="Archive to Notice Board"
                    >
                      <Archive size={14} />
                      {archivingId === a.id ? 'Archiving...' : 'Archive'}
                    </button>

                    {/* Pin */}
                    <button
                      onClick={() => postToNoticeBoard(a)}
                      disabled={pinningId === a.id || archivingId === a.id}
                      className="btn-ghost disabled:opacity-50"
                      title="Pin to Notice Board"
                    >
                      {pinningId === a.id ? 'Pinning...' : 'Pin to Notice Board'}
                    </button>

                  </div>
                ) : null}

              </div>

              <p className="text-sm text-ink-soft mt-2 leading-relaxed">
                {a.message}
              </p>

              <div className="flex items-center gap-3 mt-4">

                <CategoryBadge category={a.category || 'Other'} />

                <span className="text-xs text-ink-soft">
                  {new Date(a.created_at).toLocaleDateString('en-KE', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>

              </div>

            </div>
          ))}
        </div>
      )}

      {/* New announcement modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!submitting) {
            setModalOpen(false)
            setError('')
          }
        }}
        title="New announcement"
      >

        <form onSubmit={handleCreate} className="space-y-4">

          {/* Title */}
          <div>
            <label className="block text-sm font-medium text-ink-soft mb-1.5">
              Title
            </label>

            <input
              required
              className="input-field"
              value={form.title}
              onChange={(e) =>
                setForm({ ...form, title: e.target.value })
              }
              placeholder="e.g. To All"
            />
          </div>

          {/* Message */}
          <div>
            <label className="block text-sm font-medium text-ink-soft mb-1.5">
              Message
            </label>

            <textarea
              required
              rows={4}
              className="input-field resize-none"
              value={form.message}
              onChange={(e) =>
                setForm({ ...form, message: e.target.value })
              }
              placeholder="Details residents should know…"
            />
          </div>

          {/* Category */}
          <div>
            <label className="block text-sm font-medium text-ink-soft mb-1.5">
              Category
            </label>

            <select
              className="input-field"
              value={form.category}
              onChange={(e) =>
                setForm({ ...form, category: e.target.value })
              }
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {/* Urgent checkbox */}
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            <input
              type="checkbox"
              checked={form.is_urgent}
              onChange={(e) =>
                setForm({ ...form, is_urgent: e.target.checked })
              }
              className="rounded border-line accent-accent"
            />

            Mark as urgent
          </label>

          {/* Error */}
          {error ? (
            <p className="text-sm text-urgent bg-urgent/10 rounded-plaque px-3 py-2">
              {error}
            </p>
          ) : null}

          {/* Submit */}
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary w-full disabled:opacity-50"
          >
            {submitting ? 'Posting…' : 'Post announcement'}
          </button>

        </form>

      </Modal>

    </div>
  )
}
