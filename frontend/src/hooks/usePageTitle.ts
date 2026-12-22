import { useEffect } from 'react'

/** Restore the shell title while the next page loads. */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = title
    return () => {
      document.title = 'FrontDashboard'
    }
  }, [title])
}
