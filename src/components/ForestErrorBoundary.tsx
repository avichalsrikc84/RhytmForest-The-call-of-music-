import React from 'react'

interface State { hasError: boolean; message: string }

export class ForestErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(err: any): State {
    return { hasError: true, message: String(err?.message ?? err) }
  }

  componentDidCatch(err: any, info: any) {
    console.error('[ForestErrorBoundary]', err, info)
  }

  render() {
    if (this.state.hasError) {
      // Reset after 2s and try again
      setTimeout(() => this.setState({ hasError: false, message: '' }), 2000)
      return null   // invisible — forest will re-mount
    }
    return this.props.children
  }
}
