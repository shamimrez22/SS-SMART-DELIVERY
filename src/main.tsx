import './index.css';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

declare global {
  interface Window {
    __btAppMounted?: boolean;
    __btMarkMounted?: () => void;
    __btShowBootError?: (detail: unknown) => void;
  }
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected error while loading the page.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('App crashed:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F5F6F8] p-4">
          <div className="max-w-md w-full bg-white border border-gray-200 rounded-md shadow-md p-6 text-center space-y-3">
            <h1 className="text-lg font-extrabold text-[#0B1E40]">
              পেজটি লোড হতে সমস্যা হয়েছে
            </h1>
            <p className="text-xs font-semibold text-gray-600 normal-case break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2 bg-[#F26522] hover:bg-[#D95316] text-white text-xs font-extrabold rounded-sm cursor-pointer"
            >
              RELOAD PAGE
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function reportBootFailure(error: unknown): void {
  const detail =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error || 'Failed to load application.');
  console.error('App boot failed:', error);
  if (typeof window.__btShowBootError === 'function') {
    window.__btShowBootError(detail);
    return;
  }
  const rootEl = document.getElementById('root');
  if (rootEl) {
    rootEl.textContent = `পেজটি লোড হতে সমস্যা হয়েছে: ${detail}`;
  }
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  reportBootFailure('Root container #root not found.');
} else {
  import('./App.tsx')
    .then(({ default: App }) => {
      createRoot(rootEl).render(
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
      );
      window.__btMarkMounted?.();
    })
    .catch((err) => {
      reportBootFailure(err);
    });
}
