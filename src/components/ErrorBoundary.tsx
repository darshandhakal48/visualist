import React from 'react';
import { VisualistMark } from './VisualistMark';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    if (import.meta.env.DEV) {
      console.error('Visualist runtime error:', error);
    }
  }

  handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main className="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-[#0B0A09] px-6 text-center text-[#F2EDE4]">
        <div className="w-full max-w-[440px] rounded-[6px] border border-[#F2EDE4]/14 bg-[#131210] p-8">
          <div className="mx-auto mb-5 flex h-11 w-11 items-center justify-center rounded-[4px] border border-[#F2EDE4]/12 bg-[#0B0A09]">
            <VisualistMark size={24} className="text-[#E04F2E]" label="Visualist" />
          </div>
          <p className="telemetry-mono text-[10px] text-[#C9A96E]">Studio Recovery</p>
          <h1 className="mt-2 font-[var(--font-editorial)] text-3xl font-normal tracking-[-0.02em] text-[#F2EDE4]">
            Something interrupted playback.
          </h1>
          <p className="mt-3 text-xs leading-relaxed text-[#8E887E]">
            Your uploaded audio stays on your device. Reload the studio to reset the graphics context and try again.
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="tactile-btn mt-6 inline-flex h-9 items-center rounded-[4px] bg-[#F2EDE4] px-5 text-xs font-semibold text-[#0B0A09] hover:bg-white"
          >
            Reload Visualist
          </button>
        </div>
      </main>
    );
  }
}
