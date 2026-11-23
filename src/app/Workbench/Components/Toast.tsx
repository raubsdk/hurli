import type { ToastProps } from "@artisansdk/workbench/react";
import { CircleAlert, CircleCheck, TriangleAlert, X } from "lucide-react";

const icons = {
  neutral: null,
  positive: <CircleCheck size={16} aria-hidden="true" />,
  warning: <TriangleAlert size={16} aria-hidden="true" />,
  negative: <CircleAlert size={16} aria-hidden="true" />,
};

/** Hurli's notice: one compact row sized to its text, with the context menu's ring and shadow. */
export function Toast({ variant = "neutral", icon, action, onDismiss, children }: ToastProps) {
  return (
    // The host renders message content without react-hot-toast's live region, so announce it here.
    <div className="hurli-toast" data-variant={variant} role={variant === "negative" ? "alert" : "status"}>
      {icon === undefined ? icons[variant] : icon}
      <div className="hurli-toast-message">{children}</div>
      {action && <button type="button" className="hurli-toast-action" onClick={action.onClick}>{action.label}</button>}
      <button type="button" className="hurli-toast-dismiss" aria-label="Dismiss" data-tooltip="Dismiss" onClick={onDismiss}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
