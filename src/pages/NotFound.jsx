import React, { useEffect } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import StatusScreen from '../components/StatusScreen'

export default function NotFound() {
  const navigate = useNavigate()
  const { setNotchText } = useOutletContext() || {}
  useEffect(() => { setNotchText?.('Not found') }, [setNotchText])
  return (
    <div className="page-container">
      <h1 className="ak-sr-only">Page not found</h1>
      <StatusScreen
        kind="notfound"
        title="We couldn't find that page"
        message="The link may be broken, or the page may have moved."
        actions={[
          { label: 'Go to home page', onClick: () => navigate('/'), variant: 'primary' },
          { label: 'Go back', onClick: () => navigate(-1) },
        ]}
      />
    </div>
  )
}
