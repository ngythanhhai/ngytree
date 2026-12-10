import { Component, type ErrorInfo, type ReactNode } from "react";
import { logWrite } from "@/shared/api/log";

interface Props {
  /** Names the area in the log line. */
  area: string;
  /** Shown instead of the children after a crash. Nothing by default. */
  fallback?: ReactNode;
  children: ReactNode;
}

/** Keeps a render error inside one area: the area disappears, the app keeps running, the log says why. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const stack = (error.stack ?? "").split("\n").slice(0, 6).join(" | ");
    const where = (info.componentStack ?? "").trim().split("\n").slice(0, 4).join(" | ");
    logWrite("error", `${this.props.area} crashed: ${error.message} | ${stack} | ${where}`);
  }

  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}
