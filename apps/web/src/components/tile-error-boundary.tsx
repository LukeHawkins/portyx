import { focusRing } from "@web/components/ui/settings-primitives";
import { Component, type ReactNode } from "react";

interface Props {
  /** Layout classes of the tile, so the fallback keeps its grid slot. */
  className?: string;
  /**
   * The data the tile renders. A failed tile tries again when this changes (a fixed
   * config or a fresh push), so a bad value never leaves the tile dead.
   */
  resetKey?: unknown;
  children: ReactNode;
}

/**
 * Isolates one dashboard tile: a render error (for example from a crafted config)
 * shows a small "This tile failed" card with a Retry button, and never unmounts the
 * rest of the dashboard. The card also resets by itself when `resetKey` changes.
 */
export class TileErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("portyx: a tile failed to render", error);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.failed && !Object.is(prev.resetKey, this.props.resetKey)) this.retry();
  }

  retry = () => this.setState({ failed: false });

  render() {
    if (this.state.failed) {
      return (
        <div
          role="alert"
          className={`glass flex flex-col items-center justify-center gap-3 rounded-3xl p-6 text-muted-foreground text-sm ${this.props.className ?? ""}`}
        >
          <span>This tile failed</span>
          <button
            type="button"
            onClick={this.retry}
            className={`rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1 font-medium text-foreground text-xs transition-colors hover:bg-foreground/[0.08] ${focusRing}`}
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
