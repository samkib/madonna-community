import { useState } from 'react'
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
} from 'react-router-dom'

import { AuthProvider } from './context/AuthContext'
import { ThemeProvider } from './context/ThemeContext'

import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'

// Pages
import CommunitySelection from './pages/CommunitySelection'
import Login from './pages/Login'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import Dashboard from './pages/Dashboard'
import Announcements from './pages/Announcements'
import NoticeBoard from './pages/NoticeBoard'
import MaintenanceRequests from './pages/MaintenanceRequests'
import Complaints from './pages/Complaints'
import Suggestions from './pages/Suggestions'
import Units from './pages/Units'
import UnitDetails from './pages/UnitDetails'
import Settings from './pages/Settings'
import Payments from './pages/Payments'
import Messages from './pages/Messages'
import Conversations from './pages/Conversations'

// Exit screen
function ExitScreen() {
  const navigate = useNavigate()

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 text-white px-4">

      <h1 className="text-3xl font-bold mb-4">
        Thank You!
      </h1>

      <p className="text-slate-400 text-center mb-6">
        You have exited the community selection screen.
      </p>

      <button
        onClick={() => navigate('/select-community', { replace: true })}
        className="px-6 py-3 bg-indigo-600 rounded-xl hover:bg-indigo-700 transition"
      >
        Return to Communities
      </button>

    </div>
  )
}

export default function App() {

  // Load selected community from session storage
  const [selectedCommunity, setSelectedCommunity] = useState(() => {

    const saved = sessionStorage.getItem('selectedCommunity')

    if (!saved) return null

    try {
      return JSON.parse(saved)
    } catch {
      sessionStorage.removeItem('selectedCommunity')
      return null
    }

  })

  // Save selected community
  const handleCommunitySelect = (community) => {

    setSelectedCommunity(community)

    sessionStorage.setItem(
      'selectedCommunity',
      JSON.stringify(community)
    )

  }

  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>

          <Routes>

            {/* Community Selection */}
            <Route
              path="/select-community"
              element={
                <CommunitySelection
                  onSelect={handleCommunitySelect}
                />
              }
            />

            {/* Login */}
            <Route
              path="/login"
              element={
                selectedCommunity ? (
                  <Login />
                ) : (
                  <Navigate
                    to="/select-community"
                    replace
                  />
                )
              }
            />

            {/* Password Recovery */}
            <Route
              path="/forgot-password"
              element={<ForgotPassword />}
            />

            <Route
              path="/reset-password"
              element={<ResetPassword />}
            />

            {/* Exit */}
            <Route
              path="/exit"
              element={<ExitScreen />}
            />

            {/* Protected Routes */}
            <Route
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >

              {/* Dashboard */}
              <Route
                path="/"
                element={<Dashboard />}
              />

              {/* Announcements */}
              <Route
                path="/announcements"
                element={<Announcements />}
              />

              {/* Notice Board */}
              <Route
                path="/notice-board"
                element={<NoticeBoard />}
              />

              {/* Maintenance */}
              <Route
                path="/maintenance/request"
                element={<MaintenanceRequests />}
              />

              {/* Complaints */}
              <Route
                path="/complaints"
                element={<Complaints />}
              />

              {/* Suggestions */}
              <Route
                path="/suggestions"
                element={<Suggestions />}
              />

              {/* Units */}
              <Route
                path="/units"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'caretaker',
                      'chairperson',
                      'landlady',
                    ]}
                  >
                    <Units />
                  </ProtectedRoute>
                }
              />

              {/* Unit Details */}
              <Route
                path="/units/:id"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'caretaker',
                      'chairperson',
                      'landlady',
                    ]}
                  >
                    <UnitDetails />
                  </ProtectedRoute>
                }
              />

              {/* Payments */}
              <Route
                path="/payments"
                element={<Payments />}
              />

              {/* Conversations */}
              <Route
                path="/messages"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'resident',
                      'caretaker',
                      'chairperson',
                      'landlady',
                    ]}
                  >
                    <Conversations />
                  </ProtectedRoute>
                }
              />

              {/* Individual Messages */}
              <Route
                path="/messages/:conversationId"
                element={<Messages />}
              />

              {/* Settings */}
              <Route
                path="/settings"
                element={<Settings />}
              />

            </Route>

            {/* Unknown Routes */}
            <Route
              path="*"
              element={
                <Navigate
                  to="/select-community"
                  replace
                />
              }
            />

          </Routes>

        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  )
}