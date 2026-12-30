import { AlertTriangle, RotateCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  readonly children: ReactNode;
}

interface State {
  readonly hasError: boolean;
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Intentionally suppress raw stack details in the rendered UI.
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12 text-slate-900">
          <div
            role="alert"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs"
          >
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              An unexpected display error occurred. Reload the page to continue
              safely.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              <span>Reload page</span>
            </button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
