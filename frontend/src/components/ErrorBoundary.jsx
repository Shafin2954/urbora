import { Component } from 'react'
import Notice from './Notice.jsx'

/** Without this, one rendering error leaves the visitor on a completely blank page. */
export default class ErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error, info) {
    console.error('[urbora] page crashed', error, info?.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main style={{ padding: 24 }}>
        <Notice
          bn="দুঃখিত, পাতাটি দেখাতে সমস্যা হয়েছে।"
          en="Sorry, this page could not be shown."
          onRetry={() => window.location.reload()} />
      </main>
    )
  }
}
