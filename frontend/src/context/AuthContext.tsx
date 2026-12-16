import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { User } from '../types'
import { me } from '../services/api'

type AuthState = { user: User | null; loading: boolean; setUser: (user: User | null) => void }
const AuthContext = createContext<AuthState>({ user: null, loading: true, setUser: () => undefined })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => { me().then(setUser).finally(() => setLoading(false)) }, [])
  return <AuthContext.Provider value={{ user, loading, setUser }}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
