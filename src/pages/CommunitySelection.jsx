import { useState } from 'react'
import { useNavigate } from 'react-router-dom'

import {
  Search,
  Building2,
  ArrowRight,
  LogOut,
  Sun,
  Moon,
} from 'lucide-react'

import { useTheme } from '../context/ThemeContext'

export default function CommunitySelection({ onSelect }) {
  const navigate = useNavigate()

  const { isDark, toggleTheme } = useTheme()

  const [search, setSearch] = useState('')

  // Available communities
  const communities = [
    {
      id: '1',
      name: 'Madonna Community',
      location: 'Embu, Kenya',
      description: 'Community Housing Management System',
    },
  ]

  // Filter communities
  const filteredCommunities = communities.filter((community) =>
    community.name.toLowerCase().includes(search.toLowerCase())
  )

  // Select a community
  const handleSelectCommunity = (community) => {
    if (typeof onSelect === 'function') {
      onSelect(community)
    }

    navigate('/login', { replace: true })
  }

  // Exit application
  const handleExit = () => {
    navigate('/exit', { replace: true })
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center px-4 py-10 relative">

      {/* Theme Toggle */}
      <button
        onClick={toggleTheme}
        className="btn-secondary !px-3 !py-2 absolute top-5 right-5 z-10"
        aria-label="Toggle theme"
        title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      >
        {isDark ? <Sun size={16} /> : <Moon size={16} />}
      </button>

      <div className="w-full max-w-lg">

        {/* Header */}
        <div className="text-center mb-10">

          <div className="w-20 h-20 mx-auto mb-6 rounded-3xl bg-indigo-600 flex items-center justify-center shadow-xl">
            <Building2 size={38} className="text-white" />
          </div>

          <h1 className="text-3xl font-bold text-slate-900 dark:text-white">
            Welcome
          </h1>

          <p className="text-slate-500 dark:text-slate-400 mt-3">
            Select your community to continue
          </p>

        </div>

        {/* Main Card */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-xl border border-slate-200 dark:border-slate-800 p-6">

          {/* Search */}
          <div className="relative mb-6">

            <Search
              size={20}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
            />

            <input
              type="text"
              placeholder="Search communities..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-12 pr-4 py-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
            />

          </div>

          {/* Community List */}
          <div className="space-y-3">

            {filteredCommunities.length > 0 ? (

              filteredCommunities.map((community) => (

                <button
                  key={community.id}
                  onClick={() => handleSelectCommunity(community)}
                  className="w-full flex items-center justify-between p-5 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-indigo-500 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-all group"
                >

                  <div className="flex items-center gap-4 text-left">

                    <div className="w-12 h-12 rounded-xl bg-indigo-100 dark:bg-indigo-900 flex items-center justify-center">

                      <Building2
                        size={24}
                        className="text-indigo-600 dark:text-indigo-400"
                      />

                    </div>

                    <div>

                      <h3 className="font-semibold text-slate-900 dark:text-white">
                        {community.name}
                      </h3>

                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        {community.location}
                      </p>

                      <p className="text-xs text-slate-400 mt-1">
                        {community.description}
                      </p>

                    </div>

                  </div>

                  <ArrowRight
                    size={20}
                    className="text-slate-400 group-hover:text-indigo-600 transition"
                  />

                </button>

              ))

            ) : (

              <div className="text-center py-8">

                <Building2
                  size={36}
                  className="mx-auto text-slate-400 mb-3"
                />

                <p className="text-slate-500 dark:text-slate-400">
                  No communities found
                </p>

              </div>

            )}

          </div>

        </div>

        {/* Exit Button */}
        <button
          onClick={handleExit}
          className="w-full mt-6 flex items-center justify-center gap-2 py-3 rounded-xl border border-red-200 dark:border-red-900 text-red-500 hover:bg-red-50 dark:hover:bg-red-950 transition"
        >
          <LogOut size={18} />
          Exit Application
        </button>

        {/* Footer */}
        <p className="text-center text-xs text-slate-400 mt-8">
          Community Housing Management System
        </p>

      </div>

    </div>
  )
}