import { type FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError } from '../api/auth'
import { AuthPitchLayout } from '../components/auth/AuthPitchLayout'
import { usePageTitle } from '../hooks/usePageTitle'
import { ROUTES } from '../routes'
import { useAuthStore } from '../stores/auth'

export function LoginPage() {
  usePageTitle('Sign in · FrontDashboard')
  const login = useAuthStore((s) => s.login)
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const email = String(formData.get('email') ?? '')
    const password = String(formData.get('password') ?? '')
    setError(null)
    setLoading(true)
    try {
      await login(email, password)
      navigate(ROUTES.home, { replace: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Login failed'
      if (err instanceof ApiError && err.status === 403) {
        navigate(`${ROUTES.verifyEmail}?email=${encodeURIComponent(email)}`, { replace: true })
        return
      }
      setError(message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthPitchLayout>
      <p className="mb-2 text-center text-sm font-medium text-zinc-400">FrontDashboard</p>
      <h1 className="text-2xl font-semibold text-zinc-100 mb-8 text-center">Sign in</h1>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm text-zinc-400 mb-1.5" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            className="w-full bg-zinc-900 border border-zinc-700 rounded-md px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <label className="block text-sm text-zinc-400" htmlFor="password">
              Password
            </label>
            <Link
              to={ROUTES.forgotPassword}
              className="text-xs font-medium text-zinc-300 hover:text-zinc-100"
            >
              Forgot password?
            </Link>
          </div>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="w-full bg-zinc-900 border border-zinc-700 rounded-md px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500"
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-400">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full bg-zinc-100 text-zinc-900 rounded-md px-4 py-2 text-sm font-medium hover:bg-zinc-200 transition-colors disabled:opacity-50"
        >
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      <p className="text-center text-sm text-zinc-500 mt-6">
        No account?{' '}
        <Link to={ROUTES.register} className="text-zinc-300 hover:text-zinc-100">
          Register
        </Link>
      </p>
    </AuthPitchLayout>
  )
}
