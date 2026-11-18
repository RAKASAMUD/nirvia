import type { ReactNode } from "react";

// Nonce, addresses, hashes, LLM model. Closed by default.
export function TechnicalDetails({ children }: { children: ReactNode }) {
  return (
    <details className="ui-tech">
      <summary>
        <span>Technical details</span>
        <span aria-hidden="true" className="ui-tech-caret">▾</span>
      </summary>
      <div className="ui-tech-body">{children}</div>
    </details>
  );
}
