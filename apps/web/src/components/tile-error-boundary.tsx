import { Component, type ReactNode } from "react";

interface Props {
  /** Layout classes of the tile, so the fallback keeps its grid slot. */
  className?: string;
  children: ReactNode;
}

/**
 * Isolates one dashboard tile: a render error (for example from a crafted config)
 * shows a small "This tile failed" card and never unmounts the rest of the dashboard.
 */
export class TileErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("portyx: a tile failed to render", error);
  }

  render() {
    if (this.state.failed) {
      return (
        <div
          role="alert"
          className={`glass grid place-items-center rounded-3xl p-6 text-muted-foreground text-sm ${this.props.className ?? ""}`}
        >
          This tile failed
        </div>
      );
    }
    return this.props.children;
  }
}
