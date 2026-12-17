import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { User } from '../types'
import { me } from '../services/api'

type AuthState = {
  user: User | null
  loading: boolean
  error: string
  setUser: (user: User | null) => void
}
const AuthContext = createContext<AuthState>({ user: null, loading: true, error: '', setUser: () => undefined })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const updateUser = (nextUser: User | null) => {
    setUser(nextUser)
    setError('')
  }
  useEffect(() => {
    me()
      .then(setUser)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Unable to check account status'))
      .finally(() => setLoading(false))
  }, [])
  return <AuthContext.Provider value={{ user, loading, error, setUser: updateUser }}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
