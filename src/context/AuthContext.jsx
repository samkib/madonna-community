import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from 'react'

import { supabase } from '../lib/supabaseClient'

const AuthContext = createContext(undefined)

/**
 * Normalize a profiles row for use throughout the application.
 */
function normalizeProfile(row) {
  if (!row) return null

  return {
    id: row.id,
    name: row.full_name || 'Resident',
    fullName: row.full_name || 'Resident',
    email: row.email,
    phone: row.phone,
    registration_number: row.registration_number,
    role: row.role?.trim().toLowerCase() || null,
    createdAt: row.created_at,
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [unit, setUnit] = useState(null)
  const [loading, setLoading] = useState(true)

  // Load profile and resident unit
  const loadProfile = useCallback(async (userId) => {
    if (!userId) {
      setProfile(null)
      setUnit(null)
      return
    }

    const { data: profileRow, error: profileError } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle()

    if (profileError) {
      console.error('Failed to load profile:', profileError.message)
      setProfile(null)
      setUnit(null)
      return
    }

    setProfile(normalizeProfile(profileRow))

    const { data: unitRow, error: unitError } = await supabase
      .from('units')
      .select('*')
      .eq('resident_id', userId)
      .maybeSingle()

    if (unitError) {
      console.error('Failed to load unit:', unitError.message)
    }

    setUnit(unitRow || null)
  }, [])

  // Listen for authentication changes
  useEffect(() => {
    let mounted = true

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!mounted) return

      setSession(newSession)

      if (event === 'SIGNED_OUT' || !newSession?.user?.id) {
        setProfile(null)
        setUnit(null)
        setLoading(false)
        return
      }

      // Load the profile after the auth callback completes.
      setLoading(true)

      setTimeout(() => {
        if (!mounted) return

        loadProfile(newSession.user.id)
          .finally(() => {
            if (mounted) {
              setLoading(false)
            }
          })
      }, 0)
    })

    // Get the existing session
    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return

      if (error) {
        console.error('Session error:', error.message)
      }

      const currentSession = data?.session || null

      setSession(currentSession)

      if (currentSession?.user?.id) {
        loadProfile(currentSession.user.id)
          .finally(() => {
            if (mounted) setLoading(false)
          })
      } else {
        setProfile(null)
        setUnit(null)
        setLoading(false)
      }
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [loadProfile])

  // Sign in
  const signIn = useCallback(async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (error) {
      throw error
    }
  }, [])

  // Sign out
  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut({
      scope: 'local',
    })

    if (error) {
      throw error
    }

    // Immediately clear local authentication state
    setSession(null)
    setProfile(null)
    setUnit(null)
    setLoading(false)
  }, [])

  // Refresh profile
  const refreshProfile = useCallback(() => {
    if (session?.user?.id) {
      return loadProfile(session.user.id)
    }
  }, [session, loadProfile])

  // Normalize roles
  const normalizedRole = profile?.role?.trim().toLowerCase()

  const isStaff = [
    'landlady',
    'chairperson',
    'caretaker',
  ].includes(normalizedRole)

  const value = {
    session,
    user: profile,
    unit,
    role: normalizedRole || null,
    loading,

    signIn,
    signOut,
    refreshProfile,

    isStaff,

    canManageUnits: isStaff,
    canManagePayments: isStaff,
    canManageMessages: !!profile,
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)

  if (ctx === undefined) {
    throw new Error('useAuth must be used within AuthProvider')
  }

  return ctx
}