"use client";

import React from "react";

type Props = {
  children: React.ReactNode;
};

type State = {
  hasError: boolean;
};

export default class AppErrorBoundary extends React.Component<Props, State> {
  public constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  public static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  public componentDidCatch(error: Error): void {
    // Keep logging minimal but visible for production diagnostics.
    console.error("AppErrorBoundary caught error:", error);
  }

  public render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-slate-950 p-6 text-white sm:p-10">
        <main className="mx-auto max-w-3xl rounded-2xl border border-white/20 bg-white/10 p-6">
          <p className="text-xs uppercase tracking-[0.2em] text-amber-300">
            Recoverable UI Error
          </p>
          <h1 className="mt-2 text-2xl font-semibold">
            The media interface hit an unexpected error.
          </h1>
          <p className="mt-3 text-sm text-slate-200">
            Refresh the page to continue. If this repeats, disconnect/reconnect
            Spotify once and try again.
          </p>
          <button
            className="btn-primary mt-5"
            onClick={() => window.location.reload()}
            type="button"
          >
            Refresh Page
          </button>
        </main>
      </div>
    );
  }
}

